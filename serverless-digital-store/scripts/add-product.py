#!/usr/bin/env python3
"""Adds (or replaces) one product in the store's data table. Uses only Python's standard library and the AWS CLI.

Example:
  python3 scripts/add-product.py --stack store-prod --region us-west-1 \
      --id 2 --name "Album" --description "Ten tracks" --price 500 --image cover.png --file album.zip

Upload the files first:
  aws s3 cp cover.png s3://<ProductsBucketName>/images/cover.png
  aws s3 cp album.zip s3://<DownloadsBucketName>/album.zip
Use --table instead of --stack/--region if you are working on a hand-built table.
Use --inactive to take a product off sale (the same id replaces the old row). --dry-run only prints the item.
"""
import argparse
import json
import subprocess
import sys
import tempfile


def aws(*args):
    result = subprocess.run(["aws", *args], capture_output=True, text=True)
    if result.returncode != 0:
        sys.exit(result.stderr.strip() or "aws command failed")
    return result.stdout.strip()


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--stack", help="CloudFormation stack name (the table name is read from its outputs)")
    p.add_argument("--region")
    p.add_argument("--table", help="data table name, instead of --stack")
    p.add_argument("--id", type=int, required=True, help="whole number 1 to 999999999; reusing an id replaces that product")
    p.add_argument("--name", required=True)
    p.add_argument("--description", default="")
    p.add_argument("--price", type=int, required=True, help="price in cents, e.g. 500 = $5.00")
    p.add_argument("--currency", default="usd")
    p.add_argument("--image", default="", help="file name under images/ in the products bucket")
    p.add_argument("--file", default="", help="object key in the downloads bucket")
    p.add_argument("--no-file", action="store_true", help="no download file (for example a donation)")
    p.add_argument("--inactive", action="store_true")
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args()

    if not 1 <= a.id <= 999_999_999:
        sys.exit("--id must be between 1 and 999999999")
    if a.price < 50:
        sys.exit("--price is in cents and Stripe's minimum charge is 50 cents (50)")
    if len(a.currency) != 3 or not a.currency.isalpha():
        sys.exit("--currency must be a 3-letter code such as usd")
    if not a.file and not a.no_file:
        sys.exit("give --file (the download's object key) or --no-file")

    item = {
        "pk": {"S": "PRODUCT"},
        "sk": {"S": f"{a.id:09d}"},
        "id": {"N": str(a.id)},
        "name": {"S": a.name},
        "priceCents": {"N": str(a.price)},
        "currency": {"S": a.currency.lower()},
        "fileKey": {"S": "" if a.no_file else a.file},
        "active": {"BOOL": not a.inactive},
    }
    if a.description:
        item["description"] = {"S": a.description}
    if a.image:
        item["imageKey"] = {"S": a.image}

    if a.dry_run:
        print(json.dumps(item, indent=2))
        return

    table = a.table
    if not table:
        if not (a.stack and a.region):
            sys.exit("give --table, or both --stack and --region")
        table = aws("cloudformation", "describe-stacks", "--stack-name", a.stack, "--region", a.region,
                    "--query", "Stacks[0].Outputs[?OutputKey=='DataTableName'].OutputValue | [0]", "--output", "text")
    region_args = ["--region", a.region] if a.region else []
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(item, f)
    aws("dynamodb", "put-item", "--table-name", table, "--item", f"file://{f.name}", *region_args)
    print(f"Saved product {a.id} ({a.name}) in table {table}")


if __name__ == "__main__":
    main()
