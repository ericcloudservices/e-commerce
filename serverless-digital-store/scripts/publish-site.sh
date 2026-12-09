#!/bin/sh
# Builds the site, uploads it to the static-site bucket and clears the CloudFront cache.
# Usage: sh scripts/publish-site.sh STACK_NAME [REGION]
set -e
STACK="${1:?usage: sh scripts/publish-site.sh STACK_NAME [REGION]}"
REGION="${2:-${AWS_REGION:-${AWS_DEFAULT_REGION:-}}}"
[ -n "$REGION" ] || { echo "Pass the region as the second argument, e.g. us-west-1"; exit 1; }

out() {
  aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text
}

BUCKET=$(out StaticSiteBucket)
DIST=$(out DistributionId)

# NEXT_PUBLIC_IMAGE_BASE is forced empty so images load from the same domain (/images/...)
( cd frontend && NEXT_PUBLIC_IMAGE_BASE= npm run build )
aws s3 sync frontend/out/ "s3://$BUCKET" --delete --region "$REGION"
aws cloudfront create-invalidation --distribution-id "$DIST" --paths "/*" >/dev/null
echo "Published. The cache clear takes a minute or two."
