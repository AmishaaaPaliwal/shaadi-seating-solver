// The three workflow steps. On AWS each one runs as a Lambda task inside a
// Step Functions state machine; offline the browser runs the same functions.
import { evaluate, solve } from './solver';
import type { Assignment, PipelineOutput, SolveRequest, SolveResult, TraceStep } from './types';
import { computeWarmth, warmthBand } from './warmth';

export interface ValidatedState {
  request: SolveRequest;
  warnings: string[];
  trace: TraceStep[];
}

export interface SolvedState extends ValidatedState {
  result: SolveResult;
}

type Where = TraceStep['where'];
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Step 1: check the input makes sense and work out how warm each table is. */
export function validateStep(state: { request: SolveRequest; trace?: TraceStep[] }, where: Where): ValidatedState {
  const t0 = now();
  const req = state.request;
  if (!req || !req.venue || !Array.isArray(req.parties)) throw new Error('Request needs venue and parties');
  const warnings: string[] = [];

  const ids = new Set<string>();
  let guests = 0;
  for (const p of req.parties) {
    for (const g of p.guests) {
      if (ids.has(g.id)) throw new Error(`Duplicate guest id ${g.id}`);
      ids.add(g.id);
      guests++;
    }
  }
  const seats = req.venue.tables.reduce((s, t) => s + t.seats, 0);
  if (guests > seats) warnings.push(`${guests} guests but only ${seats} seats: ${guests - seats} will be unseated`);
  const wcGuests = req.parties.flatMap((p) => p.guests).filter((g) => g.wheelchair).length;
  const wcSpaces = req.venue.tables.reduce((s, t) => s + t.wheelchairSpaces, 0);
  if (wcGuests > wcSpaces) warnings.push(`${wcGuests} wheelchair users but only ${wcSpaces} wheelchair spaces`);
  const rules = (req.rules ?? []).filter((r) => {
    const ok = ids.has(r.a) && ids.has(r.b);
    if (!ok) warnings.push(`Rule ${r.id} refers to a guest who isn't coming; ignored`);
    return ok;
  });
  if (req.mode === 'reseat' && !req.previous) warnings.push('No previous plan: solving from scratch');

  const request: SolveRequest = { ...req, rules, venue: computeWarmth(req.venue) };
  return {
    request,
    warnings,
    trace: [...(state.trace ?? []), { step: 'Validate & measure warmth', ms: Math.round(now() - t0), where }],
  };
}

/** Step 2: full solve, or minimal-disruption reseat after a late RSVP. */
export function solveStep(state: ValidatedState, where: Where): SolvedState {
  const t0 = now();
  const result = solve(state.request);
  const label = result.stats.mode === 'reseat' ? 'Reseat with fewest moves' : 'Solve seating plan';
  return {
    ...state,
    result,
    trace: [...state.trace, { step: label, ms: Math.round(now() - t0), where }],
  };
}

/** Step 3: turn the numbers into something a family member can read. */
export function explainStep(state: SolvedState, where: Where): PipelineOutput {
  const t0 = now();
  const { request, result } = state;
  const m = result.metrics;
  const byId = new Map(request.parties.flatMap((p) => p.guests.map((g) => [g.id, { g, p }] as const)));
  const tableNotes: Record<string, string[]> = {};

  for (const t of request.venue.tables) {
    const seated = Object.entries(result.assignment)
      .filter(([, tid]) => tid === t.id)
      .map(([gid]) => byId.get(gid)!)
      .filter(Boolean);
    const notes: string[] = [];
    const band = warmthBand(t.warmth ?? 0.5);
    notes.push(`${band[0].toUpperCase()}${band.slice(1)} table (warmth ${(t.warmth ?? 0.5).toFixed(2)})`);
    const elders = seated.filter((s) => s.g.elder).length;
    if (elders) notes.push(`${elders} elder${elders > 1 ? 's' : ''} seated here${band === 'warm' ? ', close to the heaters' : ''}`);
    const wc = seated.filter((s) => s.g.wheelchair).length;
    if (t.wheelchairSpaces) notes.push(`Wheelchair spaces: ${wc}/${t.wheelchairSpaces} used`);
    const families = [...new Set(seated.map((s) => s.p.name))];
    if (families.length) notes.push(`Parties: ${families.join(', ')}`);
    const movedHere = seated.filter((s) => result.moved.includes(s.g.id)).length;
    if (movedHere)
      notes.push(
        `${movedHere} guest${movedHere > 1 ? 's' : ''} moved here${result.stats.mode === 'manual' ? ' by hand' : ' to make room'}`,
      );
    tableNotes[t.id] = notes;
  }

  const hard = result.violations.filter((v) => v.hard).length;
  const parts = [
    `Seated ${m.seated}/${m.guests}`,
    `${m.eldersWarm}/${m.elders} elders out of the draught`,
    `${m.apartSatisfied}/${m.apartTotal} feuds kept apart`,
    `${m.wheelchairOk}/${m.wheelchairTotal} wheelchairs have space`,
    `${m.partiesTogether}/${m.parties} families together`,
  ];
  if (result.stats.mode === 'reseat') parts.push(`only ${m.moved} guest${m.moved === 1 ? '' : 's'} moved`);
  const headline = (hard === 0 ? 'Workable plan. ' : `${hard} hard problem${hard > 1 ? 's' : ''} left. `) + parts.join(' · ');

  return {
    result,
    warnings: state.warnings,
    headline,
    tableNotes,
    trace: [...state.trace, { step: 'Explain plan', ms: Math.round(now() - t0), where }],
  };
}

/** Runs the whole workflow in-process (browser fallback and tests). */
export function runPipeline(request: SolveRequest, where: Where = 'browser'): PipelineOutput {
  const v = validateStep({ request }, where);
  const s = solveStep(v, where);
  return explainStep(s, where);
}

/** A hand-edited plan: validate and explain it like any other, in the browser. */
export function checkManualPlan(request: SolveRequest, assignment: Assignment, previous: Assignment): PipelineOutput {
  const v = validateStep({ request }, 'browser');
  const t0 = now();
  const result = evaluate(v.request, assignment, previous);
  return explainStep(
    { ...v, result, trace: [...v.trace, { step: 'Check your move', ms: Math.round(now() - t0), where: 'browser' }] },
    'browser',
  );
}
