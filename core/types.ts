/** Shared types used by the API (local + Lambda) and the web app. */

export type CityId = 'ghaziabad' | 'noida' | 'delhi';

/** live = real Open-Meteo data fetched for this request (or a fresh cache of it). */
export type DataSource = 'live' | 'cache' | 'stale' | 'simulated';

/**
 * live = real Open-Meteo forecast. Everything else is deterministic SIMULATED demo data:
 * normal winter morning, dense fog, a later "revision" of the fog forecast (to demo change
 * detection), missing data, and an overnight shift with fog after midnight.
 */
export type Scenario = 'live' | 'normal' | 'fog' | 'fog_update' | 'gaps' | 'overnight' | 'active';
export const SCENARIOS: Scenario[] = ['live', 'normal', 'fog', 'fog_update', 'gaps', 'overnight', 'active'];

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
  /** True when the hour was already in progress, so the break starts at the next 5-minute mark, not in the past. */
  inProgress: boolean;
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
  /**
   * Hourly points covering the shift ± 3 h, so the client can re-run the optimizer and
   * what-if comparisons locally without another request.
   */
  points: HourPoint[];
  optimizer: OptimizerResult;
  generatedAt: string;
}

/* ---------------- Adaptive Shift Optimizer ---------------- */

export type FlexHours = 0 | 1 | 2 | 3;

/**
 * Why a start time cannot be chosen:
 * started: it would already have begun · beyond_forecast: outside the forecast window ·
 * insufficient_coverage: under 75% usable data · less_data: less usable data than the original
 * (so it could look calmer only because hours are unknown) · shift_underway: the original shift has
 * begun, and completed work must never move into the future (use Replan instead).
 */
export type CandidateExclusion = 'started' | 'beyond_forecast' | 'insufficient_coverage' | 'less_data' | 'shift_underway';

export interface CandidateResult {
  /** Whole hours relative to the requested start (negative = earlier). */
  offsetHours: number;
  shift: ShiftSpec;
  start: string;
  end: string;
  isOriginal: boolean;
  /** Hours where visibility, feels-like or gusts reach the "needs attention" level. */
  highConcernHours: number;
  /** Hours with visibility below 1 km. */
  lowVisibilityHours: number;
  /** Longest run of consecutive high-concern hours. */
  longestDifficultRun: number;
  /** Share (0–1) of hours with enough data to score. */
  coverage: number;
  /** Planning heuristic (not a risk %): lower is better. Scaled to full shift length. */
  conditionScore: number;
  minVisibilityM: number | null;
  minApparentC: number | null;
  maxGustKmh: number | null;
  meanPm25: number | null;
  breakSuggestion: BreakSuggestion;
  /** Per-hour road-condition level (visibility, feels-like, gusts) for the shift map; 'na' = not enough data. */
  cellLevels: Record<string, Level | 'na'>;
  eligible: boolean;
  excludedReason: CandidateExclusion | null;
}

export type OptimizerExplanation =
  | { code: 'shift_later' | 'shift_earlier'; hours: number; avoidedHigh: number; avoidedLowVis: number; scoreDrop: number }
  | { code: 'keep_no_improvement' | 'keep_best' | 'fixed_shift' | 'unreliable_coverage' | 'no_alternatives' | 'shift_underway' };

export type Limitation =
  | 'city_level' | 'model_forecast' | 'hourly_resolution' | 'sheltered_break_assumed'
  | 'air_rolling_average' | 'partial_coverage' | 'heuristic_not_risk';

export interface Difference {
  metric: 'highConcernHours' | 'lowVisibilityHours' | 'minVisibilityM' | 'minApparentC' | 'maxGustKmh' | 'meanPm25' | 'breakStart';
  from: number | string | null;
  to: number | string | null;
  better: boolean | null;
}

export interface OptimizerResult {
  flexHours: FlexHours;
  original: CandidateResult;
  recommended: CandidateResult;
  candidates: CandidateResult[];
  changedHours: { removed: string[]; added: string[] };
  differences: Difference[];
  explanation: OptimizerExplanation;
  limitations: Limitation[];
  reliable: boolean;
}

/* ---------------- Saved plans + forecast change detection ---------------- */

export interface SnapshotHour {
  time: string;
  visibilityM: number | null;
  apparentC: number | null;
  gustKmh: number | null;
  pm25: number | null;
  usAqi: number | null;
}

/** The minimum forecast summary stored with a plan, to detect later changes. */
export interface ForecastSnapshot {
  source: DataSource;
  scenario: Scenario;
  fetchedAt: string;
  hours: SnapshotHour[];
  suggestedBreakStart: string | null;
  highConcernHours: number;
}

/** A rider-confirmed change to a shift that was already underway (ShiftSafe Replan). */
export interface ReplanDecision {
  /** When the rider confirmed it (ISO instant). */
  decidedAt: string;
  choice: 'adjust_break' | 'reschedule';
  /** reschedule only: the rider stops at pauseStart and resumes pauseHours later. */
  pauseStart?: string;
  pauseHours?: number;
  resumeAt?: string;
  newEnd?: string;
}

export interface SavedPlan {
  cityId: CityId;
  scenario: Scenario;
  /** The shift the rider chose to work (may be an optimizer alternative). */
  shift: ShiftSpec;
  breakStart: string;
  breakMinutes: number;
  savedAt: string;
  /** v2 fields — absent on plans saved by v1. */
  version?: 2;
  originalShift?: ShiftSpec;
  flexHours?: FlexHours;
  snapshot?: ForecastSnapshot;
  /** Set when the rider confirmed a Replan change during the shift. */
  replan?: ReplanDecision;
}

export interface HourChange {
  time: string;
  factor: 'visibility' | 'cold' | 'wind' | 'air';
  from: number | null;
  to: number | null;
  direction: 'worse' | 'better' | 'missing' | 'available';
}

export interface ForecastChangeReport {
  status: 'not_comparable' | 'legacy_plan' | 'no_newer' | 'similar' | 'changed';
  reason: 'simulated_vs_live' | 'different_scenario' | null;
  savedFetchedAt: string | null;
  latestFetchedAt: string;
  changes: HourChange[];
  breakMove: { from: string | null; to: string | null } | null;
  highConcernFrom: number | null;
  highConcernTo: number;
}
