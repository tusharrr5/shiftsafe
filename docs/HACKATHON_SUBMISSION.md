# ShiftSafe | Winter Hacks

[Live app](https://main.d3egmt8ynmk18k.amplifyapp.com/) · [Source code](https://github.com/tusharrr5/shiftsafe) · [Architecture](https://github.com/tusharrr5/shiftsafe#architecture)

A delivery rider in Ghaziabad has eight hours of work and can start up to two hours later. Is it worth waiting for the fog to lift?

ShiftSafe compares every allowed start against the hourly forecast. In the **Dense fog simulation**, moving from 6 am–2 pm to 8 am–4 pm cuts the number of high-concern hours from four to two while preserving eight hours of work. These are simulated weather flags. They do not predict accidents or guarantee a safe route.

**Try it in 30 seconds.** Open Demo, choose Dense fog, then Compare shifts. Drag the Shift Window two hours right or focus it and press End. Expand Compare every start time to inspect the alternatives.

**What we built.** A mobile-first, English and Hindi web app (installable PWA) for Ghaziabad, Noida and Delhi:

- An **hour-by-hour shift view** of visibility, feels-like temperature, gusts, PM2.5 and US AQI, where each flagged hour shows the exact rule it crossed (for example "below 200 m, the IMD dense-fog range").
- A **practical break suggestion** that never starts in the past and avoids the first and last hour.
- The **Adaptive Shift Optimizer**: for a rider with ±1 to ±3 hours of flexibility, it evaluates every whole-hour start that keeps the same working hours. It ranks them with a published rule (fewer high-concern hours → lower condition score → smaller change → earlier start), and recommends a move only when it clearly helps. Missing data is never treated as calm.
- **ShiftSafe Replan** for a shift already underway: it judges only the hours not yet worked and offers to keep the schedule, move the remaining break, or pause and finish later within the rider's own flexibility. Every change needs a confirmation, and completed work or past breaks never move.
- Four screens separate the daily overview, planning, comparison and saved plans.
- **Forecast change detection** for saved plans, which never compares simulated data with real data.
- A **Hindi voice briefing** in five short sections (on request only), an **offline mode** that labels old data and never caches API responses in the service worker, and a **shareable summary**.

**Honesty by design.** The overview identifies the forecast source and shows when live data was fetched. Stale data is labelled, and data over 6
hours old is not used for advice. The app labels simulated forecasts. The condition score is described as a
planning heuristic, never as a risk percentage. There are no names, phone numbers or GPS.

**Where AWS fits.** AWS Amplify Hosting serves the web app. The AWS SAM backend template defines the following services.

- an **API Gateway HTTP API** with CORS and throttling;
- a **Lambda** (Node.js 22, arm64) running the API and the same optimizer code as the browser;
- a **DynamoDB** table (on-demand, TTL) for anonymous sessions (stored as SHA-256 hashes), saved plans with forecast snapshots, a shared forecast cache that reduces repeated requests, and a refresh lock;
- an **EventBridge Scheduler** rule and a second Lambda that pre-warm the cache every 15 minutes (shipped disabled);
- **CloudWatch Logs** with 7-day retention and structured events that contain no tokens or personal data.

Both functions are limited to GetItem, PutItem and DeleteItem on the one table. The same core runs locally with a file
store, so `npm run dev` needs no AWS credentials.

## Testing

- The Android device report recorded 12 passing checks on a Samsung Galaxy A14 5G, including plan persistence, offline reload and Hindi speech activation.
- 146 unit and API tests (optimizer ranking and tie-breaks, coverage rules, overnight shifts, in-progress and expired breaks, forecast changes, Replan, stale-check and save guards, simulation isolation, session isolation, scheduled refresh lock and retry, and the same results under four device timezones).
- 35 Playwright browser tests across nine sizes from 320 px to 1920 px, in English and Hindi, including a WCAG AA contrast check on the break recommendation.
- Typecheck, tests and the production build all pass.

**Data.** Weather data by Open-Meteo.com (CC BY 4.0). Air quality: Open-Meteo using Copernicus Atmosphere Monitoring
Service (CAMS) forecasts. US AQI is labelled as the US EPA scale, not India's CPCB AQI.

**Limitations.** City-level forecasts cannot capture every street. Cold and gust cues are heuristics. No field study with riders has been conducted. Full
list: `docs/KNOWN_LIMITATIONS.md`.

**AI tool disclosure.** ChatGPT (OpenAI) was used for planning: the idea, problem framing, scope and build brief. ChatGPT also helped finish the v3 styling, browser tests, release checks and documentation.
Claude Code (Anthropic) was used as a coding assistant to implement the app, tests and documentation from that brief, and
to review the UI in a browser. Antigravity assisted with testing on a physical Android phone. No AI-generated users, results or data are
presented as real.
