# Deploying ShiftSafe to AWS

[ShiftSafe on AWS](https://main.d3egmt8ynmk18k.amplifyapp.com) runs v3. Amplify deployment 2 published the frontend built from commit `edbfda1` on 17 December 2026. Amplify uses manual ZIP releases, so pushing a branch leaves the live site unchanged.

The existing Mumbai backend uses the `shiftsafe` stack. The `shiftsafe-hosting` stack serves the static app. The initial deployment used CloudFormation with packaged Lambda code. Scheduled refresh stays disabled. The HTTP API allows the Amplify origin.

For a frontend update, build with `VITE_API_BASE_URL=https://pzbpxxu506.execute-api.ap-south-1.amazonaws.com npm run build:web`. Archive the contents of `dist/web` with `index.html` at the root. Before publishing, retain the previous ZIP for rollback. After publishing, test a fresh browser and a returning PWA, including forecast, plan save, reload and removal. A separate preview origin needs its own CORS permission.

## Fresh installation

Use a distinct stack name in all examples below when testing alongside the existing deployment. The steps describe the repository SAM template. Local checks include the following.

- `cfn-lint template.yaml` passes (it understands the SAM transform). The SAM CLI itself was not installed on the
  development machine, so `sam validate --lint` has not been run; do that first (step 0).
- `npm run build:lambda` produces `dist/lambda/index.mjs` (about 41 KiB) and `dist/lambda-refresh/index.mjs` (about 9 KiB).
- `npm run invoke:lambda` runs the **built** bundle with API Gateway v2 events and in-memory storage: health, a fog
  forecast with the optimizer, session, plan save/read (v2 with snapshot), a Replan decision saved and read back, and a
  401 for another session.
- Unit tests cover the DynamoDB adapter's conditional lock write, TTLs, and that the template's IAM actions are exactly
  GetItem/PutItem/DeleteItem and the schedule defaults to DISABLED.

Run the steps below yourself, in your own account, and tick each item in the verification list.

## What gets created

| Resource | Notes |
|---|---|
| HTTP API (API Gateway v2) | 6 routes: `GET /api/health`, `GET /api/forecast`, `POST /api/session`, `GET/PUT/DELETE /api/plan`. Throttled to 10 req/s, burst 20. CORS from `AllowedOrigin`. |
| `ApiFunction` | Node.js 22, arm64, 256 MB, 15 s. Env: `TABLE_NAME`, `STORAGE=dynamodb`, `FORECAST_CACHE_MINUTES=20`. |
| `RefreshFunction` | Same runtime, 60 s. Target of the schedule; can also be invoked by hand. |
| DynamoDB table | On-demand, SSE on, TTL on attribute `ttl`. Items: `SESSION#` (30 d), `PLAN#` (7 d), `FORECAST#<city>`, `LOCK#refresh` (5 min). |
| EventBridge Scheduler schedule | `rate(15 minutes)`, **DISABLED** unless `ScheduledRefresh=ENABLED`. SAM creates its invoke role. |
| 2 log groups | 7-day retention. Logs contain no tokens or personal data (session keys are SHA-256 hashes; only city, scenario and timings are logged). |

IAM: each function may only `GetItem`, `PutItem` and `DeleteItem` on this one table. The conditional `PutItem` used for
the refresh lock needs no extra permission. No `Scan`, `Query` or wildcard resources.

## 0. Pre-flight (no charges)

```bash
aws sts get-caller-identity
```

```bash
aws configure get region
```

Use `ap-south-1`. Then validate the template with SAM itself:

```bash
sam validate --lint --region ap-south-1
```

Optional but recommended before any deploy: create a small monthly budget alert in the Billing console.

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

## Prepared verification commands (ap-south-1)

Replace `shiftsafe` if you used another stack name.

```bash
aws cloudformation describe-stacks --stack-name shiftsafe --region ap-south-1 --query "Stacks[0].Outputs"
```

```bash
aws dynamodb describe-time-to-live --region ap-south-1 --table-name "$(aws cloudformation describe-stacks --stack-name shiftsafe --region ap-south-1 --query "Stacks[0].Outputs[?OutputKey=='TableName'].OutputValue" --output text)"
```

```bash
aws logs describe-log-groups --region ap-south-1 --log-group-name-prefix /aws/lambda/shiftsafe --query "logGroups[].[logGroupName,retentionInDays]"
```

```bash
aws scheduler list-schedules --region ap-south-1 --query "Schedules[].[Name,State]"
```

```bash
sam remote invoke RefreshFunction --stack-name shiftsafe --region ap-south-1
```

Point the local app at the deployed API to check the frontend configuration (no rebuild needed for `npm run dev:web`):

```bash
VITE_API_BASE_URL="https://YOUR-API-ID.execute-api.ap-south-1.amazonaws.com" npm run dev:web
```

## Verification checklist for a fresh installation

- [ ] `sam deploy` creates the HTTP API, both functions, the table, both log groups and the (disabled) schedule.
- [ ] `/api/health` reports DynamoDB storage.
- [ ] A live forecast works from AWS (outbound HTTPS to Open-Meteo) and stays within the 15 s function timeout on a cold start.
- [ ] Saving, loading and deleting a plan work against the real table with the least-privilege IAM policy.
- [ ] A Replan decision (try the "Shift already underway" demo) is saved and read back.
- [ ] Items carry a `ttl` attribute and the table's TTL status is `ENABLED`.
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
