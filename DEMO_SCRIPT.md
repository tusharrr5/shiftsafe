# ShiftSafe: demo video script (2 min 40 s)

Hackathon rule: the video must be **under 3 minutes**, and it must **show where AWS fits**. This script is 2:40, so you
have 20 s of slack.

**Before recording**
- Deploy (README → *Deploy to AWS*) and open the Amplify URL on your phone, or in Chrome DevTools device mode (iPhone 12/13, 390×844).
- Open these tabs: (1) the app, (2) a terminal running `sam logs --stack-name shiftsafe --region ap-south-1 --name ApiFunction --tail`, (3) DynamoDB → your table → *Explore items*, (4) `template.yaml` in your editor.
- Set the app to **English**, **Ghaziabad**, **Tomorrow → Morning (6 am–2 pm)**, **Real forecast**, 30 min break. Remove any old saved break.
- If you record before deploying, run `npm run dev` and say "running locally on the same code"; in that case, show the AWS parts using `npm run invoke:lambda` and the template.

---

| Time | Screen | What you say |
|---|---|---|
| **0:00–0:15** | App home on the phone view | "Every winter, dense fog cuts visibility across Delhi NCR to tens of metres around sunrise, the same hours delivery riders are out on two-wheelers. ShiftSafe is a winter shift planner that tells a rider *which hour* of their shift needs attention, and when to take a break." |
| **0:15–0:35** | Tap **Ghaziabad**, **Tomorrow**, **Morning**. Scroll to the data line and summary. | "I pick my city and my shift. No login, no phone number, no GPS: just the city. This is a real Open-Meteo model forecast, and you can see exactly when it was fetched, in IST. Here, air quality is 'Very Unhealthy' on the *US* AQI scale for the whole shift. We label the scale; it isn't India's CPCB index." |
| **0:35–0:55** | Scroll the **Hour by hour** timeline; tap an amber or red hour to open **Why**. | "Every hour shows visibility, feels-like temperature, gusts and PM2.5. Tap an hour and it tells you the exact rule it crossed. Visibility under 200 metres is the IMD dense-fog range. No black box." |
| **0:55–1:15** | **Suggested break** card → tap **Save this break** → pull to refresh / reload. | "ShiftSafe compares each hour with the rest of *your* shift and suggests pausing in the worst one, never the first or last hour. I save it… refresh… and it's still here. It's stored under an anonymous random session." |
| **1:15–1:40** | Tap **Demo: dense fog**. Point at the striped **SIMULATED** banner, then the break card. | "Fog doesn't always cooperate with a recording, so here's a clearly marked simulated scenario. Watch the advice change: without fog it suggested 7 am. With dense fog it moves to 8 am, because visibility drops to 60 metres against 750 typical for the shift. Simulated data is never shown as a forecast." |
| **1:40–1:50** | Tap **Demo: missing data**, then tap **हिंदी**. | "If data is missing, it says so, and it refuses to suggest a break rather than guess. And the whole app works in Hindi." |
| **1:50–2:20** | **AWS.** Split screen: `template.yaml` → terminal with `sam logs --tail` (tap Refresh in the app so a log line appears) → DynamoDB *Explore items* showing `PLAN#…` with your saved break and a `ttl`. | "Here's AWS. One SAM template: an API Gateway HTTP API with throttling, a single Node.js Lambda on Graviton, and a DynamoDB table. When I tap Refresh, you can see the Lambda log the request live in CloudWatch. And this is my saved break in DynamoDB, keyed by a SHA-256 hash of the session token, never the token itself, with a TTL so it deletes itself after 7 days. The same table caches each city's forecast for 20 minutes to respect Open-Meteo's free-tier terms. The Lambda can only Get, Put and Delete items in this one table." |
| **2:20–2:40** | Back to the app's footer (attribution + disclaimer), then the README test list. | "It's tested: 63 tests covering normal, foggy, missing-data and overnight shifts, stale data, and session isolation. Weather data is by Open-Meteo, air quality from Copernicus CAMS. ShiftSafe is a planning aid, not a safety guarantee. Built with AWS SAM, Lambda and DynamoDB. Thanks!" |

**Tips**
- Record at 1080p and zoom the browser to about 110% so the text is readable on YouTube.
- If the real forecast shows a foggy hour on recording day, show it first. It's a stronger opening than the simulation.
- Upload as **Public or Unlisted**, and check that the link opens in a signed-out browser.
