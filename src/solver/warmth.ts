import type { Table, Venue } from './types';

/** Below this a table is "draughty": no elders there. */
export const DRAUGHTY = 0.3;
/** At or above this a table counts as "warm". */
export const WARM = 0.66;

export type WarmthBand = 'warm' | 'mild' | 'draughty';

export function warmthBand(w: number): WarmthBand {
  if (w >= WARM) return 'warm';
  if (w < DRAUGHTY) return 'draughty';
  return 'mild';
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Warmth = heat from heaters minus chill from doors/windows, normalised to 0..1
 * across the hall. Tables that already carry a warmth value keep it.
 */
export function computeWarmth(venue: Venue): Venue {
  const raw = venue.tables.map((t) => {
    const heat = venue.heaters.reduce((s, h) => s + Math.exp(-dist(t, h) / 200), 0);
    const chill = venue.draughts.reduce((s, d) => s + Math.exp(-dist(t, d) / 170), 0);
    return heat - 1.3 * chill;
  });
  const min = Math.min(...raw);
  const max = Math.max(...raw);
  const span = max - min || 1;
  const tables: Table[] = venue.tables.map((t, i) => ({
    ...t,
    warmth:
      typeof t.warmth === 'number' ? t.warmth : Math.round(((raw[i] - min) / span) * 100) / 100,
  }));
  return { ...venue, tables };
}
