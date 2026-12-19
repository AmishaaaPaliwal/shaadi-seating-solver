import { useState, type FormEvent } from 'react';
import type { Via } from '../api';
import type { Party, PipelineOutput, Rule, Side } from '../solver/types';
import { SolverChart } from './SolverChart';

export function Tile({ icon, label, value, total, ok }: { icon: string; label: string; value: number; total: number; ok: boolean }) {
  const pct = total ? Math.round((value / total) * 100) : 100;
  return (
    <div className={`tile ${ok ? '' : 'tile-bad'}`}>
      <div className="tile-top">
        <span className="tile-icon" aria-hidden>
          {icon}
        </span>
        <span className="tile-value">
          {value}
          <small>/{total}</small>
        </span>
      </div>
      <div className="bar">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="tile-label">{label}</div>
    </div>
  );
}

export function GetStarted({ guests, tables, onStart, busy }: { guests: number; tables: number; onStart: () => void; busy: boolean }) {
  return (
    <div className="card start">
      <p className="eyebrow">Step one</p>
      <h2 className="start-title">Seat all {guests} guests in one click</h2>
      <p>
        Your guests are waiting at the entrance. The planner puts them at {tables} tables and keeps every family promise:
      </p>
      <ul className="checks">
        <li>
          <span className="ic">🔥</span>
          <span>
            <b>Elders get the warm tables</b>, near the heaters and away from the doors
          </span>
        </li>
        <li>
          <span className="ic">♿</span>
          <span>
            <b>Wheelchairs only where chairs were removed</b>, at tables marked ♿
          </span>
        </li>
        <li>
          <span className="ic">🚫</span>
          <span>
            <b>Feuding relatives never share a table</b>, like the two uncles
          </span>
        </li>
        <li>
          <span className="ic">👨‍👩‍👧</span>
          <span>
            <b>Families sit together</b>, and bride's and groom's sides stay grouped
          </span>
        </li>
      </ul>
      <button className="btn primary block" onClick={onStart} disabled={busy}>
        ✦ Seat everyone automatically
      </button>
      <p className="next-step">
        <b>Step two:</b> try a late RSVP. A family of 6 calls on the morning of the wedding, and the plan adapts with the
        fewest moves.
      </p>
    </div>
  );
}

export function ScoreCard({ out, stale }: { out: PipelineOutput; stale: boolean }) {
  const m = out.result.metrics;
  const hard = out.result.violations.filter((v) => v.hard).length;
  const base = out.result.stats.baseline;
  return (
    <div className="card">
      <div className="score-head">
        <span className={`status-dot ${hard ? 'bad' : 'good'}`} />
        <div>
          <p className="score-title">{hard ? `${hard} problem${hard > 1 ? 's' : ''} left to fix` : 'Workable plan'}</p>
          <p className="muted small">
            {out.result.stats.mode === 'manual'
              ? `Edited by hand · ${m.moved} guest${m.moved === 1 ? '' : 's'} moved · ${m.seated} seated`
              : out.result.stats.mode === 'reseat'
              ? `Plan adjusted · only ${m.moved} guest${m.moved === 1 ? '' : 's'} moved`
              : `${m.seated} guests seated in ${out.result.stats.ms} ms`}
          </p>
        </div>
      </div>
      <div className="tiles">
        <Tile icon="🪑" label="Seated" value={m.seated} total={m.guests} ok={m.seated === m.guests} />
        <Tile icon="🔥" label="Elders out of draught" value={m.eldersWarm} total={m.elders} ok={m.eldersWarm === m.elders} />
        <Tile icon="🚫" label="Feuds kept apart" value={m.apartSatisfied} total={m.apartTotal} ok={m.apartSatisfied === m.apartTotal} />
        <Tile icon="♿" label="Wheelchairs fit" value={m.wheelchairOk} total={m.wheelchairTotal} ok={m.wheelchairOk === m.wheelchairTotal} />
        <Tile icon="👨‍👩‍👧" label="Families together" value={m.partiesTogether} total={m.parties} ok />
        <Tile icon="✨" label="Elders at warmest tables" value={m.eldersWarmest} total={m.elders} ok />
      </div>
      {base && (
        <div className="versus">
          <div className="vs-side vs-naive">
            <span className="vs-num">{base.hard}</span>
            <span className="vs-label">rule breaks if you seat families in RSVP order</span>
          </div>
          <span className="vs-arrow">→</span>
          <div className="vs-side vs-ours">
            <span className="vs-num">{hard}</span>
            <span className="vs-label">with the solver</span>
          </div>
        </div>
      )}
      {out.warnings.map((w) => (
        <p key={w} className="warning">
          {w}
        </p>
      ))}
      {stale && <p className="warning">You changed the guest list or rules. Apply the changes to update the plan.</p>}
    </div>
  );
}

