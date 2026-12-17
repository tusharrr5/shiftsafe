# ShiftSafe

**An hour-by-hour winter shift planner for outdoor delivery riders in Delhi NCR.**

A rider picks **Ghaziabad, Noida or Delhi** and a shift (including overnight shifts). ShiftSafe shows each hour's
**visibility, feels-like temperature, wind gusts and air quality**. It explains **why** a particular hour stands out and suggests a
**practical break window**: pause during the worst hour of *your* shift and ride in the better ones. The rider can
**save the break**, and it is still there after a refresh. It works in **English and Hindi**, collects no name, phone
number or GPS, and is honest about missing, stale and simulated data.

> Built for **Winter Hacks (WeMakeDevs × AWS)**, theme: *helping someone through winter*.

---

## Why this matters

Every winter, dense fog in the Indo-Gangetic plain cuts visibility in NCR to tens of metres around sunrise, at the same
time the air is at its worst and it is coldest. Delivery riders work through those hours on two-wheelers. Most weather
apps give a daily summary or a single "AQI" number. A rider needs something else: *which hour of my shift* is the worst,
*why*, and *when should I take my break*?

ShiftSafe answers that with transparent, tested rules, not a black box. It never claims to keep anyone safe.

## What the rider sees (the 90-second flow)

1. Pick a **city** (3 big buttons) and a **shift**: Today/Tomorrow, then Morning / Afternoon / Night or a custom start and length (1–12 h, overnight supported).
2. Read the **data line**: "Open-Meteo forecast, fetched 4:50 pm IST", or a clear warning if it is stale.
3. Read the **summary**: "1 of 8 hours need attention", plus anything that is bad for the *whole* shift, e.g. air quality that is "Very Unhealthy" on the **US AQI scale**.
4. Read the **suggested break**: "8:00 – 8:30 am IST", with the reason: *Visibility 60 m, vs 750 m typical for this shift*.
5. Tap **Save this break**. Refresh: the saved break is still there, stored in DynamoDB under an anonymous session.
6. Switch to **Demo: dense fog** (clearly marked **SIMULATED**). The advice changes, and the app says so: *"Without the simulated fog the suggestion was 7:00 am. The fog moved it to 8:00 am."*
7. Tap any hour to see the exact rule it crossed, e.g. *"Visibility 60 m: below 200 m (IMD dense-fog range)"*. You can also put your break in that hour instead.
8. Toggle **हिंदी**. The whole UI, including the reasons, is translated.

---

## Architecture

```
          ┌───────────────────────────── browser (mobile-first React + Vite + TS) ────────────────────────────┐
          │  city + shift → GET /api/forecast       Save → POST /api/session (once) → PUT /api/plan          │
          │  anonymous token kept in localStorage only; no name / phone / GPS                                 │
          └──────────────────────────────────────────────┬─────────────────────────────────────────────────────┘
                                                         │ HTTPS
                          ┌──────────────────────────────▼───────────────────────────────┐
     AWS (template.yaml)  │ API Gateway HTTP API   (CORS, throttling 10 rps / burst 20)  │
                          └──────────────────────────────┬───────────────────────────────┘
                          ┌──────────────────────────────▼───────────────────────────────┐
                          │ Lambda  nodejs22.x arm64, 256 MB  —  lambda/handler.ts       │
                          │   └─ core/api.ts  (router, validation, sessions)             │
                          │        ├─ core/openmeteo.ts  (8 s timeout, partial-data)     │──► Open-Meteo forecast + air-quality APIs
                          │        ├─ core/analysis.ts   (thresholds, break suggestion)  │    (no key, CC BY 4.0)
                          │        └─ core/simulate.ts   (deterministic demo scenarios)  │
                          └──────────────────────────────┬───────────────────────────────┘
                          ┌──────────────────────────────▼───────────────────────────────┐
                          │ DynamoDB (on-demand, SSE, TTL on `ttl`)  single table, pk:   │
                          │   SESSION#sha256(token)  30 d   PLAN#sha256(token)  7 d      │
                          │   FORECAST#<city>  forecast cache (reused for 20 min, kept 6 h as labelled "stale" fallback) │
                          └──────────────────────────────────────────────────────────────┘

Local (`npm run dev`):  Vite :5173 ──proxy /api──► server/dev-server.ts :8787 ──► the SAME core/api.ts
                         storage = server/file-store.ts (.data/local-store.json) instead of DynamoDB. No AWS credentials.
```

**One core, two adapters.** `core/` holds all the logic and is shared by the Lambda handler and the local dev server.
Only the storage adapter differs (`lambda/dynamo-store.ts` vs `server/file-store.ts`). Both implement the same `Store`
interface (get / put / delete with expiry). Tests run the same router against an in-memory store.

