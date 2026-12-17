# Deploying ShiftSafe to AWS

**Status: not deployed.** Nothing in this repository has been deployed to AWS. The steps below have not yet been run
against a real account. The template passes `cfn-lint`, and the built Lambda bundle has been run locally with in-memory
storage. Run these steps yourself, in your own account, and check each item in the verification list.

## Prerequisites

- An AWS account and the AWS CLI configured (`aws configure`).
- The AWS SAM CLI.
- Node.js 20 or later.
- Region: `ap-south-1` (Mumbai) is closest to Delhi NCR.

## 1. Build both Lambda bundles

SAM uploads `dist/lambda/` and `dist/lambda-refresh/` as they are, so `sam build` and Docker are not needed.

```bash
npm ci
```

```bash
npm run build:lambda
```

## 2. Deploy the stack

```bash
sam deploy --guided --stack-name shiftsafe --region ap-south-1 --capabilities CAPABILITY_IAM
```

Parameters:

| Parameter | Default | Meaning |
|---|---|---|
| `AllowedOrigin` | `*` | CORS origin. Lock it to your site after step 5. |
| `ScheduledRefresh` | `DISABLED` | Leave it disabled for the first deploy. |

Note the **ApiUrl** output.

## 3. Smoke-test the API

```bash
curl "https://YOUR-API-ID.execute-api.ap-south-1.amazonaws.com/api/health"
```

Expect `"storage":"dynamodb (…)"`. Then try a demo forecast, which does not call Open-Meteo:

```bash
curl "https://YOUR-API-ID.execute-api.ap-south-1.amazonaws.com/api/forecast?city=ghaziabad&date=YYYY-MM-DD&start=6&hours=8&scenario=fog&flex=2"
```

## 4. Build and host the frontend

```bash
VITE_API_BASE_URL="https://YOUR-API-ID.execute-api.ap-south-1.amazonaws.com" npm run build:web
```

AWS Amplify Hosting → Create new app → Deploy without Git → upload a zip of the **contents** of `dist/web`:

```bash
cd dist/web && zip -r ../shiftsafe-web.zip . && cd ../..
```

The PWA needs HTTPS, which Amplify provides.

## 5. Lock CORS to your site

```bash
sam deploy --stack-name shiftsafe --region ap-south-1 --capabilities CAPABILITY_IAM --parameter-overrides AllowedOrigin=https://main.YOUR-APP.amplifyapp.com
```

## 6. Optional: enable the scheduled refresh

Enable this only once you are happy with the stack. It invokes `RefreshFunction` every 15 minutes, which makes up to six
Open-Meteo calls per run (3 cities × weather and air) when caches are older than 10 minutes. That is up to 576 calls a
day, within Open-Meteo's free non-commercial limit of 10,000 a day.

```bash
sam deploy --stack-name shiftsafe --region ap-south-1 --capabilities CAPABILITY_IAM --parameter-overrides ScheduledRefresh=ENABLED AllowedOrigin=https://main.YOUR-APP.amplifyapp.com
```

Watch it run:

```bash
sam logs --stack-name shiftsafe --region ap-south-1 --name RefreshFunction --tail
```

To switch it off again, deploy with `ScheduledRefresh=DISABLED`.

## Showing AWS in the demo

```bash
sam logs --stack-name shiftsafe --region ap-south-1 --name ApiFunction --tail
```

Look for `request`, `forecast_cache` and `optimizer` lines. In the DynamoDB console (Explore items) you will see
`SESSION#…`, `PLAN#…` (with `version: 2` and the snapshot), `FORECAST#<city>` and, while a refresh runs, `LOCK#refresh`,
each with a `ttl`.

## Verification checklist (still to do in a real account)

- [ ] `sam deploy` creates the HTTP API, both functions, the table, both log groups and the (disabled) schedule.
- [ ] `/api/health` reports DynamoDB storage.
- [ ] A live forecast works from AWS (outbound HTTPS to Open-Meteo) and stays within the 15 s function timeout on a cold start.
- [ ] Saving, loading and deleting a plan work against the real table with the least-privilege IAM policy.
- [ ] The conditional put for `LOCK#refresh` works with the table's IAM policy.
- [ ] CORS works from the Amplify origin.
- [ ] Enabling the schedule invokes `RefreshFunction`, and the logs show `forecast_refresh` lines.
- [ ] Log retention is 7 days.
- [ ] `sam delete` removes everything.

## Cost notes

No figures are claimed here. All services used have free-tier allowances and on-demand pricing (Lambda per request,
API Gateway HTTP API per request, DynamoDB on-demand, EventBridge Scheduler per invocation, CloudWatch Logs per GB).
Check current prices on the AWS pricing pages for your region. Delete the stack when you are done.

## Cleanup

```bash
sam delete --stack-name shiftsafe --region ap-south-1
```

Also delete the Amplify app if you created one, and the SAM-managed artifacts bucket (`aws-sam-cli-managed-default`) if
you no longer use SAM.
