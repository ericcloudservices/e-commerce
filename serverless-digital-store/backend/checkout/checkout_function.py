"""CheckoutFunction: creates the Stripe Checkout session. It may read only the orders table and the Stripe key.

POST /checkout/{checkoutId}   (signed in)

The browser sends only the opaque checkout id. Items, prices and the customer's email come from the CHECKOUT
record that ApiFunction wrote, so nothing the browser sends can change what is charged.
Uses only the Python standard library plus boto3 (already in Lambda), so it can be pasted into the console editor.
"""
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

import boto3
from botocore.exceptions import ClientError

TABLE = boto3.resource("dynamodb").Table(os.environ.get("ORDERS_TABLE") or os.environ["HANDOFF_TABLE"])  # HANDOFF_TABLE: older name
SSM = boto3.client("ssm")
STRIPE_KEY_PARAM = os.environ["STRIPE_KEY_PARAM"]  # e.g. /store/stripe/secret-key
SITE_URL = os.environ["SITE_URL"].rstrip("/")      # e.g. https://d1234abcd.cloudfront.net
STORE_NAME = os.environ.get("STORE_NAME", "")      # optional: tags the session so several stores can share one Stripe account

_stripe_key = None


def respond(status, body):
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
        "body": json.dumps(body),
    }


def stripe_key():
    global _stripe_key
    if _stripe_key is None:
        _stripe_key = SSM.get_parameter(Name=STRIPE_KEY_PARAM, WithDecryption=True)["Parameter"]["Value"]
    return _stripe_key


def create_session(checkout_id, record):
    now = int(time.time())
    fields = {
        "mode": "payment",
        "success_url": f"{SITE_URL}/thanks.html",
        "cancel_url": f"{SITE_URL}/cart",
        "customer_email": record["email"],
        "client_reference_id": checkout_id,
        "metadata[checkoutId]": checkout_id,
        "expires_at": str(now + 31 * 60),  # Stripe's minimum is 30 minutes
    }
    if STORE_NAME:
        fields["metadata[store]"] = STORE_NAME  # also lets you filter payments by store in the Stripe dashboard
    for i, item in enumerate(record["items"]):
        fields[f"line_items[{i}][quantity]"] = "1"  # digital downloads: one of each
        fields[f"line_items[{i}][price_data][currency]"] = record["currency"]
        fields[f"line_items[{i}][price_data][unit_amount]"] = str(int(item["priceCents"]))
        fields[f"line_items[{i}][price_data][product_data][name]"] = item["name"]
    request = urllib.request.Request(
        "https://api.stripe.com/v1/checkout/sessions",
        data=urllib.parse.urlencode(fields).encode(),
        method="POST",
        headers={
            "Authorization": "Bearer " + stripe_key(),
            "Content-Type": "application/x-www-form-urlencoded",
        },
    )
    with urllib.request.urlopen(request, timeout=10) as response:
        return json.loads(response.read())


def handler(event, context):
    checkout_id = (event.get("pathParameters") or {}).get("checkoutId", "")
    claims = ((event["requestContext"].get("authorizer") or {}).get("jwt") or {}).get("claims") or {}
    sub = claims.get("sub")
    if not checkout_id or not sub:
        return respond(400, {"error": "bad request"})

    record = TABLE.get_item(Key={"id": checkout_id}, ConsistentRead=True).get("Item")
    # Same answer for "no such id" and "someone else's id", so ids cannot be probed
    if not record or record.get("type") != "CHECKOUT" or record.get("userId") != sub:
        return respond(404, {"error": "not found"})

    now = int(time.time())
    try:
        # Claim the record exactly once: PENDING -> STARTED, and only while it has not expired.
        # The new expiry outlives the Stripe session so the webhook can still find the record.
        TABLE.update_item(
            Key={"id": checkout_id},
            UpdateExpression="SET #s = :started, expiresAt = :exp",
            ConditionExpression="#s = :pending AND expiresAt > :now",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={
                ":started": "STARTED",
                ":pending": "PENDING",
                ":now": now,
                ":exp": now + 3600,
            },
        )
    except ClientError as err:
        if err.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return respond(409, {"error": "this checkout was already used or has expired; start again from the cart"})
        raise

    try:
        session = create_session(checkout_id, record)
    except (urllib.error.URLError, ValueError) as err:
        detail = err.read().decode() if isinstance(err, urllib.error.HTTPError) else str(err)
        print("Stripe error:", detail)
        # Release the record so the customer can try again
        TABLE.update_item(
            Key={"id": checkout_id},
            UpdateExpression="SET #s = :pending",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":pending": "PENDING"},
        )
        return respond(502, {"error": "payment provider unavailable, try again"})

    return respond(200, {"url": session["url"]})
