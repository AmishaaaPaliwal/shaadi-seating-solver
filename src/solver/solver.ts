import type {
  Assignment,
  Metrics,
  Party,
  Rule,
  SolveRequest,
  SolveResult,
  Table,
  Violation,
} from './types';
import { computeWarmth, DRAUGHTY, WARM } from './warmth';

/**
 * Cost weights. HARD breaks a rule nobody should break (two uncles at one table,
 * dadi by the door, a wheelchair with no space). Everything else is a preference.
 */
export const W = {
  HARD: 1000,
  ELDER_WARM: 30, // elders care most about warmth
  CHILD_WARM: 6,
  GUEST_WARM: 3, // everyone wants the warm tables...
  SPLIT: 40, // per extra table a family is spread across
  SIDE_MIX: 1.5, // mild preference to keep bride / groom sides together
  TOGETHER: 25,
  MOVE: 22, // reseat: cost of disturbing someone already seated
};

/** Small deterministic PRNG so the same input gives the same plan. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

interface GuestInfo {
  id: string;
  party: number;
  elder: boolean;
  child: boolean;
  wheelchair: boolean;
  side: 0 | 1 | 2; // 0 bride, 1 groom, 2 both
}

/**
 * Mutable search state with counters so a move can be scored by touching only
 * the guests, tables, parties and rules it affects.
 */
class State {
  readonly G: number;
  readonly T: number;
  readonly P: number;
  tableOf: Int32Array;
  occ: Int32Array;
  wc: Int32Array;
  bride: Int32Array;
  groom: Int32Array;
  partyCount: Int32Array[]; // [party][table] -> guests
  partyTables: Int32Array; // distinct tables per party
  prev: Int32Array; // reseat: original table, -1 if new
  readonly guests: GuestInfo[];
  readonly tables: Table[];
  readonly rules: { kind: 'apart' | 'together'; a: number; b: number }[];
  readonly rulesOf: number[][];

  constructor(
    guests: GuestInfo[],
    tables: Table[],
    partySizes: number[],
    rules: { kind: 'apart' | 'together'; a: number; b: number }[],
    rulesOf: number[][],
  ) {
    this.guests = guests;
    this.tables = tables;
    this.rules = rules;
    this.rulesOf = rulesOf;
    this.G = guests.length;
    this.T = tables.length;
    this.P = partySizes.length;
    this.tableOf = new Int32Array(this.G).fill(-1);
    this.prev = new Int32Array(this.G).fill(-1);
    this.occ = new Int32Array(this.T);
    this.wc = new Int32Array(this.T);
    this.bride = new Int32Array(this.T);
    this.groom = new Int32Array(this.T);
    this.partyCount = partySizes.map(() => new Int32Array(this.T));
    this.partyTables = new Int32Array(this.P);
  }

  free(t: number) {
    return this.tables[t].seats - this.occ[t];
  }

  place(g: number, t: number) {
    const gi = this.guests[g];
    const old = this.tableOf[g];
    if (old === t) return;
    if (old >= 0) {
      this.occ[old]--;
      if (gi.wheelchair) this.wc[old]--;
      if (gi.side === 0) this.bride[old]--;
      else if (gi.side === 1) this.groom[old]--;
      const pc = this.partyCount[gi.party];
      if (--pc[old] === 0) this.partyTables[gi.party]--;
    }
    this.tableOf[g] = t;
    if (t >= 0) {
      this.occ[t]++;
      if (gi.wheelchair) this.wc[t]++;
      if (gi.side === 0) this.bride[t]++;
      else if (gi.side === 1) this.groom[t]++;
      const pc = this.partyCount[gi.party];
      if (pc[t]++ === 0) this.partyTables[gi.party]++;
    }
  }

  guestCost(g: number) {
    const t = this.tableOf[g];
    const gi = this.guests[g];
    if (t < 0) return W.HARD * 2;
    const w = this.tables[t].warmth ?? 0.5;
    let c: number;
    if (gi.elder) c = (w < DRAUGHTY ? W.HARD : 0) + W.ELDER_WARM * (1 - w);
    else if (gi.child) c = W.CHILD_WARM * (1 - w);
    else c = W.GUEST_WARM * (1 - w);
    if (this.prev[g] >= 0 && this.prev[g] !== t) c += W.MOVE;
    return c;
  }

  tableCost(t: number) {
    const over = this.wc[t] - this.tables[t].wheelchairSpaces;
    return (over > 0 ? W.HARD * over : 0) + W.SIDE_MIX * Math.min(this.bride[t], this.groom[t]);
  }

  partyCost(p: number) {
    return this.partyTables[p] > 1 ? W.SPLIT * (this.partyTables[p] - 1) : 0;
  }

