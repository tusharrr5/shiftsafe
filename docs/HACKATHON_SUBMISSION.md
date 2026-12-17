# ShiftSafe: submission write-up

**Tagline.** Plan your shift around winter.

**Problem.** Each winter, dense fog in Delhi NCR drops visibility to tens of metres around sunrise, while it is coldest
and the air is at its worst. Delivery riders work through those hours on two-wheelers. Weather apps give a daily
summary. A rider needs to know which hours of their shift are hardest, why, when to take a break, and, if their start
time can move, whether starting an hour or two earlier or later would avoid the worst of it.

**What we built.** A mobile-first, English and Hindi web app (installable PWA) for Ghaziabad, Noida and Delhi:

- An **hour-by-hour shift view** of visibility, feels-like temperature, gusts, PM2.5 and US AQI, where each flagged hour shows the exact rule it crossed (for example "below 200 m, the IMD dense-fog range").
- A **practical break suggestion** that never starts in the past and avoids the first and last hour.
- The **Adaptive Shift Optimizer**: for a rider with ±1 to ±3 hours of flexibility, it evaluates every whole-hour start that keeps the same working hours. It ranks them with a published rule (fewer high-concern hours → lower condition score → smaller change → earlier start), and recommends a move only when it clearly helps. Missing data is never treated as calm.
- An **original vs suggested comparison** that leads with the most important improvement, both times, a compact before/after hour strip and the counts that changed, with the assumptions stated. A shift map, a what-if slider and side-by-side cards are one tap away. Unavailable start times are marked and can't be chosen.
- **ShiftSafe Replan** for a shift already underway: it judges only the hours not yet worked and offers to keep the schedule, move the remaining break, or pause and finish later within the rider's own flexibility. Every change needs a confirmation, and completed work or past breaks never move.
- A one-question **quick setup** (Fixed, Flexible, Already working) instead of onboarding.
- **Forecast change detection** for saved plans, which never compares simulated data with real data.
- A **Hindi voice briefing** in five short sections (on request only), an **offline mode** that labels old data and never caches API responses in the service worker, and a **shareable summary**.

**Honesty by design.** Every screen shows the data source and IST fetch time. Stale data is labelled, and data over 6
hours old is not used for advice. Demo scenarios carry a SIMULATED tag everywhere. The condition score is described as a
planning heuristic, never as a risk percentage. There are no names, phone numbers or GPS.

**Where AWS fits.** One AWS SAM template defines:

- an **API Gateway HTTP API** with CORS and throttling;
- a **Lambda** (Node.js 22, arm64) running the API and the same optimizer code as the browser;
- a **DynamoDB** table (on-demand, TTL) for anonymous sessions (stored as SHA-256 hashes), saved plans with forecast snapshots, a shared forecast cache that keeps traffic within Open-Meteo's free-tier terms, and a refresh lock;
- an **EventBridge Scheduler** rule and a second Lambda that pre-warm the cache every 15 minutes (shipped disabled);
- **CloudWatch Logs** with 7-day retention and structured events that contain no tokens or personal data.

Both functions are limited to GetItem, PutItem and DeleteItem on the one table. The same core runs locally with a file
store, so `npm run dev` needs no AWS credentials.

**Status.** The stack has **not been deployed** yet. The template passes cfn-lint, and the built Lambda bundle is
exercised locally. Deployment steps and a verification checklist are in `docs/AWS_DEPLOYMENT.md`.

**Quality.**
- 146 unit and API tests (optimizer ranking and tie-breaks, coverage rules, overnight shifts, in-progress and expired breaks, forecast changes, Replan, stale-check and save guards, simulation isolation, session isolation, scheduled refresh lock and retry, and the same results under four device timezones).
- 24 Playwright browser tests at six viewports from 320 px to 1440 px, in English and Hindi, including a WCAG AA contrast check on the break recommendation.
- Typecheck, tests and the production build all pass.

**Data.** Weather data by Open-Meteo.com (CC BY 4.0). Air quality: Open-Meteo using Copernicus Atmosphere Monitoring
Service (CAMS) forecasts. US AQI is labelled as the US EPA scale, not India's CPCB AQI.

**Limitations.** City-level model forecasts; app-chosen cold and gust cues; no user testing yet; not yet deployed. Full
list: `docs/KNOWN_LIMITATIONS.md`.

**AI tool disclosure.** ChatGPT (OpenAI) was used for planning: the idea, problem framing, scope and build brief.
Claude Code (Anthropic) was used as a coding assistant to implement the app, tests and documentation from that brief, and
to review the UI in a browser. The team directed, reviewed and ran the work. No AI-generated users, results or data are
presented as real.
