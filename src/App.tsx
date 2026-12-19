import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiUrl, planSeating, type Via } from './api';
import { DayOf } from './components/DayOf';
import { Logo } from './components/Logo';
import { NextStep } from './components/NextStep';
import { SeatChanges } from './components/SeatChanges';
import { ImportGuests } from './components/ImportGuests';
import { downloadCsv, PrintSheet } from './components/PrintSheet';
import { SharePanel, type Published } from './components/SharePanel';
import { EVENTS, eventWedding, type EventKey, type GuestBook } from './data/events';
import type { Directory } from './directory';
import { checkDrop as checkDropRule } from './components/dragCheck';
import { FloorPlan } from './components/FloorPlan';
import { GuestList } from './components/GuestList';
import { AddMenu, EditHint, TableEditor, type AddKind } from './components/LayoutTools';
import { tableBox } from './components/seating';
import { Icon } from './components/Icon';
import { AddFamily, AwsPanel, GetStarted, Legend, Rules, ScoreCard, ThinkingCard } from './components/Panels';
import { KHANNA_ID, lateKhannaFamily, sampleWaitlist, sampleWedding, simulatedArrivals, type Wedding } from './data/sample';
import { checkManualPlan } from './solver/pipeline';
import type { Assignment, Party, PipelineOutput, Rule, Table, Venue } from './solver/types';
import { computeWarmth, warmthBand } from './solver/warmth';

type Section = 'plan' | 'guests' | 'rules' | 'dayof' | 'share' | 'aws';
const TITLE = 'Sharma × Kapoor wedding';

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

interface Book extends GuestBook {
  /** still the built-in sample guests (which come with a demo waitlist) */
  sample: boolean;
}
const sampleBook = (): Book => {
  const w = sampleWedding();
  return { parties: w.parties, rules: w.rules, sample: true };
};
const fresh = (key: EventKey = 'wedding', book: Book = sampleBook()): Snap => ({
  wedding: eventWedding(key, book),
  out: null,
  prev: {},
  via: null,
  stale: false,
  run: null,
  arrived: {},
  waitlist: book.sample ? sampleWaitlist() : [],
  released: 0,
});
interface EventState {
  snap: Snap;
  past: Snap[];
  future: Snap[];
}
const Hall3D = lazy(() => import('./components/Hall3D'));
const hasWebGL = () => {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
};

