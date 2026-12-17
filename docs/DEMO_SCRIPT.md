# ShiftSafe v3 demo

Use a fresh browser profile to avoid overwriting an existing plan. Open [ShiftSafe on AWS](https://main.d3egmt8ynmk18k.amplifyapp.com). Refresh once if an older app shell appears. Keep the simulated label visible. Hide account details and tokens.

| Time | Action | Suggested narration |
|---|---|---|
| 0–12 s | Open Demo → Dense fog | A rider has eight hours of deliveries ahead. If the start time can move, which hours should they work? |
| 12–25 s | Point to the shift and open Compare shifts | The simulated 6 am start includes four high-concern hours. |
| 25–43 s | Drag the Shift Window to 8 am | The comparison previews two fewer high-concern hours. As I drag, Selected moves to 8 am. The rider still gets eight hours. The forecast is city-wide, so conditions on the road can differ. |
| 43–58 s | Save this plan and open Saved | The plan includes a suggested break. We keep a snapshot so the rider can see what changed later. |
| 58–78 s | Open Demo → Forecast changes after saving. Keep my shift, save it, open Saved, simulate an update and review changes. | A new forecast can change the break. The rider decides whether to accept the update. |
| 78–92 s | Switch to Hindi and open Listen on Overview | Riders can read the briefing or hear it before setting off on supported devices. |
| 92–110 s | Open the AWS explanation in the header menu | Amplify hosts the app. API Gateway calls Lambda. DynamoDB holds anonymous plans and a shared forecast cache. Scheduled refresh is off. |

Before uploading, check that the recording is under three minutes and the link works in a signed-out browser.

If time permits, use the Shift already underway demo and save it. In Saved, show the remaining hours, choose a pause and cancel the confirmation to demonstrate rider control.
