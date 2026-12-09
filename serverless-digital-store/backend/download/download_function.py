"""DownloadPageFunction: the link in the confirmation email.

GET /download/{orderId}?i=0   (public: the unguessable token in the link is the credential)

Looks up the ORDER record, requires status PAID, then redirects (302) to a 5-minute presigned S3 URL so the
file downloads straight from the Downloads bucket. There is no download page.
"""
import os
import re

import boto3
from botocore.config import Config

TABLE = boto3.resource("dynamodb").Table(os.environ.get("ORDERS_TABLE") or os.environ["HANDOFF_TABLE"])  # HANDOFF_TABLE: older name
BUCKET = os.environ["DOWNLOADS_BUCKET"]
S3 = boto3.client("s3", config=Config(signature_version="s3v4"))
LINK_SECONDS = 300


def not_found():
    # Same answer for every failure, so tokens cannot be probed
    return {"statusCode": 404, "headers": {"Cache-Control": "no-store"}, "body": "Not found"}


def handler(event, context):
    token = (event.get("pathParameters") or {}).get("orderId", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{16,128}", token):
        return not_found()

    order = TABLE.get_item(Key={"id": token}).get("Item")
    if not order or order.get("type") != "ORDER" or order.get("status") != "PAID":
        return not_found()

    file_keys = order.get("fileKeys") or []
    index_text = (event.get("queryStringParameters") or {}).get("i", "0")
    if not index_text.isdigit() or int(index_text) >= len(file_keys):
        return not_found()

    key = file_keys[int(index_text)]
    filename = re.sub(r"[^A-Za-z0-9._-]", "_", key.rsplit("/", 1)[-1]) or "download"
    url = S3.generate_presigned_url(
        "get_object",
        Params={
            "Bucket": BUCKET,
            "Key": key,
            "ResponseContentDisposition": f'attachment; filename="{filename}"',
        },
        ExpiresIn=LINK_SECONDS,
    )
    return {"statusCode": 302, "headers": {"Location": url, "Cache-Control": "no-store"}, "body": ""}
