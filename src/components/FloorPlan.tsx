import { useMemo } from 'react';
import type { Assignment, Guest, Party, Venue } from '../solver/types';
import { warmthBand } from '../solver/warmth';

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

const TABLE_R = 30;
const SEAT_R = 6.5;

/** Map warmth 0..1 to a cold-blue → marigold fill. */
function warmthColor(w: number) {
  const cold = [176, 205, 232];
  const warm = [255, 196, 120];
  const mix = cold.map((c, i) => Math.round(c + (warm[i] - c) * w));
  return `rgb(${mix.join(',')})`;
}

function seatClass(g: Guest) {
  if (g.wheelchair) return 'seat seat-wc';
  if (g.elder) return 'seat seat-elder';
  if (g.child) return 'seat seat-child';
  return 'seat seat-adult';
}

export function FloorPlan(p: Props) {
  const byTable = useMemo(() => {
    const m = new Map<string, { g: Guest; party: Party }[]>();
    for (const party of p.parties)
      for (const g of party.guests) {
        const t = p.assignment[g.id];
        if (!t) continue;
        if (!m.has(t)) m.set(t, []);
        m.get(t)!.push({ g, party });
      }
    // keep families next to each other around the table
    for (const list of m.values()) list.sort((a, b) => a.party.id.localeCompare(b.party.id));
    return m;
  }, [p.parties, p.assignment]);

  const { venue } = p;
  return (
    <svg
      className="floor"
      viewBox={`0 0 ${venue.width} ${venue.height}`}
      role="img"
      aria-label="Wedding hall floor plan"
    >
      <defs>
        <radialGradient id="heat">
          <stop offset="0%" stopColor="#ff9f43" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#ff9f43" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="chill">
          <stop offset="0%" stopColor="#5aa9e6" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#5aa9e6" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect x="0" y="0" width={venue.width} height={venue.height} rx="18" className="hall" />

      {venue.heaters.map((h, i) => (
        <g key={`h${i}`}>
          <circle cx={h.x} cy={h.y} r="150" fill="url(#heat)" />
          <text x={h.x} y={h.y + 6} className="icon" textAnchor="middle">
            🔥
          </text>
        </g>
      ))}
      {venue.draughts.map((d, i) => (
        <g key={`d${i}`}>
          <circle cx={d.x} cy={d.y} r="150" fill="url(#chill)" />
          <text
            x={Math.min(Math.max(d.x, 60), venue.width - 60)}
            y={Math.min(d.y, venue.height - 14)}
            className="draught-label"
            textAnchor="middle"
          >
            ❄ {d.label}
          </text>
        </g>
      ))}

      {venue.stage && (
        <g>
          <rect
            x={venue.stage.x}
            y={venue.stage.y}
            width={venue.stage.w}
            height={venue.stage.h}
            rx="14"
            className="stage"
          />
          <text
            x={venue.stage.x + venue.stage.w / 2}
            y={venue.stage.y + venue.stage.h / 2 + 6}
            textAnchor="middle"
            className="stage-label"
          >
            Mandap · Stage
          </text>
        </g>
      )}

      {venue.tables.map((t) => {
        const seated = byTable.get(t.id) ?? [];
        const w = t.warmth ?? 0.5;
        const selected = p.selectedTable === t.id;
        const problem = p.problemTables.has(t.id);
        const hit = seated.some((s) => p.highlightGuests.has(s.g.id));
        return (
          <g
            key={t.id}
            className={`table ${selected ? 'selected' : ''} ${problem ? 'problem' : ''} ${hit ? 'hit' : ''}`}
            onClick={() => p.onSelectTable(t.id)}
            tabIndex={0}
            role="button"
            aria-label={`${t.label}, ${warmthBand(w)}, ${seated.length} of ${t.seats} seats`}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && p.onSelectTable(t.id)}
          >
            <title>{`${t.label} · ${warmthBand(w)} (${w.toFixed(2)}) · ${seated.length}/${t.seats}`}</title>
            <circle cx={t.x} cy={t.y} r={TABLE_R} fill={warmthColor(w)} className="table-top" />
            <text x={t.x} y={t.y - 2} textAnchor="middle" className="table-num">
              {t.id.slice(1)}
            </text>
            <text x={t.x} y={t.y + 11} textAnchor="middle" className="table-count">
              {seated.length}/{t.seats}
            </text>
            {t.wheelchairSpaces > 0 && (
              <text x={t.x + TABLE_R - 2} y={t.y - TABLE_R + 8} className="wc-badge" textAnchor="middle">
                ♿
              </text>
            )}
            {Array.from({ length: t.seats }).map((_, i) => {
              const a = (i / t.seats) * Math.PI * 2 - Math.PI / 2;
              const sx = t.x + Math.cos(a) * (TABLE_R + 10);
              const sy = t.y + Math.sin(a) * (TABLE_R + 10);
              const s = seated[i];
              if (!s) return <circle key={i} cx={sx} cy={sy} r={SEAT_R} className="seat seat-empty" />;
              const cls = `${seatClass(s.g)} ${p.moved.has(s.g.id) ? 'moved' : ''} ${
                p.highlightGuests.has(s.g.id) ? 'found' : ''
              } ${s.party.late ? 'late' : ''}`;
              return (
                <circle key={i} cx={sx} cy={sy} r={SEAT_R} className={cls}>
                  <title>{`${s.g.name} · ${s.party.name}${s.g.elder ? ' · elder' : ''}${
                    s.g.wheelchair ? ' · wheelchair' : ''
                  }${p.moved.has(s.g.id) ? ' · moved' : ''}`}</title>
                </circle>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
