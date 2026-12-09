# Deploying the store

A serverless store for digital downloads. The shop is a static website; payments go through Stripe Checkout;
customers get an emailed download link and can re-download from a "My orders" page. There are no servers, no
network to manage and no database engine: idle cost is a few dollars a month.

**Read this first.** This template was deployed and tested end to end (sign-up, cart, Stripe test payment,
emailed download link, Orders page) in one AWS account. Treat the first deploy as a rehearsal in a throwaway stack;
the places most likely to need attention are listed under *If the deploy fails*. Lambdas run **Python 3.14** on arm64.

**You need your own Stripe account.** Each store owner creates their own Stripe account and uses their own keys
(step 7). Never reuse someone else's keys, and never commit keys to git: they belong in SSM Parameter Store only.

---

## 1. What gets built

```
Browser ── CloudFront ──┬── S3 static site (Next.js export)
                        └── S3 product images (/images/*)
Browser ── API Gateway (HTTP API, Cognito JWT) ──┬── ApiFunction ── DataTable (products, profiles, carts)
                                                 │               └── OrdersTable (orders, in-progress checkouts, signup events)
                                                 ├── CheckoutFunction ── Stripe
                                                 ├── StripeWebhookFunction ── OrdersTable, SES
                                                 ├── DownloadFunction ── OrdersTable, S3 presigned link
                                                 └── NotifyFunction (OrdersTable stream) ── SES welcome email
Cognito (hosted sign-in) · SES · SNS + CloudWatch alarms
```

Design rules that explain the shape:

- **Checkout never trusts the browser.** `ApiFunction` prices the cart from the data table and writes a `CHECKOUT`
  record to the orders table. The browser only holds a random ID. `CheckoutFunction` reads that record and asks
  Stripe for a payment page. There is no signed cart, and only `CheckoutFunction` may read the Stripe key.
- **Webhook creates the order.** Stripe calls `/stripe/webhook`; the function checks the signature and that the
  charged amount equals the stored price, then writes the `ORDER` record and sends the email.
- **Download links are secrets.** The order's token is an HMAC of the checkout ID; each click redirects to a
  5-minute presigned S3 URL.
- **Carts need no cache.** A cart is one DynamoDB item holding a set of product ids, so adding the same product
  twice is harmless and there is nothing to keep in sync. Untouched carts expire after 30 days.

## 2. What you need

