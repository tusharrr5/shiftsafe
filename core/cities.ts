import type { CityId } from './types.js';

export interface City {
  id: CityId;
  name: string;
  nameHi: string;
  /** City-level reference point (not the rider's location). Rounded to 2 decimals. */
  latitude: number;
  longitude: number;
}

/** We only ever query these fixed city points: no rider GPS is collected or sent. */
export const CITIES: Record<CityId, City> = {
  ghaziabad: { id: 'ghaziabad', name: 'Ghaziabad', nameHi: 'गाज़ियाबाद', latitude: 28.67, longitude: 77.45 },
  noida: { id: 'noida', name: 'Noida', nameHi: 'नोएडा', latitude: 28.54, longitude: 77.39 },
  delhi: { id: 'delhi', name: 'Delhi', nameHi: 'दिल्ली', latitude: 28.61, longitude: 77.21 },
};

export function isCityId(v: unknown): v is CityId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(CITIES, v);
}
