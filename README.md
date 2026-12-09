# Shopify Killer: An e-commerce website for a small business owner to host downloadable products for a few dollars a month.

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

## The Problem
Running an e-commerce website in the beginning stages can be challenging for small business owners. To host products and to complete a transaction on said products would require a business owner to consider using a service like Shopify to host their products and complete transactions. At the time of this posting, Shopify offers Basic: $39/month (or $29/month billed yearly) which can be an expense worth more than your profit if you don’t have a customer base early on.

## What I built
I created a NextJS website connected to an e-commerce backend on AWS with all the payments going through Stripe. It allows a small business owner to securely run an online business without paying for Shopify’s service fees they cannot incur early on. The design starts when a user visits our domain that is distributed by CloudFront. CloudFront pulls static website files and products from 2 different separate buckets to deliver the webstore to the user. The user connects through an API Gateway that gives a Lambda function permission to start building a cart. The user must sign-in with Cognito to checkout. A signed-out visitor’s cart is kept in their browser. At sign-in the browser cart is copied to the server cart. After signing in, the user can build a cart from the products that are stored in DynamoDB by a partition and sort key system. The server prices the cart. The browser only holds a random checkout ID, so nobody can change the price from their side. When it is time to checkout another Lambda function connects with Stripe’s API. Both the Stripe secret key and the webhook signing secret are stored in Systems Manager Parameter Store, because it is cheaper than Secrets Manager. A checkout session is created and the user is directed through the Stripe payment process. The webhook function that Stripe calls (after verifying Stripe’s signature) records the order in a second DynamoDB table, which saves the order history, and sends the order email through SES. The separate Notify function sends the welcome email when someone signs up. The order email contains a download link that allows download from a S3 bucket holding the digital products. The design also comes with SNS email alerts to the owner after being alerted by CloudWatch alarms. All the Lambda functions have IAM permissions. For a small store (a few thousand visits and a few dozen orders a month), expect the AWS bill to be roughly $1 to $3 per store.

## Decisions I made
Originally wasn’t going to use a Bastion Host or EC2. I was trying to avoid using EC2 instances from the start because I knew this would be a low traffic project that Lambda would be better suited for. But I discovered that using an EC2 instance as a Bastion Host did not cost anything significant because it only runs when you need to make changes to the backend. But, that EC2 Instance was scrapped later as well. Due to discovering that running RDS and Elasticache for a month idle costs $1 a day to $25-40 a month, almost as much as a NAT Gateway or the Shopify monthly fee itself. So, I decided switching to DynamoDB with BillingMode: Pay Per Request was the best choice. Now, the VPC design becomes no longer necessary, because RDS and Elasticache were the only services requiring a private subnet. DynamoDB is charged per use which is ideal for a low-traffic design. The store uses two DynamoDB tables. One began as a networking workaround and the other came later, and I kept them separate because it's simpler. My checkout Lambda originally ran in a private subnet. A NAT Gateway was too expensive to give it internet access, so I used a DynamoDB Gateway Endpoint, which gives Lambdas in the private subnet a free, private route to DynamoDB. It does not reach the rest of the internet, so Stripe was out of reach. To get around that, the VPC Lambda wrote the order details into a hand-off, DynamoDB table, and a Lambda outside the VPC read them and called Stripe.

When I replaced RDS and ElastiCache with a second DynamoDB table for products, profiles and carts, I moved the API Lambda out of the VPC and deleted the VPC and its endpoints. The hand-off table became the orders table, which now holds orders, checkout records and sign-up events. The checkout handler writes the order details into it, and the Lambdas that need them read from it. I considered merging the two tables but kept them separate. With on-demand billing, two tables cost the same as one, because DynamoDB charges per request and for storage, not per table.

This project made me want to offer it to other people, so I had to decide how. I could create and manage every customer's store in my own AWS account, have each customer use their own account, or do both. I chose separate accounts, created by the customers themselves, and dropped the shared-account option. That way I never carry anyone's AWS bill or manage their billing, and my SES sending reputation stays separate from theirs, because reputation and sending limits are per account. Each customer will need to request SES production access in their own account. I can still help manage a customer's infrastructure from my account. The customer creates an IAM role that trusts my account, with an External ID, and I assume it with sts:AssumeRole. They control what the role can do and can remove it at any time.

## What broke and how I fixed it
Ultimately, my biggest problem was with the design.
This was my first big project that I came up with on my own, and there was a big learning curve in understanding how to piece a project together, especially one as complex as this.
I had to make two major design changes that altered the structure of my design.
In my first design, I didn’t add enough Lambda functions to carry out the entire checkout process or enough S3 buckets to hold my static website files, product images, and downloadable products.
I later changed the design again when I realized it wasn’t fulfilling the cost requirements I initially set at the beginning.
RDS and Elasticache were used in my original design until I realized that their monthly fees were about as much as paying for Shopify.
As a result, I had to switch to using DynamoDB databases and remove my entire VPC setup because I was moving away from an RDS/ElastiCache design.
Making these changes broke a lot of connections that were working before, but through perseverance, I was able to get everything working again.
This project ended up taking a lot longer than I initially planned, but I was exposed to so many things along the way, so I am glad I put in the time.

## Result
A fully functioning e-commerce website that you can checkout, sign-in, and redownload past orders for only a few dollars a month for a small business owner with low/unpredictable traffic. I also learned so much about AWS services, how they connect, how to navigate the AWS console, and writing Infrastructure as Code with CloudFormation. This was a really challenging project to begin with, but the intense exposure has made me a better engineer!

## How to run it
You need an AWS account, the AWS CLI and SAM CLI, Node.js 20+, Python 3 and a Stripe account (test mode is fine).

### What is in the repo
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

### Deploy your own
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

### Use the frontend as a starting template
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

### Security hardening
Beyond the design decisions above, the template ships with: least-privilege IAM (email only from the store's sender
address, the API function can write only customer items), CloudFront security headers including a CSP, private S3
buckets that reject plain HTTP, a versioned downloads bucket, deletion protection and point-in-time recovery on both
tables, per-route API throttles, access logs that never contain download tokens, an idempotent Stripe webhook (a retried
event cannot send a second email), Cognito email through SES with verified email changes, and a short refresh token.
Known gaps (MFA, expiring download links, a WAF) are listed in `docs/DEPLOY.md`, section 16.

### Cost
Nothing is billed by the hour: DynamoDB (on-demand), Lambda, API Gateway, CloudFront, S3, Cognito and SES are all pay
per use. Expect a few dollars a month for an idle store (log storage, alarms, S3 storage), plus Stripe's fee per sale
(2.9% + 30 cents on US cards).

### Limits and non-goals
- One currency per order, downloads bought once (no quantities), no discount codes, no automatic access revocation on
  refund.
- Key-value storage, so no ad hoc SQL; export tables to S3 and query with Athena for reporting.
- SES starts in sandbox mode and Cognito's built-in emails are capped around 50 a day; both are covered in the
  deploy guide.
- Stripe keys go in SSM Parameter Store only. Never commit keys; `.gitignore` excludes `.env*` and `samconfig.toml`.

### License
MIT, see [`LICENSE`](LICENSE).

---

**Write-up:** [Medium](https://medium.com/@eric.cloud.services/how-i-built-an-e-commerce-website-that-can-replace-shopify-782a9512f0fe) · **Walkthrough:** [Loom](https://www.loom.com/share/4afdb9f3ebe545fdb03a4ba2a9c2e25b)
