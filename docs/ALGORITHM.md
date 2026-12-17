# How ShiftSafe decides

Everything here is deterministic, implemented in `core/` and covered by tests. None of it is a measured risk, a
probability of an accident or a health assessment. The words used in the app ("watch", "needs attention",
"high-concern", "condition score") are planning labels.

## 1. Hour cues (`core/thresholds.ts`)

| Factor | Level 1, "watch" | Level 2, "needs attention" | Source of the cut-off |
|---|---|---|---|
| Visibility | under 1 km | under 200 m | IMD fog categories (dense fog is under 200 m) |
| Feels-like temperature | 10 °C or below | 5 °C or below | App-chosen cue |
| Wind gusts (max in the hour) | 30 km/h or more | 45 km/h or more | App-chosen cue for two-wheelers |
| US AQI | 151 or more ("Unhealthy") | 201 or more ("Very Unhealthy") | US EPA categories |

- **Hour score** = sum of the levels, with visibility counted twice.
- A factor at level 1 or more in **every** hour with data is reported once as **shift-wide** and does not mark each hour.
- **Missing data is unknown, never fine.** An hour is *usable* only if visibility is known and fewer than two factors are missing.

## 2. Break suggestion (`core/analysis.ts`)

- Candidates exclude the first and last hour of the shift and hours already over.
- If fewer than half of the candidates are usable, no break is suggested ("not enough data").
- The break goes in the highest-scoring usable hour. Ties go to the lowest visibility, then the highest PM2.5, then the hour nearest mid-shift.
- If all scores are equal, the break goes mid-shift, unless one hour's visibility is under 1 km and clearly below the shift median.
- **In-progress hour:** if the chosen hour has already started, the break starts at the next 5-minute mark, never in the past (`inProgress: true`).
- **Rider-chosen break:** valid only while its start is not in the past and the whole break fits in the shift (`isBreakValid`). An expired choice falls back to the suggestion.

## 3. Adaptive Shift Optimizer (`core/optimizer.ts`)

**Input:** hourly points, the rider's shift, the break length, the current time and flexibility `F` ∈ {0, 1, 2, 3} hours.
Half hours are not offered: the forecast is hourly, so a 30-minute move could not be assessed accurately.

**Candidates:** every whole-hour offset from −F to +F. Every candidate keeps the same length; only the start moves.

For each candidate:

| Measure | Definition |
|---|---|
| Coverage | share of the shift's hours that are usable |
| High-concern hours | usable hours with a road factor (visibility, cold or wind) at level 2 |
| Low-visibility hours | hours with visibility under 1 km |
| Longest difficult run | longest run of consecutive high-concern hours |
| Worked fraction | 1 for each hour, minus the share of the hour covered by that candidate's own suggested break (a 30-minute break removes half an hour, not the whole hour; the break is assumed to be off the road) |
| **Condition score** | (Σ hour score × worked fraction over usable hours) ÷ (Σ worked fraction over usable hours) × (Σ worked fraction over all hours) + (longest run − 1). Lower is easier. Scaling by usable weight stops a shift with gaps from looking calmer just because fewer hours were scored. |

**Exclusions:**
- `started`: a moved candidate whose start is already in the past.
- `beyond_forecast`: any hour outside the forecast window.
- `insufficient_coverage`: coverage below 0.75.
- `less_data`: coverage below the original's. Such a start time could look calmer only because hours are unknown, so it
  is never ranked or selectable.
- `shift_underway`: the original shift has already begun. Moving it would move completed work into the future, so every
  alternative is excluded and the result is `shift_underway`; Replan (section 5) handles the remaining hours.

Excluded start times are shown as unavailable and cannot be chosen by the shift map, the slider (it skips them), a saved
offset or the save button. The app re-checks this with a fresh clock whenever time advances, when the tab becomes visible
again and immediately before saving.

