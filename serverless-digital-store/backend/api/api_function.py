"""ApiFunction: products, profile, cart, checkout start and orders. Plain DynamoDB, no database server, no VPC.

Two tables:
  DATA_TABLE (keys pk + sk): the catalog and the customers' state
      product   pk = "PRODUCT"        sk = 9-digit product id   id, name, description, priceCents, currency,
                                                                 imageKey, fileKey, active
      profile   pk = "USER#<sub>"     sk = "PROFILE"            email, marketingOptIn, createdAt
      cart      pk = "USER#<sub>"     sk = "CART"               productIds (a number set), expiresAt (TTL)
  ORDERS_TABLE (key id): orders, in-progress checkouts and signup events. This function only writes CHECKOUT and USER_EVENT
      records and reads a user's orders through the userId-createdAt-index. It never sees the Stripe key and sends
      no email; the checkout, webhook and notify functions do those jobs.

Routes (API Gateway HTTP API, payload format 2.0):
  GET    /products                public
  GET    /products/{id}           public
  POST   /users/me                signed in; saves the profile on first sign-in, queues the welcome email
  PUT    /users/me/marketing      signed in; body {"optIn": true|false}
  GET    /cart                    signed in
  PUT    /cart/items/{productId}  signed in; add a product
  DELETE /cart/items/{productId}  signed in; remove a product
  DELETE /cart                    signed in; empty the cart (the site calls this after a purchase)
  POST   /cart/checkout           signed in; prices the cart on the server, returns {"checkoutId": ...}
  GET    /orders                  signed in; the user's paid orders, newest first, with download links
"""
import base64
import json
import os
import re
import secrets
import time
import traceback

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

REGION = os.environ["AWS_REGION"]
DATA_TABLE = os.environ["DATA_TABLE"]
ORDERS_TABLE = os.environ.get("ORDERS_TABLE") or os.environ["HANDOFF_TABLE"]  # HANDOFF_TABLE: the older name
IMAGES_PATH_PREFIX = os.environ.get("IMAGES_PATH_PREFIX", "/images/")
ORDERS_INDEX = os.environ.get("ORDERS_INDEX", "userId-createdAt-index")  # index on the orders table
# Optional override. When empty, the links use the domain this request arrived on (the API Gateway URL), which
# avoids a circular reference in CloudFormation (the function cannot know the API's URL while it is being built).
DOWNLOAD_BASE_URL = os.environ.get("DOWNLOAD_BASE_URL", "").rstrip("/")

MAX_ORDERS = 100
MAX_CART_ITEMS = 25
CART_TTL_SECONDS = 30 * 86400  # an untouched cart disappears after 30 days (DynamoDB TTL)
CHECKOUT_TTL_SECONDS = 15 * 60
USER_EVENT_TTL_SECONDS = 7 * 86400

_dynamodb = boto3.resource("dynamodb", region_name=REGION)
_data = _dynamodb.Table(DATA_TABLE)
_table = _dynamodb.Table(ORDERS_TABLE)  # the orders table


def respond(status, body=None):
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
        "body": json.dumps(body if body is not None else {}),
    }


def read_json(event):
    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode()
    try:
        return json.loads(raw) if raw else {}
    except ValueError:
        return None


def error_code(err):
    return err.response.get("Error", {}).get("Code", "")


# ---------------------------------------------------------------- products
def product_key(product_id):
    return {"pk": "PRODUCT", "sk": f"{int(product_id):09d}"}


def is_active(item):
    return item.get("active", True) is not False  # a product is for sale unless active is explicitly false


def public_product(item):
    image_key = item.get("imageKey")
    return {
        "id": int(item["id"]),
        "name": item["name"],
        "description": item.get("description"),
        "priceCents": int(item["priceCents"]),
        "currency": item["currency"],
        "image": IMAGES_PATH_PREFIX + image_key if image_key else None,
    }


def fetch_product(product_id):
    item = _data.get_item(Key=product_key(product_id)).get("Item")
    return item if item and is_active(item) else None