  ruleCost(r: number) {
    const rule = this.rules[r];
    const ta = this.tableOf[rule.a];
    const tb = this.tableOf[rule.b];
    if (ta < 0 || tb < 0) return 0;
    if (rule.kind === 'apart') return ta === tb ? W.HARD : 0;
    return ta === tb ? 0 : W.TOGETHER;
  }

  totalCost() {
    let c = 0;
    for (let g = 0; g < this.G; g++) c += this.guestCost(g);
    for (let t = 0; t < this.T; t++) c += this.tableCost(t);
    for (let p = 0; p < this.P; p++) c += this.partyCost(p);
    for (let r = 0; r < this.rules.length; r++) c += this.ruleCost(r);
    return c;
  }

  /** Cost of only the pieces touched by moving guests gs between tables ts. */
  localCost(gs: number[], ts: number[]) {
    let c = 0;
    for (const g of gs) c += this.guestCost(g);
    for (let i = 0; i < ts.length; i++) {
      if (ts[i] >= 0 && ts.indexOf(ts[i]) === i) c += this.tableCost(ts[i]);
    }
    const ps: number[] = [];
    const rs: number[] = [];
    for (const g of gs) {
      const p = this.guests[g].party;
      if (!ps.includes(p)) {
        ps.push(p);
        c += this.partyCost(p);
      }
      for (const r of this.rulesOf[g]) {
        if (!rs.includes(r)) {
          rs.push(r);
          c += this.ruleCost(r);
        }
      }
    }
    return c;
  }
}

function buildState(req: SolveRequest, tables: Table[]) {
  const guests: GuestInfo[] = [];
  const index = new Map<string, number>();
  req.parties.forEach((party: Party, p) => {
    for (const g of party.guests) {
      index.set(g.id, guests.length);
      guests.push({
        id: g.id,
        party: p,
        elder: !!g.elder,
        child: !!g.child,
        wheelchair: !!g.wheelchair,
        side: party.side === 'bride' ? 0 : party.side === 'groom' ? 1 : 2,
      });
    }
  });
  const rules: { kind: 'apart' | 'together'; a: number; b: number }[] = [];
  const rulesOf: number[][] = guests.map(() => []);
  for (const r of req.rules as Rule[]) {
    const a = index.get(r.a);
    const b = index.get(r.b);
    if (a === undefined || b === undefined || a === b) continue;
    rulesOf[a].push(rules.length);
    rulesOf[b].push(rules.length);
    rules.push({ kind: r.kind, a, b });
  }
  const state = new State(
    guests,
    tables,
    req.parties.map((p) => p.guests.length),
    rules,
    rulesOf,
  );
  return { state, index };
}

/** Hardest parties first: wheelchairs, then elders, then big families. */
function partyOrder(req: SolveRequest, state: State, only?: Set<number>) {
  const order = req.parties.map((_, p) => p).filter((p) => !only || only.has(p));
  const ruleCount = new Array(state.P).fill(0);
  state.guests.forEach((g, i) => (ruleCount[g.party] += state.rulesOf[i].length));
  const score = (p: number) => {
    const gs = req.parties[p].guests;
    return (
      gs.filter((g) => g.wheelchair).length * 1000 +
      ruleCount[p] * 500 +
      gs.filter((g) => g.elder).length * 100 +
      gs.length
    );
  };
  return order.sort((a, b) => score(b) - score(a));
}

/** Greedy: put each party at the table where it adds the least cost. */
function greedyPlace(state: State, parties: Party[], order: number[], guestIdx: Map<string, number>) {
  for (const p of order) {
    const gs = parties[p].guests
      .map((g) => guestIdx.get(g.id)!)
      .filter((g) => state.tableOf[g] < 0);
    if (gs.length === 0) continue;

    // 1) Whole party at one table if possible.
    let bestT = -1;
    let bestDelta = Infinity;
    for (let t = 0; t < state.T; t++) {
      if (state.free(t) < gs.length) continue;
      const before = state.localCost(gs, [t]);
      for (const g of gs) state.place(g, t);
      const delta = state.localCost(gs, [t]) - before;
      for (const g of gs) state.place(g, -1);
      if (delta < bestDelta) {
        bestDelta = delta;
        bestT = t;
      }
    }
    // 2) Split: seat guests one by one, preferring tables the family already uses.
    //    Only kept if it beats the best single table (e.g. the only empty table is by the door).
    const before = state.totalCost();
    splitPlace(state, gs);
    const splitDelta = gs.some((g) => state.tableOf[g] < 0) ? Infinity : state.totalCost() - before;
    if (bestT >= 0 && bestDelta <= splitDelta) {
      for (const g of gs) state.place(g, bestT);
    }
  }
}

