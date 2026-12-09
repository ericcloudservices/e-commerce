# Serverless Digital Downloads Store (AWS)

A complete, deployable store for selling digital downloads (music, sound packs, templates, ebooks). A visitor signs
up, buys with Stripe Checkout, gets an emailed download link and can re-download from an Orders page. There are no
servers, no VPC and no database engine to run, so an idle store costs a few dollars a month at most.

Everything is defined in one AWS SAM / CloudFormation template, and the website is a static Next.js frontend you can
reuse as a starting point for your own shop.

**Video overview:** [Watch a walkthrough of the project on Loom](https://www.loom.com/share/4afdb9f3ebe545fdb03a4ba2a9c2e25b)

## What is in the repo

| Path | What it is |
|---|---|
| `template.yaml` | The whole backend as infrastructure as code: CloudFront, S3, Cognito, API Gateway, five Lambdas, two DynamoDB tables, SES, SNS and CloudWatch alarms |
| `backend/` | The five Python Lambda functions (standard library plus boto3, no packages to install) |
| `frontend/` | Static Next.js 16 site (App Router, TypeScript, Tailwind CSS 4) that talks to the API: a light-theme starting template |
| `products/` | The product catalog (`products.json`) and images, published by GitHub Actions |
| `scripts/` | Helper scripts: add or sync products, write the site's settings from the stack outputs, publish the site |
| `.github/workflows/` | Deploys the site and the product catalog on push, signing in to AWS with OIDC (no stored keys) |
| `docs/DEPLOY.md` | Step-by-step deployment guide, including DNS, Stripe and going live |
| `docs/CICD.md` | Setting up the GitHub to AWS trust and the two workflows |

## Architecture

```mermaid
flowchart LR
    B[Browser] --> CF[CloudFront]
    CF --> S3S[(S3: static site)]
    CF --> S3I[(S3: product images)]
    B -- "Cognito token" --> APIGW[API Gateway HTTP API]
    B -. "sign in" .-> COG[Cognito]
    APIGW --> API[Lambda: Api]
    APIGW --> CHK[Lambda: Checkout]
    APIGW --> WH[Lambda: StripeWebhook]
    APIGW --> DL[Lambda: Download]
    API --> DATA[(DynamoDB: data table)]
    API --> ORD[(DynamoDB: orders table)]
    CHK --> ORD
    CHK --> STRIPE[Stripe]
    STRIPE -- webhook --> WH
    WH --> ORD
    WH --> SES[SES]
    DL --> ORD
    DL --> S3D[(S3: downloads)]
    ORD -- stream --> NOT[Lambda: Notify]
    NOT --> SES
    ALARM[CloudWatch alarms] --> SNS[SNS email]
```

| Service | Job |
|---|---|
| CloudFront + S3 | Serves the static site and product images over HTTPS (custom domain optional, with an ACM certificate and a small CloudFront Function that maps `/cart` to `cart.html`) |
| Cognito | Sign-up and sign-in on the hosted page, authorization code flow with PKCE |
| API Gateway (HTTP API) | JWT authorizer checks the Cognito token on every signed-in route |
| `ApiFunction` | Products, profile, cart, checkout start, orders list |
| `CheckoutFunction` | Creates the Stripe Checkout session; the only function allowed to read the Stripe key |
| `StripeWebhookFunction` | Verifies Stripe's signature and the paid amount, writes the order, sends the download email |
| `DownloadFunction` | The link in the email: redirects to a 5-minute presigned S3 URL |
| `NotifyFunction` | Sends the welcome email, triggered by the orders table's stream |
| DynamoDB (2 tables) | Data table: products, profiles, carts. Orders table: checkouts, orders, sign-up events |
| SSM Parameter Store | Stripe keys as SecureString parameters |
| SES, SNS, CloudWatch | Email, and alarms for API server errors (5xx, any route), webhook errors, a payment/price mismatch and a stuck email stream |

## Design decisions worth reading

- **The server prices the cart.** The browser never sends a price. `ApiFunction` calculates the total from the data
  table and writes a `CHECKOUT` record; the browser only holds a random id. `CheckoutFunction` builds the Stripe
  session from that record, and the webhook refuses to fulfil an order whose paid amount differs from it (and raises
  an alarm). No signed cart is needed.
- **Least privilege per function.** Only `CheckoutFunction` can read the Stripe secret key and only the webhook can read the webhook signing secret. The API
  function has no email or Stripe permissions; the welcome email goes through the orders table's stream to a separate
  function.
- **Download links are secrets.** Each order's token is an HMAC of the checkout id, keyed with the webhook secret, so it
  cannot be derived or guessed, and every click redirects to a 5-minute presigned URL. Download files are never in git.
- **No VPC, no NAT Gateway.** An earlier version used RDS and ElastiCache in a private subnet with a NAT-free
  design (a DynamoDB Gateway Endpoint plus a hand-off table, because a VPC Lambda could reach DynamoDB but not
  Stripe). Moving to DynamoDB removed the VPC and the fixed costs. The orders table is what is left of that
  hand-off table.
- **Two tables on purpose.** Catalog, profiles and carts change often and are small; orders and checkouts are
  append-mostly and drive the stream. With on-demand billing, two tables cost the same as one.
- **Carts need no cache.** A cart is one DynamoDB item holding a set of product ids, with a TTL so untouched carts
  expire.
- **CI/CD without keys.** GitHub Actions assumes narrow IAM roles through OIDC; the site role can touch one bucket
  and one distribution.

## Security hardening

Beyond the design decisions above, the template ships with: least-privilege IAM (email only from the store's sender
address, the API function can write only customer items), CloudFront security headers including a CSP, private S3
buckets that reject plain HTTP, a versioned downloads bucket, deletion protection and point-in-time recovery on both
tables, per-route API throttles, access logs that never contain download tokens, an idempotent Stripe webhook (a retried
event cannot send a second email), Cognito email through SES with verified email changes, and a short refresh token.
Known gaps (MFA, expiring download links, a WAF) are listed in `docs/DEPLOY.md`, section 16.

## Using the frontend as a starting template

`frontend/` is a static export (`output: "export"`), so it hosts on S3 and CloudFront, or any static host. It needs
only five public settings, listed in `frontend/.env.example`:

| Variable | Where it comes from (stack output) |
|---|---|
| `NEXT_PUBLIC_API_URL` | `ApiUrl` |
| `NEXT_PUBLIC_COGNITO_AUTHORITY` | `CognitoAuthority` |
| `NEXT_PUBLIC_COGNITO_CLIENT_ID` | `UserPoolClientId` |
| `NEXT_PUBLIC_COGNITO_DOMAIN` | `CognitoDomain` |
| `NEXT_PUBLIC_IMAGE_BASE` | leave empty in production |

The site talks to the backend only through `frontend/app/lib/api.ts`. If you swap the backend or restyle the site,
this is the contract:

| Route | Auth | Purpose |
|---|---|---|
| `GET /products`, `GET /products/{id}` | none | Catalog (prices in cents) |
| `POST /users/me` | token | Save the profile on first sign-in (queues the welcome email) |
| `GET /cart`, `PUT` / `DELETE /cart/items/{id}`, `DELETE /cart` | token | The server-side cart |
| `POST /cart/checkout` | token | Price the cart; returns `{ checkoutId }` |
| `POST /checkout/{checkoutId}` | token | Returns the Stripe Checkout `url` to redirect to |
| `GET /orders` | token | The user's paid orders with download links |
| `GET /download/{orderId}?i=0` | link token | 302 to a short-lived presigned URL |
| `POST /stripe/webhook` | Stripe signature | Fulfils the order |

Sign-in uses [`oidc-client-ts`](https://github.com/authts/oidc-client-ts) against Cognito's hosted pages
(`app/lib/auth.ts`, `app/context/AuthContext.tsx`). Pages are `/`, `/products`, `/product?id=`, `/cart`,
`/checkout`, `/thanks`, `/orders` and `/callback`. Rebrand by searching for "My Store".

Run it locally against a deployed stack:

```
cd frontend
cp .env.example .env.local     # fill in the values from your stack outputs
npm install
npm run dev
```

## Deploying your own

You need an AWS account, the AWS CLI and SAM CLI, Node.js 20+, Python 3 and a Stripe account (test mode is fine).

```
sam build
sam deploy --guided
sh scripts/write-frontend-env.sh STACK REGION
(cd frontend && npm install)
sh scripts/publish-site.sh STACK REGION
```

Add your Stripe keys to SSM, register the webhook, and add a product: the full walkthrough, with DNS, SES
production access, going live and troubleshooting, is in [`docs/DEPLOY.md`](docs/DEPLOY.md). To redeploy the site and
catalog automatically on every push, follow [`docs/CICD.md`](docs/CICD.md).

## Cost

Nothing is billed by the hour: DynamoDB (on-demand), Lambda, API Gateway, CloudFront, S3, Cognito and SES are all pay
per use. Expect a few dollars a month for an idle store (log storage, alarms, S3 storage), plus Stripe's fee per sale
(2.9% + 30 cents on US cards).

## Limits and non-goals

- One currency per order, downloads bought once (no quantities), no discount codes, no automatic access revocation on
  refund.
- Key-value storage, so no ad hoc SQL; export tables to S3 and query with Athena for reporting.
- SES starts in sandbox mode and Cognito's built-in emails are capped around 50 a day; both are covered in the
  deploy guide.
- Stripe keys go in SSM Parameter Store only. Never commit keys; `.gitignore` excludes `.env*` and `samconfig.toml`.

## License

MIT, see [`LICENSE`](LICENSE).
