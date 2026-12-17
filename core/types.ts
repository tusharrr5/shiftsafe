/** Shared types used by the API (local + Lambda) and the web app. */

export type CityId = 'ghaziabad' | 'noida' | 'delhi';

/** live = real Open-Meteo data fetched for this request (or a fresh cache of it). */
export type DataSource = 'live' | 'cache' | 'stale' | 'simulated';

export type Scenario = 'live' | 'fog' | 'gaps';

/**
 * One forecast hour. `time` is IST wall-clock, "YYYY-MM-DDTHH:00" (Asia/Kolkata, UTC+05:30).
 * Every value may be null: missing data is never filled in or guessed.
 */
export interface HourPoint {
  time: string;
  temperatureC: number | null;
  apparentC: number | null;
  visibilityM: number | null;
  windKmh: number | null;
  gustKmh: number | null;
  humidityPct: number | null;
  pm25: number | null;
  pm10: number | null;
  usAqi: number | null;
}

export interface ForecastBundle {
  cityId: CityId;
  points: HourPoint[];
  /** When the upstream data was fetched (ISO 8601 UTC). */
  fetchedAt: string;
  source: DataSource;
  weatherAvailable: boolean;
  airAvailable: boolean;
  /** Machine-readable notes, translated by the client (e.g. "air_unavailable"). */
  notes: string[];
}

export interface ShiftSpec {
  /** IST calendar date the shift starts on, YYYY-MM-DD. */
  date: string;
  /** 0–23, IST. */
  startHour: number;
  /** 1–12 hours. Shifts may cross midnight. */
  durationHours: number;
}

export type Factor = 'visibility' | 'cold' | 'wind' | 'air';
export type Level = 0 | 1 | 2;

export interface Reason {
  factor: Factor;
  level: Level;
  value: number;
  threshold: number;
}

export interface HourAssessment {
  time: string;
  point: HourPoint;
  level: Level;
  /** Weighted sum used for relative comparison. Visibility counts double. */
  score: number;
  reasons: Reason[];
  missing: Factor[];
  isPast: boolean;
}

export interface Comparison {
  factor: Factor;
  hourValue: number;
  shiftMedian: number;
}

export type BreakKind = 'worst_conditions' | 'mid_shift' | 'none';

export interface BreakSuggestion {
  kind: BreakKind;
  /** IST "YYYY-MM-DDTHH:MM", null when kind = none. */
  start: string | null;
  end: string | null;
  minutes: number;
  /** Why this hour, versus the rest of the shift. */
  comparisons: Comparison[];
  /** Code explaining a none/mid_shift outcome. */
  note: 'similar_conditions' | 'insufficient_data' | 'shift_over' | 'short_shift' | null;
}

export interface ShiftAnalysis {
  shift: ShiftSpec;
  shiftStart: string;
  shiftEnd: string;
  hours: HourAssessment[];
  attentionCount: number;
  missingHours: number;
  suggestion: BreakSuggestion;
  /** Factors at watch level or worse in every hour with data: shown once, not per hour. */
  shiftWide: Factor[];
  /** Per-hour level counting only factors that are NOT shift-wide (what makes the hour stand out). */
  standout: Record<string, Level>;
}

export interface ForecastResponse {
  city: { id: CityId; name: string; nameHi: string };
  scenario: Scenario;
  data: Omit<ForecastBundle, 'points'>;
  analysis: ShiftAnalysis;
  /** Fog demo only: the same shift's advice without the simulated fog, for comparison. */
  baseline?: BreakSuggestion;
  generatedAt: string;
}

export interface SavedPlan {
  cityId: CityId;
  scenario: Scenario;
  shift: ShiftSpec;
  breakStart: string;
  breakMinutes: number;
  savedAt: string;
}