function splitPlace(state: State, gs: number[]) {
  for (const g of gs) {
      let tBest = -1;
      let dBest = Infinity;
      for (let t = 0; t < state.T; t++) {
        if (state.free(t) < 1) continue;
        const before = state.localCost([g], [t]);
        state.place(g, t);
        const d = state.localCost([g], [t]) - before;
        state.place(g, -1);
        if (d < dBest) {
          dBest = d;
          tBest = t;
        }
      }
      if (tBest >= 0) state.place(g, tBest);
  }
}

/** Guests involved in a hard violation or a split family. */
function findTroubled(state: State) {
  const out: number[] = [];
  for (let g = 0; g < state.G; g++) {
    const t = state.tableOf[g];
    if (t < 0) continue;
    const gi = state.guests[g];
    if (
      (gi.elder && (state.tables[t].warmth ?? 0.5) < DRAUGHTY) ||
      (gi.wheelchair && state.wc[t] > state.tables[t].wheelchairSpaces) ||
      state.partyTables[gi.party] > 1 ||
      state.rulesOf[g].some((r) => state.ruleCost(r) > 0)
    )
      out.push(g);
  }
  return out;
}

/** Simulated annealing over single-guest moves and two-guest swaps. */
function anneal(
  state: State,
  rand: () => number,
  maxIter: number,
  budgetMs: number,
  t0: number,
  T0: number,
) {
  const seated: number[] = [];
  for (let g = 0; g < state.G; g++) if (state.tableOf[g] >= 0) seated.push(g);
  if (seated.length < 2) return { iterations: 0 };

  let cost = state.totalCost();
  let bestCost = cost;
  const best = state.tableOf.slice();
  const T1 = 0.2;
  let troubled: number[] = [];
  let i = 0;
  for (; i < maxIter; i++) {
    if ((i & 1023) === 0 && now() - t0 > budgetMs) break;
    const temp = T0 * Math.pow(T1 / T0, i / maxIter);
    if ((i & 511) === 0) troubled = findTroubled(state);
    // A third of the time, work on someone who is currently breaking a rule.
    const g1 =
      troubled.length && rand() < 0.35
        ? troubled[(rand() * troubled.length) | 0]
        : seated[(rand() * seated.length) | 0];
    const a = state.tableOf[g1];

    if (rand() < 0.45) {
      // move g1 to a table with a free seat
      const b = (rand() * state.T) | 0;
      if (b === a || state.free(b) < 1) continue;
      const before = state.localCost([g1], [a, b]);
      state.place(g1, b);
      const delta = state.localCost([g1], [a, b]) - before;
      if (delta <= 0 || rand() < Math.exp(-delta / temp)) cost += delta;
      else state.place(g1, a);
    } else {
      // swap g1 with someone at another table
      const g2 = seated[(rand() * seated.length) | 0];
      const b = state.tableOf[g2];
      if (b === a) continue;
      const gs = [g1, g2];
      const ts = [a, b];
      const before = state.localCost(gs, ts);
      state.place(g1, b);
      state.place(g2, a);
      const delta = state.localCost(gs, ts) - before;
      if (delta <= 0 || rand() < Math.exp(-delta / temp)) cost += delta;
      else {
        state.place(g1, a);
        state.place(g2, b);
      }
    }
    if (cost < bestCost - 1e-9) {
      bestCost = cost;
      best.set(state.tableOf);
    }
  }
  for (let g = 0; g < state.G; g++) state.place(g, best[g]);
  return { iterations: i };
}