export function ThinkingCard({ out }: { out: PipelineOutput }) {
  const h = out.result.stats.history;
  if (!h?.length) return null;
  const improved = h[0].best > h[h.length - 1].best;
  const reseat = out.result.stats.mode === 'reseat';
  return (
    <div className="card">
      <h2>How the solver thinks</h2>
      <ol className="steps">
        <li>
          <b>Hardest guests first.</b> Wheelchair users, then families in a feud, then elders, then big families each
          get the best table still free.
        </li>
        {reseat && (
          <li>
            <b>Make room, don't reshuffle.</b> Everyone already seated is anchored. A late family can move a small family
            elsewhere whole, if that beats splitting them.
          </li>
        )}
        <li>
          <b>{out.result.stats.iterations.toLocaleString()} moves and swaps</b> then test the plan. Worse plans are
          briefly allowed to escape dead ends.
        </li>
      </ol>
      {improved ? (
        <SolverChart result={out.result} />
      ) : (
        <p className="muted small">
          {reseat
            ? 'The make-room step already found a plan that breaks no rules; no swap could improve on it.'
            : "The hardest-first placement already breaks no rules, and none of the swaps found a better plan."}
        </p>
      )}
    </div>
  );
}

export function WorkflowCard({ out, via, note }: { out: PipelineOutput; via: Via | null; note?: string }) {
  const aws = via === 'aws';
  return (
    <div className={`card workflow ${aws ? 'aws' : ''}`}>
      <div className="card-head">
        <h2>Workflow run</h2>
        <span className={`pill ${aws ? 'pill-aws' : ''}`}>{aws ? 'AWS Step Functions' : 'In browser'}</span>
      </div>
      <ol className="timeline">
        {out.trace.map((t, i) => (
          <li key={t.step}>
            <span className="tl-dot">{i + 1}</span>
            <span className="tl-step">{t.step}</span>
            <span className="tl-meta">
              {t.ms} ms · {t.where === 'aws-lambda' ? 'λ Lambda' : 'browser'}
            </span>
          </li>
        ))}
      </ol>
      <p className="muted small">
        {aws
          ? `Express workflow ${out.executionArn ? out.executionArn.split(':').slice(-2).join(':').slice(0, 18) + '…' : ''} · `
          : 'Same code the AWS Lambda steps run · '}
        {out.result.stats.iterations.toLocaleString()} tries in {out.result.stats.ms} ms
      </p>
      {note && <p className="warning">{note}</p>}
    </div>
  );
}

export function AwsPanel({ out, via, note }: { out: PipelineOutput | null; via: Via | null; note?: string }) {
  return (
    <>
      <div className="card">
        <p className="eyebrow">Under the hood</p>
        <h2>Built on AWS</h2>
        <p className="muted small">Every plan is one run of a serverless workflow. Nothing runs when nobody is planning.</p>
        <ol className="flow">
          <li>
            <span className="svc">AWS Amplify</span>
            <b>Hosts this app</b>
            Builds and deploys from GitHub on every push.
          </li>
          <li>
            <span className="svc">AWS Lambda · function URL</span>
            <b>Receives the guest list</b>
            Checks the request and starts the workflow.
          </li>
          <li>
            <span className="svc">AWS Step Functions · Express</span>
            <b>Validate → Solve or Reseat → Explain</b>
            A Choice state picks the fewest-moves reseat when a family RSVPs late.
          </li>
          <li>
            <span className="svc">AWS Lambda × 3 steps</span>
            <b>The seating solver</b>
            The same TypeScript runs here and as the in-browser fallback.
          </li>
        </ol>
      </div>
      {out ? (
        <WorkflowCard out={out} via={via} note={note} />
      ) : (
        <div className="card muted small">Make a plan to see the workflow run, step by step.</div>
      )}
    </>
  );
}

export function Legend({ dayOf = false }: { dayOf?: boolean }) {
  const items: [string, string][] = [
    ...(dayOf ? ([['dot away-dot', 'Not arrived']] as [string, string][]) : []),
    ['dot g-elder', 'Elder'],
    ['dot g-wc', 'Wheelchair'],
    ['dot g-child', 'Child'],
    ['dot g-adult', 'Adult'],
    ['dot moved-dot', 'Moved'],
    ['ring warm', 'Warm table'],
    ['ring cold', 'Draughty table'],
  ];
  return (
    <div className="float legend">
      {items.map(([cls, label]) => (
        <span key={label}>
          <i className={cls} /> {label}
        </span>
      ))}
    </div>
  );
}

let familyCounter = 0;

