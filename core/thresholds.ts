import type { Factor, Level } from './types.js';

/**
 * Transparent, documented thresholds. These are planning cues chosen for this app,
 * not medical or official safety limits. Sources for the categories are listed in README.
 *
 * - Visibility: IMD fog categories — dense fog is visibility below 200 m; fog/mist
 *   generally means visibility below 1 km.
 * - Air: US EPA AQI category boundaries (151+ "Unhealthy", 201+ "Very Unhealthy").
 *   Open-Meteo's us_aqi uses a 24-hour rolling average for particulate matter.
 * - Cold: "feels like" (apparent) temperature at or below 10 °C / 5 °C — app-chosen cues.
 * - Wind: gusts at or above 30 km/h / 45 km/h — app-chosen cues for two-wheelers.
 */
export const THRESHOLDS = {
  visibility: { watch: 1000, attention: 200 }, // metres, value BELOW threshold
  cold: { watch: 10, attention: 5 }, // °C apparent, value AT OR BELOW threshold
  wind: { watch: 30, attention: 45 }, // km/h gust, value AT OR ABOVE threshold
  air: { watch: 151, attention: 201 }, // US AQI, value AT OR ABOVE threshold
} as const;

/** Visibility affects riding most directly, so it counts double in relative comparisons. */
export const FACTOR_WEIGHT: Record<Factor, number> = { visibility: 2, cold: 1, wind: 1, air: 1 };

export function levelFor(factor: Factor, value: number): { level: Level; threshold: number } {
  const t = THRESHOLDS[factor];
  if (factor === 'visibility') {
    if (value < t.attention) return { level: 2, threshold: t.attention };
    if (value < t.watch) return { level: 1, threshold: t.watch };
    return { level: 0, threshold: t.watch };
  }
  if (factor === 'cold') {
    if (value <= t.attention) return { level: 2, threshold: t.attention };
    if (value <= t.watch) return { level: 1, threshold: t.watch };
    return { level: 0, threshold: t.watch };
  }
  if (value >= t.attention) return { level: 2, threshold: t.attention };
  if (value >= t.watch) return { level: 1, threshold: t.watch };
  return { level: 0, threshold: t.watch };
}

/** US EPA AQI category for display, using the EPA's own category names. */
export function usAqiCategory(aqi: number):
  | 'good' | 'moderate' | 'usg' | 'unhealthy' | 'very_unhealthy' | 'hazardous' {
  if (aqi <= 50) return 'good';
  if (aqi <= 100) return 'moderate';
  if (aqi <= 150) return 'usg';
  if (aqi <= 200) return 'unhealthy';
  if (aqi <= 300) return 'very_unhealthy';
  return 'hazardous';
}
