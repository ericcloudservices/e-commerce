# Deploy from GitHub with Actions (no stored AWS keys)

Two workflows are included. A push to `main` that touches the website redeploys the site, and a push that touches
`products/` publishes product images and the catalog. GitHub proves its identity to AWS with OpenID Connect (OIDC),
so there are **no AWS access keys stored in GitHub**. Each workflow assumes its own narrow IAM role.

| Workflow | Runs when these change | What it does |
|---|---|---|
| `.github/workflows/deploy-site.yml` | `frontend/**` | Builds the static site, syncs it to the site bucket, clears the CloudFront cache |
| `.github/workflows/deploy-products.yml` | `products/**`, `scripts/sync-products.py` | Validates `products.json`, uploads images, saves products to the data table, clears the image cache |

Placeholders below: `ACCOUNT_ID`, `REGION`, `OWNER` (GitHub user or org), `REPO`. Get the bucket, table and
distribution names from `aws cloudformation describe-stacks --stack-name STACK --query "Stacks[0].Outputs"`.

## 1. Trust GitHub (once per AWS account)

IAM → Identity providers → **Add provider** → OpenID Connect → URL `https://token.actions.githubusercontent.com`
→ audience `sts.amazonaws.com`. Skip if it is already listed.

## 2. Role for the site workflow

IAM → Roles → Create role → **Custom trust policy**:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Federated": "arn:aws:iam::ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com" },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
      "StringLike": { "token.actions.githubusercontent.com:sub": "repo:OWNER@*/REPO@*:ref:refs/heads/main" }
    }
  }]
}
```

The `sub` pattern limits the role to pushes to `main` of your one repository. GitHub now puts numeric owner and
repository IDs into the subject (`repo:OWNER@123/REPO@456:ref:refs/heads/main`), which is why the pattern has `@*`.
You can pin the exact IDs with `StringEquals` once you know them.

Attach no managed policies. Add this inline policy:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::STATIC_SITE_BUCKET" },
    { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::STATIC_SITE_BUCKET/*" },
    { "Effect": "Allow", "Action": "cloudfront:CreateInvalidation",
      "Resource": "arn:aws:cloudfront::ACCOUNT_ID:distribution/DISTRIBUTION_ID" }
  ]
}
```

## 3. Role for the products workflow

Same trust policy, a different role name. Inline policy (it can write catalog items and images, but it cannot
read or write the downloads bucket's files, only check that a file exists):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "dynamodb:PutItem",
      "Resource": "arn:aws:dynamodb:REGION:ACCOUNT_ID:table/DATA_TABLE" },
    { "Effect": "Allow", "Action": "s3:ListBucket",
      "Resource": ["arn:aws:s3:::PRODUCTS_BUCKET", "arn:aws:s3:::DOWNLOADS_BUCKET"] },
    { "Effect": "Allow", "Action": "s3:PutObject", "Resource": "arn:aws:s3:::PRODUCTS_BUCKET/images/*" },
    { "Effect": "Allow", "Action": "cloudfront:CreateInvalidation",
      "Resource": "arn:aws:cloudfront::ACCOUNT_ID:distribution/DISTRIBUTION_ID" }
  ]
}
```

## 4. Give the build its settings

The site settings live in `frontend/.env.production`, which is not stored in git. Copy them into one GitHub
variable: repository **Settings → Secrets and variables → Actions → Variables → New repository variable**, name
`SITE_ENV`, value the whole file (generate it with `sh scripts/write-frontend-env.sh STACK REGION`). None of these
values are secrets; they end up in the public website anyway.

## 5. Fill in the workflows and push

Edit the `env:` block at the top of each workflow (role ARN, bucket, table, distribution) with your values, commit
and push to `main`. Watch the **Actions** tab. To run one without a code change: Actions → the workflow →
**Run workflow**.

## If it fails

- **"Not authorized to perform sts:AssumeRoleWithWebIdentity":** the trust policy's `sub` does not match the token.
  Find the real value: `aws cloudtrail lookup-events --region REGION --lookup-attributes AttributeKey=EventName,AttributeValue=AssumeRoleWithWebIdentity --max-results 1 --query "Events[].CloudTrailEvent" --output text` and read its `subject`.
- **AccessDenied on S3, DynamoDB or CloudFront:** a missing statement or a typo in a name in the inline policy.
- **"SITE_ENV is empty":** step 4, and check the variable is on this repository.
- **Build error:** the log shows the same message as a local build.