**Decision:**
1. If the original shift itself has coverage below 0.75 or is outside the forecast → `unreliable_coverage` (no recommendation).
2. If F = 0 → `fixed_shift`.
3. If the original shift has started → `shift_underway`.
4. If no other candidate is eligible → `no_alternatives`.
5. Rank eligible candidates by: **fewer high-concern hours → lower condition score → smaller move → earlier start**.
6. If the best is the original → `keep_best`.
7. Recommend a move only if it avoids **at least one high-concern hour** or lowers the score by **at least 3**. Otherwise → `keep_no_improvement`.
8. Otherwise → `shift_later` or `shift_earlier`, with the hours moved, high-concern hours avoided and low-visibility hours avoided.

The result also lists the hours removed and added, the differences above a minimum size (`core/comparison.ts`), and
the limitations that apply (always: heuristic, city-level, model forecast, hourly resolution, sheltered break, US AQI
rolling average; plus partial coverage when relevant).

The same function runs on the server (for the API response and logs) and in the browser (for the what-if slider), so
both always agree.

## 4. Forecast change detection (`core/forecastChanges.ts`)

A v2 saved plan stores a snapshot: source, scenario, fetch time, each hour's visibility, feels-like, gusts, PM2.5 and
US AQI, the suggested break and the high-concern count (at most 12 hours, validated on the server).

On reopening, the latest forecast for the plan's shift is compared:

| Status | When |
|---|---|
| `legacy_plan` | the plan was saved before v2 (no snapshot) |
| `not_comparable` | simulated vs real, or two different demo families. Simulated data is never compared with real data. |
| `no_newer` | the latest forecast has the same fetch time as the snapshot |
| `changed` | any significant hourly change, a moved break or a different high-concern count |
| `similar` | otherwise |

A change is significant if it crosses a cue level, or: visibility changes by 300 m and 30% or more (when under 5 km);
feels-like by 2 °C; gusts by 10 km/h; PM2.5 by 25 µg/m³ and 25%. Data that disappears is reported as `missing`, never
as an improvement.

## 5. ShiftSafe Replan (`core/replan.ts`)

For a saved shift that has started and not finished. It reuses the optimizer's scoring (`scoreHours`) on the hours that
are left, and only proposes; the app saves nothing until the rider confirms.

- **Hours:** completed hours (ended), the current hour, and future hours. The current hour is judged by its whole-hour
  forecast; no minute-level weather is invented. Completed hours never move.
- **Break state:** `upcoming`, `in_progress`, `taken` (the planned break time is over: assumed taken unless the rider
  says otherwise, so no second break is ever added automatically), `missed` (the rider says so) or `none`.
- **Option 1, keep:** always available.
- **Option 2, move the remaining break:** only if the break is upcoming or missed; the new time comes from the same
  break rule, never in the past, and is not offered if the planned break is already at the best remaining time.
- **Option 3, pause and finish later:** pause from the next full IST hour for 1..F hours and finish that much later. The
  new finish may not be later than the **original** requested end plus F, so a shift already moved by the optimizer has
  less room, and a fixed shift (F = 0) is never rescheduled. A pause block is excluded if it goes beyond the forecast or
  has less usable data. It is suggested only if it avoids a high-concern hour or lowers the score by 3, the same bar as
  the optimizer. The pause replaces any break still to come.
- **No recommendation** when the forecast is missing, more than 6 hours old (non-simulated), or covers under 75% of the
  remaining hours. A stale forecast is labelled. A shift ending within the hour gets no reschedule option.
- The server re-validates a confirmed reschedule: whole-hour pause inside the shift, same working time, finish within
  flexibility, and stamps the decision with server time.

## 6. Demo scenarios (`core/simulate.ts`)

Demo data is defined by IST clock hour, not by shift position, so every candidate start time sees the same simulated
weather. `fog` has dense fog from about 06:00 to 09:00; `fog_update` is the same morning with the fog later and longer;
`overnight` builds fog after midnight; `gaps` removes visibility from 07:00 to 13:00 and all air data. `active` (the
"Shift already underway" demo) is the one exception: the app starts that shift two hours before the current hour, and
dense fog is placed 3–4 hours after the shift start, so Replan always has fog ahead to work with. Demo responses are
always `source: "simulated"`, never call Open-Meteo and never touch the real forecast cache.
