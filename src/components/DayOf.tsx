import { useState } from 'react';
import type { Assignment, Party } from '../solver/types';

interface Props {
  parties: Party[];
  arrived: Record<string, boolean>;
  assignment: Assignment;
  seats: number;
  waitlist: Party[];
  released: number;
  hasPlan: boolean;
  busy: boolean;
  onToggle: (partyId: string) => void;
  onSimulate: () => void;
  onRelease: () => void;
  onSeatWaitlist: () => void;
}

const count = (ps: Party[]) => ps.reduce((s, p) => s + p.guests.length, 0);

/** Wedding day: check families in at the door, release no-shows, seat the waitlist. */
export function DayOf(p: Props) {
  const [q, setQ] = useState('');
  const started = Object.keys(p.arrived).length > 0;
  const here = p.parties.filter((x) => p.arrived[x.id]);
  const missing = p.parties.filter((x) => !p.arrived[x.id]);
  const guests = count(p.parties);
  const arrivedGuests = count(here);
  const seated = Object.keys(p.assignment).length;
  const free = p.seats - seated;
  const pct = guests ? Math.round((arrivedGuests / guests) * 100) : 0;
  const ql = q.trim().toLowerCase();
  const list = p.parties.filter((x) => !ql || x.name.toLowerCase().includes(ql) || x.guests.some((g) => g.name.toLowerCase().includes(ql)));
  const waitGuests = count(p.waitlist);

  if (!p.hasPlan)
    return (
      <div className="card">
        <p className="eyebrow">Wedding day</p>
        <h2>Make a plan first</h2>
        <p className="muted small">Seat your guests on the Plan tab, then come back here to check families in at the door.</p>
      </div>
    );

  return (
    <>
      <div className="card">
        <p className="eyebrow">Wedding day · doors open at 7 pm</p>
        <div className="arrivals">
          <span className="big-num">{arrivedGuests}</span>
          <span className="of">/ {guests} guests arrived</span>
        </div>
        <div className="bar thick">
          <span style={{ width: `${pct}%` }} />
        </div>
        <div className="mini-stats">
          <span>
            <b>{here.length}</b> families in
          </span>
          <span>
            <b>{missing.length}</b> still expected
          </span>
          <span>
            <b>{free}</b> seats free
          </span>
        </div>
        {!started && (
          <button className="btn primary block" onClick={p.onSimulate} disabled={p.busy}>
            Simulate the doors opening
          </button>
        )}
        {!started && <p className="muted small hint">Or tick families in the list below as they arrive.</p>}
      </div>

      <div className={`card step-card ${started && missing.length ? '' : 'dim-card'}`}>
        <span className="step-no">1</span>
        <h2>Release no-shows</h2>
        <p className="muted small">
          {missing.length
            ? `It's 8:30 pm. ${missing.length} famil${missing.length === 1 ? 'y has' : 'ies have'} not arrived (${count(missing)} guests). Release their seats so the waitlist can use them.`
            : p.released
              ? `${p.released} seats released.`
              : 'Everyone is here.'}
        </p>
        <button className="btn block" onClick={p.onRelease} disabled={p.busy || !started || !missing.length}>
          Release {count(missing)} seats
        </button>
      </div>

      <div className={`card step-card ${p.waitlist.length ? '' : 'dim-card'}`}>
        <span className="step-no">2</span>
        <h2>Seat the waitlist</h2>
        {p.waitlist.length ? (
          <>
            <ul className="wait-list">
              {p.waitlist.map((w) => (
                <li key={w.id}>
                  <b>{w.name.replace(' (waitlist)', '')}</b>
                  <span className="muted small">
                    {w.guests.length} guests
                    {w.guests.some((g) => g.elder) && ' · elder'}
                    {w.guests.some((g) => g.wheelchair) && ' · ♿'}
                  </span>
                </li>
              ))}
            </ul>
            <button className="btn primary block" onClick={p.onSeatWaitlist} disabled={p.busy || free < waitGuests}>
              Seat {waitGuests} guests with the fewest moves
            </button>
            {free < waitGuests && <p className="muted small hint">Release no-shows first: only {free} seats are free.</p>}
          </>
        ) : (
          <p className="muted small">The waitlist is seated. 🎉</p>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Check-in</h2>
          <span className="pill">
            {here.length}/{p.parties.length}
          </span>
        </div>
        <input className="search full" placeholder="Find a family or guest…" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="checkin">
          {list.slice(0, 80).map((x) => (
            <li key={x.id}>
              <label>
                <input type="checkbox" checked={!!p.arrived[x.id]} onChange={() => p.onToggle(x.id)} />
                <span className="who">
                  <span className="name">{x.name}</span>
                  <span className="party">
                    {x.guests.length} guest{x.guests.length > 1 ? 's' : ''} · Table{' '}
                    {[...new Set(x.guests.map((g) => p.assignment[g.id]?.slice(1)).filter(Boolean))].join(', ') || '–'}
                  </span>
                </span>
              </label>
            </li>
          ))}
          {list.length > 80 && <li className="muted small pad">Showing 80 of {list.length}. Search to narrow down.</li>}
        </ul>
      </div>
    </>
  );
}
