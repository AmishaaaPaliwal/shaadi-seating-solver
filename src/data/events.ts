// The three functions of a typical Indian wedding, each with its own hall and seating plan,
// all built from one shared guest list.
import type { Party, Rule, Table, Venue } from '../solver/types';
import { sampleVenue, type Wedding } from './sample';

export type EventKey = 'mehendi' | 'sangeet' | 'wedding';

export const EVENTS: { key: EventKey; name: string; who: string; hall: string }[] = [
  { key: 'mehendi', name: 'Mehendi', who: "Bride's side", hall: 'Long tables in the courtyard' },
  { key: 'sangeet', name: 'Sangeet', who: 'Everyone', hall: 'Chair rows facing the stage' },
  { key: 'wedding', name: 'Wedding', who: 'Everyone', hall: 'Round tables around the mandap' },
];

export interface GuestBook {
  parties: Party[];
  rules: Rule[];
}

const doors: Venue['draughts'] = [
  { x: 500, y: 760, label: 'Main door' },
  { x: 1000, y: 700, label: 'Side door' },
  { x: 0, y: 710, label: 'Window' },
];

/** Mehendi: rectangular tables of 10 in a courtyard, the henna stage at the front. */
function mehendiVenue(): Venue {
  const tables: Table[] = [];
  const wc = new Set([1, 4, 9, 12, 21, 24]);
  let n = 1;
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 4; c++, n++)
      tables.push({ id: `T${n}`, label: `Table ${n}`, x: 170 + c * 220, y: 200 + r * 92, seats: 10, wheelchairSpaces: wc.has(n) ? 1 : 0, shape: 'rect' });
  return {
    width: 1000,
    height: 760,
    stage: { x: 360, y: 30, w: 280, h: 74, label: 'Mehendi stage' },
    tables,
    heaters: [
      { x: 26, y: 260 },
      { x: 974, y: 260 },
      { x: 500, y: 128 },
      { x: 26, y: 480 },
      { x: 974, y: 480 },
    ],
    draughts: doors,
  };
}

/** Sangeet: two blocks of chair rows with an aisle down the middle, facing the dance stage. */
function sangeetVenue(): Venue {
  const tables: Table[] = [];
  let n = 1;
  for (let r = 0; r < 12; r++)
    for (const x of [285, 715]) {
      tables.push({ id: `T${n}`, label: `Row ${n}`, x, y: 190 + r * 44, seats: 18, wheelchairSpaces: r % 3 === 0 ? 1 : 0, shape: 'row' });
      n++;
    }
  return {
    width: 1000,
    height: 760,
    stage: { x: 300, y: 30, w: 400, h: 90, label: 'Sangeet stage' },
    tables,
    heaters: [
      { x: 26, y: 220 },
      { x: 974, y: 220 },
      { x: 500, y: 300 },
      { x: 26, y: 470 },
      { x: 974, y: 470 },
    ],
    draughts: doors,
  };
}

/** Build one event's wedding from the shared guest list. */
export function eventWedding(key: EventKey, book: GuestBook): Wedding {
  const parties = key === 'mehendi' ? book.parties.filter((p) => p.side !== 'groom') : book.parties;
  const present = new Set(parties.flatMap((p) => p.guests.map((g) => g.id)));
  const rules = book.rules.filter((r) => present.has(r.a) && present.has(r.b));
  const venue = key === 'mehendi' ? mehendiVenue() : key === 'sangeet' ? sangeetVenue() : sampleVenue();
  return { venue, parties, rules };
}
