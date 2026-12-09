#!/bin/sh
# Writes frontend/.env.production from the deployed stack's outputs.
# Usage: sh scripts/write-frontend-env.sh STACK_NAME [REGION]
set -e
STACK="${1:?usage: sh scripts/write-frontend-env.sh STACK_NAME [REGION]}"
REGION="${2:-${AWS_REGION:-${AWS_DEFAULT_REGION:-}}}"
[ -n "$REGION" ] || { echo "Pass the region as the second argument, e.g. us-west-1"; exit 1; }

out() {
  aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text
}

cat > frontend/.env.production <<EOF
NEXT_PUBLIC_API_URL=$(out ApiUrl)
NEXT_PUBLIC_COGNITO_AUTHORITY=$(out CognitoAuthority)
NEXT_PUBLIC_COGNITO_CLIENT_ID=$(out UserPoolClientId)
NEXT_PUBLIC_COGNITO_DOMAIN=$(out CognitoDomain)
NEXT_PUBLIC_IMAGE_BASE=
EOF
echo "Wrote frontend/.env.production:"
cat frontend/.env.production
echo
echo "If frontend/.env.local exists, delete it before building: it overrides .env.production."
