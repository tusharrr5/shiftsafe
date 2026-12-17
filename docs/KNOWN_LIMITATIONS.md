# Known limitations

## Data

- **City-level model forecast.** Each city is one grid point near its centre. Fog is very local (rivers, highways, open land), so real conditions on a rider's route can differ a lot.
- **Visibility comes from global weather models** (Open-Meteo best match for India). Visibility is one of the harder variables to forecast.
- **US AQI, not CPCB.** Open-Meteo does not provide India's National AQI. The app labels the US EPA scale instead of converting it. US AQI uses 24-hour rolling averages for particulates, so hours are compared using hourly PM2.5.
- **Hourly resolution.** Shifts move in whole hours and breaks are placed by the hour (or at the next 5 minutes for an hour in progress).
- **Free-tier terms.** Open-Meteo's free API is for non-commercial use. A commercial version would need a paid plan.

## Method

- The cold and gust cues are app-chosen planning cues, not official limits.
- The condition score is a planning heuristic. It is not an accident probability, a health risk or a safety rating, and it has not been validated against outcomes.
- The optimizer assumes the rider takes the break off the road. It does not know about orders, pay, traffic, platform rules or whether a rider can actually change their start time.
- No places, shelters or routes are suggested.
- **Replan** (for a shift already underway) only offers what the saved plan allows: a pause that finishes no later than
  the original end plus the rider's flexibility. It cannot know whether a platform lets a rider pause. When the planned
  break time has passed, it *assumes* the break was taken unless the rider says otherwise, so it never adds a second
  break by itself. After a rider confirms a pause, Replan records it and offers no further rescheduling for that shift.
- The hour in progress uses its whole-hour forecast; there is no minute-by-minute weather.

## Product

- Three cities only (Ghaziabad, Noida, Delhi).
- No accounts: a saved plan lives with an anonymous token on one device, for 7 days. Clearing browser storage loses it.
- One saved plan per device.
- Quick setup is a shortcut, not a profile: it sets fields that remain editable in Plan and is not remembered.
- Voice briefing depends on the device's speech voices. Many devices have no Hindi voice; the app then shows the text.
- The optional "Ask ShiftSafe" Q&A from the brief (P2) was not built.

## Verification

- **Not deployed to AWS.** The SAM template passes cfn-lint (the SAM CLI was not available, so `sam validate` has not
  been run) and the Lambda bundles run locally, but the deployment, the IAM policy against a real table, outbound access to Open-Meteo from Lambda, cold-start latency, CORS from Amplify and the scheduled refresh have not been tested in AWS.
- The DynamoDB adapter is tested with a stubbed client only.
- Browser tests run in Chromium only. Safari and Firefox were not tested.
- Revalidation when a backgrounded tab returns is wired to `visibilitychange`, `focus` and `pageshow`; it was not tested on a real phone that slept for hours.
- The offline PWA was checked by inspecting the generated service worker, not by installing it on a phone.
- No user testing with riders has been done. There are no usage, accuracy or impact figures.
