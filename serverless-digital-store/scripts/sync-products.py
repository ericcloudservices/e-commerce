#!/usr/bin/env python3
"""Keeps the store's product table in step with products/products.json. Standard library + the AWS CLI only.

  python3 scripts/sync-products.py --table TABLE --downloads-bucket BUCKET --region us-west-1          # save products
  python3 scripts/sync-products.py --table TABLE --region us-west-1 --export                           # write products.json from the table
  add --dry-run to print what would be saved without changing anything.

Products in the table that are NOT in products.json are left alone. To take a product off sale, set "active": false.
Download files are never uploaded from here: upload them yourself (aws s3 cp file s3://DOWNLOADS_BUCKET/key).
"""
import argparse, json, os, subprocess, sys, tempfile


def aws(*args):
    r = subprocess.run(["aws", *args], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(r.stderr.strip() or "aws command failed")
    return r.stdout


def export(a):
    out = aws("dynamodb", "query", "--table-name", a.table, "--region", a.region,
              "--key-condition-expression", "pk = :p",
              "--expression-attribute-values", '{":p":{"S":"PRODUCT"}}', "--output", "json")
    products = []
    for it in json.loads(out)["Items"]:
        price = int(it["priceCents"]["N"]) / 100
        products.append({
            "id": int(it["id"]["N"]),
            "name": it["name"]["S"],
            "description": it.get("description", {}).get("S", ""),
            "price": int(price) if price == int(price) else price,
            "image": it.get("imageKey", {}).get("S", ""),
            "file": it["fileKey"]["S"] or None,
            "active": it.get("active", {}).get("BOOL", True),
        })
    products.sort(key=lambda p: p["id"])
    with open(a.catalog, "w") as f:
        json.dump({"products": products}, f, indent=2)
        f.write("\n")
    print(f"Wrote {len(products)} product(s) to {a.catalog}")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--table", required=True)
    p.add_argument("--region", required=True)
    p.add_argument("--downloads-bucket", help="checked so you cannot sell a product whose file is missing")
    p.add_argument("--catalog", default="products/products.json")
    p.add_argument("--images", default="products/images")
    p.add_argument("--export", action="store_true")
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args()

    if a.export:
        return export(a)

    data = json.load(open(a.catalog))
    items, seen, errors = [], set(), []
    for n, pr in enumerate(data["products"], 1):
        label = f"product #{n} ({pr.get('name', '?')})"
        pid = pr.get("id")
        if not isinstance(pid, int) or isinstance(pid, bool) or not 1 <= pid <= 999_999_999:
            errors.append(f"{label}: id must be a whole number from 1 to 999999999"); continue
        if pid in seen:
            errors.append(f"{label}: id {pid} is used twice"); continue
        seen.add(pid)
        if not str(pr.get("name", "")).strip():
            errors.append(f"{label}: name is missing")
        price = pr.get("price")
        if (not isinstance(price, (int, float)) or isinstance(price, bool) or price < 0.5
                or abs(price * 100 - round(price * 100)) > 1e-6):
            errors.append(f"{label}: price is in dollars (for example 5 or 4.99) and must be at least 0.50")
            continue
        image, file = pr.get("image") or "", pr.get("file")
        if image and not os.path.isfile(os.path.join(a.images, image)):
            errors.append(f"{label}: image '{image}' is not in {a.images}/")
        if file and a.downloads_bucket:
            listing = json.loads(aws("s3api", "list-objects-v2", "--bucket", a.downloads_bucket, "--prefix", file,
                                     "--region", a.region, "--output", "json") or "{}")
            if file not in [o["Key"] for o in listing.get("Contents", [])]:
                errors.append(f"{label}: download file '{file}' is not in the downloads bucket yet (upload it first)")
        item = {
            "pk": {"S": "PRODUCT"}, "sk": {"S": f"{pid:09d}"}, "id": {"N": str(pid)},
            "name": {"S": pr["name"].strip()}, "priceCents": {"N": str(round(price * 100))},
            "currency": {"S": str(pr.get("currency", "usd")).lower()},
            "fileKey": {"S": file or ""}, "active": {"BOOL": bool(pr.get("active", True))},
        }
        if pr.get("description"):
            item["description"] = {"S": pr["description"]}
        if image:
            item["imageKey"] = {"S": image}
        items.append(item)

    if errors:
        print("Nothing was saved. Fix these first:")
        for e in errors:
            print("  -", e)
        sys.exit(1)
    for it in items:
        label = f'{it["id"]["N"]} {it["name"]["S"]} (${int(it["priceCents"]["N"]) / 100:.2f}, {"on sale" if it["active"]["BOOL"] else "off sale"}, {"download" if it["fileKey"]["S"] else "no file"})'
        if a.dry_run:
            print("would save", label); continue
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump(it, f)
        aws("dynamodb", "put-item", "--table-name", a.table, "--item", f"file://{f.name}", "--region", a.region)
        os.unlink(f.name)
        print("saved", label)


if __name__ == "__main__":
    main()
