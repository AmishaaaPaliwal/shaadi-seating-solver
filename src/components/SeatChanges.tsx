import { useCallback, useEffect, useState } from 'react';
import { listMoves } from '../api';
import type { MoveRequest } from '../directory';
import type { DropVerdict } from './dragCheck';
import { credentials } from './SharePanel';

interface Props {
  eventKey: string;
  published: boolean;
  /** guest id for a published name + family in the current plan */
  findGuest: (n: string, f: string) => string | null;
  currentTable: (gid: string) => string | undefined;
  tableLabel: (tid: string) => string;
  check: (gid: string, tid: string) => DropVerdict;
  /** For a full table: who at that table could trade places instead. */
  findSwap: (gid: string, tid: string) => { swap: string; name: string; verdict: DropVerdict } | null;
  onAccept: (gid: string, tid: string, swap?: string) => void;
}

const doneKey = (id: string) => `ss-moves-done:${id}`;

/** Seat changes guests reported from the QR page, with the same rule check as drag and drop. */
export function SeatChanges(p: Props) {
  const { id: wid, key } = credentials();
  const id = `${wid}-${p.eventKey}`;
  // Published in this session, or earlier from this browser (the plan is kept locally when published).
  const published = p.published || !!localStorage.getItem(`ss-dir:${id}`);
  const [moves, setMoves] = useState<MoveRequest[]>([]);
  const [done, setDone] = useState<Record<string, 'accepted' | 'ignored'>>(() => JSON.parse(localStorage.getItem(doneKey(id)) ?? '{}'));
  const [loading, setLoading] = useState(false);
  const [at, setAt] = useState<Date | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setMoves(await listMoves(id, key));
      setAt(new Date());
    } finally {
      setLoading(false);
    }
  }, [id, key]);

  useEffect(() => {
    setDone(JSON.parse(localStorage.getItem(doneKey(id)) ?? '{}'));
    if (!published) return;
    refresh();
    const t = setInterval(refresh, 20000);
    return () => clearInterval(t);
  }, [id, published, refresh]);

  const mark = (rid: string, v: 'accepted' | 'ignored') => {
    const next = { ...done, [rid]: v };
    setDone(next);
    localStorage.setItem(doneKey(id), JSON.stringify(next));
  };

  // Latest request per guest wins; older ones for the same guest are hidden.
  const latest = new Map<string, MoveRequest>();
  for (const m of moves) latest.set(`${m.n}|${m.f}`, m);
  const open = [...latest.values()].filter((m) => !done[m.rid]).reverse();
  const handled = moves.filter((m) => done[m.rid]).length;

  return (
    <div className="card">
      <div className="sc-head">
        <h2>Seat changes from guests</h2>
        {published && (
          <button className="btn small" onClick={refresh} disabled={loading}>
            {loading ? 'Checking…' : 'Refresh'}
          </button>
        )}
      </div>
      {!published ? (
        <p className="muted small">
          Publish this event on the <b>Share</b> tab first. Guests who sit somewhere else can then tap “I'm sitting somewhere else” on
          the QR page, and their request shows up here.
        </p>
      ) : open.length === 0 ? (
        <p className="muted small">
          No new requests. Guests report a move from the QR page, and it shows up here within 20 seconds.
          {handled > 0 && ` ${handled} already handled.`}
        </p>
      ) : (
        <ul className="sc-list">
          {open.map((m) => {
            const gid = p.findGuest(m.n, m.f);
            const from = gid ? p.currentTable(gid) : undefined;
            const direct = gid ? p.check(gid, m.to) : null;
            const already = from === m.to;
            // Table full or otherwise blocked: offer the best trade with someone already sitting there.
            const swap = gid && !already && direct?.level === 'bad' ? p.findSwap(gid, m.to) : null;
            const v = swap ? swap.verdict : direct;
            return (
              <li key={m.rid} className={`sc-item ${v?.level ?? 'bad'}`}>
                <div className="sc-who">
                  <b>{m.n}</b> <span className="muted">· {m.f}</span>
                </div>
                <div className="sc-move">
                  {from ? p.tableLabel(from) : 'Not seated'} → <b>{p.tableLabel(m.to)}</b>
                  <span className="muted"> · {new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                {m.note && <p className="sc-note">“{m.note}”</p>}
                {!gid ? (
                  <p className="sc-why bad">This guest is no longer in the plan.</p>
                ) : already ? (
                  <p className="sc-why ok">Already at that table in your plan.</p>
                ) : (
                  v &&
                  (v.reasons.length > 0 || swap) && (
                    <ul className="sc-why">
                      {swap && (
                        <li className="ok">
                          ⇄ {p.tableLabel(m.to)} is full, so {swap.name} swaps to {from ? p.tableLabel(from) : 'the lobby'}
                        </li>
                      )}
                      {v.reasons.map((r, i) => (
                        <li key={i} className={r.ok ? 'ok' : 'bad'}>
                          {r.ok ? '✓' : '✕'} {r.text}
                        </li>
                      ))}
                    </ul>
                  )
                )}
                <div className="sc-actions">
                  <button className="btn small" onClick={() => mark(m.rid, 'ignored')}>
                    Ignore
                  </button>
                  <button
                    className="btn small primary"
                    disabled={!gid || (!already && v?.level === 'bad')}
                    title={v?.level === 'bad' ? v.title : undefined}
                    onClick={() => {
                      if (gid && !already) p.onAccept(gid, m.to, swap?.swap);
                      mark(m.rid, 'accepted');
                    }}
                  >
                    {already ? 'Mark done' : swap ? 'Accept and swap' : 'Accept move'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {published && at && <p className="muted tiny">Checked {at.toLocaleTimeString()}</p>}
    </div>
  );
}