### What AWS is actually used for

| Service | What it does in ShiftSafe | Why |
|---|---|---|
| **AWS Lambda** (Node.js 22, arm64) | Runs the whole API: fetching forecasts, analysis, sessions, saved plans | No servers to run. Pay per request. Graviton is cheaper. |
| **Amazon API Gateway HTTP API** | Public HTTPS endpoint, CORS, request throttling (10 rps, burst 20) | Simplest, cheapest API front door. Throttling protects the free Open-Meteo quota. |
| **Amazon DynamoDB** (on-demand, TTL) | Anonymous sessions, saved breaks, and a shared forecast cache | Key-value access only. TTL deletes old plans automatically. |
| **Amazon CloudWatch Logs** (7-day retention) | Structured JSON request logs (no tokens, bodies or IPs) | Debugging, and showing the Lambda working in the demo |
| **AWS SAM** (open-source CLI) | `template.yaml` defines all of the above as code | One-command deploy and one-command cleanup |

The frontend is a static build (`dist/web`). Host it on **AWS Amplify Hosting** (manual deploy, no Git connection
needed) or any static host. See deployment below.

### Least privilege

The Lambda role gets **only** `dynamodb:GetItem`, `dynamodb:PutItem` and `dynamodb:DeleteItem`, and only on the one
table. There is no Scan, no Query and no wildcard. A unit test (`tests/platform.test.ts`) fails if the template drifts
from this. The CloudWatch Logs write permissions come from SAM's default basic execution role.

---

## Run it locally (no AWS account needed)

Requirements: Node.js 20+ (tested on Node 24.11.1) and npm.

```bash
cd shiftsafe
```

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm run dev
```

Open http://localhost:5173. To try it on your phone, use the "Network" URL that Vite prints (same Wi-Fi).

Other commands:

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit` over core, server, lambda, web, tests |
| `npm test` | 63 Vitest tests (see below) |
| `npm run build` | Production web build → `dist/web`, Lambda bundle → `dist/lambda/index.mjs` |
| `npm run invoke:lambda` | Calls the **built Lambda bundle** with API Gateway v2 events (in-memory storage) |
| `npm run check` | typecheck + tests + build |

Local data lives in `.data/local-store.json` (git-ignored). Delete it to reset sessions and the cache.

### Tests (what is covered)

- **Normal shift**: break is inside the shift, never in the first or last hour; mid-shift when all hours are alike; conditions that last the whole shift (e.g. air) are reported once, not flagged on every hour.
- **Foggy shift**: the break moves to the dense-fog hour, with the comparison against the shift median. A sweep over **all 24 start hours × shift lengths 4–12 h** checks that the simulated fog demo always changes the advice. A 3-hour shift has only one eligible hour, so the advice cannot move there; the test says so explicitly.
- **Missing data**: nulls stay missing; hours absent from the forecast are fully missing; an hour without visibility is never chosen; too many gaps means no suggestion at all.
- **Overnight shift**: slots cross midnight into the next IST date; break windows end after midnight correctly.
- **Freshness**: live → cache (no upstream calls) → **stale** (keeps the original fetch time, adds a note) → **503** after 6 h. Upstream timeouts, HTTP errors, bad JSON, and partial failure (weather OK, air down).
- **Sessions**: tokens are isolated; only SHA-256 hashes are stored; unknown or malformed tokens get 401; plans expire after 7 days and sessions after 30; body validation and size limit.
- **Threshold boundaries**, EPA AQI category names, IST conversion, **Hindi/English key and placeholder parity**, the DynamoDB adapter's TTL check and command set, the IAM policy, and the Lambda handler with base64 bodies.

---

## Deploy to AWS (you run this; nothing here was deployed)

Requirements: an AWS account, the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html)
configured (`aws configure`), and the [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html).
Everything fits in the AWS Free Tier at hackathon traffic. Region `ap-south-1` (Mumbai) is closest to NCR.

**1. Build the Lambda bundle** (SAM uploads `dist/lambda/` as is; no `sam build` or Docker needed):

```bash
npm run build:lambda
```

**2. Deploy the API, Lambda and DynamoDB:**

```bash
sam deploy --guided --stack-name shiftsafe --region ap-south-1 --capabilities CAPABILITY_IAM
```

Accept the defaults (`AllowedOrigin` = `*` for now). Note the **ApiUrl** output, e.g. `https://abc123.execute-api.ap-south-1.amazonaws.com`.

**3. Smoke-test the deployed API:**

```bash
curl "$API_URL/api/health"
```

It should return `"storage":"dynamodb (shiftsafe-ShiftSafeTable-…)"`.

