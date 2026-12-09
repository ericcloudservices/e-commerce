"""StripeWebhookFunction: confirms payment, records the order, emails the download links (once per order).

POST /stripe/webhook   (public: Stripe cannot send a Cognito token, so the Stripe signature is verified here)

Standard library plus boto3 only, so it can be pasted into the console editor.
"""
import base64
import hashlib
import hmac
import json
import os
import time

import boto3
from botocore.exceptions import ClientError

TABLE = boto3.resource("dynamodb").Table(os.environ.get("ORDERS_TABLE") or os.environ["HANDOFF_TABLE"])  # HANDOFF_TABLE: older name
SSM = boto3.client("ssm")
SES = boto3.client("ses")
WEBHOOK_SECRET_PARAM = os.environ["STRIPE_WEBHOOK_SECRET_PARAM"]  # e.g. /store/stripe/webhook-secret
SENDER_EMAIL = os.environ["SENDER_EMAIL"]
# Optional. When several stores share one Stripe account, Stripe sends every store's payments to every store's
# webhook endpoint. Sessions carry the store name (see CheckoutFunction), and each webhook ignores the others'.
STORE_NAME = os.environ.get("STORE_NAME", "")
# Optional override (e.g. https://abc123.execute-api.us-west-1.amazonaws.com). When empty, the links in the email use
# the domain Stripe called, which is the same API Gateway URL; this avoids a circular reference in CloudFormation.
API_URL = os.environ.get("API_URL", "").rstrip("/")

_secret = None


def webhook_secret():
    global _secret
    if _secret is None:
        _secret = SSM.get_parameter(Name=WEBHOOK_SECRET_PARAM, WithDecryption=True)["Parameter"]["Value"]
    return _secret


def verify_signature(payload: bytes, header: str, secret: str, tolerance: int = 300) -> bool:
    """Stripe signs '<timestamp>.<raw body>' with HMAC-SHA256 and sends 't=...,v1=...' in Stripe-Signature."""
    timestamp, signatures = None, []
    for part in (header or "").split(","):
        key, _, value = part.strip().partition("=")
        if key == "t":
            timestamp = value
        elif key == "v1":
            signatures.append(value)
    if not timestamp or not signatures or not timestamp.isdigit():
        return False
    if abs(time.time() - int(timestamp)) > tolerance:
        return False
    expected = hmac.new(secret.encode(), timestamp.encode() + b"." + payload, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, sig) for sig in signatures)


def order_token(checkout_id: str, secret: str) -> str:
    """Unguessable without the webhook secret, and the same value if Stripe retries the event."""
    return hmac.new(secret.encode(), b"order:" + checkout_id.encode(), hashlib.sha256).hexdigest()


def send_email(email, items, token, api_url):
    downloads = [(i, item) for i, item in enumerate(items) if item.get("fileKey")]  # no file key = donation
    if downloads:
        lines = ["Thank you for your purchase! Your downloads:", ""]
        for i, item in downloads:
            lines.append(f"{item['name']}")
            lines.append(f"  {api_url}/download/{token}?i={i}")
            lines.append("")
        lines.append("Each link starts the download. If a link stops working, reply to this email.")
        subject = "Your order and download links"
    else:
        lines = ["Thank you so much for your donation! It really helps."]
        subject = "Thank you for your donation"
    SES.send_email(
        Source=SENDER_EMAIL,
        Destination={"ToAddresses": [email]},
        Message={
            "Subject": {"Data": subject},
            "Body": {"Text": {"Data": "\n".join(lines)}},
        },
    )


def handler(event, context):
    raw = event.get("body") or ""
    payload = base64.b64decode(raw) if event.get("isBase64Encoded") else raw.encode()
    signature = (event.get("headers") or {}).get("stripe-signature", "")
    secret = webhook_secret()
    if not verify_signature(payload, signature, secret):
        return {"statusCode": 400, "body": "bad signature"}

    stripe_event = json.loads(payload)
    if stripe_event.get("type") not in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
        return {"statusCode": 200, "body": "ignored"}  # acknowledge event types we do not use

    session = stripe_event["data"]["object"]
    if session.get("payment_status") != "paid":
        return {"statusCode": 200, "body": "not paid yet"}
    metadata = session.get("metadata") or {}
    if STORE_NAME and metadata.get("store") and metadata["store"] != STORE_NAME:
        return {"statusCode": 200, "body": "another store's payment"}
    checkout_id = metadata.get("checkoutId")
    if not checkout_id:
        return {"statusCode": 200, "body": "no checkout id"}

    # 1. Mark the CHECKOUT record PAID; ALL_NEW returns the stored email and items, so no read permission is needed.
    #    attribute_exists stops this from creating a new item if the record has already expired.
    try:
        record = TABLE.update_item(
            Key={"id": checkout_id},
            UpdateExpression="SET #s = :paid, expiresAt = :exp",
            ConditionExpression="attribute_exists(id)",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":paid": "PAID", ":exp": int(time.time()) + 86400},
            ReturnValues="ALL_NEW",
        )["Attributes"]
    except ClientError as err:
        if err.response["Error"]["Code"] == "ConditionalCheckFailedException":
            print("PAID event for an unknown or expired checkout:", checkout_id)
            return {"statusCode": 200, "body": "unknown checkout"}
        raise

    # Never fulfil an order whose charged amount differs from what the server priced
    if int(session.get("amount_total", -1)) != int(record["amountCents"]) or \
            str(session.get("currency", "")).lower() != record["currency"]:
        print("AMOUNT MISMATCH for", checkout_id, session.get("amount_total"), record["amountCents"])
        return {"statusCode": 200, "body": "amount mismatch"}

    # 2. Record the order. The id is the secret token in the download link. The write is conditional, so a retried
    #    Stripe event cannot overwrite the order (or its emailSentAt marker).
    token = order_token(checkout_id, secret)
    try:
        TABLE.put_item(
            Item={
                "id": token,
                "type": "ORDER",
                "status": "PAID",
                "checkoutId": checkout_id,
                "userId": record["userId"],
                "email": record["email"],
                "items": record["items"],
                "fileKeys": [item["fileKey"] for item in record["items"]],
                "amountCents": record["amountCents"],
                "currency": record["currency"],
                "createdAt": int(time.time()),
                # no expiresAt: an order stays so the link in the email keeps working
            },
            ConditionExpression="attribute_not_exists(id)",
        )
    except ClientError as err:
        if err.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        # A retry of an event we already handled: the order exists. Fall through to the email check below.

    # 3. One email with the confirmation and the download links, sent once per order. The emailSentAt marker is
    #    claimed BEFORE sending, so two overlapping deliveries cannot both send; if sending fails the marker is
    #    removed again and the error is raised, so Stripe's retry sends the email.
    try:
        TABLE.update_item(
            Key={"id": token},
            UpdateExpression="SET emailSentAt = :now",
            ConditionExpression="attribute_exists(id) AND attribute_not_exists(emailSentAt)",
            ExpressionAttributeValues={":now": int(time.time())},
        )
    except ClientError as err:
        if err.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return {"statusCode": 200, "body": "already handled"}
        raise
    api_url = API_URL or "https://" + (event.get("requestContext") or {}).get("domainName", "")
    try:
        send_email(record["email"], record["items"], token, api_url)
    except Exception:
        TABLE.update_item(Key={"id": token}, UpdateExpression="REMOVE emailSentAt")
        raise
    return {"statusCode": 200, "body": "ok"}
