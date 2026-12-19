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

export const norm = (s: string) =>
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

// ---- guest seat-change requests ---------------------------------------------
export interface MoveRequest {
  /** request id */
  rid: string;
  /** guest name and family, exactly as published */
  n: string;
  f: string;
  /** table they say they are at now */
  to: string;
  note?: string;
  at: string;
}

/** A guest's move request is only accepted for a published name and a real table. */
export function validMove(dir: Directory, n: string, f: string, to: string): string | null {
  if (!dir.guests.some((g) => g.n === n && g.f === f)) return 'That name is not on the guest list';
  if (!dir.venue.tables.some((t) => t.id === to)) return 'No such table';
  return null;
}

// ---- guest assistant fallback (no AI) ----------------------------------------
const FILLER = new Set(
  'where is are am i my me the a an of at to sit sits sitting seated table tables which what who find please can you tell show family familys ka ki ke mera meri hai hain kahan kidhar baitha baithi baithe naam main hum ham kaha dhundo batao bata do hello hi namaste ji wala wali'.split(
    ' ',
  ),
);

/** Answers "where is X sitting?" without an AI model, by looking up the names it mentions. */
export function ruleAnswer(dir: Directory, text: string): { reply: string; matches: FindMatch[] } {
  const words = norm(text)
    .split(/\s+/)
    .filter((w) => w.length > 1 && !FILLER.has(w));
  if (!words.length)
    return {
      reply: `Namaste! Tell me a name and I'll find their table at the ${dir.event}. For example: "Where is Nani Savitri sitting?"`,
      matches: [],
    };
  let matches = searchDirectory(dir, words.join(' '), 6);
  if (!matches.length) {
    const seen = new Set<string>();
    for (const w of words)
      for (const m of searchDirectory(dir, w, 4))
        if (!seen.has(m.n + m.f) && seen.size < 6) {
          seen.add(m.n + m.f);
          matches.push(m);
        }
  }
  matches = matches.slice(0, 6);
  if (!matches.length) return { reply: `I couldn't find "${words.join(' ')}" on the guest list. Try just a first name, like "Anjali".`, matches };
  const lines = matches.map((m) => `${m.n} (${m.f}) is at ${m.tableLabel}.`);
  return { reply: lines.join('\n'), matches };
}