**4. Build the frontend against the deployed API:**

```bash
VITE_API_BASE_URL="$API_URL" npm run build:web
```

**5. Host the frontend.** With AWS Amplify Hosting: Console → Amplify → *Create new app* → *Deploy without Git* →
upload a zip of the **contents** of `dist/web` (zip the files, not the folder):

```bash
cd dist/web && zip -r ../shiftsafe-web.zip . && cd ../..
```

**6. Lock CORS to your site** (recommended), using the Amplify URL:

```bash
sam deploy --stack-name shiftsafe --region ap-south-1 --capabilities CAPABILITY_IAM --parameter-overrides AllowedOrigin=https://main.dXXXX.amplifyapp.com
```

### Show AWS working (for the demo video)

```bash
sam logs --stack-name shiftsafe --region ap-south-1 --name ApiFunction --tail
```

Each request logs a JSON line such as `{"event":"request","path":"/api/forecast","status":200,"ms":412,"city":"noida"}`.
After you save a break, open **DynamoDB → Tables → shiftsafe-ShiftSafeTable-… → Explore items**. You will see
`SESSION#<hash>`, `PLAN#<hash>` with the saved break, and `FORECAST#<city>` cache items, each with a `ttl`.

### Cleanup (deletes everything, including the table and logs)

```bash
sam delete --stack-name shiftsafe --region ap-south-1
```

Also delete the Amplify app in the console if you created one. SAM also creates a managed S3 bucket for deployment
artifacts (`aws-sam-cli-managed-default`). Remove it from CloudFormation if you no longer use SAM.

---

## Data, attribution and how the numbers are used

