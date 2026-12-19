import type { Assignment, Guest, Party, Rule, Table } from '../solver/types';
import { DRAUGHTY } from '../solver/warmth';

export interface DropVerdict {
  level: 'ok' | 'warn' | 'bad' | 'same';
  title: string;
  reasons: { ok: boolean; text: string }[];
}

export interface DropContext {
  guestById: Map<string, { g: Guest; party: Party }>;
  tables: Map<string, Table>;
  assignment: Assignment;
  rules: Rule[];
}

const num = (tid: string) => tid.replace(/^T/, '');

/**
 * What happens if guest `gid` is dropped at `tableId` (swapping with `swapWith` if given)?
 * Mirrors the solver's hard rules so the table glows green, amber or red while you drag.
 */
export function checkDrop(ctx: DropContext, gid: string, tableId: string, swapWith?: string): DropVerdict {
  const me = ctx.guestById.get(gid);
  const t = ctx.tables.get(tableId);
  if (!me || !t) return { level: 'bad', title: 'Not a table', reasons: [] };
  const from = ctx.assignment[gid];
  const other = swapWith ? ctx.guestById.get(swapWith) : undefined;
  if (from === tableId && !swapWith) return { level: 'same', title: `Already at ${t.label}`, reasons: [] };
  if (swapWith && ctx.assignment[swapWith] === from) return { level: 'same', title: 'Same table', reasons: [] };

  const reasons: DropVerdict['reasons'] = [];
  let hard = false;
  let soft = false;
  const bad = (text: string) => {
    hard = true;
    reasons.push({ ok: false, text });
  };
  const warn = (text: string) => {
    soft = true;
    reasons.push({ ok: false, text });
  };
  const good = (text: string) => reasons.push({ ok: true, text });

  const at = (tid: string | undefined, except: string[]) =>
    tid ? Object.entries(ctx.assignment).filter(([id, x]) => x === tid && !except.includes(id)).map(([id]) => id) : [];
  const nameOf = (id: string) => ctx.guestById.get(id)?.g.name ?? id;

  // Who would sit at the target table, and (for a swap) at my old table.
  const targetPeople = at(tableId, [gid, swapWith ?? '']);
  if (!swapWith && targetPeople.length >= t.seats) bad(`${t.label} is full: drop onto a guest to swap`);

  const checkPerson = (who: { g: Guest; party: Party }, table: Table, people: string[]) => {
    for (const r of ctx.rules) {
      const partner = r.a === who.g.id ? r.b : r.b === who.g.id ? r.a : null;
      if (!partner) continue;
      const there = people.includes(partner);
      if (r.kind === 'apart' && there) bad(`${who.g.name} must never sit with ${nameOf(partner)}`);
      if (r.kind === 'together' && !there && ctx.assignment[partner] && ctx.assignment[partner] !== table.id)
        warn(`${who.g.name} was asked to sit with ${nameOf(partner)}`);
    }
    if (who.g.wheelchair) {
      const wc = people.filter((id) => ctx.guestById.get(id)?.g.wheelchair).length + 1;
      if (wc > table.wheelchairSpaces)
        bad(table.wheelchairSpaces ? `No wheelchair space left at ${table.label}` : `${table.label} has no wheelchair space`);
      else good('Wheelchair space is free');
    }
    if (who.g.elder && (table.warmth ?? 0.5) < DRAUGHTY) bad(`${who.g.name} is an elder; ${table.label} is draughty`);
    const family = who.party.guests.filter((x) => x.id !== who.g.id).map((x) => x.id);
    const withFamily = family.filter((id) => people.includes(id)).length;
    if (family.length && withFamily) good(`Sits with ${withFamily} of ${who.party.name}`);
    else if (family.length && family.some((id) => ctx.assignment[id])) warn(`Leaves ${who.party.name} at another table`);
  };

  checkPerson(me, t, targetPeople);
  if (other && from) {
    const fromTable = ctx.tables.get(from)!;
    checkPerson(other, fromTable, at(from, [gid, swapWith!]));
  }

  const title = other
    ? `Swap with ${other.g.name}${from ? ` (to Table ${num(from)})` : ''}`
    : `Move to ${t.label}`;
  if (!reasons.length) good('No rules broken');
  return { level: hard ? 'bad' : soft ? 'warn' : 'ok', title, reasons };
}
