import type { SolveResult } from '../solver/types';

/** "How the solver thinks": the plan's penalty score as the search explores and settles. */
export function SolverChart({ result }: { result: SolveResult }) {
  const h = result.stats.history;
  if (!h || h.length < 2) return null;
  const W = 300;
  const H = 110;
  const pad = { l: 6, r: 6, t: 10, b: 18 };
  const maxI = h[h.length - 1].i || 1;
  const maxC = Math.max(...h.map((p) => p.cost), 1);
  const minC = Math.min(...h.map((p) => p.best));
  const x = (i: number) => pad.l + (i / maxI) * (W - pad.l - pad.r);
  const y = (c: number) => pad.t + (1 - (c - minC) / (maxC - minC || 1)) * (H - pad.t - pad.b);
  const line = (key: 'cost' | 'best') => h.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join(' ');
  const area = `${line('cost')} L${x(maxI)} ${H - pad.b} L${x(0)} ${H - pad.b} Z`;
  const startHard = h[0].hard;
  const endHard = h[h.length - 1].hard;
  const start = h[0].best;
  const end = h[h.length - 1].best;
  const improvement = start > 0 ? Math.round(((start - end) / start) * 100) : 0;

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Solver progress chart">
        <path d={area} className="chart-area" />
        <path d={line('cost')} className="chart-explore" />
        <path d={line('best')} className="chart-best" />
        <text x={pad.l} y={H - 4} className="chart-axis">
          start
        </text>
        <text x={W - pad.r} y={H - 4} className="chart-axis" textAnchor="end">
          {result.stats.iterations.toLocaleString()} tries
        </text>
      </svg>
      <figcaption>
        <span>
          <i className="key key-explore" /> exploring
        </span>
        <span>
          <i className="key key-best" /> best plan so far
        </span>
        <span className="muted">
          {improvement > 0 ? `${improvement}% lower penalty` : 'already optimal'}
          {startHard !== endHard && ` · rule breaks ${startHard} → ${endHard}`}
        </span>
      </figcaption>
    </figure>
  );
}
