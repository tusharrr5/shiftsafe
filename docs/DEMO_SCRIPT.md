# ShiftSafe: demo scripts

Two versions: a **60-second pitch** and a **165-second demo** (2:45, under the 3-minute limit). Both use the clearly
labelled simulated winter morning, so the result does not depend on the weather on recording day. Every number you say
below is what the app shows for that simulation. Do not add figures the app does not show.

**Before recording**

- If you have deployed (see [AWS_DEPLOYMENT.md](AWS_DEPLOYMENT.md)), open the Amplify URL. If not, run `npm run dev`
  and say it is running locally on the same code the Lambda uses. **Never show or describe a deployment that did not happen.**
- Chrome DevTools device mode at 390×844, or a real phone. Browser zoom about 110%, record at 1080p.
- Tabs: (1) the app; (2) a terminal with `sam logs --stack-name shiftsafe --region ap-south-1 --name ApiFunction --tail`
  if deployed, or ready to run `npm run invoke:lambda` if not; (3) DynamoDB → Explore items, if deployed; (4) `template.yaml`.
- In the app: English, Ghaziabad, quick setup **Flexible**. Remove any saved plan.

## 60-second pitch

| Time | Screen | What you say |
|---|---|---|
| 0:00–0:10 | My shift | "Every winter, dense fog cuts visibility across Delhi NCR around sunrise, exactly when delivery riders are on two-wheelers. ShiftSafe helps them plan around it." |
| 0:10–0:25 | Demo → **Dense fog** | "This is a labelled simulation of a foggy morning in Ghaziabad. An 8-hour shift from 6 am runs straight into fog under 200 metres at 8 am." |
| 0:25–0:40 | **Compare** tab, summary only | "If the rider can start up to two hours later, ShiftSafe finds 8 am to 4 pm: the same eight hours, two fewer high-concern hours, four instead of six low-visibility hours. It only suggests a move that really helps." |
| 0:40–0:50 | Saved → Simulate forecast update | "Forecasts change. ShiftSafe rechecks a saved plan hour by hour and asks before changing anything." |
| 0:50–1:00 | `template.yaml` | "It runs on API Gateway, Lambda and DynamoDB, with no login and no personal data. It is a planning aid, not a safety guarantee." |

## 165-second demo (2:45)

| Time | Step | Screen | What you say |
|---|---|---|---|
| 0:00–0:12 | 1. Ghaziabad | My shift, Ghaziabad chip | "Every winter, dense fog cuts visibility across Delhi NCR around sunrise. ShiftSafe helps a delivery rider plan their shift around it. No login, no phone number, no GPS: just a city." |
| 0:12–0:25 | 2. 8-hour shift | Quick setup **Flexible**; point at 6:00 am – 2:00 pm | "One optional question: is my shift fixed, flexible, or already underway? I'm flexible. My shift is 6 am to 2 pm, eight hours." |
| 0:25–0:40 | 3. Fog | Demo → **Dense fog**; point at the SIMULATED chip and banner, then the headline | "This is a clearly labelled simulated winter morning, never presented as live weather. Dense fog around 8 am, visibility about 60 metres." |
| 0:40–0:55 | 4. Difficult hours | Scroll to the timeline, tap 8 am | "Hour by hour: tap any hour to see the exact rule it crossed. Under 200 metres is the dense-fog range. Missing data is shown as missing, never as calm." |
| 0:55–1:10 | 5. Optimizer alternative | **Compare** tab: the summary | "The optimizer compares every start time I allowed. The most important result is first: two fewer high-concern hours by starting at 8 am instead of 6." |
| 1:10–1:20 | 6. Same duration | Point at the two time rows and "8 h unchanged" | "The working time stays the same. ShiftSafe never assumes I can work longer." |
| 1:20–1:35 | 7. Measurable differences | The before/after strip and the three numbers; open "Compare every start time" | "Before and after, hour by hour: high-concern hours from four to two, low-visibility hours from six to four. These are counts of forecast hours, not accident or medical percentages. Times that have started or lack data are marked unavailable and can't be chosen." |
| 1:35–1:45 | 8. Save | **Use suggested shift** → **Save this plan** | "I take the suggestion and save it, under an anonymous session, with a snapshot of the forecast." |
| 1:45–2:00 | 9. Forecast changes | **Saved** → **Simulate forecast update** | "Later, the forecast changes. ShiftSafe compares the new forecast with the snapshot: visibility at 10 am has dropped, and the suggested break moves from 8 to 9." |
| 2:00–2:10 | 10. Reassess | **Update my plan** | "Nothing changes until I confirm. A break that has already passed is never moved, and no extra break is added." |
| 2:10–2:22 | 11. Hindi voice | **My shift** → **हिंदी** → **मेरी शिफ्ट सुनें** | "The whole app works in Hindi. The briefing reads five short sections aloud: the shift, the main concern, the break, the schedule change and the updated forecast. It only plays when you press it, and says not to use it while riding." |
| 2:22–2:40 | 12. AWS | `template.yaml` → logs → DynamoDB (if deployed) | "On AWS: one SAM template. API Gateway HTTP API with throttling, a Node.js Lambda on Graviton running the same optimizer, and DynamoDB with TTLs for hashed sessions, plans and a shared forecast cache. A scheduled refresh ships disabled. Each function can only get, put and delete items in one table." *(Not deployed? Say: "The stack is defined here, and the built Lambda bundle runs locally.")* |
| 2:40–2:45 | Close | Footer | "Weather by Open-Meteo, air quality from Copernicus CAMS. ShiftSafe is a planning aid, not a safety guarantee." |

**Optional extra (for a longer cut):** Demo → **Shift already underway** → Save → Saved. ShiftSafe Replan shows elapsed
and remaining time and three options: keep the schedule, move the remaining break, or pause and finish later within the
rider's flexibility. Each change needs a confirmation.

**Tips**

- If the real forecast shows a foggy hour on recording day, open with it. It is stronger than the simulation.
- Upload as Public or Unlisted, and check that the link works in a signed-out browser.
