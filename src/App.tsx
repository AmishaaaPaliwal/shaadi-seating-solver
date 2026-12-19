import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiUrl, planSeating, type Via } from './api';
import { DayOf } from './components/DayOf';
import { checkDrop as checkDropRule } from './components/dragCheck';
import { FloorPlan } from './components/FloorPlan';
import { GuestList } from './components/GuestList';
import { Icon } from './components/Icon';
import { AddFamily, AwsPanel, GetStarted, Legend, Rules, ScoreCard, ThinkingCard } from './components/Panels';
import { KHANNA_ID, lateKhannaFamily, sampleWaitlist, sampleWedding, simulatedArrivals, type Wedding } from './data/sample';
import { checkManualPlan } from './solver/pipeline';
import type { Assignment, Party, PipelineOutput, Rule } from './solver/types';
import { computeWarmth, warmthBand } from './solver/warmth';

type Section = 'plan' | 'guests' | 'rules' | 'dayof' | 'aws';

/** Everything undo/redo restores. */
interface Snap {
  wedding: Wedding;
  out: PipelineOutput | null;
  prev: Assignment;
  via: Via | null;
  note?: string;
  stale: boolean;
  /** The last solver run (AWS or browser), shown on the AWS panel even after hand edits. */
  run: PipelineOutput | null;
  arrived: Record<string, boolean>;
  waitlist: Party[];
  released: number;
}

const fresh = (): Snap => ({
  wedding: sampleWedding(),
  out: null,
  prev: {},
  via: null,
  stale: false,
  run: null,
  arrived: {},
  waitlist: sampleWaitlist(),
  released: 0,
});
const Hall3D = lazy(() => import('./components/Hall3D'));
const GITHUB = 'https://github.com/amishaaapaliwal/shaadi-seating-solver';

