import { useMemo, useState, type FormEvent } from 'react';
import { apiUrl, planSeating, type Via } from './api';
import { FloorPlan } from './components/FloorPlan';
import { lateKhannaFamily, sampleWedding, type Wedding } from './data/sample';
import type { Party, PipelineOutput, Rule, Side } from './solver/types';
import { computeWarmth } from './solver/warmth';

let familyCounter = 0;

export default function App() {
  const [wedding, setWedding] = useState<Wedding>(() => sampleWedding());
  const [out, setOut] = useState<PipelineOutput | null>(null);
  const [via, setVia] = useState<Via | null>(null);
  const [note, setNote] = useState<string | undefined>();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [stale, setStale] = useState(false);

  const venue = useMemo(() => computeWarmth(wedding.venue), [wedding.venue]);
  const guests = useMemo(
    () => wedding.parties.flatMap((party) => party.guests.map((g) => ({ g, party }))),
    [wedding.parties],
  );
  const guestLabel = (g: { g: { name: string }; party: Party }) => `${g.g.name} (${g.party.name})`;
  const labelToId = useMemo(() => new Map(guests.map((x) => [guestLabel(x), x.g.id])), [guests]);
  const nameOf = useMemo(() => new Map(guests.map((x) => [x.g.id, x.g.name])), [guests]);

  const assignment = out?.result.assignment ?? {};
  const moved = useMemo(() => new Set(out?.result.moved ?? []), [out]);
  const problemTables = useMemo(
    () => new Set((out?.result.violations ?? []).filter((v) => v.hard && v.tableId).map((v) => v.tableId!)),
    [out],
  );
  const highlight = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return new Set<string>();
    return new Set(
      guests
        .filter((x) => x.g.name.toLowerCase().includes(q) || x.party.name.toLowerCase().includes(q))
        .map((x) => x.g.id),
    );
  }, [query, guests]);

  async function run(mode: 'solve' | 'reseat', w: Wedding, label: string) {
    setBusy(label);
    setError(null);
    try {
      const { out: o, via: v, note: n } = await planSeating({
        mode,
        venue: w.venue,
        parties: w.parties,
        rules: w.rules,
        previous: mode === 'reseat' ? out?.result.assignment : undefined,
      });
      setOut(o);
      setVia(v);
      setNote(n);
      setStale(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function addParty(party: Party) {
    const w = { ...wedding, parties: [...wedding.parties, party] };
    setWedding(w);
    if (out) run('reseat', w, `Fitting in ${party.name}…`);
    else setStale(true);
  }

  function addRule(rule: Rule) {
    const w = { ...wedding, rules: [...wedding.rules, rule] };
    setWedding(w);
    setStale(true);
  }

  function removeRule(id: string) {
    setWedding({ ...wedding, rules: wedding.rules.filter((r) => r.id !== id) });
    setStale(true);
  }

  function reset() {
    setWedding(sampleWedding());
    setOut(null);
    setVia(null);
    setSelected(null);
    setStale(false);
  }

  const m = out?.result.metrics;
  const sel = selected ? venue.tables.find((t) => t.id === selected) : null;
  const selGuests = sel ? guests.filter((x) => assignment[x.g.id] === sel.id) : [];
  const totalGuests = guests.length;
  const seats = venue.tables.reduce((s, t) => s + t.seats, 0);

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>
            Shaadi Seating Solver <span className="diya">🪔</span>
          </h1>
          <p className="sub">
            {totalGuests} guests · {venue.tables.length} tables · {seats} seats. Grandparents away from the
            draught, room for wheelchairs, feuding uncles apart.
          </p>
        </div>
        <div className={`badge ${apiUrl ? 'aws' : 'local'}`}>
          {apiUrl ? 'Connected to AWS Step Functions' : 'Offline mode: solving in the browser'}
        </div>
      </header>

      <main className="layout">
        <section className="plan-card">
          <div className="plan-head">
            <div className="actions">
              <button className="primary" disabled={!!busy} onClick={() => run('solve', wedding, 'Seating everyone…')}>
                {out ? 'Re-plan from scratch' : `Seat all ${totalGuests} guests`}
              </button>
              <button
                disabled={!!busy || !out}
                onClick={() => addParty(lateKhannaFamily())}
                title={out ? '' : 'Make a plan first'}
              >
                Late RSVP: Khanna family (+6)
              </button>
              {stale && out && (
                <button className="warn" disabled={!!busy} onClick={() => run('reseat', wedding, 'Applying changes…')}>
                  Apply changes with fewest moves
                </button>
              )}
              <button className="ghost" disabled={!!busy} onClick={reset}>
                Reset
              </button>
            </div>
            <input
              className="search"
              placeholder="Find a guest or family…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Find a guest"
            />
          </div>
          <div className="floor-wrap">
            <FloorPlan
              venue={venue}
              parties={wedding.parties}
              assignment={assignment}
              moved={moved}
              problemTables={problemTables}
              highlightGuests={highlight}
              selectedTable={selected}
              onSelectTable={setSelected}
            />
            {busy && <div className="busy">{busy}</div>}
          </div>
          <Legend />
        </section>

        <aside className="side">
          {error && <div className="card error">{error}</div>}
          {!out && !busy && (
            <div className="card intro">
              <h2>How it works</h2>
              <ol>
                <li>Press <b>Seat all {totalGuests} guests</b>. The planner finds a workable plan in a second.</li>
                <li>Click any table to see who sits there and why.</li>
                <li>
                  Then try a <b>late RSVP</b>: the plan adjusts by moving as few people as possible, instead of
                  starting over.
                </li>
              </ol>
            </div>
          )}

          {out && m && (
            <div className="card">
              <p className={`headline ${out.result.violations.some((v) => v.hard) ? 'bad' : 'good'}`}>
                {out.result.violations.some((v) => v.hard) ? '⚠️ ' : '✅ '}
                {out.headline.split('. ')[0]}
              </p>
              <div className="tiles">
                <Tile label="Seated" value={`${m.seated}/${m.guests}`} ok={m.seated === m.guests} />
                <Tile label="Elders out of draught" value={`${m.eldersWarm}/${m.elders}`} ok={m.eldersWarm === m.elders} />
                <Tile label="Feuds kept apart" value={`${m.apartSatisfied}/${m.apartTotal}`} ok={m.apartSatisfied === m.apartTotal} />
                <Tile label="Wheelchairs fit" value={`${m.wheelchairOk}/${m.wheelchairTotal}`} ok={m.wheelchairOk === m.wheelchairTotal} />
                <Tile label="Families together" value={`${m.partiesTogether}/${m.parties}`} ok />
                {out.result.stats.mode === 'reseat' && <Tile label="Guests moved" value={`${m.moved}`} ok />}
              </div>
              {out.warnings.map((w) => (
                <p key={w} className="warning">
                  {w}
                </p>
              ))}
              {note && <p className="warning">{note}</p>}
              {stale && <p className="warning">You changed the guest list or rules. Apply the changes to update the plan.</p>}
            </div>
          )}

          {sel && (
            <div className="card">
              <div className="card-head">
                <h2>{sel.label}</h2>
                <button className="ghost small" onClick={() => setSelected(null)} aria-label="Close table details">
                  ✕
                </button>
              </div>
              <ul className="notes">
                {(out?.tableNotes[sel.id] ?? [`Warmth ${(sel.warmth ?? 0).toFixed(2)}`]).map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              <ul className="guest-list">
                {selGuests.map((x) => (
                  <li key={x.g.id} className={moved.has(x.g.id) ? 'moved' : ''}>
                    <span>{x.g.name}</span>
                    <span className="tags">
                      {x.g.elder && <i className="tag elder">elder</i>}
                      {x.g.wheelchair && <i className="tag wc">♿</i>}
                      {x.g.child && <i className="tag child">kid</i>}
                      {x.party.late && <i className="tag late">late</i>}
                      {moved.has(x.g.id) && <i className="tag mv">moved</i>}
                    </span>
                  </li>
                ))}
                {selGuests.length === 0 && <li className="muted">Nobody here yet.</li>}
              </ul>
            </div>
          )}

          {out && out.result.violations.length > 0 && (
            <div className="card">
              <h2>Things to check</h2>
              <ul className="problems">
                {out.result.violations.slice(0, 8).map((v, i) => (
                  <li key={i} className={v.hard ? 'hard' : 'soft'}>
                    <button className="link" onClick={() => v.tableId && setSelected(v.tableId)}>
                      {v.message}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <AddFamily onAdd={addParty} disabled={!!busy} />

          <Rules
            rules={wedding.rules}
            nameOf={nameOf}
            labels={[...labelToId.keys()]}
            labelToId={labelToId}
            onAdd={addRule}
            onRemove={removeRule}
          />

          {out && (
            <div className="card">
              <h2>Workflow run</h2>
              <ol className="trace">
                {out.trace.map((t) => (
                  <li key={t.step}>
                    <span>{t.step}</span>
                    <span className="muted">
                      {t.ms} ms · {t.where === 'aws-lambda' ? 'AWS Lambda' : 'browser'}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="muted small">
                {via === 'aws'
                  ? `Ran as an AWS Step Functions Express workflow${
                      out.executionArn ? ` (${out.executionArn.split(':').slice(-2).join(':')})` : ''
                    }.`
                  : 'Ran locally with the same code the AWS Lambda steps use.'}{' '}
                {out.result.stats.iterations.toLocaleString()} search steps in {out.result.stats.ms} ms.
              </p>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}

function Tile({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <div className={`tile ${ok ? '' : 'tile-bad'}`}>
      <div className="tile-value">{value}</div>
      <div className="tile-label">{label}</div>
    </div>
  );
}

function Legend() {
  return (
    <div className="legend">
      <span>
        <i className="dot seat-elder" /> Elder
      </span>
      <span>
        <i className="dot seat-wc" /> Wheelchair
      </span>
      <span>
        <i className="dot seat-child" /> Child
      </span>
      <span>
        <i className="dot seat-adult" /> Adult
      </span>
      <span>
        <i className="dot seat-empty" /> Empty seat
      </span>
      <span>
        <i className="dot moved-dot" /> Moved
      </span>
      <span>
        <i className="swatch warm" /> Warm table
      </span>
      <span>
        <i className="swatch cold" /> Draughty table
      </span>
    </div>
  );
}

function AddFamily({ onAdd, disabled }: { onAdd: (p: Party) => void; disabled: boolean }) {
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
          {open ? 'Close' : 'Add a family'}
        </button>
      </div>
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

function Rules(p: {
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
  const ida = p.labelToId.get(a);
  const idb = p.labelToId.get(b);

  return (
    <div className="card">
      <h2>Family rules</h2>
      <ul className="rules">
        {p.rules.map((r) => (
          <li key={r.id}>
            <span>
              {r.kind === 'apart' ? '🚫' : '🤝'} {p.nameOf.get(r.a)} {r.kind === 'apart' ? 'apart from' : 'with'}{' '}
              {p.nameOf.get(r.b)}
              {r.note && <span className="muted"> · {r.note}</span>}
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
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ida || !idb || ida === idb) return;
          p.onAdd({ id: `r${Date.now()}`, kind, a: ida, b: idb });
          setA('');
          setB('');
        }}
      >
        <input list="guest-names" placeholder="First guest" value={a} onChange={(e) => setA(e.target.value)} />
        <select value={kind} onChange={(e) => setKind(e.target.value as 'apart' | 'together')}>
          <option value="apart">must NOT sit with</option>
          <option value="together">should sit with</option>
        </select>
        <input list="guest-names" placeholder="Second guest" value={b} onChange={(e) => setB(e.target.value)} />
        <button disabled={!ida || !idb || ida === idb}>Add rule</button>
      </form>
    </div>
  );
}
