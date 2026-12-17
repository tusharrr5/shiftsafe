# ShiftSafe: submission writeup

**Problem.** Each winter, dense fog in Delhi NCR drops visibility to tens of metres around sunrise, while it is coldest
and the air is at its worst. Delivery riders work through those hours on two-wheelers. Weather apps give a daily
summary; a rider needs to know *which hour of my shift* is worst, *why*, and *when to take a break*.

**What we built.** A mobile-first, English/Hindi web app. A rider picks Ghaziabad, Noida or Delhi and a shift
(overnight shifts work too). They get an hour-by-hour timeline of visibility, feels-like temperature, gusts and PM2.5 /
US AQI. Each flagged hour explains the exact rule it crossed (e.g. "below 200 m, the IMD dense-fog range"). ShiftSafe
suggests a break in the worst hour relative to the rest of the shift, and the rider can save it. It is honest about
data: IST fetch times, stale-data warnings, "No data" instead of guesses, and clearly marked simulated demo scenarios.
There are no logins, names, phone numbers or GPS.

**Where AWS fits.** One AWS SAM template: **API Gateway HTTP API** (CORS and throttling) → one **Lambda** (Node.js 22,
arm64) → one **DynamoDB** table (on-demand, TTL) holding anonymous sessions (stored as SHA-256 hashes), saved breaks,
and a 20-minute shared forecast cache that keeps us within Open-Meteo's free-tier terms. The IAM role allows only
GetItem, PutItem and DeleteItem on that table. Logs go to CloudWatch with 7-day retention. The same core code runs
locally with a file-based storage adapter, so `npm run dev` needs no AWS credentials.

**Quality.** 63 automated tests cover normal, foggy, missing-data and overnight shifts, stale and timeout handling, and
session isolation. Typecheck, tests and the production build all pass; the template passes cfn-lint.

**Data.** Weather data by Open-Meteo.com (CC BY 4.0). Air quality: Open-Meteo using Copernicus CAMS forecasts.
