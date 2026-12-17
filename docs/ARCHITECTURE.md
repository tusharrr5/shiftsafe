# Architecture

## Components

| Path | Role |
|---|---|
| `core/types.ts` | Shared types: points, assessments, optimizer results, snapshots, saved plans |
| `core/time.ts` | IST helpers (fixed UTC+5:30, local strings `YYYY-MM-DDTHH:MM`) |
| `core/openmeteo.ts` | Open-Meteo forecast and air-quality client (8 s timeout, partial data allowed, typed upstream errors) |
| `core/thresholds.ts`, `core/analysis.ts` | Hour cues, shift analysis, break suggestion, break validity |
| `core/optimizer.ts`, `core/comparison.ts` | Candidate evaluation, ranking, explanation, differences |
| `core/forecastChanges.ts` | Snapshots and saved-plan comparison |
| `core/replan.ts` | ShiftSafe Replan for a shift already underway (remaining hours only) |
| `core/simulate.ts` | Deterministic demo scenarios |
| `core/api.ts` | Router, validation, sessions, plans, forecast cache, structured logs |
| `core/refresh.ts` | Scheduled cache refresh with a lock |
| `core/storage.ts` | `Store` interface (`get`, `put`, `delete`, `putIfAbsent`) and an in-memory store |
| `lambda/handler.ts`, `lambda/refresh-handler.ts` | API Gateway v2 and EventBridge Scheduler entry points |
| `lambda/dynamo-store.ts` | DynamoDB `Store` (GetItem, PutItem, DeleteItem, conditional put; TTL also checked on read) |
| `server/dev-server.ts`, `server/file-store.ts` | Local API on port 8787 with a JSON-file store |
| `web/` | React 18 + Vite PWA |

## Request flow

1. The browser calls `GET /api/forecast?city&date&start&hours&breakMin&scenario&flex`.
2. For `scenario=live`, the API reads `FORECAST#<city>`. Under 20 minutes old: served as cache. Otherwise it fetches Open-Meteo; if that fails and a copy under 6 hours old exists, it serves it labelled **stale** with the original fetch time. With no usable copy it returns 503. It never invents data.
3. For demo scenarios, the API builds simulated points and skips both the cache and Open-Meteo.
4. The response holds the shift analysis, the points from 3 hours before to 3 hours after the shift, and the optimizer result.
5. The browser re-runs `optimizeShift` on those points whenever the rider changes flexibility or the what-if slider, so these interactions need no extra requests.

## Storage keys (single DynamoDB table, `pk` + `ttl`)

| Key | Value | TTL |
|---|---|---|
| `SESSION#<sha256(token)>` | creation time | 30 days |
| `PLAN#<sha256(token)>` | saved plan (v1 or v2 with snapshot) | 7 days |
| `FORECAST#<city>` | forecast bundle with `fetchedAt` | 6 hours (stale window) |
| `LOCK#refresh` | refresh lock, written with a conditional put | 5 minutes |

DynamoDB TTL deletion is lazy, so expiry is also enforced on every read.

## Scheduled refresh

EventBridge Scheduler (ScheduleV2, `rate(15 minutes)`, no flexible window, no retries) invokes `RefreshFunction`, which:

1. takes `LOCK#refresh` with `attribute_not_exists(pk) OR ttl <= now`; if the lock is held, it exits;
2. for each city, skips the refresh if the cache is under 10 minutes old; otherwise fetches, retrying once after 1 s;
3. writes successes with the 6-hour TTL, never writes failures, and logs one `forecast_refresh` line per city;
4. releases the lock in `finally`.

The schedule is created **DISABLED** (`ScheduledRefresh` parameter), so deploying the stack does not start background
calls to Open-Meteo until you choose to enable it.

## Browser and offline design

- **Layout:** below 1024 px, a bottom navigation switches between My shift, Plan, Compare and Saved. From 1024 px there are two columns: shift, plan and saved on the left, the comparison and timeline on the right.
- **State safety:** every forecast is tagged with the request key (city, date, start, length, scenario). Results from an older request are never shown or saved after the inputs change.
- **Service worker** (vite-plugin-pwa, Workbox `generateSW`): precaches only the static app shell (JS, CSS, HTML, icons, Latin and Devanagari fonts). It has no runtime caching. Navigation falls back to `index.html`, except for `/api/`. API responses, which may relate to an anonymous session, are never stored in the shared cache.
- **Offline copy:** the app keeps the last forecast and the last saved plan in `localStorage`. Offline, it shows the copy with an "Offline · forecast from … (age)" line. Over 6 hours old, it shows the saved schedule but no weather advice.
- **Voice:** the Web Speech API reads a briefing built from the same numbers as the screen. Playback is never automatic, picks a voice for the chosen language if the device has one, and shows the text otherwise.

## Logging

Structured JSON lines: `request` (method, path, status, ms, city, scenario), `forecast_cache` (hit, miss_fetched,
stale_served with age), `optimizer` (city, scenario, flex, candidates, decision) and `forecast_refresh`. No tokens,
request bodies or IP addresses are ever logged (tested).
