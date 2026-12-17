# ShiftSafe

**Plan your shift around winter.**

ShiftSafe is a mobile-first, English and Hindi web app for outdoor delivery riders in Delhi NCR (Ghaziabad, Noida, Delhi).
It shows each hour of a shift's **visibility, feels-like temperature, wind gusts and air quality**, explains why an hour
stands out, suggests a practical break, and, if the rider's start time is flexible, **compares other start times and
shows whether moving the shift by one to three hours avoids the worst fog** while keeping the same number of working hours.
For a shift that is **already underway**, it re-plans only the hours not yet worked.

> Built for **Winter Hacks (WeMakeDevs × AWS)**, theme: *helping someone through winter*.
> ShiftSafe is a planning aid. It does not guarantee safety, it is not medical advice, and its scores are heuristics,
> not accident or health-risk probabilities.

[ShiftSafe on AWS](https://main.d3egmt8ynmk18k.amplifyapp.com) runs v3. [Submission write-up](docs/HACKATHON_SUBMISSION.md) · [Recording guide](docs/DEMO_SCRIPT.md) · [Android test results](docs/TESTING.md#android-device-check-and-menu-regression)

Amplify uses manual ZIP releases, so pushing a branch leaves the live site unchanged.

## Try ShiftSafe

Open the [live app](https://main.d3egmt8ynmk18k.amplifyapp.com/) and choose **Demo → Dense fog → Compare shifts**.
Drag the Shift Window two hours to the right or focus it and press End.
In this simulation the 6 am–2 pm shift has four high-concern hours. The 8 am–4 pm shift has two.
Both shifts last eight hours. These counts describe modelled conditions, not a measured reduction in accidents.

![Overview with simulated fog](docs/screenshots/v3/desktop.png)

| Overview in dark mode | Compare start times |
|---|---|
| ![Overview](docs/screenshots/v3/overview.png) | ![Compare](docs/screenshots/v3/compare.png) |

## Features

| Feature | What it does |
|---|---|
| **Adaptive Shift Optimizer** | For a flexible rider (±1, ±2 or ±3 h), evaluates every whole-hour start time, ranks them with a published, deterministic rule, and recommends a move only if it avoids at least one high-concern hour or lowers the condition score by 3 or more. Otherwise it says "keep your shift". |
| **Shift Window** | Drag, tap or use the keyboard to compare eligible starts. Expand the list to see why other starts are unavailable. |
| **ShiftSafe Replan** | For a saved shift that has started: elapsed and remaining time, conditions for the remaining hours only, whether the break has happened, and three options (keep the schedule, move the remaining break, or pause and finish later within the rider's own flexibility). Nothing changes without a confirmation; completed work and past breaks never move. |
| **Plan Shift** | Choose city, work constraints, day, timing and break length. Review the summary before analysing. |
| **Interactive timeline** | A visx chart per metric (visibility on a log scale with the 1 km and 200 m IMD lines, feels-like, gusts, PM2.5), a keyboard-navigable hour strip, an hour detail panel with the exact rule crossed, and a table view. |
| **Forecast change detection** | A saved plan keeps a small snapshot of its forecast. Reopening it compares hour by hour and says what changed, whether the break moved, and offers to update. Simulated data is never compared with real data. |
| **Hindi voice briefing** | Reads five short sections aloud (planned shift, main weather concern, suggested break, schedule adjustment, updated forecast) with the browser's built-in speech: no microphone, no autoplay, shown as text too, and warns not to use it while riding. |
| **Offline PWA** | Installable. The app shell works offline. The last forecast is kept on the device and shown with its age, and never used for advice once it is over 6 hours old. API responses are never put in the service-worker cache. |
| **Scheduled refresh** | An EventBridge Scheduler rule and a second Lambda that pre-warm the forecast cache every 15 minutes, with a DynamoDB lock. Shipped **disabled**. |
| **Shareable summary** | Share or copy a one-line plan summary. No link to personal data. |
| **Correctness fixes** | Everything is re-checked with a fresh clock right before saving and whenever the tab becomes visible again; an expired or passed break is never saved as upcoming; excluded start times can't be chosen anywhere; an older forecast check can't overwrite a newer plan; an alternative with less data can't win; every calculation is in IST whatever the device timezone (tested under four timezones). |

## How it works (one minute)

1. Pick a city, a day, a shift (overnight shifts work) and how much your start time can move.
2. ShiftSafe fetches the Open-Meteo forecast for the city, in IST, and shows when it was fetched.
3. Each hour is checked against published cues (IMD fog categories for visibility, US EPA categories for US AQI, and app-chosen cold and gust cues).
4. The optimizer compares start times that keep the same working hours. Missing data counts as unknown, never as calm.
5. Save the plan; reopen it later and ShiftSafe tells you if the forecast changed.
6. Once the shift has started, Replan looks only at the hours you have not worked yet.

See [docs/ALGORITHM.md](docs/ALGORITHM.md) for the exact rules.

---

## Architecture

```mermaid
flowchart TD
  subgraph Browser["Browser (React + Vite PWA)"]
    UI["Overview · Plan Shift · Compare · Saved"]
    OPT["core/optimizer (what-if, runs locally)"]
    LS["localStorage: anonymous token,<br/>last forecast copy (labelled)"]
    SW["Service worker: app shell only<br/>(no /api caching)"]
  end
  subgraph AWS["AWS (template.yaml, AWS SAM)"]
    APIGW["API Gateway HTTP API<br/>CORS + throttling"]
    L1["Lambda: ApiFunction<br/>Node.js 22, arm64"]
    L2["Lambda: RefreshFunction"]
    SCH["EventBridge Scheduler<br/>rate(15 min), DISABLED by default"]
    DDB[("DynamoDB (on-demand, TTL)<br/>SESSION# · PLAN# · FORECAST# · LOCK#")]
    CW["CloudWatch Logs (7 days)"]
  end
  OM["Open-Meteo forecast +<br/>air-quality (CAMS) APIs"]

  HOST["AWS Amplify Hosting"] --> UI
  UI --> SW
  UI <--> LS
  UI --> OPT
  UI -- "GET /api/forecast · PUT/GET/DELETE /api/plan" --> APIGW --> L1
  L1 <--> DDB
  L1 --> OM
  SCH --> L2 --> OM
  L2 --> DDB
  L1 --> CW
  L2 --> CW
```

**One core, two adapters.** All logic is in `core/` and is shared by the Lambda handlers, the local dev server and the
browser (the optimizer and the forecast-change comparison run in the browser too, so the what-if slider needs no network).
Only storage differs: `lambda/dynamo-store.ts` on AWS, `server/file-store.ts` locally. More in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### AWS services

| Service | Role | Status |
|---|---|---|
| AWS Lambda (Node.js 22, arm64) | `ApiFunction`: API, analysis, optimizer, sessions, plans. `RefreshFunction`: scheduled cache refresh | Defined in `template.yaml`; built bundle invoked locally |
| Amazon API Gateway HTTP API | HTTPS endpoint, CORS, throttling (10 rps, burst 20) | Defined |
| Amazon DynamoDB (on-demand, SSE, TTL) | Anonymous sessions (SHA-256 of token), saved plans, forecast cache, refresh lock | Defined; adapter unit-tested with a stubbed client |
| Amazon EventBridge Scheduler | `rate(15 minutes)` trigger for `RefreshFunction`, **DISABLED** unless you deploy with `ScheduledRefresh=ENABLED` | Defined |
| Amazon CloudWatch Logs | Structured JSON logs with 7-day retention; no tokens, bodies or IPs | Defined |
| AWS SAM | Infrastructure as code; template passes `cfn-lint` | Validated locally |

The Mumbai deployment uses Amplify Hosting, API Gateway, Lambda and DynamoDB. Scheduled refresh remains disabled. See [deployment notes](docs/AWS_DEPLOYMENT.md) for differences between the current stacks and a fresh SAM installation.

IAM is least-privilege: each function may only `GetItem`, `PutItem` and `DeleteItem` on the one table (no Scan, Query or
wildcards). A unit test fails if the template drifts.

---

## Run it locally (no AWS account needed)

Requirements: Node.js 20 or later and npm.

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm run dev
```

Open http://localhost:5173. On a phone on the same Wi-Fi, use the Network URL Vite prints. Tap **Demo** in the top bar
for repeatable, clearly labelled scenarios (dense fog, forecast change after saving, missing data, overnight).

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript over core, server, lambda, web and tests |
| `npm test` | 146 Vitest unit and API tests |
| `npm run test:e2e` | 35 Chromium browser tests across nine viewport sizes. Run `npx playwright install chromium` once. |
| `npm run build` | Web build with the PWA service worker (`dist/web`) and both Lambda bundles (`dist/lambda`, `dist/lambda-refresh`) |
| `npm run invoke:lambda` | Calls the built API Lambda bundle with API Gateway v2 events (in-memory storage) |
| `npm run check` | typecheck + tests + build |
| `npm run icons` | Regenerates the PWA icons from the logo |
| `npm run preview` | Serves the production build (to try the offline PWA) |

Details of what is tested: [docs/TESTING.md](docs/TESTING.md).

## Deploy a separate environment

Short version (full guide, costs and cleanup in [docs/AWS_DEPLOYMENT.md](docs/AWS_DEPLOYMENT.md)):

```bash
npm run build:lambda
```

```bash
sam deploy --guided --stack-name shiftsafe-test --region ap-south-1 --capabilities CAPABILITY_IAM
```

```bash
VITE_API_BASE_URL="https://YOUR-API-ID.execute-api.ap-south-1.amazonaws.com" npm run build:web
```

Then host `dist/web` on AWS Amplify Hosting (Deploy without Git). To remove a dedicated test backend, use its own stack name. Amplify hosting is separate.

```bash
sam delete --stack-name shiftsafe-test --region ap-south-1
```

---

## Data, honesty and privacy

- **Weather**: [Open-Meteo Forecast API](https://open-meteo.com/en/docs) (`visibility`, `apparent_temperature`, `wind_gusts_10m`, and more), requested in `Asia/Kolkata`. Weather data by Open-Meteo.com, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Air quality**: [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api) (`pm2_5`, `pm10`, `us_aqi`), based on Copernicus Atmosphere Monitoring Service (CAMS) global forecasts.
- **US AQI, not CPCB.** The app labels the US EPA scale and never presents it as India's National AQI. US AQI uses 24-hour rolling averages for particulates, so hours are compared using hourly PM2.5.
- **Terms.** Open-Meteo's free API is for non-commercial use under 10,000 calls a day. ShiftSafe caches each city for 20 minutes. A commercial version would need an Open-Meteo subscription.
- **Never live when it is not.** Every screen shows the source and fetch time in IST. Stale data is labelled; data over 6 hours old is not used for advice; demo scenarios carry a SIMULATED tag everywhere and never call Open-Meteo or touch the real cache.
- **Privacy.** No accounts, names, phone numbers, emails or GPS. A saved plan belongs to a random 256-bit token that the server stores only as a SHA-256 hash. Plans expire in 7 days, sessions in 30. Logs never contain tokens, bodies or IP addresses.

Limitations are listed plainly in [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).

## AI tool disclosure

As required by the event, here is how AI tools were used:

- **ChatGPT** (OpenAI) was used for planning: shaping the idea, the problem framing, scope and feature list, and drafting the build brief. ChatGPT also helped finish the v3 styling, browser tests, release checks and documentation.
- **Claude Code** (Anthropic) was used as a coding assistant to implement the app from that brief: the TypeScript core, React UI, AWS SAM template, tests and documentation, and to review the UI in a browser at several screen sizes.
- Antigravity assisted with Android device testing. All thresholds and data sources are cited to their public sources in [docs/ALGORITHM.md](docs/ALGORITHM.md). No AI-generated data, users, testimonials or results are presented as real.

## Documentation

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, data flow, storage keys, caching, offline design |
| [docs/ALGORITHM.md](docs/ALGORITHM.md) | Hour cues, break rule, optimizer ranking and explanation, change detection |
| [docs/AWS_DEPLOYMENT.md](docs/AWS_DEPLOYMENT.md) | Step-by-step deploy, enabling the schedule, verification checklist, cost notes, cleanup |
| [docs/TESTING.md](docs/TESTING.md) | Every test suite and what it proves; how to run them |
| [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) | A 2:50 demo video script |
| [docs/HACKATHON_SUBMISSION.md](docs/HACKATHON_SUBMISSION.md) | The submission write-up |
| [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) | What ShiftSafe does not do, and what is unverified |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Open-source packages, fonts and data licences |

## Project layout

```
core/          shared logic: types, IST time, thresholds, Open-Meteo client, analysis, optimizer,
               comparison, forecast-change detection, Replan, simulation, refresh job, API router, Store
server/        local dev server (node:http) and file-backed Store
lambda/        API and refresh Lambda handlers, DynamoDB Store
web/           React + Vite PWA (src/App.tsx, components/, lib/, i18n.ts, styles.css)
tests/         Vitest suites            e2e/   Playwright browser tests
scripts/       build-lambda.mjs, invoke-lambda-local.ts, generate-icons.mjs
template.yaml  AWS SAM template         docs/  documentation and screenshots
```

## License

MIT for the code in this repository. Data stays under its providers' terms (Open-Meteo: CC BY 4.0; CAMS: Copernicus
licence). Fonts: SIL Open Font License 1.1. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
