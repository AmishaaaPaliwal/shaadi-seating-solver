import type { Assignment, Guest, Party, Table, Venue } from '../solver/types';

export const TABLE_R = 27;
export const SEAT_RING = 40; // distance from table centre to seat centre
export const SEAT_R = 8;
export const LOBBY_H = 206; // entrance strip below the hall where unseated guests wait

/** seat index per guest, per table: guestId -> seat index */
export type SeatMap = Map<string, number>;

export function seatXY(t: Table, i: number) {
  const a = (i / t.seats) * Math.PI * 2 - Math.PI / 2;
  return { x: t.x + Math.cos(a) * SEAT_RING, y: t.y + Math.sin(a) * SEAT_RING, angle: a };
}

/** Where a guest waits before being seated: a grid in the lobby below the hall. */
export function lobbyXY(venue: Venue, i: number, total: number) {
  const cols = Math.min(56, Math.max(20, Math.ceil(total / 5)));
  const gap = (venue.width - 80) / cols;
  const col = i % cols;
  const row = Math.floor(i / cols);
  return { x: 40 + col * gap + gap / 2, y: venue.height + 62 + row * 17 };
}

/**
 * Give every seated guest a seat index around their table. Guests who stay at the same
 * table keep their seat (so nobody jumps around needlessly); newcomers sit next to
 * their family where possible.
 */
export function assignSeats(
  prev: SeatMap,
  prevAssignment: Assignment,
  assignment: Assignment,
  tables: Table[],
  partyOf: Map<string, Party>,
): SeatMap {
  const out: SeatMap = new Map();
  const byTable = new Map<string, string[]>();
  for (const [gid, tid] of Object.entries(assignment)) {
    if (!byTable.has(tid)) byTable.set(tid, []);
    byTable.get(tid)!.push(gid);
  }
  for (const t of tables) {
    const gids = byTable.get(t.id) ?? [];
    const taken = new Array<string | null>(t.seats).fill(null);
    const newcomers: string[] = [];
    for (const gid of gids) {
      const s = prev.get(gid);
      if (prevAssignment[gid] === t.id && s !== undefined && s < t.seats && !taken[s]) {
        taken[s] = gid;
        out.set(gid, s);
      } else newcomers.push(gid);
    }
    newcomers.sort((a, b) => (partyOf.get(a)?.id ?? '').localeCompare(partyOf.get(b)?.id ?? ''));
    for (const gid of newcomers) {
      const party = partyOf.get(gid)?.id;
      let pick = -1;
      // next to a family member if a neighbouring seat is free
      for (let s = 0; s < t.seats && pick < 0; s++) {
        const who = taken[s];
        if (!who || partyOf.get(who)?.id !== party) continue;
        for (const d of [1, -1, 2, -2]) {
          const n = (s + d + t.seats) % t.seats;
          if (!taken[n]) {
            pick = n;
            break;
          }
        }
      }
      if (pick < 0) pick = taken.findIndex((x) => !x);
      if (pick < 0) continue; // over capacity: cannot happen with a valid plan
      taken[pick] = gid;
      out.set(gid, pick);
    }
  }
  return out;
}

export function guestKind(g: Guest) {
  if (g.wheelchair) return 'wc';
  if (g.elder) return 'elder';
  if (g.child) return 'child';
  return 'adult';
}

export function initials(name: string) {
  const parts = name.replace(/\(.*\)/, '').trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

/** Short display name for labels around a table: "Rakesh C." */
export function shortName(name: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(' ')} ${parts[parts.length - 1][0]}.`;
}
