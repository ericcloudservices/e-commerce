"""NotifyFunction: sends the welcome email for new USER_EVENT records.

Triggered by the orders table's DynamoDB stream (new image). ApiFunction writes a USER_EVENT record when a new
customer signs in, and this function sends the welcome email, so the API function never needs email permissions.
Everything this function needs is already in the record.

In the trigger settings, turn on "Report batch item failures" so one bad record is retried alone.
"""
import os

import boto3
from boto3.dynamodb.types import TypeDeserializer

SES = boto3.client("ses")
SENDER_EMAIL = os.environ["SENDER_EMAIL"]
_deserialize = TypeDeserializer().deserialize


def handler(event, context):
    failures = []
    for record in event.get("Records", []):
        try:
            if record.get("eventName") != "INSERT":
                continue
            item = {k: _deserialize(v) for k, v in record["dynamodb"]["NewImage"].items()}
            if item.get("type") != "USER_EVENT":
                continue
            if item.get("event") == "SIGNUP" and item.get("email"):
                SES.send_email(
                    Source=SENDER_EMAIL,
                    Destination={"ToAddresses": [item["email"]]},
                    Message={
                        "Subject": {"Data": "Welcome!"},
                        "Body": {"Text": {"Data": "Thanks for creating an account. Happy shopping!"}},
                    },
                )
        except Exception as err:
            print("failed record", record.get("dynamodb", {}).get("SequenceNumber"), repr(err))
            failures.append({"itemIdentifier": record["dynamodb"]["SequenceNumber"]})
    return {"batchItemFailures": failures}