def list_products():
    items = []
    query = {"KeyConditionExpression": Key("pk").eq("PRODUCT")}
    while True:
        page = _data.query(**query)
        items.extend(i for i in page["Items"] if is_active(i))
        if "LastEvaluatedKey" not in page:
            break
        query["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    items.sort(key=lambda i: int(i["id"]))
    return respond(200, {"products": [public_product(i) for i in items]})


def get_product(raw_id):
    if not re.fullmatch(r"\d{1,9}", raw_id):
        return respond(404, {"error": "not found"})
    item = fetch_product(int(raw_id))
    if not item:
        return respond(404, {"error": "not found"})
    return respond(200, public_product(item))


# ---------------------------------------------------------------- profile
def user_key(sub, kind):
    return {"pk": f"USER#{sub}", "sk": kind}


def upsert_profile(sub, email):
    if not email:
        return respond(400, {"error": "no email on the token; request the email scope when signing in"})
    now = int(time.time())
    try:
        _data.put_item(
            Item={**user_key(sub, "PROFILE"), "email": email, "marketingOptIn": False, "createdAt": now},
            ConditionExpression="attribute_not_exists(pk)",
        )
        created, opt_in = True, False
    except ClientError as err:
        if error_code(err) != "ConditionalCheckFailedException":
            raise
        row = _data.update_item(  # already known: keep the stored email in step with the token
            Key=user_key(sub, "PROFILE"),
            UpdateExpression="SET email = :e",
            ExpressionAttributeValues={":e": email},
            ReturnValues="ALL_NEW",
        )["Attributes"]
        created, opt_in = False, bool(row.get("marketingOptIn", False))
    if created:
        # NotifyFunction sends the email; it cannot read the data table, so the address rides in the record
        _table.put_item(
            Item={
                "id": secrets.token_urlsafe(16),
                "type": "USER_EVENT",
                "event": "SIGNUP",
                "userId": sub,
                "email": email,
                "createdAt": now,
                "expiresAt": now + USER_EVENT_TTL_SECONDS,
            }
        )
    return respond(200, {"sub": sub, "email": email, "marketingOptIn": opt_in})


def set_marketing(sub, body):
    if not isinstance(body, dict) or not isinstance(body.get("optIn"), bool):
        return respond(400, {"error": 'send {"optIn": true} or {"optIn": false}'})
    try:
        _data.update_item(
            Key=user_key(sub, "PROFILE"),
            UpdateExpression="SET marketingOptIn = :v",
            ConditionExpression="attribute_exists(pk)",
            ExpressionAttributeValues={":v": body["optIn"]},
        )
    except ClientError as err:
        if error_code(err) == "ConditionalCheckFailedException":
            return respond(404, {"error": "call POST /users/me first"})
        raise
    return respond(200, {"marketingOptIn": body["optIn"]})


# ---------------------------------------------------------------- cart
def cart_product_ids(sub):
    item = _data.get_item(Key=user_key(sub, "CART"), ConsistentRead=True).get("Item") or {}
    return sorted(int(x) for x in item.get("productIds", ()))


def products_by_ids(ids):
    """The cart's products, priced from the table. Products that were removed or switched off drop out."""
    items = [fetch_product(i) for i in ids]
    return [i for i in items if i]


def show_cart(sub):
    items = products_by_ids(cart_product_ids(sub))
    return respond(
        200,
        {"items": [public_product(i) for i in items], "totalCents": sum(int(i["priceCents"]) for i in items)},
    )


def change_cart(sub, method, raw_id):
    if not re.fullmatch(r"\d{1,9}", raw_id):
        return respond(404, {"error": "not found"})
    product_id = int(raw_id)
    expires = int(time.time()) + CART_TTL_SECONDS
    if method == "PUT":
        if not fetch_product(product_id):
            return respond(404, {"error": "no such product"})
        current = cart_product_ids(sub)
        if product_id not in current and len(current) >= MAX_CART_ITEMS:
            return respond(400, {"error": f"a cart holds at most {MAX_CART_ITEMS} items"})
        _data.update_item(  # ADD to a set is idempotent: adding the same product twice changes nothing
            Key=user_key(sub, "CART"),
            UpdateExpression="ADD productIds :p SET expiresAt = :e",
            ExpressionAttributeValues={":p": {product_id}, ":e": expires},
        )
    else:
        try:
            _data.update_item(
                Key=user_key(sub, "CART"),
                UpdateExpression="DELETE productIds :p SET expiresAt = :e",
                ConditionExpression="attribute_exists(pk)",
                ExpressionAttributeValues={":p": {product_id}, ":e": expires},
            )
        except ClientError as err:
            if error_code(err) != "ConditionalCheckFailedException":  # no cart yet means nothing to remove
                raise
    return show_cart(sub)


def clear_cart(sub):
    _data.delete_item(Key=user_key(sub, "CART"))
    return respond(200, {"items": [], "totalCents": 0})


# ---------------------------------------------------------------- orders
def list_orders(sub, request_base_url=""):
    """The signed-in user's paid orders. The ORDER records are written by the webhook, which stores the user's id
    on them; the download links are the same secret links that were emailed (the token is the record's id)."""
    base_url = DOWNLOAD_BASE_URL or request_base_url
    if not base_url:
        print("no base URL for download links")
        return respond(500, {"error": "server error"})

    orders = []
    query = {
        "IndexName": ORDERS_INDEX,
        "KeyConditionExpression": Key("userId").eq(sub),
        "FilterExpression": Attr("type").eq("ORDER") & Attr("status").eq("PAID"),
        "ScanIndexForward": False,  # newest first
    }
    while len(orders) < MAX_ORDERS:
        page = _table.query(**query)
        for row in page["Items"]:
            token = row["id"]
            file_keys = row.get("fileKeys") or []
            # Items with an empty file key (a donation) have nothing to download, so they are not listed.
            items = [
                {
                    "name": item["name"],
                    "priceCents": int(item["priceCents"]),
                    "downloadUrl": f"{base_url}/download/{token}?i={position}",
                }
                for position, item in enumerate(row.get("items") or [])  # same order as the record's fileKeys
                if position < len(file_keys) and file_keys[position]
            ]
            if not items:
                continue  # an order with only donations does not appear on the page
            orders.append(
                {
                    "createdAt": int(row.get("createdAt", 0)),
                    "amountCents": int(row["amountCents"]),
                    "currency": row["currency"],
                    "items": items,
                }
            )
        if "LastEvaluatedKey" not in page:
            break
        query["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    return respond(200, {"orders": orders[:MAX_ORDERS]})


# ---------------------------------------------------------------- checkout
def start_checkout(sub, email):
    """Prices the cart from the data table (never from the browser) and hands the result to CheckoutFunction
    through the orders table."""
    if not email:
        return respond(400, {"error": "no email on the token"})
    items = products_by_ids(cart_product_ids(sub))
    if not items:
        return respond(400, {"error": "cart is empty"})
    currencies = {i["currency"].lower() for i in items}
    if len(currencies) != 1:
        return respond(400, {"error": "all items in one order must use the same currency"})
    checkout_id = secrets.token_urlsafe(16)  # 128 random bits; the browser only ever holds this
    now = int(time.time())
    _table.put_item(
        Item={
            "id": checkout_id,
            "type": "CHECKOUT",
            "status": "PENDING",
            "userId": sub,
            "email": email,
            "currency": currencies.pop(),
            "amountCents": sum(int(i["priceCents"]) for i in items),
            "items": [
                {
                    "productId": int(i["id"]),
                    "name": i["name"],
                    "priceCents": int(i["priceCents"]),
                    "fileKey": i.get("fileKey", ""),
                }
                for i in items
            ],
            "createdAt": now,
            "expiresAt": now + CHECKOUT_TTL_SECONDS,
        },
        ConditionExpression="attribute_not_exists(id)",
    )
    return respond(200, {"checkoutId": checkout_id})


# ---------------------------------------------------------------- entry point
def handler(event, context):
    try:
        method = event["requestContext"]["http"]["method"]
        parts = [p for p in event["rawPath"].split("/") if p]
        claims = ((event["requestContext"].get("authorizer") or {}).get("jwt") or {}).get("claims") or {}
        sub = claims.get("sub")
        email = claims.get("email")

        if method == "OPTIONS":  # the browser's automatic pre-check; API Gateway adds the CORS headers itself
            return {"statusCode": 204, "headers": {"Cache-Control": "no-store"}, "body": ""}

        if method == "GET" and parts == ["products"]:
            return list_products()
        if method == "GET" and len(parts) == 2 and parts[0] == "products":
            return get_product(parts[1])

        if not sub:  # API Gateway already rejects missing tokens; this is a second lock
            return respond(401, {"error": "sign in required"})

        if method == "GET" and parts == ["orders"]:
            return list_orders(sub, "https://" + event["requestContext"].get("domainName", ""))
        if method == "POST" and parts == ["users", "me"]:
            return upsert_profile(sub, email)
        if method == "PUT" and parts == ["users", "me", "marketing"]:
            return set_marketing(sub, read_json(event))
        if parts[:1] == ["cart"]:
            if method == "GET" and len(parts) == 1:
                return show_cart(sub)
            if method == "DELETE" and len(parts) == 1:
                return clear_cart(sub)
            if method in ("PUT", "DELETE") and len(parts) == 3 and parts[1] == "items":
                return change_cart(sub, method, parts[2])
            if method == "POST" and parts == ["cart", "checkout"]:
                return start_checkout(sub, email)
        return respond(404, {"error": "not found"})
    except Exception:
        traceback.print_exc()  # goes to CloudWatch Logs
        return respond(500, {"error": "server error"})
