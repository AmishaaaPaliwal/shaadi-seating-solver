// The guest-facing "Find my table" directory. Shared by the browser and the AWS Lambda.
import type { Table, Venue } from './solver/types';

export interface DirGuest {
  /** name */
  n: string;
  /** family / party name */
  f: string;
  /** table id */
  t: string;
}

export interface Directory {
  id: string;
  title: string;
  event: string;
  updatedAt: string;
  venue: Pick<Venue, 'width' | 'height' | 'stage' | 'draughts'> & {
    tables: Pick<Table, 'id' | 'label' | 'x' | 'y' | 'seats' | 'shape'>[];
  };
  guests: DirGuest[];
}

export interface FindMatch extends DirGuest {
  tableLabel: string;
  /** other families at the same table */
  with: string[];
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();

/** Guests whose name or family contains every word typed. Needs at least 2 letters. */
export function searchDirectory(dir: Directory, q: string, limit = 8): FindMatch[] {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (words.join('').length < 2) return [];
  const label = new Map(dir.venue.tables.map((t) => [t.id, t.label]));
  const out: FindMatch[] = [];
  for (const g of dir.guests) {
    const hay = norm(`${g.n} ${g.f}`);
    if (!words.every((w) => hay.includes(w))) continue;
    const fams = new Set(dir.guests.filter((x) => x.t === g.t && x.f !== g.f).map((x) => x.f));
    out.push({ ...g, tableLabel: label.get(g.t) ?? g.t, with: [...fams].slice(0, 4) });
    if (out.length >= limit) break;
  }
  return out;
}

export const MAX_DIRECTORY_BYTES = 350_000;