| | |
|---|---|
| AWS account | and an IAM user/role with admin rights for the first deploy |
| AWS CLI v2 | `aws configure` done; choose one region (this guide's examples use `us-west-1`) |
| AWS SAM CLI | `sam --version` (install: `brew install aws-sam-cli`) |
| Python 3 | runs `scripts/add-product.py` (standard library only) |
| Node.js 20+ and npm | for the website |
| Stripe account | start in test mode |
| A domain (optional) | any DNS host. Route 53 is optional |

## 3. Prepare the website

The template deploys the backend and hosting; the website is the Next.js project in `frontend/` (a light-theme
static export styled with Tailwind). Nothing else to assemble:

```
cd frontend
npm install
cd ..
```

Rebrand before building. Search for "My Store": it appears in `app/components/SiteHeader.tsx`,
`app/components/ProductDetails.tsx`, `app/page.tsx` and `app/layout.tsx` (page title). To set the tab icon, put a
square `icon.png` (512×512) in `frontend/app/`.

The site reads its settings (API URL, Cognito IDs) from `frontend/.env.production`, which step 9 writes from your
stack's outputs. `frontend/.env.example` shows the shape.

## 4. Custom domain certificate (skip if you will use the CloudFront URL)

CloudFront only accepts certificates from **us-east-1**, whatever region the store is in.

1. ACM (switch the console to N. Virginia) → Request a public certificate → the bare domain and, if you want it,
   `www.<domain>`. DNS validation.
2. ACM shows one CNAME per name. Add them at the DNS host. Mind the host field: most registrars add the domain
   for you, so enter only the part before the domain (for `www`, the host is `_hash.www`).
3. Wait until the status is **Issued**, then copy the certificate ARN.

## 5. Deploy the stack

From the repository root (the folder that holds `template.yaml`):

```
sam build
sam deploy --guided
```

`sam build` may insist on a local Python 3.14. If it complains: install it (`brew install python@3.14`), or run
`sam build --use-container`, or skip `sam build` entirely and run `sam deploy --guided` (the functions have no
extra dependencies, so nothing needs building).

Answer the questions: stack name (for example `store-prod`), your region, and the parameters below. Accept the
IAM-capabilities prompt. Say yes to saving the settings in `samconfig.toml`. The first deploy takes a few minutes
(CloudFront is the slow part).

| Parameter | Example | Notes |
|---|---|---|
| `NotificationEmail` | `owner@example.com` | gets alarm emails; click the confirmation link AWS sends |
| `SesDomain` | `example.store` | the domain emails are sent from |
| `SenderEmail` | `orders@example.store` | the From address; must be on `SesDomain` |
| `AuthDomainPrefix` | `examplestore-auth` | globally unique; no "aws", "amazon" or "cognito" in it |
| `ManagedLogin` | `true` | set `false` for the classic hosted sign-in page |
| `DomainName` | `example.store` | empty to use the CloudFront URL |
| `CertificateArn` | `arn:aws:acm:us-east-1:…` | from step 4; empty without a domain |
| `IncludeWww` | `true` | serve `www` and redirect it to the bare domain |
| `HostedZoneId` | empty | fill in only if the domain's DNS is in Route 53 |
| `CognitoUseSes` | `false` | leave `false` on the first deploy; set `true` after SES shows the domain **Verified** (step 6) so sign-up and password emails go through SES |
| `CustomMailFrom` | `false` | `true` adds an SES custom MAIL FROM domain (needs the optional MX and TXT records in step 6) |
| `ReservedConcurrency` | `0` | `0` = off. Optionally reserve this many Lambda executions for each of the four public functions. Check `aws lambda get-account-settings` first: a new account may have a limit of 10, and AWS keeps 100 unreserved, so reservations then fail |

When it finishes, `aws cloudformation describe-stacks --stack-name STACK --region REGION --query "Stacks[0].Outputs"`
lists everything used in the next steps. `samconfig.toml.example` shows what `sam deploy --guided` saves.

## 6. DNS records at your DNS host

| Record | Where it comes from |
|---|---|
| 3 × CNAME for SES (DKIM) | stack outputs `SesDkimRecord1/2/3` |
| Site: bare domain → CloudFront | output `CloudFrontDomain`. Use an ALIAS/ANAME record (Namecheap: type ALIAS) because a bare domain cannot be a CNAME |
| Site: `www` → CloudFront | CNAME to the same `CloudFrontDomain` (only with `IncludeWww`) |

Email hardening records (free; the store works without them):

| Record | Where it comes from |
|---|---|
| TXT for `_dmarc.<your domain>` | stack output `DmarcRecord`. Start with `p=none`; after a few weeks of reports, change it to `p=quarantine`. The report address should be a mailbox on your own domain. DMARC passes with the DKIM records above |
| Optional: MX + TXT for `mail.<your domain>` | only with `CustomMailFrom=true`; stack outputs `SesMailFromMx` and `SesMailFromSpf` (host field `mail`). Skip it if your DNS host would make you replace the main domain's mail records to add a subdomain MX (Namecheap does this when Email Forwarding is on) |

SES is in **sandbox mode** on a new account: it only sends to addresses you have verified. Before real customers,
open SES → *Account dashboard* → **Request production access**. Approval can take a day.

**Cognito email.** Cognito's built-in sign-up emails are limited to about 50 a day, which fake sign-ups can use up.
Once SES shows your domain as **Verified** (DKIM records found), redeploy with `CognitoUseSes=true`
(`sam deploy` and answer `true` at that prompt, or edit `samconfig.toml`). Sign-up and password-reset emails are then
sent from `SenderEmail` through SES.

## 7. Stripe

1. Dashboard (test mode) → Developers → API keys → copy the **secret key** (`sk_test_…`).
2. Store it. The parameter name always starts with your **stack name** (`STACK` below), so two stores in one
   AWS account never collide:

   ```
   aws ssm put-parameter --region REGION --name /STACK/stripe/secret-key --type SecureString --value "sk_test_..."
   ```
3. Dashboard → Developers → Webhooks → **Add endpoint**. URL = stack output `StripeWebhookUrl`. Event:
   `checkout.session.completed`. Copy the **signing secret** (`whsec_…`).
4. ```
   aws ssm put-parameter --region REGION --name /STACK/stripe/webhook-secret --type SecureString --value "whsec_..."
   ```

**Two stores, one Stripe account (the owner's own case):** it works. Each stack still gets its own webhook endpoint
and its own `whsec_…`. Stripe sends every payment to every endpoint, so checkout sessions are tagged with the stack
name (`metadata[store]`) and each webhook ignores the other stores' payments. The alternative is Stripe
Organizations: separate Stripe accounts under one login and dashboard.

The functions cache these values while warm. After changing a parameter later, force fresh copies:
`aws lambda update-function-configuration --function-name <function> --description "refresh"` for the checkout and
webhook functions (find their names with `aws lambda list-functions`; they start with the stack name).

## 8. Products

There are two ways to manage the catalog. The `products/` folder with its GitHub Actions workflow (see `docs/CICD.md`) is the day-to-day way. For a first product, or without GitHub, use the helper script. A product is one item in the data table plus two files. Upload the files, then add the item with the helper
script (Python standard library and the AWS CLI only; nothing to install):

```
aws s3 cp cover.png s3://<ProductsBucketName>/images/cover.png
aws s3 cp album.zip s3://<DownloadsBucketName>/album.zip

python3 scripts/add-product.py --stack STACK --region REGION \
    --id 1 --name "Album" --description "Ten tracks" --price 500 --image cover.png --file album.zip
```

- `--price` is in cents (500 = $5.00; Stripe's minimum charge is 50 cents).
- `--image` is the file name under `images/`; `--file` is the object key in the downloads bucket.
- Ids are whole numbers you choose. Running the script again with the same `--id` **replaces** that product
  (this is how you change a price or name). Add `--inactive` to take a product off sale.
- Do not change a product's `--file` after sales: past orders keep the file they were bought with.
- Product images are cached by CloudFront, so use a new file name when you replace an image.
- You can also add or edit items in the DynamoDB console (table = output `DataTableName`): the attributes are
  `pk` = `PRODUCT`, `sk` = the id padded to 9 digits (`000000001`), `id`, `name`, `description`, `priceCents`,
  `currency`, `imageKey`, `fileKey`, `active` (true/false).

List what is for sale: `aws dynamodb query --table-name <DataTableName> --region REGION --key-condition-expression "pk = :p" --expression-attribute-values '{":p":{"S":"PRODUCT"}}'`

## 9. Publish the website

```
sh scripts/write-frontend-env.sh STACK REGION     # writes frontend/.env.production from the stack outputs
rm -f frontend/.env.local                          # it would override .env.production
cd frontend && npm install && cd ..
sh scripts/publish-site.sh STACK REGION            # build, upload, clear the CloudFront cache
```

Repeat only the last command after any later website change.

## 10. Test in Stripe test mode

1. Open the site, **Sign in** → create an account (a code is emailed). The welcome email should arrive.
2. Add a product to the cart, pay with card `4242 4242 4242 4242`, any future date, any CVC.
3. You land on the thank-you page and the site empties the cart (it calls `DELETE /cart`). The email with the download link arrives.
4. **Orders** in the header lists the purchase and the Download button works.
5. In CloudWatch → Alarms, all four should be OK. Webhook trouble shows in Stripe → Developers → Webhooks → the
   endpoint → recent deliveries.

## 11. Going live

1. Activate the Stripe account (business details and bank account).
2. Live mode → API keys → copy `sk_live_…`. Add a **live** webhook endpoint (same URL, same event) and copy its
   `whsec_…`.
3. Overwrite both parameters (`--overwrite`), then refresh the two functions as described in step 7.
4. Delete the test records from the orders table (output `OrdersTableName`; scan for items of type `ORDER`
   and `CHECKOUT`) so test purchases do not appear on real customers' Orders pages.
5. Buy something small with a real card, check the email and download, then refund it in Stripe.

Stripe's standard US price is 2.9% + 30¢ per successful card payment, so a $5 order costs about 45¢ in fees.

## 12. Day-to-day operations

- **A customer lost their email:** they can sign in and use **Orders**, or you can resend the link from the
  `ORDER` record (its `id` is the token): `<ApiUrl>/download/<id>?i=0`.
- **Refunds:** done in the Stripe dashboard. Access is not revoked automatically.
- **Updating code:** edit, then `sam build && sam deploy`. Website: `scripts/publish-site.sh`.
- **Alarms** go to `NotificationEmail`: any server error (5xx) from the API on any route, webhook errors, a payment whose amount did not match the price
  (the order is *not* fulfilled; check it in Stripe), and the welcome-email function stuck.

## 13. If the deploy fails

- **Managed login resources:** redeploy with `ManagedLogin=false`.
- **Certificate errors:** the certificate must be in us-east-1, issued, and cover every name in `DomainName` and
  `www.<DomainName>` if `IncludeWww` is true.
- **Rollback loops:** `aws cloudformation describe-stack-events --stack-name STACK --query "StackEvents[?ResourceStatus=='CREATE_FAILED']"`
  names the failing resource and the reason. After a failed first deploy, delete the stack before retrying.
- **Sign-in redirect errors** after the site is live: the callback URL is `https://<domain>/callback` and the
  sign-out URL is `https://<domain>/` (with the trailing slash). The template sets both.

## 14. Tearing down

Empty the three buckets first (the downloads bucket keeps old versions, so use the console's **Empty** button, which
removes every version), then delete the stack. Three things are deliberately kept: the Cognito user pool and the two
DynamoDB tables (customers, products, orders). The tables also have deletion protection on, so to remove one you must
first run `aws dynamodb update-table --table-name <table> --no-deletion-protection-enabled`. The Stripe parameters were
created by hand, so they stay too. Remove them yourself when you are sure.

## 15. Cost and limits

- Nothing is billed by the hour. DynamoDB, Lambda, API Gateway, CloudFront, S3, Cognito and SES are all pay per use,
  so an idle store costs a few dollars a month at most (alarms, logs and storage). A busy small store is still
  typically a few dollars. Check the AWS pricing calculator for your region.
- Rough ceilings: API throttled at 50 requests/second (set on the stage; edit `DefaultRouteSettings`), and 10/second on
  `/download` and the Stripe webhook (`RouteSettings`; these limits are shared by all callers, so do not set them very low); a cart holds at
  most 25 products; the Orders page shows the newest 100 orders per user.
- Trade-offs of a key-value database: there is no ad hoc SQL. For reports, export a table to S3 from the DynamoDB
  console and query it with Athena, or scan it with a short script.
- No refunds workflow, no discount codes, no quantities (downloads are bought once), one currency per order.

## 16. Security notes

What the template already does, and the few things it leaves to you:

- Prices are calculated on the server, and the webhook refuses to fulfil an order whose paid amount differs.
- Each function has only the permissions it needs. The API function can write only customer (`USER#`) items in the data
  table, never products. Email can be sent only from `SenderEmail`.
- Responses carry HSTS, a Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff` and a referrer policy. If you
  add a third-party script, image host, font or embed, extend the policy in `SecurityHeadersPolicy` (for example,
  `frame-src` for an embedded video player), or the browser will block it.
- S3 buckets are private and reject plain HTTP; the downloads bucket is versioned, so an overwrite can be undone.
  Both tables have deletion protection and point-in-time recovery.
- API Gateway access logs record the route name, not the URL, so download tokens never reach the logs.
- Cognito: email changes need verification first, the refresh token lasts 7 days, and (with `CognitoUseSes=true`)
  emails go through SES.
- Left to you: multi-factor authentication is not enabled (Cognito's optional MFA is not offered by the hosted
  sign-in page, so it would do nothing without custom screens), download links do not expire, and there is no web
  application firewall (a WAF would add roughly $5 a month and more per rule).
