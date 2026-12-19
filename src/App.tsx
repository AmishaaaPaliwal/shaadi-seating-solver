import { useMemo, useState } from 'react';
import { apiUrl, planSeating, type Via } from './api';
import { FloorPlan } from './components/FloorPlan';
import { GuestList } from './components/GuestList';
import { AddFamily, Hero, Legend, Rules, ScoreCard, ThinkingCard, WorkflowCard } from './components/Panels';
import { lateKhannaFamily, sampleWedding, type Wedding } from './data/sample';
import type { Assignment, Party, PipelineOutput, Rule } from './solver/types';
import { computeWarmth, warmthBand } from './solver/warmth';

type Tab = 'plan' | 'guests' | 'rules';

export default function App() {
  const [wedding, setWedding] = useState<Wedding>(() => sampleWedding());
  const [out, setOut] = useState<PipelineOutput | null>(null);
  const [prevAssignment, setPrevAssignment] = useState<Assignment>({});
  const [via, setVia] = useState<Via | null>(null);
  const [note, setNote] = useState<string | undefined>();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [stale, setStale] = useState(false);
  const [tab, setTab] = useState<Tab>('plan');

  const venue = useMemo(() => computeWarmth(wedding.venue), [wedding.venue]);
  const tableById = useMemo(() => new Map(venue.tables.map((t) => [t.id, t])), [venue.tables]);
  const guests = useMemo(
    () => wedding.parties.flatMap((party) => party.guests.map((g) => ({ g, party }))),
    [wedding.parties],
  );
  const labelToId = useMemo(
    () => new Map(guests.map((x) => [`${x.g.name} (${x.party.name})`, x.g.id])),
    [guests],
  );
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
      guests
        .filter((x) => x.g.name.toLowerCase().includes(q) || x.party.name.toLowerCase().includes(q))
        .map((x) => x.g.id),
    );
  }, [query, guests]);

  async function run(mode: 'solve' | 'reseat', w: Wedding, label: string) {
    setBusy(label);
    setError(null);
    try {
      const res = await planSeating({
        mode,
        venue: w.venue,
        parties: w.parties,
        rules: w.rules,
        previous: mode === 'reseat' ? out?.result.assignment : undefined,
      });
      setPrevAssignment(out?.result.assignment ?? {});
      setOut(res.out);
      setVia(res.via);
      setNote(res.note);
      setStale(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const thinking = apiUrl ? 'Asking AWS Step Functions…' : 'Solving…';

  function addParty(party: Party) {
    const w = { ...wedding, parties: [...wedding.parties, party] };
    setWedding(w);
    setTab('plan');
    if (out) setTimeout(() => run('reseat', w, `Fitting in ${party.name.replace(' (late RSVP)', '')}…`), 700);
    else setStale(true);
  }
  function addRule(rule: Rule) {
    setWedding({ ...wedding, rules: [...wedding.rules, rule] });
    setStale(true);
  }
  function removeRule(id: string) {
    setWedding({ ...wedding, rules: wedding.rules.filter((r) => r.id !== id) });
    setStale(true);
  }
  function reset() {
    setWedding(sampleWedding());
    setOut(null);
    setPrevAssignment({});
    setVia(null);
    setSelected(null);
    setStale(false);
    setTab('plan');
  }

  const sel = selected ? tableById.get(selected) : null;
  const selGuests = sel ? guests.filter((x) => assignment[x.g.id] === sel.id) : [];
  const seats = venue.tables.reduce((s, t) => s + t.seats, 0);
  const hardCount = out?.result.violations.filter((v) => v.hard).length ?? 0;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <Logo />
          <div>
            <h1>Shaadi Seating Solver</h1>
            <p className="sub">
              Sharma × Kapoor wedding · {guests.length} guests · {venue.tables.length} tables · {seats} seats
            </p>
          </div>
        </div>
        <div className={`aws-status ${apiUrl ? 'on' : ''}`}>
          <span className="pulse" />
          {apiUrl ? (
            <span>
              <b>Live on AWS</b> · Step Functions + Lambda
            </span>
          ) : (
            <span>
              <b>Offline mode</b> · solving in the browser
            </span>
          )}
        </div>
      </header>

      <main className="layout">
        <section className="plan-card">
          <div className="toolbar">
            <div className="actions">
              <button className="primary" disabled={!!busy} onClick={() => run('solve', wedding, thinking)}>
                {out ? '↻ Re-plan from scratch' : `Seat all ${guests.length} guests`}
              </button>
              <button
                className="accent"
                disabled={!!busy || !out}
                onClick={() => addParty(lateKhannaFamily())}
                title={out ? 'A family of 6 with a dadi in a wheelchair RSVPs the morning of the wedding' : 'Make a plan first'}
              >
                📞 Late RSVP: Khanna family +6
              </button>
              {stale && out && (
                <button className="warn" disabled={!!busy} onClick={() => run('reseat', wedding, 'Applying with fewest moves…')}>
                  Apply changes with fewest moves
                </button>
              )}
              <button className="ghost" disabled={!!busy} onClick={reset}>
                Reset
              </button>
            </div>
            <input
              className="search"
              placeholder="🔍 Find a guest…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Find a guest on the floor plan"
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
              onSelectTable={(id) => setSelected(id)}
            />
            {busy && (
              <div className="busy" role="status">
                <span className="spinner" /> {busy}
              </div>
            )}
          </div>
          <Legend />
        </section>

        <aside className="side">
          {error && <div className="card error">{error}</div>}

          {sel && (
            <div className="card drawer">
              <div className="card-head">
                <h2>
                  {sel.label}{' '}
                  <span className={`band band-${warmthBand(sel.warmth ?? 0.5)}`}>{warmthBand(sel.warmth ?? 0.5)}</span>
                </h2>
                <button className="ghost small" onClick={() => setSelected(null)} aria-label="Close table details">
                  ✕
                </button>
              </div>
              <ul className="notes">
                {(out?.tableNotes[sel.id] ?? [`Warmth ${(sel.warmth ?? 0).toFixed(2)}`]).slice(1).map((n) => (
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

          <div className="tabs" role="tablist">
            {(
              [
                ['plan', 'Plan', hardCount ? String(hardCount) : ''],
                ['guests', 'Guests', String(guests.length)],
                ['rules', 'Rules', String(wedding.rules.length)],
              ] as [Tab, string, string][]
            ).map(([id, label, badge]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
                {label}
                {badge && <span className={`tab-badge ${id === 'plan' ? 'bad' : ''}`}>{badge}</span>}
              </button>
            ))}
          </div>

          {tab === 'plan' && (
            <>
              {!out && <Hero guests={guests.length} tables={venue.tables.length} busy={!!busy} onStart={() => run('solve', wedding, thinking)} />}
              {out && <ScoreCard out={out} stale={stale} />}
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
              {out && <ThinkingCard out={out} />}
              {out && <WorkflowCard out={out} via={via} note={note} />}
            </>
          )}
          {tab === 'guests' && (
            <div className="card">
              <GuestList
                parties={wedding.parties}
                tables={venue.tables}
                rules={wedding.rules}
                assignment={assignment}
                prevAssignment={prevAssignment}
                result={out?.result ?? null}
                onSelectTable={setSelected}
              />
            </div>
          )}
          {tab === 'rules' && (
            <div className="card">
              <Rules
                rules={wedding.rules}
                nameOf={nameOf}
                labels={[...labelToId.keys()]}
                labelToId={labelToId}
                onAdd={addRule}
                onRemove={removeRule}
              />
              {stale && out && (
                <button className="warn full" disabled={!!busy} onClick={() => run('reseat', wedding, 'Applying with fewest moves…')}>
                  Apply rules with fewest moves
                </button>
              )}
            </div>
          )}
        </aside>
      </main>
      <footer className="foot">
        Built for WinterHacks 2026 on AWS Amplify, AWS Step Functions and AWS Lambda ·{' '}
        <a href="https://github.com/amishaaapaliwal/shaadi-seating-solver" target="_blank" rel="noreferrer">
          Source on GitHub
        </a>
      </footer>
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