export default function App() {
  const [book, setBook] = useState<Book>(sampleBook);
  const [eventKey, setEventKey] = useState<EventKey>('wedding');
  const [stash, setStash] = useState<Partial<Record<EventKey, EventState>>>({});
  const [published, setPublished] = useState<Partial<Record<EventKey, Published>>>({});
  const [snap, setSnap] = useState<Snap>(() => fresh('wedding', book));
  const [past, setPast] = useState<Snap[]>([]);
  const [future, setFuture] = useState<Snap[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [resultsOpen, setResultsOpen] = useState(false);
  const [section, setSection] = useState<Section>('plan');
  const [panelOpen, setPanelOpen] = useState(true);
  const [guideOff, setGuideOff] = useState(() => localStorage.getItem('ss-guide-off') === '1');
  const openSection = (id: Section) => {
    // Clicking the open section again hides the panel; any other section opens it.
    if (id === section && panelOpen) setPanelOpen(false);
    else {
      setSection(id);
      setPanelOpen(true);
    }
  };
  const [mode3d, setMode3d] = useState(hasWebGL);
  const [editLayout, setEditLayout] = useState(false);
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
  /** Best guest at a full table to trade places with `gid`: fewest rule problems for both of them. */
  function findSwap(gid: string, tid: string) {
    const rank = { ok: 0, warn: 1, same: 2, bad: 3 } as const;
    let best: { swap: string; name: string; verdict: ReturnType<typeof checkDrop>; score: number } | null = null;
    for (const [other, t] of Object.entries(assignment)) {
      if (t !== tid || other === gid) continue;
      const verdict = checkDrop(gid, tid, other);
      if (verdict.level === 'bad' || verdict.level === 'same') continue;
      // Prefer moving someone who is alone at that table, and never an elder or wheelchair user if avoidable.
      const who = dropCtx.guestById.get(other);
      const family = who ? who.party.guests.filter((x) => x.id !== other && assignment[x.id] === tid).length : 0;
      const score =
        rank[verdict.level] * 1000 + family * 20 + (who?.g.wheelchair ? 500 : 0) + (who?.g.elder ? 300 : 0) + verdict.reasons.filter((r) => !r.ok).length;
      if (!best || score < best.score) best = { swap: other, name: dropCtx.guestById.get(other)?.g.name ?? other, verdict, score };
    }
    return best;
  }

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

  // ---- layout builder ------------------------------------------------------
  /** Change the hall. Guests at removed seats go back to the entrance and the plan is re-checked. */
  function changeVenue(v: Venue) {
    const w: Wedding = { ...wedding, venue: v };
    if (!out) {
      commit(snap, { ...snap, wedding: w });
      return;
    }
    const cap = new Map(v.tables.map((t) => [t.id, t.seats]));
    const used = new Map<string, number>();
    const next: Assignment = {};
    for (const [gid, tid] of Object.entries(assignment)) {
      const n = used.get(tid) ?? 0;
      if (!cap.has(tid) || n >= cap.get(tid)!) continue;
      used.set(tid, n + 1);
      next[gid] = tid;
    }
    commit(snap, { ...manualPlan(snap, w, next), stale: false });
  }
  function moveTable(id: string, x: number, y: number) {
    changeVenue({ ...wedding.venue, tables: wedding.venue.tables.map((t) => (t.id === id ? { ...t, x, y } : t)) });
    setSelected(id);
  }
  function moveHeater(i: number, x: number, y: number) {
    changeVenue({ ...wedding.venue, heaters: wedding.venue.heaters.map((h, j) => (j === i ? { x, y } : h)) });
  }
  function updateTable(t: Table) {
    const { warmth: _w, ...clean } = t;
    void _w;
    changeVenue({ ...wedding.venue, tables: wedding.venue.tables.map((x) => (x.id === t.id ? clean : x)) });
  }
  function deleteTable(id: string) {
    changeVenue({ ...wedding.venue, tables: wedding.venue.tables.filter((t) => t.id !== id) });
    setSelected(null);
  }
  /** Find an empty spot for a new item, scanning from the middle of the hall outwards. */
  function freeSpot(hw: number, hh: number) {
    const v = wedding.venue;
    const boxes = v.tables.map((t) => ({ x: t.x, y: t.y, ...tableBox(t) }));
    const stage = v.stage;
    const ok = (x: number, y: number) =>
      x - hw > 10 &&
      x + hw < v.width - 10 &&
      y - hh > 10 &&
      y + hh < v.height - 30 &&
      !(stage && x + hw > stage.x - 10 && x - hw < stage.x + stage.w + 10 && y - hh < stage.y + stage.h + 10) &&
      boxes.every((b) => Math.abs(b.x - x) > b.hw + hw + 8 || Math.abs(b.y - y) > b.hh + hh + 8);
    const cx = v.width / 2;
    const cy = v.height / 2;
    for (let r = 0; r < Math.max(v.width, v.height); r += 10)
      for (let a = 0; a < 24; a++) {
        const x = Math.round((cx + Math.cos((a / 24) * Math.PI * 2) * r) / 10) * 10;
        const y = Math.round((cy + Math.sin((a / 24) * Math.PI * 2) * r) / 10) * 10;
        if (ok(x, y)) return { x, y };
      }
    return { x: cx, y: cy };
  }
  function addItem(kind: AddKind) {
    const v = wedding.venue;
    if (kind === 'heater') {
      const p = freeSpot(14, 14);
      changeVenue({ ...v, heaters: [...v.heaters, p] });
      return;
    }
    const n = Math.max(0, ...v.tables.map((t) => Number(t.id.slice(1)) || 0)) + 1;
    const seats = kind === 'round' ? 10 : kind === 'rect' ? 8 : 10;
    const draft: Table = { id: `T${n}`, label: `Table ${n}`, x: 0, y: 0, seats, wheelchairSpaces: 0, shape: kind };
    const b = tableBox(draft);
    const p = freeSpot(b.hw, b.hh);
    changeVenue({ ...v, tables: [...v.tables, { ...draft, ...p }] });
    setSelected(draft.id);
  }
  function startEditLayout() {
    setEditLayout(true);
    setMode3d(false);
  }

  // ---- events --------------------------------------------------------------
  function switchEvent(k: EventKey) {
    if (k === eventKey || busy) return;
    const next = stash[k] ?? { snap: fresh(k, book), past: [], future: [] };
    setStash((st) => ({ ...st, [eventKey]: { snap, past, future }, [k]: undefined }));
    setSnap(next.snap);
    setPast(next.past);
    setFuture(next.future);
    setEventKey(k);
    setSelected(null);
    setEditLayout(false);
  }
  function importGuests(parties: Party[]) {
    const nb: Book = { parties, rules: [], sample: false };
    setBook(nb);
    setStash({});
    setPublished({});
    commit(snap, fresh(eventKey, nb));
    setSelected(null);
    setSection('plan');
  }

  // ---- share / export ------------------------------------------------------
  const eventName = EVENTS.find((e) => e.key === eventKey)!.name;
  const planSig = useMemo(() => {
    let h = 7;
    for (const [g, t] of Object.entries(assignment).sort()) for (const c of g + t) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return `${Object.keys(assignment).length}:${h}`;
  }, [assignment]);
  function buildDirectory(id: string): Directory {
    return {
      id,
      title: TITLE,
      event: eventName,
      updatedAt: new Date().toISOString(),
      venue: {
        width: venue.width,
        height: venue.height,
        stage: venue.stage,
        draughts: venue.draughts,
        tables: venue.tables.map(({ id, label, x, y, seats, shape }) => ({ id, label, x, y, seats, shape })),
      },
      guests: guests.filter((x) => assignment[x.g.id]).map((x) => ({ n: x.g.name, f: x.party.name, t: assignment[x.g.id] })),
    };
  }

  function reset() {
    commit(snap, fresh(eventKey, book));
    setSelected(null);
    setEditLayout(false);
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
    ['rules', 'rules', 'Rules', wedding.rules.length ? String(wedding.rules.length) : ''],
    ['share', 'qr', 'Share', ''],
    ['dayof', 'door', 'On the day', snap.waitlist.length && dayOn ? String(snap.waitlist.length) : ''],
    ['aws', 'cloud', 'AWS', ''],
  ];

  const overlays: ReactNode = (
    <>
          <div className="float toolbar-main" role="toolbar" aria-label="Plan actions">
            <button className="btn primary" disabled={!!busy} onClick={solveAll}>
              <Icon name="sparkles" />
              {out ? 'Re-plan everyone' : `Seat all ${guests.length} guests`}
            </button>
            {out && (
              <button
                className={`btn ${khannaIn ? 'done' : ''}`}
                disabled={!!busy || khannaIn}
                onClick={() => addParty(lateKhannaFamily())}
                title={
                  khannaIn
                    ? 'The Khanna family is seated. Undo to try it again.'
                    : 'Demo: the Khanna family of 6, with a dadi in a wheelchair, calls on the wedding morning'
                }
              >
                <Icon name={khannaIn ? 'check' : 'phone'} />
                {khannaIn ? (
                  'Khannas fitted in'
                ) : (
                  <>
                    Late RSVP <span className="btn-note">family of 6</span>
                  </>
                )}
              </button>
            )}
            <button className={`btn ${editLayout ? 'on' : ''}`} onClick={() => (editLayout ? setEditLayout(false) : startEditLayout())} disabled={!!busy}>
              <Icon name="plan" />
              {editLayout ? 'Done editing' : 'Edit layout'}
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
              <button
                className={mode3d ? 'on' : ''}
                onClick={() => {
                  setMode3d(true);
                  setEditLayout(false);
                }}
                aria-pressed={mode3d}
              >
                <Icon name="cube" /> 3D
              </button>
            </div>
            <label className="searchbox">
              <Icon name="search" />
              <input
                placeholder="Find a guest or family"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setResultsOpen(true);
                }}
                onFocus={() => setResultsOpen(true)}
                onKeyDown={(e) => e.key === 'Escape' && setResultsOpen(false)}
                aria-label="Find a guest on the floor plan"
              />
              {query && (
                <button className="icon-btn tiny" onClick={() => setQuery('')} aria-label="Clear search">
                  <Icon name="x" />
                </button>
              )}
              {resultsOpen && query.trim().length >= 2 && (
                <div className="search-results" role="listbox">
                  {highlight.size === 0 ? (
                    <p className="sr-empty">No guest or family matches “{query.trim()}”</p>
                  ) : (
                    <>
                      <p className="sr-count">
                        {highlight.size} found · highlighted on the plan
                      </p>
                      {guests
                        .filter((x) => highlight.has(x.g.id))
                        .slice(0, 8)
                        .map((x) => {
                          const tid = assignment[x.g.id];
                          return (
                            <button
                              key={x.g.id}
                              role="option"
                              className="sr-item"
                              onClick={(e) => {
                                e.preventDefault();
                                if (tid) setSelected(tid);
                                setResultsOpen(false);
                              }}
                            >
                              <span>
                                <b>{x.g.name}</b> <span className="muted">· {x.party.name}</span>
                              </span>
                              <span className={`sr-table ${tid ? '' : 'none'}`}>{tid ? tableById.get(tid)?.label ?? tid : 'Not seated yet'}</span>
                            </button>
                          );
                        })}
                      {highlight.size > 8 && <p className="sr-count">and {highlight.size - 8} more</p>}
                    </>
                  )}
                </div>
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

          {editLayout && <AddMenu onAdd={addItem} onDone={() => setEditLayout(false)} />}
          {editLayout && <EditHint />}
          {sel && editLayout && (
            <TableEditor
              table={sel}
              seated={selGuests.length}
              onChange={updateTable}
              onDelete={() => deleteTable(sel.id)}
              onClose={() => setSelected(null)}
            />
          )}
          {sel && !editLayout && (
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

          {!editLayout && <Legend dayOf={dayOn} />}
          {busy && (
            <div className="float toast" role="status">
              <span className="spinner" /> {busy}
            </div>
          )}
    </>
  );

  return (
    <div className={`shell ${panelOpen ? '' : 'collapsed'}`}>
      {out && <PrintSheet title={TITLE} event={eventName} parties={wedding.parties} tables={venue.tables} assignment={assignment} />}
      <nav className="rail" aria-label="Sections">
        <div className="rail-logo" title="Shaadi Seating Solver">
          <Logo className="logo" />
        </div>
        {rail.map(([id, icon, label, badge]) => (
          <button key={id} className={`rail-btn ${section === id && panelOpen ? 'on' : ''}`} onClick={() => openSection(id)} aria-current={section === id && panelOpen}>
            <Icon name={icon} />
            <span>{label}</span>
            {badge && <i className={`rail-badge ${id === 'plan' ? 'bad' : ''}`}>{badge}</i>}
          </button>
        ))}
        <div className="rail-spacer" />
        <button
          className="rail-btn rail-toggle"
          onClick={() => setPanelOpen((o) => !o)}
          title={panelOpen ? 'Hide panel for a bigger hall' : 'Show panel'}
          aria-label={panelOpen ? 'Hide panel' : 'Show panel'}
        >
          <Icon name={panelOpen ? 'collapse' : 'expand'} />
          <span>{panelOpen ? 'Hide' : 'Show'}</span>
        </button>
      </nav>

      <aside className="panel" hidden={!panelOpen}>
        <header className="panel-head">
          <p className="brandline">Shaadi Seating Solver</p>
          <h1>{TITLE}</h1>
          <div className="event-tabs" role="tablist" aria-label="Wedding events">
            {EVENTS.map((e) => (
              <button
                key={e.key}
                role="tab"
                aria-selected={eventKey === e.key}
                className={eventKey === e.key ? 'on' : ''}
                onClick={() => switchEvent(e.key)}
                title={`${e.who} · ${e.hall}`}
              >
                {e.name}
                {(e.key === eventKey ? !!out : !!stash[e.key]?.snap.out) && <i className="dot" />}
              </button>
            ))}
          </div>
          <p className="muted small">
            {guests.length} guests · {venue.tables.length} {venue.tables.every((t) => t.shape === 'row') ? 'rows' : 'tables'} · {seats} seats
          </p>
        </header>
        <div className="panel-body">
          {error && <div className="card error">{error}</div>}

          {section === 'plan' && out && !guideOff && (
            <NextStep
              steps={[
                { done: !!out, label: 'Seat everyone' },
                {
                  done: khannaIn,
                  label: 'Try a late RSVP',
                  hint: 'A family of 6 calls on the wedding morning. See how few guests move.',
                  action: 'Try a late RSVP',
                  onAction: () => addParty(lateKhannaFamily()),
                },
                {
                  done: !!published[eventKey],
                  label: 'Share the QR code',
                  hint: 'Publish the plan so guests can scan, type their name and find their table.',
                  action: 'Open Share',
                  onAction: () => setSection('share'),
                },
                {
                  done: dayOn,
                  label: 'Run the wedding day',
                  hint: 'Check families in at the door, release no-shows and handle seat changes.',
                  action: 'Open On the day',
                  onAction: () => setSection('dayof'),
                },
              ]}
              busy={!!busy}
              onClose={() => {
                localStorage.setItem('ss-guide-off', '1');
                setGuideOff(true);
              }}
            />
          )}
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
          {section === 'guests' && <ImportGuests seats={seats} onImport={importGuests} />}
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
          {section === 'share' && (
            <>
              <SharePanel
                eventKey={eventKey}
                eventName={eventName}
                build={buildDirectory}
                sig={planSig}
                published={published[eventKey]}
                onPublished={(p) => setPublished((x) => ({ ...x, [eventKey]: p }))}
                hasPlan={!!out}
              />
              <div className="card">
                <h2>Print and export</h2>
                <p className="muted small">An A–Z list for the entrance board plus every table's guests, or a spreadsheet for the caterer.</p>
                <div className="share-actions">
                  <button className="btn" disabled={!out} onClick={() => window.print()}>
                    <Icon name="print" /> Print seating chart
                  </button>
                  <button
                    className="btn"
                    disabled={!out}
                    onClick={() => downloadCsv(`seating-${eventKey}.csv`, wedding.parties, venue.tables, assignment)}
                  >
                    <Icon name="download" /> Download CSV
                  </button>
                </div>
              </div>
            </>
          )}
          {section === 'dayof' && (
            <div className="card dayof-intro">
              <h2>On the wedding day</h2>
              <p className="muted small">
                Keep this open at the venue while guests arrive. Tick families in at the door, free the seats of no-shows,
                seat relatives who turned up unannounced, and approve seat changes guests send from the QR page.
              </p>
            </div>
          )}
          {section === 'dayof' && out && (
            <SeatChanges
              eventKey={eventKey}
              published={!!published[eventKey]}
              findGuest={(n, f) => {
                const party = wedding.parties.find((x) => x.name === f);
                return party?.guests.find((g) => g.name === n)?.id ?? null;
              }}
              currentTable={(gid) => assignment[gid]}
              tableLabel={(tid) => tableById.get(tid)?.label ?? tid}
              check={(gid, tid) => checkDrop(gid, tid)}
              findSwap={findSwap}
              onAccept={(gid, tid, swap) => moveGuest(gid, tid, swap)}
            />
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
              highlightGuests={highlight}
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
            onMoveGuest={out && !busy && !editLayout ? moveGuest : undefined}
            editLayout={editLayout}
            onMoveTable={moveTable}
            onMoveHeater={moveHeater}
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

