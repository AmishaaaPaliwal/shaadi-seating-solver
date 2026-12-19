// Shared types: used by the browser app AND the AWS Lambda steps.

export type Side = 'bride' | 'groom' | 'both';

export interface Guest {
  id: string;
  name: string;
  elder?: boolean;
  child?: boolean;
  wheelchair?: boolean;
}

export interface Party {
  id: string;
  name: string; // e.g. "Sharma family"
  side: Side;
  guests: Guest[];
  late?: boolean; // arrived as a last-minute RSVP
}

export interface Point {
  x: number;
  y: number;
}

export interface Table {
  id: string;
  label: string;
  x: number;
  y: number;
  seats: number;
  wheelchairSpaces: number; // chairs removed so a wheelchair can pull up
  /** round (default), rectangular, or a straight row of chairs */
  shape?: 'round' | 'rect' | 'row';
  warmth?: number; // 0 (draughty) .. 1 (warmest), computed from heaters & doors
}

export interface Venue {
  width: number;
  height: number;
  tables: Table[];
  heaters: Point[];
  draughts: (Point & { label?: string })[]; // doors, windows
  stage?: { x: number; y: number; w: number; h: number; label?: string };
}

export type Rule =
  | { id: string; kind: 'apart'; a: string; b: string; note?: string }
  | { id: string; kind: 'together'; a: string; b: string; note?: string };

/** guestId -> tableId */
export type Assignment = Record<string, string>;

export interface SolveRequest {
  mode: 'solve' | 'reseat';
  venue: Venue;
  parties: Party[];
  rules: Rule[];
  /** Existing plan to adjust (reseat mode). */
  previous?: Assignment;
  seed?: number;
  maxIterations?: number;
  timeBudgetMs?: number;
}

export type ViolationKind = 'apart' | 'draught' | 'wheelchair' | 'unseated' | 'together' | 'split';

export interface Violation {
  kind: ViolationKind;
  hard: boolean;
  message: string;
  guestIds: string[];
  tableId?: string;
}

export interface Metrics {
  guests: number;
  seated: number;
  seats: number;
  elders: number;
  eldersWarm: number; // elders at warm/mild (non-draughty) tables
  eldersWarmest: number; // elders at "warm" tables
  parties: number;
  partiesTogether: number;
  apartTotal: number;
  apartSatisfied: number;
  wheelchairTotal: number;
  wheelchairOk: number;
  moved: number;
}

export interface SolveResult {
  assignment: Assignment;
  unseated: string[];
  moved: string[];
  violations: Violation[];
  metrics: Metrics;
  cost: number;
  stats: {
    iterations: number;
    ms: number;
    mode: 'solve' | 'reseat' | 'manual';
    /** Sampled search progress, for the "how the solver thinks" chart. */
    history?: { i: number; cost: number; best: number; hard: number }[];
    /** Same guests seated naively in RSVP order, for comparison. */
    baseline?: { cost: number; hard: number };
  };
}

export interface TraceStep {
  step: string;
  ms: number;
  where: 'aws-lambda' | 'browser';
}

/** What the pipeline (Step Functions or local) returns. */
export interface PipelineOutput {
  result: SolveResult;
  warnings: string[];
  headline: string;
  tableNotes: Record<string, string[]>;
  trace: TraceStep[];
  executionArn?: string;
}