export function AddFamily({ onAdd, disabled }: { onAdd: (p: Party) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [side, setSide] = useState<Side>('bride');
  const [adults, setAdults] = useState(2);
  const [elders, setElders] = useState(1);
  const [wheelchairs, setWheelchairs] = useState(0);
  const [kids, setKids] = useState(0);

  function submit(e: FormEvent) {
    e.preventDefault();
    const n = ++familyCounter;
    const fam = name.trim() || `Guest family ${n}`;
    const id = (s: string) => `fam${n}-${s}`;
    const guests: Party['guests'] = [];
    for (let i = 0; i < elders; i++)
      guests.push({ id: id(`e${i}`), name: `${fam} elder ${i + 1}`, elder: true, wheelchair: i < wheelchairs });
    for (let i = 0; i < adults; i++)
      guests.push({ id: id(`a${i}`), name: `${fam} adult ${i + 1}`, wheelchair: i + elders < wheelchairs });
    for (let i = 0; i < kids; i++) guests.push({ id: id(`k${i}`), name: `${fam} child ${i + 1}`, child: true });
    if (!guests.length) return;
    onAdd({ id: `fam-${n}`, name: `${fam} (late RSVP)`, side, guests, late: true });
    setOpen(false);
    setName('');
  }

  return (
    <div className="card">
      <div className="card-head">
        <h2>Last-minute RSVP</h2>
        <button className="ghost small" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Close' : '+ Add a family'}
        </button>
      </div>
      {!open && <p className="muted small">Someone just called to say they're coming? Fit them in without redoing the plan.</p>}
      {open && (
        <form className="form" onSubmit={submit}>
          <label>
            Family name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bhatia family" />
          </label>
          <label>
            Side
            <select value={side} onChange={(e) => setSide(e.target.value as Side)}>
              <option value="bride">Bride</option>
              <option value="groom">Groom</option>
              <option value="both">Both</option>
            </select>
          </label>
          <div className="row">
            <Num label="Adults" value={adults} set={setAdults} />
            <Num label="Elders" value={elders} set={setElders} />
            <Num label="Kids" value={kids} set={setKids} />
            <Num label="Wheelchairs" value={wheelchairs} set={setWheelchairs} max={elders + adults} />
          </div>
          <button className="primary" disabled={disabled}>
            Fit them in
          </button>
        </form>
      )}
    </div>
  );
}

function Num({ label, value, set, max = 12 }: { label: string; value: number; set: (n: number) => void; max?: number }) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={0}
        max={max}
        value={value}
        onChange={(e) => set(Math.max(0, Math.min(max, Number(e.target.value) || 0)))}
      />
    </label>
  );
}

export function Rules(p: {
  rules: Rule[];
  nameOf: Map<string, string>;
  labels: string[];
  labelToId: Map<string, string>;
  onAdd: (r: Rule) => void;
  onRemove: (id: string) => void;
}) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [kind, setKind] = useState<'apart' | 'together'>('apart');
  const [note, setNote] = useState('');
  const ida = p.labelToId.get(a);
  const idb = p.labelToId.get(b);

  return (
    <div className="card rules-panel">
      <h2>Family rules</h2>
      <p className="muted small">
        Every family has its stories. Tell the planner who must never share a table, and who should.
      </p>
      <ul className="rules">
        {p.rules.map((r) => (
          <li key={r.id} className={`rule rule-${r.kind}`}>
            <span className="rule-icon">{r.kind === 'apart' ? '🚫' : '🤝'}</span>
            <span className="rule-text">
              <b>{p.nameOf.get(r.a)}</b> {r.kind === 'apart' ? 'never with' : 'together with'} <b>{p.nameOf.get(r.b)}</b>
              {r.note && <span className="muted small"> · {r.note}</span>}
            </span>
            <button className="ghost small" onClick={() => p.onRemove(r.id)} aria-label="Remove rule">
              ✕
            </button>
          </li>
        ))}
      </ul>
      <datalist id="guest-names">
        {p.labels.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <form
        className="form card-inset"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ida || !idb || ida === idb) return;
          p.onAdd({ id: `r${Date.now()}`, kind, a: ida, b: idb, note: note.trim() || undefined });
          setA('');
          setB('');
          setNote('');
        }}
      >
        <b className="small">Add a rule</b>
        <input list="guest-names" placeholder="Type a guest's name…" value={a} onChange={(e) => setA(e.target.value)} />
        <select value={kind} onChange={(e) => setKind(e.target.value as 'apart' | 'together')}>
          <option value="apart">must NOT sit with</option>
          <option value="together">should sit with</option>
        </select>
        <input list="guest-names" placeholder="…and another guest" value={b} onChange={(e) => setB(e.target.value)} />
        <input placeholder="Why? (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="primary" disabled={!ida || !idb || ida === idb}>
          Add rule
        </button>
      </form>
    </div>
  );
}
