# ShiftSafe: demo video script (2 min 50 s)

The video must be **under 3 minutes** and must **show where AWS fits**. This script runs 2:50.

**Before recording**

- If you have deployed (see [AWS_DEPLOYMENT.md](AWS_DEPLOYMENT.md)), open the Amplify URL. Otherwise run `npm run dev`, and say on camera that it is running locally on the same code that the Lambda uses. Do not claim a deployment you have not done.
- Use Chrome DevTools device mode at 390×844, or a phone.
- Open these tabs: (1) the app; (2) a terminal with `sam logs --stack-name shiftsafe --region ap-south-1 --name ApiFunction --tail` if deployed, or one ready to run `npm run invoke:lambda` if not; (3) DynamoDB Explore items, if deployed; (4) `template.yaml`.
- In the app: English, Ghaziabad, Tomorrow, Morning (6 am – 2 pm), 30 min break, ±2 h. Remove any saved plan.

| Time | Screen | What you say |
|---|---|---|
| **0:00–0:15** | My shift, real forecast | "Every winter, dense fog cuts visibility across Delhi NCR to tens of metres around sunrise, exactly when delivery riders are on two-wheelers. ShiftSafe helps a rider plan their shift around winter." |
| **0:15–0:35** | Point at the data line, headline and metric tiles | "No login, no phone number, no GPS. Just a city and a shift. This is a real Open-Meteo model forecast, fetched at this time in IST. Air quality is on the US AQI scale, and the app says so: it is not India's CPCB index." |
| **0:35–0:55** | Tap **Demo → Dense fog**. Point at the SIMULATED chip and banner. | "Fog doesn't always appear on cue, so this is a clearly labelled simulation. Dense fog around 8 am: visibility about 60 metres. And here is the new part: starting two hours later keeps my eight-hour shift and avoids two high-concern hours." |
| **0:55–1:25** | **Compare** tab: the shift map, then drag the slider, then the cards and "What changes" | "This is the Adaptive Shift Optimizer. Each row is a start time I could choose, each cell an hour: red is high concern. I can drag the what-if slider. The two cards compare my original shift with the suggestion: same working time, high-concern hours from four to two, and the break moves from 8 to 9. It only suggests a move if it really helps, and it never treats missing data as calm." |
| **1:25–1:40** | Tap **Use suggested shift**, then **Save this plan** | "I take the suggestion and save it. It is stored under an anonymous session, with a small snapshot of the forecast." |
| **1:40–2:00** | **Saved** → **Simulate forecast update** → the change report → **Update my plan** | "Forecasts change. When I reopen my plan, ShiftSafe compares the new forecast hour by hour: visibility at 10 am has dropped, and my suggested break has moved. One tap updates the plan. Simulated data is never compared with a real forecast." |
| **2:00–2:15** | **My shift** → timeline: tap an hour, then **Listen to my shift**, then **हिंदी** | "Tap any hour to see the exact rule it crossed: under 200 metres is the IMD dense-fog range. It can read a short briefing aloud, in Hindi too, but only when you press play, and it reminds you not to use the phone while riding." |
| **2:15–2:40** | `template.yaml` → logs (live `sam logs`, or `npm run invoke:lambda`) → DynamoDB items if deployed | "Here's AWS. One SAM template: API Gateway HTTP API with throttling, a Node.js Lambda on Graviton running the same optimizer, and a DynamoDB table holding sessions as SHA-256 hashes, saved plans and a shared forecast cache, all with TTLs. A second Lambda, on an EventBridge Scheduler rule, can pre-warm the cache every 15 minutes with a lock. It ships disabled. Each function can only get, put and delete items in this one table." |
| **2:40–2:50** | Footer and README test section | "101 unit tests and 16 browser tests across six screen sizes. Weather by Open-Meteo, air quality from Copernicus CAMS. ShiftSafe is a planning aid, not a safety guarantee. Thanks!" |

**Tips**

- If you have not deployed, change the 2:15 line to "the stack is defined here and the Lambda bundle runs locally". Never show or describe a deployment that did not happen.
- If the real forecast shows a foggy hour on recording day, open with it. It is stronger than the simulation.
- Record at 1080p with the browser zoomed to about 110%.
- Upload as Public or Unlisted, and check that the link works in a signed-out browser.
