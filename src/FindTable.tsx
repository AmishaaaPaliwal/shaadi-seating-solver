import { useEffect, useRef, useState } from 'react';
import { findGuests, type FindResult } from './api';
import type { Directory, FindMatch } from './directory';
import { Icon } from './components/Icon';
import { shapeOf, tableBox, tableSize } from './components/seating';

/** Guest-facing page opened from the QR code: type your name, see your table and how to get there. */
export default function FindTable({ id }: { id: string }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<FindResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number>(0);
  const seq = useRef(0);

  // Load the title once, then search as the guest types.
  useEffect(() => {
    const n = ++seq.current;
    const term = q.trim();
    setBusy(true);
    const t = setTimeout(
      () =>
        findGuests(id, term)
          .then((r) => {
            if (n !== seq.current) return;
            setRes(r);
            setErr(null);
            setOpen(0);
          })
          .catch((e) => n === seq.current && setErr((e as Error).message))
          .finally(() => n === seq.current && setBusy(false)),
      term ? 250 : 0,
    );
    return () => clearTimeout(t);
  }, [id, q]);

  const term = q.trim();
  return (
    <div className="find-page">
      <header className="find-head">
        <div className="find-logo">
          <svg viewBox="0 0 64 64" aria-hidden>
            <circle cx="32" cy="32" r="30" fill="#7a1f3d" />
            <circle cx="32" cy="32" r="11" fill="#f4a024" />
          </svg>
        </div>
        <p className="find-kicker">{res?.event ?? 'Welcome'}</p>
        <h1>{res?.title ?? 'Find your table'}</h1>
        <p className="find-sub">Type your name to see where you're sitting.</p>
      </header>

      <label className="find-search">
        <Icon name="search" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Your name, e.g. Anjali"
          aria-label="Your name"
          autoComplete="off"
        />
        {busy && <span className="spinner dark" />}
      </label>

      {err && <p className="find-empty">{err}</p>}
      {!err && term.length >= 2 && res && res.matches.length === 0 && !busy && (
        <p className="find-empty">
          No guest called “{term}”. Try your first name only, or ask the family at the entrance.
        </p>
      )}

      <div className="find-results">
        {res?.matches.map((m, i) => (
          <Match key={`${m.n}-${m.t}-${i}`} m={m} venue={res.venue} open={open === i} onOpen={() => setOpen(i)} />
        ))}
      </div>

      {res && <p className="find-foot">Seating last updated {new Date(res.updatedAt).toLocaleString()}</p>}
    </div>
  );
}

function Match({ m, venue, open, onOpen }: { m: FindMatch; venue: Directory['venue']; open: boolean; onOpen: () => void }) {
  return (
    <article className={`find-card ${open ? 'open' : ''}`} onClick={onOpen}>
      <div className="find-card-top">
        <div>
          <b className="find-name">{m.n}</b>
          <span className="find-fam">{m.f}</span>
        </div>
        <div className="find-table">
          <small>{venue.tables.find((t) => t.id === m.t && shapeOf(t as never) === 'row') ? 'Row' : 'Table'}</small>
          <b>{m.t.slice(1)}</b>
        </div>
      </div>
      {open && (
        <>
          <MiniMap venue={venue} tableId={m.t} />
          {m.with.length > 0 && (
            <p className="find-with">
              <b>At your table:</b> {m.with.join(', ')}
            </p>
          )}
        </>
      )}
    </article>
  );
}

/** Small map of the hall with your table lit up and a dotted path from the main door. */
function MiniMap({ venue, tableId }: { venue: Directory['venue']; tableId: string }) {
  const t = venue.tables.find((x) => x.id === tableId);
  const door = venue.draughts.find((d) => /main/i.test(d.label ?? '')) ?? { x: venue.width / 2, y: venue.height };
  const pad = 20;
  return (
    <svg className="find-map" viewBox={`${-pad} ${-pad} ${venue.width + pad * 2} ${venue.height + pad * 2 + 30}`} role="img" aria-label={`Map to ${t?.label}`}>
      <rect x="0" y="0" width={venue.width} height={venue.height} rx="20" className="fm-hall" />
      {venue.stage && (
        <>
          <rect x={venue.stage.x} y={venue.stage.y} width={venue.stage.w} height={venue.stage.h} rx="14" className="fm-stage" />
          <text x={venue.stage.x + venue.stage.w / 2} y={venue.stage.y + venue.stage.h / 2 + 9} className="fm-stage-t">
            {venue.stage.label ?? 'Mandap'}
          </text>
        </>
      )}
      {venue.tables.map((x) => {
        const on = x.id === tableId;
        const shape = shapeOf(x as never);
        const size = tableSize(x as never);
        const box = tableBox(x as never);
        return shape === 'round' ? (
          <circle key={x.id} cx={x.x} cy={x.y} r={on ? 40 : 30} className={on ? 'fm-t on' : 'fm-t'} />
        ) : (
          <rect
            key={x.id}
            x={x.x - (shape === 'rect' ? size.w : box.hw * 2) / 2}
            y={x.y - (shape === 'rect' ? size.h : 16) / 2}
            width={shape === 'rect' ? size.w : box.hw * 2}
            height={shape === 'rect' ? size.h : 16}
            rx="6"
            className={on ? 'fm-t on' : 'fm-t'}
          />
        );
      })}
      {t && (
        <>
          <path d={`M${door.x} ${venue.height + 14} C ${door.x} ${t.y + 120}, ${t.x} ${t.y + 140}, ${t.x} ${t.y + 46}`} className="fm-path" />
          <text x={t.x} y={t.y + 12} className="fm-num">
            {t.id.slice(1)}
          </text>
        </>
      )}
      <text x={door.x} y={venue.height + 34} className="fm-door">
        You enter here
      </text>
    </svg>
  );
}