- **Weather**: [Open-Meteo Forecast API](https://open-meteo.com/en/docs): `temperature_2m`, `apparent_temperature`, `visibility` (metres), `wind_speed_10m`, `wind_gusts_10m` (max of the preceding hour), `relative_humidity_2m`, requested with `timezone=Asia/Kolkata`. *Weather data by [Open-Meteo.com](https://open-meteo.com/)*, licensed **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**.
- **Air quality**: [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api): `pm2_5`, `pm10`, `us_aqi`, based on **Copernicus Atmosphere Monitoring Service (CAMS)** forecasts. For India this is the CAMS *global* model (about 45 km resolution). Credit: Open-Meteo and CAMS / Copernicus.
- **Terms**: Open-Meteo's free API is for **non-commercial** use, under 10,000 calls a day (also 5,000 an hour and 600 a minute). ShiftSafe caches each city's forecast for 20 minutes (3 cities × 2 calls), so app traffic barely touches that limit. A commercial version would need an Open-Meteo API subscription.
- **AQI scale**: the app shows the **US EPA AQI** (`us_aqi`), labelled as such, with EPA category names. **This is not India's CPCB National AQI.** Open-Meteo computes it with **24-hour rolling averages for particulate matter**, so it changes slowly. To compare hours, the app uses **hourly PM2.5 (µg/m³)**.
- **Timestamps**: all times are shown in **IST** (Asia/Kolkata), and the fetch time is always shown. The words "live" or "real-time" are never used for model forecasts. The UI says *"Model forecast for the city, not a street-level reading."*
- **Simulated scenarios** (`Demo: dense fog`, `Demo: missing data`) are deterministic invented data. They carry `source: "simulated"`, a striped **SIMULATED DEMO DATA** banner, and a **SIMULATED** tag on saved plans. They never call Open-Meteo.

### The rules (transparent, tested)

| Factor | "Watch" | "Needs attention" | Basis |
|---|---|---|---|
| Visibility | < 1 km | < 200 m | IMD fog categories (dense fog is under 200 m) |
| Feels-like temperature | ≤ 10 °C | ≤ 5 °C | App-chosen cues |
| Wind gusts | ≥ 30 km/h | ≥ 45 km/h | App-chosen cues for two-wheelers |
| US AQI | ≥ 151 ("Unhealthy") | ≥ 201 ("Very Unhealthy") | US EPA categories |

- **Hour score** = sum of levels, with **visibility counted double**.
- If a factor is at "watch" or worse in every hour with data, it is a **shift-wide** condition. It is reported once and does not mark every hour.
- **Break hour** = the highest-scoring hour, excluding the first and last hour and any hour already over. Ties go to the lowest visibility, then the highest PM2.5, then the hour nearest mid-shift. If all hours score the same, the break goes mid-shift. An exception: if one hour's visibility is under 1 km and clearly below the shift median, it gets the break.
- An hour **without visibility data, or missing two or more factors, is never ranked**. If fewer than half the candidate hours can be ranked, **no break is suggested**.
- The break card lists each factor that is meaningfully worse than the shift median (visibility below 80% of the median, feels-like 1 °C or more colder, gusts 5 km/h or more higher, PM2.5 10% and 5 µg/m³ or more higher).

### Failure handling

| Situation | What the rider sees |
|---|---|
| Open-Meteo is slow | 8 s upstream timeout, 15 s client timeout, then an error message with a Retry button |
| Refresh fails but a forecast under 6 h old exists | A yellow **"Could not refresh. Showing an older forecast from 11:02 am IST (5 h ago)"** banner |
| Nothing usable is cached | **503**, and the UI shows "ShiftSafe shows nothing rather than guess" |
| Air-quality API down, weather OK | Weather is shown; air cells say "No data"; a note explains why |
| Single missing values | "No data" in that cell, a dashed status, and listed in "Why" |
| Page left open for an hour | The data line turns into a warning: "This forecast is 1 h old. Tap Refresh." |

## Privacy

- No accounts, names, phone numbers, emails, or GPS. Only the **city** chosen from three fixed city-centre points is sent to Open-Meteo.
- A saved break belongs to a **random 256-bit anonymous token**. The server creates it and the browser keeps it in `localStorage`. The server stores only **SHA-256(token)**, so the database never contains a usable token. Sessions are isolated (tested).
- Plans expire after **7 days** and sessions after **30 days** (DynamoDB TTL, also enforced on read).
- Logs contain method, path, status, duration, city and scenario. They never contain tokens, bodies or IP addresses.

## Limitations (honest list)

- **City-level model forecast.** Fog is very local (rivers, highways, open fields). A city-centre grid point will miss fog patches; the app says so.
- **Visibility for India comes from global weather models** (Open-Meteo `best_match`). These are coarse, and visibility is one of the harder variables to forecast.
- **US AQI, not CPCB AQI.** Open-Meteo does not provide the Indian National AQI. The app labels the scale rather than converting it.
- Cold and wind thresholds are **app-chosen planning cues**, not official limits. The app gives no medical advice and makes no safety claims.
- No shelters, places or routes are suggested. The app does not invent them.
- Hourly resolution: break windows start on the hour.
- Not tested on AWS from this machine (see below). No offline or PWA mode yet.

## Verification status

**Ran locally on this machine (macOS, Node 24.11.1):**

- `npm run typecheck`: passes.
- `npm test`: **63/63 tests pass** (4 files).
- `npm run build`: web build (171 KB JS, 57 KB gzipped) and Lambda bundle (26 KB) both succeed.
- `npm run invoke:lambda`: the **built Lambda bundle** handled health, forecast (fog demo), session, plan PUT/GET, and returned 401 for a foreign session.
- `cfn-lint` 1.63.0 (installed locally in a throwaway virtualenv) on `template.yaml`, including the SAM transform: **no errors or warnings**.
- `npm run dev` with **real Open-Meteo data** for Ghaziabad: forecast, break suggestion, save, refresh-persistence, the fog demo (break moved from 7:00 am to 8:00 am), the missing-data demo, an overnight shift crossing into the next day, English/Hindi, checked at a **375×812 mobile viewport** and on desktop. No console errors.

**Still needs verification on AWS (not done here: no AWS CLI, SAM CLI or credentials on this machine, and nothing was deployed):**

- `sam deploy` succeeds, and the stack creates the HTTP API, Lambda, DynamoDB table and log group.
- The Lambda's outbound HTTPS to Open-Meteo works from AWS, and Lambda cold start plus upstream latency stays within the 15 s timeout.
- The DynamoDB adapter against a real table (tested here only with a stubbed client), including the IAM policy being sufficient.
- CORS from the Amplify origin, the HTTP API throttling settings, and the 7-day log retention.
- `sam delete` removes everything.

## Project layout

```
core/          shared logic: types, cities, IST time, thresholds, Open-Meteo client, analysis, simulation, API router, Store
server/        local dev server (node:http) + file-backed Store
lambda/        Lambda handler (HTTP API v2) + DynamoDB Store
web/           React + Vite app (index.html, src/App.tsx, i18n.ts, api.ts, format.ts, styles.css)
tests/         Vitest suites
scripts/       build-lambda.mjs (esbuild), invoke-lambda-local.ts
template.yaml  AWS SAM template
DEMO_SCRIPT.md 2:40 demo video script
```

## Credits

All third-party code is open-source npm packages (React, Vite, AWS SDK v3, Vitest, esbuild, tsx, concurrently) under their own licences. Data credits are listed above.

## License

MIT for the code in this repository. Data remains under its providers' terms (Open-Meteo: CC BY 4.0; CAMS: Copernicus licence).
