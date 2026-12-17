# Testing

| Command | What runs |
|---|---|
| `npm run typecheck` | TypeScript (strict, `noUncheckedIndexedAccess`) over all code and tests |
| `npm test` | 146 Vitest tests in 10 files |
| `npm run test:e2e` | 24 Playwright tests in Chromium (starts `npm run dev` if it is not already running) |
| `npm run build` | Web build with service worker, and both Lambda bundles |
| `npm run invoke:lambda` | The built API Lambda bundle, called with API Gateway v2 events |
| `cfn-lint template.yaml` | CloudFormation and SAM template lint (install cfn-lint separately) |

Run before the Playwright tests, once:

```bash
npx playwright install chromium
```

## Unit and API tests (Vitest)

| File | Covers |
|---|---|
| `tests/analysis.test.ts` (34) | Threshold boundaries; normal, foggy, missing-data and overnight shifts; time awareness; median comparison; a sweep over every start hour and shift length for the fog demo |
| `tests/api.test.ts` (18) | Live → cache → stale → 503; timeouts, HTTP errors, bad JSON, partial upstream failure; sessions and token hashing; plan validation, size limit and expiry; routing |
| `tests/openmeteo.test.ts` (6) | Open-Meteo parsing, IST alignment, missing values |
| `tests/platform.test.ts` (5) | IST helpers; **English/Hindi key and placeholder parity**; DynamoDB adapter (TTL on read, commands used); least-privilege IAM and the disabled schedule in `template.yaml`; the Lambda handler with base64 bodies |
| `tests/optimizer.test.ts` (20) | Candidate offsets and unchanged working hours; fixed vs flexible; moves later and earlier; no move for small improvements; overnight shifts; started and beyond-forecast exclusions; coverage rules (missing data never looks calm); cell levels; **tie-break order**; break worked-fractions and break length; midnight roll-over; comparison deltas; **in-progress break never starts in the past**; **chosen breaks expire**; demo data identical across candidates |
| `tests/forecastChanges.test.ts` (7) | Changed, similar and no-newer reports; simulated never compared with real; legacy plans; missing data reported as missing; significance thresholds |
| `tests/v2api.test.ts` (11) | Optimizer and points in the response; `flex` validation (no half hours); **demo scenarios never touch the live cache or upstream**; logs contain no tokens; v2 plans with original shift and snapshot; rejection of changed length, mislabelled snapshots and bad flexibility; snapshot bounds; **concurrent saves from two sessions stay isolated**; scheduled refresh: refresh, skip fresh, lock, release, retry and no writes on failure |

| `tests/planGuards.test.ts` (20) | The correctness review, one block per issue: **A** accepting an update never saves an expired break (a passed break is kept as it was and no second break is added); **B** excluded start times are never actionable (selection falls back, slider skips them, save refuses them, nothing moves once the shift has started); **C** a fresh clock is used right before saving; **D** an older forecast check is discarded after a save or delete; **E** saved-plan equivalence over every field, and v1 records; **F** an alternative with less data is excluded and unknown hours are scaled out, not counted as calm; **G** offline copies older than 6 hours are flagged |
| `tests/replan.test.ts` (24) | ShiftSafe Replan: not started / finished; completed, current and future hours; only remaining hours judged; whole-hour forecast for the hour in progress; **overnight and midnight**; ending within the hour; passed break assumed taken (no extra break), missed break placed only in the future, break in progress not moved; pause from the next full **IST** hour; fixed shift never rescheduled; flexibility measured from the original request; less-data blocks; missing, expired and stale forecasts; insufficient coverage; the deterministic active-shift demo; server validation of Replan decisions |
| `tests/timezone.test.ts` (1) | **H** the same inputs give identical results with the process timezone set to Asia/Kolkata, America/Los_Angeles, Pacific/Kiritimati and UTC |

## Browser tests (Playwright, `e2e/shiftsafe.spec.ts`)

At **320×568, 375×812, 390×844, 430×932, 768×1024 and 1440×900**:

- the dense-fog demo renders the shift, and the comparison summary shows the main improvement, both times and the
  key numbers (4 → 2 high-concern, 6 → 4 low-visibility, 8 h) **above the bottom navigation on phones**, with the
  details (5 candidate rows) behind "Compare every start time"; "Use suggested shift" moves the selection; the product
  name is readable from 375 px; and **the page never scrolls sideways**;
- Hindi renders and sets `<html lang="hi">` with no sideways scrolling.

Behaviour at 390×844:

- a failed forecast request shows an honest error and no forecast line;
- save → simulate a forecast update → the change report (the break moves from 8:00 to 9:00 am) → accept;
- the missing-data demo refuses to suggest a break or rank start times;
- timeline hours are keyboard navigable and explain the rule crossed;
- the break recommendation has a contrast ratio of at least 4.5:1 (WCAG AA) from the first paint;
- "Already working": no alternative can be chosen and the slider never lands on an unavailable time;
- fixed shift: nothing is moved;
- Replan on the active-shift demo: three options, a confirmation step, cancel changes nothing, confirm saves;
- the overnight demo crosses midnight;
- the Hindi voice briefing shows its sections as text;
- offline: the forecast line says it is not current;
- a forecast older than 6 hours gives no weather advice.

The tests write the screenshots in `docs/screenshots`. They use the labelled demo scenarios so results do not depend on
the weather, and they run with reduced motion.

## Last local run

On macOS with Node 24.11.1: typecheck passed; 146/146 Vitest tests passed; 24/24 Playwright tests passed; the build
succeeded (web JS 424 KB, 141 KB gzipped; API Lambda 41.3 KB; refresh Lambda 8.8 KB; 20 precached files);
`invoke:lambda` succeeded (fog demo: `shift_later` to 08:00–16:00, high-concern hours 4 → 2, v2 plan saved and read
back; active-shift demo: Replan pause option saved and read back; another session got 401); cfn-lint returned no errors
or warnings. The SAM CLI was not installed, so `sam validate` was not run.

## Not covered by automated tests

- Real AWS deployment (see [AWS_DEPLOYMENT.md](AWS_DEPLOYMENT.md)).
- Speech output: voices vary by device and cannot be checked headlessly. The text version of the briefing is checked in Hindi.
- Installing the PWA and going offline on a real phone. The generated service worker was inspected: it registers only the navigation route and excludes `/api/`.
- Browsers other than Chromium.
- Returning to a backgrounded tab: the clock refresh on `visibilitychange` is wired in `useNow`, and the rules it triggers are unit-tested, but the event itself is not simulated in a browser test.
