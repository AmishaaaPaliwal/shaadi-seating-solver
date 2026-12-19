import type { Assignment, Guest, Party, Rule, Table } from '../solver/types';
import { DRAUGHTY, warmthBand } from '../solver/warmth';

export interface Reason {
  ok: boolean;
  text: string;
}

/** Plain-language answer to "why is this guest sitting here?" */
export function whyHere(
  g: Guest,
  party: Party,
  assignment: Assignment,
  prevAssignment: Assignment,
  moved: boolean,
  tables: Map<string, Table>,
  rules: Rule[],
  nameOf: Map<string, string>,
): Reason[] {
  const tid = assignment[g.id];
  const t = tid ? tables.get(tid) : undefined;
  if (!t) return [{ ok: false, text: 'Not seated yet: no free seat that fits. Add a table.' }];
  const out: Reason[] = [];
  const w = t.warmth ?? 0.5;
  const band = warmthBand(w);

  if (g.elder) {
    out.push(
      w < DRAUGHTY
        ? { ok: false, text: `Elder at a draughty table (warmth ${w.toFixed(2)})` }
        : {
            ok: true,
            text:
              band === 'warm'
                ? `Elders get first claim on warm tables: this one is close to the heaters (warmth ${w.toFixed(2)})`
                : `Out of the draught (warmth ${w.toFixed(2)}); the warmest tables were taken by other elders`,
          },
    );
  } else {
    out.push({ ok: true, text: `${band[0].toUpperCase() + band.slice(1)} table (warmth ${w.toFixed(2)})` });
  }

  if (g.wheelchair) {
    out.push(
      t.wheelchairSpaces > 0
        ? { ok: true, text: `Chairs removed here for a wheelchair (${t.wheelchairSpaces} spaces at this table)` }
        : { ok: false, text: 'No wheelchair space at this table' },
    );
  }

  const fam = party.guests.filter((x) => assignment[x.id]);
  const tablesUsed = new Set(fam.map((x) => assignment[x.id]));
  if (party.guests.length > 1) {
    if (tablesUsed.size <= 1) out.push({ ok: true, text: `Sits with all ${party.guests.length} of ${party.name}` });
    else {
      const labels = [...tablesUsed].map((id) => tables.get(id)?.label ?? id).join(' and ');
      out.push({ ok: false, text: `${party.name} is split across ${labels}: not enough room together` });
    }
  }

  for (const r of rules) {
    if (r.a !== g.id && r.b !== g.id) continue;
    const other = r.a === g.id ? r.b : r.a;
    const ot = assignment[other];
    const oname = nameOf.get(other) ?? 'someone';
    if (r.kind === 'apart')
      out.push(
        ot === tid
          ? { ok: false, text: `Same table as ${oname}, who they must be kept away from` }
          : { ok: true, text: `Kept away from ${oname} (${tables.get(ot)?.label ?? 'not seated'})` },
      );
    else
      out.push(
        ot === tid ? { ok: true, text: `Sits with ${oname}, as asked` } : { ok: false, text: `Asked to sit with ${oname}` },
      );
  }

  if (moved) {
    const from = tables.get(prevAssignment[g.id] ?? '')?.label;
    out.push({
      ok: true,
      text: `Moved${from ? ` from ${from}` : ''} to make room after a late RSVP: one of the few guests disturbed`,
    });
  }
  if (party.late) out.push({ ok: true, text: 'Late RSVP: fitted in without reshuffling the hall' });
  return out;
}