export default function App() {
  const [snap, setSnap] = useState<Snap>(fresh);
  const [past, setPast] = useState<Snap[]>([]);
  const [future, setFuture] = useState<Snap[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<Section>('plan');
  const [mode3d, setMode3d] = useState(false);
  const { wedding, out, stale } = snap;

  const venue = useMemo(() => computeWarmth(wedding.venue), [wedding.venue]);
  const tableById = useMemo(() => new Map(venue.tables.map((t) => [t.id, t])), [venue.tables]);
  const guests = useMemo(
    () => wedding.parties.flatMap((party) => party.guests.map((g) => ({ g, party }))),
    [wedding.parties],
  );
  const labelToId = useMemo(() => new Map(guests.map((x) => [`${x.g.name} (${x.party.name})`, x.g.id])), [guests]);
  const nameOf = useMemo(() => new Map(guests.map((x) => [x.g.id, x.g.name])), [guests]);

  const assignment = useMemo(() => out?.result.assignment ?? {}, [out]);
  const moved = useMemo(() => new Set(out?.result.moved ?? []), [out]);
  const problemTables = useMemo(
    () => new Set((out?.result.violations ?? []).filter((v) => v.hard && v.tableId).map((v) => v.tableId!)),
    [out],
  );
  const highlight = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return new Set<string>();
    return new Set(
      guests.filter((x) => x.g.name.toLowerCase().includes(q) || x.party.name.toLowerCase().includes(q)).map((x) => x.g.id),
    );
  }, [query, guests]);

  // ---- history -------------------------------------------------------------
  function commit(from: Snap, next: Snap, record = true) {
    if (record) {
      setPast((p) => [...p.slice(-40), from]);
      setFuture([]);
    }
    setSnap(next);
  }
  function undo() {
    if (busy || !past.length) return;
    setFuture((f) => [snap, ...f]);
    setSnap(past[past.length - 1]);
    setPast((p) => p.slice(0, -1));
  }
  function redo() {
    if (busy || !future.length) return;
    setPast((p) => [...p, snap]);
    setSnap(future[0]);
    setFuture((f) => f.slice(1));
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      if ((e.target as Element).closest('input, textarea, select')) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- actions ---------------------------------------------------------------
  async function run(mode: 'solve' | 'reseat', base: Snap, label: string, from: Snap | null = base) {
    setBusy(label);
    setError(null);
    try {
      const res = await planSeating({
        mode,
        venue: base.wedding.venue,
        parties: base.wedding.parties,
        rules: base.wedding.rules,
        previous: mode === 'reseat' ? base.out?.result.assignment : undefined,
      });
      const next: Snap = {
        ...base,
        out: res.out,
        run: res.out,
        prev: base.out?.result.assignment ?? {},
        via: res.via,
        note: res.note,
        stale: false,
      };
      commit(from ?? base, next, from !== null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const thinking = apiUrl ? 'Asking AWS Step Functions…' : 'Solving…';
  const solveAll = () => run('solve', snap, thinking);
  const applyChanges = () => run('reseat', snap, 'Applying with the fewest moves…');

  function addParty(party: Party) {
    const next: Snap = { ...snap, wedding: { ...wedding, parties: [...wedding.parties, party] }, stale: !snap.out };
    commit(snap, next);
    setSection('plan');
    if (snap.out) setTimeout(() => run('reseat', next, `Fitting in ${party.name.replace(' (late RSVP)', '')}…`, null), 700);
  }
  function addRule(rule: Rule) {
    commit(snap, { ...snap, wedding: { ...wedding, rules: [...wedding.rules, rule] }, stale: true });
  }
  function removeRule(id: string) {
    commit(snap, { ...snap, wedding: { ...wedding, rules: wedding.rules.filter((r) => r.id !== id) }, stale: true });
  }
  // ---- drag-and-drop -------------------------------------------------------
  const dropCtx = useMemo(
    () => ({
      guestById: new Map(guests.map((x) => [x.g.id, x])),
      tables: tableById,
      assignment,
      rules: wedding.rules,
    }),
    [guests, tableById, assignment, wedding.rules],
  );
  const checkDrop = (gid: string, tid: string, swap?: string) => checkDropRule(dropCtx, gid, tid, swap);

  function manualPlan(base: Snap, w: Wedding, next: Assignment): Snap {
    const req = { mode: 'solve' as const, venue: w.venue, parties: w.parties, rules: w.rules };
    return { ...base, wedding: w, out: checkManualPlan(req, next, assignment), prev: assignment };
  }
  function moveGuest(gid: string, tid: string, swap?: string) {
    if (!out || busy) return;
    const next = { ...assignment };
    const from = next[gid];
    next[gid] = tid;
    if (swap) {
      if (from) next[swap] = from;
      else delete next[swap];
    }
    commit(snap, manualPlan(snap, wedding, next));
    setSelected(tid);
  }

  // ---- wedding day ---------------------------------------------------------
  function toggleArrived(pid: string) {
    const arrived = { ...snap.arrived };
    if (arrived[pid]) delete arrived[pid];
    else arrived[pid] = true;
    commit(snap, { ...snap, arrived });
  }
  function simulateArrivals() {
    commit(snap, { ...snap, arrived: simulatedArrivals(wedding.parties) });
  }
  function releaseNoShows() {
    const gone = new Set(wedding.parties.filter((x) => !snap.arrived[x.id]).flatMap((x) => x.guests.map((g) => g.id)));
    const w: Wedding = {
      ...wedding,
      parties: wedding.parties.filter((x) => snap.arrived[x.id]),
      rules: wedding.rules.filter((r) => !gone.has(r.a) && !gone.has(r.b)),
    };
    const next = Object.fromEntries(Object.entries(assignment).filter(([gid]) => !gone.has(gid)));
    commit(snap, { ...manualPlan(snap, w, next), released: snap.released + gone.size });
  }
  function seatWaitlist() {
    const arrived = { ...snap.arrived };
    for (const x of snap.waitlist) arrived[x.id] = true;
    const next: Snap = {
      ...snap,
      wedding: { ...wedding, parties: [...wedding.parties, ...snap.waitlist] },
      waitlist: [],
      arrived,
    };
    commit(snap, next);
    setTimeout(() => run('reseat', next, 'Seating the waitlist with the fewest moves…', null), 600);
  }

  function reset() {
    commit(snap, fresh());
    setSelected(null);
    setSection('plan');
  }

  const sel = selected ? tableById.get(selected) : null;
  const selGuests = sel ? guests.filter((x) => assignment[x.g.id] === sel.id) : [];
  const seats = venue.tables.reduce((s, t) => s + t.seats, 0);
  const hardCount = out?.result.violations.filter((v) => v.hard).length ?? 0;
  const khannaIn = wedding.parties.some((x) => x.id === KHANNA_ID);
  const dayOn = Object.keys(snap.arrived).length > 0;
  const away = useMemo(
    () => (dayOn ? new Set(wedding.parties.filter((x) => !snap.arrived[x.id]).flatMap((x) => x.guests.map((g) => g.id))) : null),
    [dayOn, wedding.parties, snap.arrived],
  );

  const rail: [Section, string, string, string][] = [
    ['plan', 'plan', 'Plan', hardCount ? String(hardCount) : ''],
    ['guests', 'users', 'Guests', ''],
    ['rules', 'rules', 'Rules', String(wedding.rules.length)],
    ['dayof', 'door', 'Day-of', snap.waitlist.length && dayOn ? String(snap.waitlist.length) : ''],
    ['aws', 'cloud', 'AWS', ''],
  ];

  const overlays: ReactNode = (
    <>
          <div className="float toolbar-main" role="toolbar" aria-label="Plan actions">
            <button className="btn primary" disabled={!!busy} onClick={solveAll}>
              <Icon name="sparkles" />
              {out ? 'Re-plan everyone' : `Seat all ${guests.length} guests`}
            </button>
            <button
              className="btn"
              disabled={!!busy || !out || khannaIn}
              onClick={() => addParty(lateKhannaFamily())}
              title={
                !out
                  ? 'Make a plan first'
                  : khannaIn
                    ? 'The Khanna family is already here. Undo to try again.'
                    : 'A family of 6 with a dadi in a wheelchair RSVPs the morning of the wedding'
              }
            >
              <Icon name="phone" />
              Late RSVP <span className="btn-note">Khanna +6</span>
            </button>
            <span className="sep" />
            <button className="icon-btn" onClick={undo} disabled={!!busy || !past.length} title="Undo (⌘Z)" aria-label="Undo">
              <Icon name="undo" />
            </button>
            <button className="icon-btn" onClick={redo} disabled={!!busy || !future.length} title="Redo (⇧⌘Z)" aria-label="Redo">
              <Icon name="redo" />
            </button>
            <button className="icon-btn" onClick={reset} disabled={!!busy || (!out && !past.length)} title="Start over" aria-label="Start over">
              <Icon name="reset" />
            </button>
          </div>

          <div className="float toolbar-right">
            <div className="view-toggle" role="group" aria-label="View">
              <button className={!mode3d ? 'on' : ''} onClick={() => setMode3d(false)} aria-pressed={!mode3d}>
                2D
              </button>
              <button className={mode3d ? 'on' : ''} onClick={() => setMode3d(true)} aria-pressed={mode3d}>
                <Icon name="cube" /> 3D
              </button>
            </div>
            <label className="searchbox">
              <Icon name="search" />
              <input
                placeholder="Find a guest or family"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Find a guest on the floor plan"
              />
              {query && (
                <button className="icon-btn tiny" onClick={() => setQuery('')} aria-label="Clear search">
                  <Icon name="x" />
                </button>
              )}
            </label>
            <span className={`aws-pill ${apiUrl ? 'on' : ''}`} title={apiUrl ? 'Plans run on AWS Step Functions + Lambda' : 'No backend configured; the same solver runs in your browser'}>
              <span className="pulse" />
              {apiUrl ? (
                <span>
                  <b>Live on AWS</b> · Step Functions
                </span>
              ) : (
                <span>
                  <b>Offline</b> · solving in browser
                </span>
              )}
            </span>
          </div>

          {sel && (
            <div className="float inspector">
              <div className="card-head">
                <h2>
                  {sel.label} <span className={`band band-${warmthBand(sel.warmth ?? 0.5)}`}>{warmthBand(sel.warmth ?? 0.5)}</span>
                </h2>
                <button className="icon-btn tiny" onClick={() => setSelected(null)} aria-label="Close table details">
                  <Icon name="x" />
                </button>
              </div>
              <p className="muted small">
                {selGuests.length}/{sel.seats} seated · warmth {(sel.warmth ?? 0).toFixed(2)}
                {sel.wheelchairSpaces > 0 && ` · ♿ ${sel.wheelchairSpaces} spaces`}
              </p>
              <ul className="notes">
                {(out?.tableNotes[sel.id] ?? []).slice(1).map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              <ul className="seat-list">
                {selGuests.map((x) => (
                  <li key={x.g.id} className={moved.has(x.g.id) ? 'moved' : ''}>
                    <span>
                      {x.g.name}
                      <span className="muted small"> · {x.party.name}</span>
                    </span>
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

          <Legend dayOf={dayOn} />
          {busy && (
            <div className="float toast" role="status">
              <span className="spinner" /> {busy}
            </div>
          )}
    </>
  );

  return (
    <div className="shell">
      <nav className="rail" aria-label="Sections">
        <div className="rail-logo" title="Shaadi Seating Solver">
          <Logo />
        </div>
        {rail.map(([id, icon, label, badge]) => (
          <button key={id} className={`rail-btn ${section === id ? 'on' : ''}`} onClick={() => setSection(id)} aria-current={section === id}>
            <Icon name={icon} />
            <span>{label}</span>
            {badge && <i className={`rail-badge ${id === 'plan' ? 'bad' : ''}`}>{badge}</i>}
          </button>
        ))}
        <div className="rail-spacer" />
        <a className="rail-btn" href={GITHUB} target="_blank" rel="noreferrer">
          <Icon name="code" />
          <span>Code</span>
        </a>
      </nav>

      <aside className="panel">
        <header className="panel-head">
          <p className="brandline">Shaadi Seating Solver</p>
          <h1>Sharma × Kapoor wedding</h1>
          <p className="muted small">
            {guests.length} guests · {venue.tables.length} tables · {seats} seats
          </p>
        </header>
        <div className="panel-body">
          {error && <div className="card error">{error}</div>}

          {section === 'plan' && (
            <>
              {!out && <GetStarted guests={guests.length} tables={venue.tables.length} busy={!!busy} onStart={solveAll} />}
              {out && <ScoreCard out={out} stale={stale} />}
              {stale && out && (
                <button className="btn primary block" disabled={!!busy} onClick={applyChanges}>
                  Apply changes with the fewest moves
                </button>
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
              {out && <AddFamily onAdd={addParty} disabled={!!busy} />}
              {snap.run && <ThinkingCard out={snap.run} />}
            </>
          )}
          {section === 'guests' && (
            <GuestList
              parties={wedding.parties}
              tables={venue.tables}
              rules={wedding.rules}
              assignment={assignment}
              prevAssignment={snap.prev}
              result={out?.result ?? null}
              onSelectTable={setSelected}
            />
          )}
          {section === 'rules' && (
            <>
              <Rules
                rules={wedding.rules}
                nameOf={nameOf}
                labels={[...labelToId.keys()]}
                labelToId={labelToId}
                onAdd={addRule}
                onRemove={removeRule}
              />
              {stale && out && (
                <button className="btn primary block" disabled={!!busy} onClick={applyChanges}>
                  Apply rules with the fewest moves
                </button>
              )}
            </>
          )}
          {section === 'dayof' && (
            <DayOf
              parties={wedding.parties}
              arrived={snap.arrived}
              assignment={assignment}
              seats={seats}
              waitlist={snap.waitlist}
              released={snap.released}
              hasPlan={!!out}
              busy={!!busy}
              onToggle={toggleArrived}
              onSimulate={simulateArrivals}
              onRelease={releaseNoShows}
              onSeatWaitlist={seatWaitlist}
            />
          )}
          {section === 'aws' && <AwsPanel out={snap.run} via={snap.via} note={snap.note} />}
        </div>
        <footer className="panel-foot">
          Built for WinterHacks 2026 ·{' '}
          <a href={GITHUB} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </footer>
      </aside>

      <main className="work">
        {mode3d ? (
          <Suspense fallback={<div className="canvas loading3d">Loading 3D hall…</div>}>
            <Hall3D
              venue={venue}
              parties={wedding.parties}
              assignment={assignment}
              moved={moved}
              away={away}
              selectedTable={selected}
              onSelectTable={setSelected}
            >
              {overlays}
            </Hall3D>
          </Suspense>
        ) : (
          <FloorPlan
            venue={venue}
            parties={wedding.parties}
            assignment={assignment}
            moved={moved}
            problemTables={problemTables}
            highlightGuests={highlight}
            selectedTable={selected}
            onSelectTable={setSelected}
            onMoveGuest={out && !busy ? moveGuest : undefined}
            checkDrop={checkDrop}
            away={away}
          >
            {overlays}
          </FloorPlan>
        )}
      </main>
    </div>
  );
}

function Logo() {
  return (
    <svg className="logo" viewBox="0 0 64 64" aria-hidden>
      <circle cx="32" cy="32" r="30" fill="#7a1f3d" />
      <circle cx="32" cy="32" r="11" fill="#f4a024" />
      <g fill="#fde7c4">
        {Array.from({ length: 8 }).map((_, i) => {
          const a = (i / 8) * Math.PI * 2;
          return <circle key={i} cx={32 + Math.cos(a) * 21} cy={32 + Math.sin(a) * 21} r="4.6" />;
        })}
      </g>
    </svg>
  );
}
