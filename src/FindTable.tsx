import { useEffect, useRef, useState } from 'react';
import { askHelper, findGuests, requestMove, type ChatTurn, type FindResult } from './api';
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
          <Match key={`${m.n}-${m.t}-${i}`} id={id} m={m} venue={res.venue} open={open === i} onOpen={() => setOpen(i)} />
        ))}
      </div>

      {res && <p className="find-foot">Seating last updated {new Date(res.updatedAt).toLocaleString()}</p>}
      {res && <Helper id={id} venue={res.venue} />}
    </div>
  );
}

function Match({ id, m, venue, open, onOpen }: { id: string; m: FindMatch; venue: Directory['venue']; open: boolean; onOpen: () => void }) {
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
          <MoveForm id={id} m={m} venue={venue} />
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

/** "I'm sitting somewhere else": the guest tells the host which table they actually took. */
function MoveForm({ id, m, venue }: { id: string; m: FindMatch; venue: Directory['venue'] }) {
  const [step, setStep] = useState<'closed' | 'form' | 'sent'>('closed');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  if (step === 'sent')
    return (
      <p className="find-moved" onClick={stop}>
        ✓ Thanks! The host now knows you're at {venue.tables.find((t) => t.id === to)?.label ?? to}.
      </p>
    );
  if (step === 'closed')
    return (
      <button className="find-move-btn" onClick={(e) => (stop(e), setStep('form'))}>
        I'm sitting somewhere else
      </button>
    );
  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      await requestMove(id, m.n, m.f, to, note.trim() || undefined);
      setStep('sent');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="find-move" onClick={stop}>
      <label>
        Which table are you at now?
        <select value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Choose a table</option>
          {venue.tables
            .filter((t) => t.id !== m.t)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
        </select>
      </label>
      <input value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} placeholder="Note for the host (optional), e.g. sitting with my cousins" />
      {err && <p className="find-err">{err}</p>}
      <div className="find-move-row">
        <button className="find-ghost" onClick={() => setStep('closed')}>
          Cancel
        </button>
        <button className="find-primary" disabled={!to || busy} onClick={send}>
          {busy ? 'Sending…' : 'Tell the host'}
        </button>
      </div>
    </div>
  );
}

const SUGGEST = ['Where is Nani sitting?', 'Which table is the Gill family at?', 'Dadi kahan baithi hain?'];

/** Chat helper: ask where anyone is sitting, in English or Hindi. */
function Helper({ id, venue }: { id: string; venue: Directory['venue'] }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<(ChatTurn & { tables?: string[]; ai?: boolean })[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [turns, busy]);

  const ask = async (q: string) => {
    q = q.trim();
    if (!q || busy) return;
    const next = [...turns, { role: 'user' as const, text: q }];
    setTurns(next);
    setText('');
    setBusy(true);
    try {
      const r = await askHelper(id, next.map(({ role, text }) => ({ role, text })));
      setTurns([...next, { role: 'assistant', text: r.reply, tables: [...new Set(r.matches.map((m) => m.t))], ai: r.via === 'bedrock' }]);
    } catch (e) {
      setTurns([...next, { role: 'assistant', text: `Sorry, I couldn't check right now (${(e as Error).message}).` }]);
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <button className="helper-fab" onClick={() => setOpen(true)}>
        <span>✦</span> Ask where someone is sitting
      </button>
    );
  return (
    <div className="helper" role="dialog" aria-label="Seating helper">
      <div className="helper-head">
        <div>
          <b>Seating helper</b>
          <small>Ask in English or Hindi</small>
        </div>
        <button className="find-ghost" onClick={() => setOpen(false)} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="helper-body">
        {turns.length === 0 && (
          <div className="helper-hello">
            <p>Namaste! Ask me where anyone is sitting.</p>
            <div className="helper-chips">
              {SUGGEST.map((s) => (
                <button key={s} onClick={() => ask(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`bubble ${t.role}`}>
            {t.text.split('\n').map((line, j) => (
              <p key={j}>{line}</p>
            ))}
            {t.tables && t.tables.length > 0 && t.tables.length <= 3 && (
              <div className="bubble-maps">
                {t.tables.map((tid) => (
                  <MiniMap key={tid} venue={venue} tableId={tid} />
                ))}
              </div>
            )}
            {t.role === 'assistant' && t.ai !== undefined && <small className="bubble-via">{t.ai ? 'Claude on Amazon Bedrock' : 'Name lookup'}</small>}
          </div>
        ))}
        {busy && (
          <div className="bubble assistant typing">
            <span />
            <span />
            <span />
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="helper-input"
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Where is Rohan Gill?" maxLength={300} />
        <button className="find-primary" disabled={!text.trim() || busy}>
          Ask
        </button>
      </form>
    </div>
  );
}
