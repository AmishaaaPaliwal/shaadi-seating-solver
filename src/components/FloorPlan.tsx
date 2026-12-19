import { useMemo, useState } from 'react';
import type { Assignment, Guest, Party, Venue } from '../solver/types';
import { warmthBand } from '../solver/warmth';
import { assignSeats, guestKind, LOBBY_H, lobbyXY, SEAT_R, seatXY, TABLE_R, type SeatMap } from './seating';

interface Props {
  venue: Venue; // with warmth
  parties: Party[];
  assignment: Assignment;
  moved: Set<string>;
  problemTables: Set<string>;
  highlightGuests: Set<string>;
  selectedTable: string | null;
  onSelectTable: (id: string) => void;
}

interface Layout {
  assignment: Assignment;
  seats: SeatMap;
  prevAssignment: Assignment;
  prevSeats: SeatMap;
}

/** Map warmth 0..1 to a cold-blue → marigold fill. */
function warmthColor(w: number) {
  const cold = [184, 212, 236];
  const warm = [255, 200, 124];
  const mix = cold.map((c, i) => Math.round(c + (warm[i] - c) * w));
  return `rgb(${mix.join(',')})`;
}

export function FloorPlan(p: Props) {
  const { venue } = p;
  const partyOf = useMemo(() => {
    const m = new Map<string, Party>();
    for (const party of p.parties) for (const g of party.guests) m.set(g.id, party);
    return m;
  }, [p.parties]);
  const tableById = useMemo(() => new Map(venue.tables.map((t) => [t.id, t])), [venue.tables]);
  const tableOrder = useMemo(() => new Map(venue.tables.map((t, i) => [t.id, i])), [venue.tables]);

  // Seat positions are derived from the previous layout so people keep their seats.
  const [layout, setLayout] = useState<Layout>(() => ({
    assignment: p.assignment,
    seats: assignSeats(new Map(), {}, p.assignment, venue.tables, partyOf),
    prevAssignment: {},
    prevSeats: new Map(),
  }));
  if (layout.assignment !== p.assignment) {
    setLayout({
      assignment: p.assignment,
      seats: assignSeats(layout.seats, layout.assignment, p.assignment, venue.tables, partyOf),
      prevAssignment: layout.assignment,
      prevSeats: layout.seats,
    });
  }

  const [hoverTable, setHoverTable] = useState<string | null>(null);
  const [hoverParty, setHoverParty] = useState<string | null>(null);

  const guests = useMemo(() => p.parties.flatMap((party) => party.guests.map((g) => ({ g, party }))), [p.parties]);
  const unseated = guests.filter((x) => !layout.assignment[x.g.id]);
  const lobbyIndex = new Map(unseated.map((x, i) => [x.g.id, i]));
  const counts = new Map<string, number>();
  for (const tid of Object.values(layout.assignment)) counts.set(tid, (counts.get(tid) ?? 0) + 1);

  const posOf = (gid: string, a: Assignment, seats: SeatMap) => {
    const t = tableById.get(a[gid] ?? '');
    const s = seats.get(gid);
    return t && s !== undefined ? seatXY(t, s) : null;
  };

  const H = venue.height + LOBBY_H;
  const hovered = hoverTable ? tableById.get(hoverTable) : null;
  const hoveredGuests = hovered ? guests.filter((x) => layout.assignment[x.g.id] === hovered.id) : [];

  return (
    <div className="floor-inner">
      <svg className="floor" viewBox={`0 0 ${venue.width} ${H}`} role="img" aria-label="Wedding hall floor plan">
        <defs>
          <radialGradient id="heat">
            <stop offset="0%" stopColor="#ff9f43" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#ff9f43" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="chill">
            <stop offset="0%" stopColor="#5aa9e6" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#5aa9e6" stopOpacity="0" />
          </radialGradient>
          <pattern id="floorTiles" width="40" height="40" patternUnits="userSpaceOnUse">
            <rect width="40" height="40" fill="#fffdf8" />
            <path d="M40 0H0V40" fill="none" stroke="#f3eadf" strokeWidth="1" />
          </pattern>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0L10 5L0 10z" fill="#e84393" />
          </marker>
        </defs>

        <rect x="0" y="0" width={venue.width} height={venue.height} rx="18" fill="url(#floorTiles)" className="hall" />

        {venue.heaters.map((h, i) => (
          <g key={`h${i}`} className="heater">
            <circle cx={h.x} cy={h.y} r="160" fill="url(#heat)" className="heat-glow" />
            <text x={h.x} y={h.y + 7} className="icon" textAnchor="middle">
              🔥
            </text>
          </g>
        ))}
        {venue.draughts.map((d, i) => {
          const lx = Math.min(Math.max(d.x, 90), venue.width - 90);
          const ly = venue.height - 12;
          return (
            <g key={`d${i}`}>
              <circle cx={d.x} cy={d.y} r="160" fill="url(#chill)" />
              {[0, 1, 2].map((k) => (
                <path
                  key={k}
                  className="wind"
                  style={{ animationDelay: `${k * 0.6}s` }}
                  d={`M${lx - 40 + k * 18} ${ly - 28 - k * 10} q 10 -8 20 0 t 20 0 t 20 0`}
                />
              ))}
              <text x={lx} y={ly} className="draught-label" textAnchor="middle">
                ❄ {d.label}
              </text>
            </g>
          );
        })}

        {venue.stage && (
          <g>
            <rect
              x={venue.stage.x}
              y={venue.stage.y}
              width={venue.stage.w}
              height={venue.stage.h}
              rx="16"
              className="stage"
            />
            <text
              x={venue.stage.x + venue.stage.w / 2}
              y={venue.stage.y + venue.stage.h / 2 + 7}
              textAnchor="middle"
              className="stage-label"
            >
              ✦ Mandap ✦
            </text>
          </g>
        )}

        {/* Tables and empty chairs */}
        {venue.tables.map((t) => {
          const w = t.warmth ?? 0.5;
          const n = counts.get(t.id) ?? 0;
          const cls = [
            'table',
            p.selectedTable === t.id && 'selected',
            p.problemTables.has(t.id) && 'problem',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <g
              key={t.id}
              className={cls}
              onClick={() => p.onSelectTable(t.id)}
              onMouseEnter={() => setHoverTable(t.id)}
              onMouseLeave={() => setHoverTable(null)}
              tabIndex={0}
              role="button"
              aria-label={`${t.label}, ${warmthBand(w)}, ${n} of ${t.seats} seats`}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && p.onSelectTable(t.id)}
            >
              {Array.from({ length: t.seats }).map((_, i) => {
                const s = seatXY(t, i);
                return <circle key={i} cx={s.x} cy={s.y} r={SEAT_R} className="chair" />;
              })}
              <circle cx={t.x} cy={t.y} r={TABLE_R} fill={warmthColor(w)} className="table-top" />
              <text x={t.x} y={t.y - 1} textAnchor="middle" className="table-num">
                {t.id.slice(1)}
              </text>
              <text x={t.x} y={t.y + 12} textAnchor="middle" className="table-count">
                {n}/{t.seats}
              </text>
              {t.wheelchairSpaces > 0 && (
                <g className="wc-badge">
                  <circle cx={t.x + TABLE_R - 4} cy={t.y - TABLE_R + 4} r="8" />
                  <text x={t.x + TABLE_R - 4} y={t.y - TABLE_R + 8} textAnchor="middle">
                    ♿
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Lobby */}
        <g className="lobby">
          <rect x="0" y={venue.height + 12} width={venue.width} height={LOBBY_H - 16} rx="14" />
          <text x="20" y={venue.height + 32} className="lobby-label">
            {unseated.length
              ? `Arriving at the main door · ${unseated.length} guest${unseated.length > 1 ? 's' : ''} waiting for a seat`
              : 'Everyone has a seat 🎉'}
          </text>
        </g>

        {/* Move arrows for the latest reseat */}
        {[...p.moved].map((gid) => {
          const from = posOf(gid, layout.prevAssignment, layout.prevSeats);
          const to = posOf(gid, layout.assignment, layout.seats);
          if (!from || !to) return null;
          const mx = (from.x + to.x) / 2;
          const my = Math.min(from.y, to.y) - 40;
          return (
            <path
              key={`m${gid}`}
              className="move-arrow"
              d={`M${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`}
              markerEnd="url(#arrow)"
            />
          );
        })}

        {/* Guests: one dot each, animated between lobby and seats */}
        {guests.map(({ g, party }) => {
          const seated = posOf(g.id, layout.assignment, layout.seats);
          const pos = seated ?? lobbyXY(venue, lobbyIndex.get(g.id) ?? 0, Math.max(unseated.length, 1));
          const wasSeated = !!layout.prevAssignment[g.id];
          const ti = tableOrder.get(layout.assignment[g.id] ?? '') ?? 0;
          const firstFill = Object.keys(layout.prevAssignment).length === 0;
          const delay = !seated
            ? 0
            : p.moved.has(g.id)
              ? 150
              : wasSeated
                ? 0
                : firstFill
                  ? 80 + ti * 22 + (layout.seats.get(g.id) ?? 0) * 6
                  : 1100; // late arrivals walk in after the moved guests have made room
          const cls = [
            'guest',
            `g-${guestKind(g)}`,
            p.moved.has(g.id) && 'moved',
            p.highlightGuests.has(g.id) && 'found',
            party.late && 'late',
            hoverParty === party.id && 'family',
            !seated && 'waiting',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <circle
              key={g.id}
              r={SEAT_R - 0.5}
              className={cls}
              style={{ transform: `translate(${pos.x}px, ${pos.y}px)`, transitionDelay: `${delay}ms` }}
              onMouseEnter={() => setHoverParty(party.id)}
              onMouseLeave={() => setHoverParty(null)}
              onClick={() => layout.assignment[g.id] && p.onSelectTable(layout.assignment[g.id])}
            >
              <title>{`${g.name} · ${party.name}${g.elder ? ' · elder' : ''}${g.wheelchair ? ' · wheelchair' : ''}${
                g.child ? ' · child' : ''
              }${p.moved.has(g.id) ? ' · moved' : ''}`}</title>
            </circle>
          );
        })}
      </svg>

      {hovered && (
        <div
          className="hover-card"
          style={{
            left: `${(hovered.x / venue.width) * 100}%`,
            top: `${((hovered.y - TABLE_R - 14) / H) * 100}%`,
          }}
        >
          <div className="hc-head">
            <b>{hovered.label}</b>
            <span className={`band band-${warmthBand(hovered.warmth ?? 0.5)}`}>{warmthBand(hovered.warmth ?? 0.5)}</span>
          </div>
          <div className="hc-sub">
            {hoveredGuests.length}/{hovered.seats} seated
            {hovered.wheelchairSpaces > 0 && ` · ♿ ${hovered.wheelchairSpaces} spaces`}
          </div>
          {summarise(hoveredGuests).map((line) => (
            <div key={line} className="hc-line">
              {line}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function summarise(list: { g: Guest; party: Party }[]) {
  const byParty = new Map<string, { party: Party; n: number }>();
  for (const x of list) {
    const e = byParty.get(x.party.id) ?? { party: x.party, n: 0 };
    e.n++;
    byParty.set(x.party.id, e);
  }
  return [...byParty.values()].slice(0, 4).map((e) => `${e.party.name} (${e.n})`);
}
