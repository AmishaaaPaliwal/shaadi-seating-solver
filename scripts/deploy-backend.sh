#!/usr/bin/env bash
# Deploys the AWS backend (Lambda + Step Functions + function URL).
# Works from your Mac (with ~/.aws/credentials) or from AWS CloudShell.
# Usage:  bash scripts/deploy-backend.sh
set -euo pipefail

REGION="${AWS_REGION:-ap-south-1}"
export AWS_REGION="$REGION"
if [ ! -d node_modules ]; then
  [ -n "${AWS_EXECUTION_ENV:-}" ] && export npm_config_cache=/tmp/.npm   # CloudShell home is only 1 GB
  echo "==> Installing dependencies (2-3 min)…"
  npm install --no-audit --no-fund --loglevel=error
fi
ACCOUNT="$(node -e "const {STSClient,GetCallerIdentityCommand}=require('@aws-sdk/client-sts');new STSClient({region:'$REGION'}).send(new GetCallerIdentityCommand({})).then(r=>console.log(r.Account)).catch(e=>{console.error('AWS credentials not found or invalid: '+e.message);process.exit(1)})")"

echo "==> Preparing account $ACCOUNT in $REGION for CDK (one-time)…"
npx cdk bootstrap "aws://$ACCOUNT/$REGION" --require-approval never

echo "==> Deploying backend (5-8 min)…"
npx ampx sandbox --once --identifier prod

URL="$(node -e "console.log(require('./amplify_outputs.json').custom.planApiUrl)")"
echo
echo "==> Testing the API…"
curl -s -X POST "$URL" -H 'content-type: application/json' \
  -d '{"mode":"solve","venue":{"width":100,"height":100,"tables":[{"id":"T1","label":"Table 1","x":50,"y":50,"seats":4,"wheelchairSpaces":0}],"heaters":[],"draughts":[]},"parties":[{"id":"p","name":"Test","side":"bride","guests":[{"id":"g1","name":"A"}]}],"rules":[]}' \
  | head -c 300; echo
echo
echo "================================================================"
echo " Backend is live. Copy this URL into Amplify as VITE_PLAN_API_URL:"
echo
echo "   $URL"
echo "================================================================"