function report(req: SolveRequest, state: State, tables: Table[], index: Map<string, number>) {
  const violations: Violation[] = [];
  const name = new Map<string, string>();
  for (const p of req.parties) for (const g of p.guests) name.set(g.id, g.name);
  const tid = (t: number) => tables[t].id;

  const unseated: string[] = [];
  const moved: string[] = [];
  let elders = 0,
    eldersWarm = 0,
    eldersWarmest = 0,
    wheelchairTotal = 0,
    wheelchairOk = 0;

  for (let g = 0; g < state.G; g++) {
    const gi = state.guests[g];
    const t = state.tableOf[g];
    if (t < 0) {
      unseated.push(gi.id);
      continue;
    }
    if (state.prev[g] >= 0 && state.prev[g] !== t) moved.push(gi.id);
    const w = tables[t].warmth ?? 0.5;
    if (gi.elder) {
      elders++;
      if (w >= DRAUGHTY) eldersWarm++;
      else
        violations.push({
          kind: 'draught',
          hard: true,
          message: `${name.get(gi.id)} is at draughty ${tables[t].label}`,
          guestIds: [gi.id],
          tableId: tid(t),
        });
      if (w >= WARM) eldersWarmest++;
    }
    if (gi.wheelchair) wheelchairTotal++;
  }
  for (let t = 0; t < state.T; t++) {
    const over = state.wc[t] - tables[t].wheelchairSpaces;
    const ids = state.guests.filter((g, i) => g.wheelchair && state.tableOf[i] === t).map((g) => g.id);
    if (over > 0) {
      wheelchairOk += Math.max(0, ids.length - over);
      violations.push({
        kind: 'wheelchair',
        hard: true,
        message: `${tables[t].label} has ${state.wc[t]} wheelchairs but space for ${tables[t].wheelchairSpaces}`,
        guestIds: ids,
        tableId: tid(t),
      });
    } else wheelchairOk += ids.length;
  }
  if (unseated.length)
    violations.push({
      kind: 'unseated',
      hard: true,
      message: `${unseated.length} guest(s) have no seat: add a table`,
      guestIds: unseated,
    });

  let apartTotal = 0,
    apartSatisfied = 0;
  state.rules.forEach((r, i) => {
    const ida = state.guests[r.a].id;
    const idb = state.guests[r.b].id;
    const bad = state.ruleCost(i) > 0;
    if (r.kind === 'apart') {
      apartTotal++;
      if (!bad) apartSatisfied++;
    }
    if (bad)
      violations.push({
        kind: r.kind,
        hard: r.kind === 'apart',
        message:
          r.kind === 'apart'
            ? `${name.get(ida)} and ${name.get(idb)} are at the same table`
            : `${name.get(ida)} and ${name.get(idb)} were asked to sit together`,
        guestIds: [ida, idb],
        tableId: r.kind === 'apart' ? tid(state.tableOf[r.a]) : undefined,
      });
  });

  let partiesTogether = 0;
  req.parties.forEach((party, p) => {
    if (state.partyTables[p] <= 1) partiesTogether++;
    else
      violations.push({
        kind: 'split',
        hard: false,
        message: `${party.name} is split across ${state.partyTables[p]} tables`,
        guestIds: party.guests.map((g) => g.id),
      });
  });

  const assignment: Assignment = {};
  for (let g = 0; g < state.G; g++) {
    const t = state.tableOf[g];
    if (t >= 0) assignment[state.guests[g].id] = tid(t);
  }
  void index;

  const metrics: Metrics = {
    guests: state.G,
    seated: state.G - unseated.length,
    seats: tables.reduce((s, t) => s + t.seats, 0),
    elders,
    eldersWarm,
    eldersWarmest,
    parties: req.parties.length,
    partiesTogether,
    apartTotal,
    apartSatisfied,
    wheelchairTotal,
    wheelchairOk,
    moved: moved.length,
  };
  violations.sort((x, y) => Number(y.hard) - Number(x.hard));
  return { assignment, unseated, moved, violations, metrics };
}

/**
 * Seat everyone (mode "solve") or adjust an existing plan with as few moves as
 * possible (mode "reseat", e.g. after a last-minute RSVP).
 */
export function solve(req: SolveRequest): SolveResult {
  const t0 = now();
  const venue = computeWarmth(req.venue);
  const tables = venue.tables;
  const { state, index } = buildState(req, tables);
  const tIndex = new Map(tables.map((t, i) => [t.id, i]));
  const rand = mulberry32(req.seed ?? 42);
  const mode = req.mode === 'reseat' && req.previous ? 'reseat' : 'solve';

  if (mode === 'reseat') {
    // Keep everyone where they were (if their table still exists and has room).
    for (let g = 0; g < state.G; g++) {
      const t = tIndex.get(req.previous![state.guests[g].id] ?? '');
      if (t === undefined || state.free(t) < 1) continue;
      state.place(g, t);
      state.prev[g] = t;
    }
    const newParties = new Set<number>();
    for (let g = 0; g < state.G; g++) if (state.tableOf[g] < 0) newParties.add(state.guests[g].party);
    greedyPlace(state, req.parties, partyOrder(req, state, newParties), index);
  } else {
    greedyPlace(state, req.parties, partyOrder(req, state), index);
  }

  const maxIter = req.maxIterations ?? (mode === 'reseat' ? 60_000 : 150_000);
  const budget = req.timeBudgetMs ?? 4000;
  // Reseat runs cool: fix problems locally, don't wander off and reshuffle the hall.
  const { iterations } = anneal(state, rand, maxIter, budget, t0, mode === 'reseat' ? 4 : 15);

  const rep = report(req, state, tables, index);
  return {
    ...rep,
    cost: Math.round(state.totalCost() * 10) / 10,
    stats: { iterations, ms: Math.round(now() - t0), mode },
  };
}
