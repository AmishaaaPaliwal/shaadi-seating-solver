import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Assignment, Party, Venue } from '../solver/types';
import { warmthBand } from '../solver/warmth';
import type { DropVerdict } from './dragCheck';
import { Couple } from './Couple';
import { Icon } from './Icon';
import {
  assignSeats,
  guestKind,
  inTable,
  shapeOf,
  tableBox,
  tableSize,
  initials,
  LOBBY_H,
  lobbyXY,
  SEAT_R,
  SEAT_RING,
  seatXY,
  shortName,
  TABLE_R,
  type SeatMap,
} from './seating';

interface Props {
  venue: Venue; // with warmth
  parties: Party[];
  assignment: Assignment;
  moved: Set<string>;
  problemTables: Set<string>;
  highlightGuests: Set<string>;
  selectedTable: string | null;
  onSelectTable: (id: string | null) => void;
  /** Drag-and-drop: drop a guest at a table (or onto a guest to swap). */
  onMoveGuest?: (gid: string, tableId: string, swapWith?: string) => void;
  checkDrop?: (gid: string, tableId: string, swapWith?: string) => DropVerdict;
  /** Layout mode: drag tables and heaters instead of guests. */
  editLayout?: boolean;
  onMoveTable?: (id: string, x: number, y: number) => void;
  onMoveHeater?: (index: number, x: number, y: number) => void;
  /** Wedding day: guests who haven't arrived yet are drawn hollow. */
  away?: Set<string> | null;
  children?: ReactNode; // floating toolbars drawn over the canvas
}

interface GuestDrag {
  gid: string;
  x: number;
  y: number;
  table: string | null;
  swap?: string;
  verdict?: DropVerdict;
}

interface Layout {
  assignment: Assignment;
  seats: SeatMap;
  prevAssignment: Assignment;
  prevSeats: SeatMap;
}

interface View {
  k: number;
  x: number;
  y: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The seating canvas: pan with drag or two fingers, zoom with pinch, ⌘/Ctrl + scroll or the buttons. */
export function FloorPlan(p: Props) {
  const { venue } = p;
  const W = venue.width;
  const H = venue.height + LOBBY_H;

  const partyOf = useMemo(() => {
    const m = new Map<string, Party>();
    for (const party of p.parties) for (const g of party.guests) m.set(g.id, party);
    return m;
  }, [p.parties]);
  // While a table or heater is being dragged, draw it (and its guests) at the pointer.
  const [itemDrag, setItemDrag] = useState<{ kind: 'table' | 'heater'; id: string; x: number; y: number } | null>(null);
  const itemRef = useRef<{ kind: 'table' | 'heater'; id: string; sx: number; sy: number; ox: number; oy: number; started: boolean } | null>(
    null,
  );
  const liveTables = useMemo(
    () =>
      itemDrag?.kind === 'table'
        ? venue.tables.map((t) => (t.id === itemDrag.id ? { ...t, x: itemDrag.x, y: itemDrag.y } : t))
        : venue.tables,
    [venue.tables, itemDrag],
  );
  const liveHeaters = useMemo(
    () => (itemDrag?.kind === 'heater' ? venue.heaters.map((h, i) => (String(i) === itemDrag.id ? { x: itemDrag.x, y: itemDrag.y } : h)) : venue.heaters),
    [venue.heaters, itemDrag],
  );
  const tableById = useMemo(() => new Map(liveTables.map((t) => [t.id, t])), [liveTables]);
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

  // ---- pan & zoom -------------------------------------------------------
  const wrapRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ k: 0.8, x: 40, y: 80 });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const gdragRef = useRef<{ gid: string; sx: number; sy: number; started: boolean } | null>(null);
  const [gdrag, setGdrag] = useState<GuestDrag | null>(null);
  const toHall = (cx: number, cy: number) => {
    const r = wrapRef.current!.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k };
  };

  const editing = !!p.editLayout;
  const fit = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    const top = cw < 1300 ? 130 : 78; // toolbars wrap to two rows below 1300px (see index.css)
    const bottom = 70;
    const left = editing ? 110 : 24; // room for the Add toolbox
    const k = Math.max(0.2, Math.min((cw - left - 24) / W, (ch - top - bottom) / H));
    setView({ k, x: left + (cw - left - 24 - W * k) / 2, y: top + (ch - top - bottom - H * k) / 2 });
  }, [W, H, editing]);

  useEffect(() => {
    fit();
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => fit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  const zoomAt = useCallback((factor: number, mx: number, my: number) => {
    setView((v) => {
      const k = clamp(v.k * factor, 0.25, 4);
      const s = k / v.k;
      return { k, x: mx - (mx - v.x) * s, y: my - (my - v.y) * s };
    });
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('.float')) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const zoomCentre = (factor: number) => {
    const el = wrapRef.current;
    if (el) zoomAt(factor, el.clientWidth / 2, el.clientHeight / 2);
  };

  // ---- hover / derived ---------------------------------------------------
  const [hoverTable, setHoverTable] = useState<string | null>(null);
  const [hoverParty, setHoverParty] = useState<string | null>(null);

  const guests = useMemo(() => p.parties.flatMap((party) => party.guests.map((g) => ({ g, party }))), [p.parties]);
  const unseated = guests.filter((x) => !layout.assignment[x.g.id]);
  const lobbyIndex = new Map(unseated.map((x, i) => [x.g.id, i]));
  const counts = new Map<string, number>();
  for (const tid of Object.values(layout.assignment)) counts.set(tid, (counts.get(tid) ?? 0) + 1);
  const firstFill = Object.keys(layout.prevAssignment).length === 0;
  const searching = p.highlightGuests.size > 0;

  const posOf = (gid: string, a: Assignment, seats: SeatMap) => {
    const t = tableById.get(a[gid] ?? '');
    const s = seats.get(gid);
    return t && s !== undefined ? seatXY(t, s) : null;
  };

  // Names are written around the table you hover or select.
  const labelTableId = gdrag?.table ?? hoverTable ?? p.selectedTable;
  const labelTable = labelTableId ? tableById.get(labelTableId) : null;
  const labelGuests = labelTable ? guests.filter((x) => layout.assignment[x.g.id] === labelTable.id) : [];

  return (
    <div
      ref={wrapRef}
      className={`canvas ${dragging ? 'dragging' : ''} ${p.editLayout ? 'editing' : ''} ${itemDrag ? 'item-dragging' : ''}`}
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as Element).closest('.float')) return;
        if (p.editLayout) {
          const tEl = (e.target as Element).closest('[data-tid]');
          const hEl = (e.target as Element).closest('[data-heater]');
          if (tEl) {
            const t = tableById.get(tEl.getAttribute('data-tid')!)!;
            itemRef.current = { kind: 'table', id: t.id, sx: e.clientX, sy: e.clientY, ox: t.x, oy: t.y, started: false };
            return;
          }
          if (hEl) {
            const i = Number(hEl.getAttribute('data-heater'));
            const h = venue.heaters[i];
            itemRef.current = { kind: 'heater', id: String(i), sx: e.clientX, sy: e.clientY, ox: h.x, oy: h.y, started: false };
            return;
          }
        }
        const gEl = (e.target as Element).closest('[data-gid]');
        if (gEl && p.onMoveGuest && !p.editLayout) {
          gdragRef.current = { gid: gEl.getAttribute('data-gid')!, sx: e.clientX, sy: e.clientY, started: false };
          return;
        }
        drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
      }}
      onPointerMove={(e) => {
        const it = itemRef.current;
        if (it) {
          if (!it.started) {
            if (Math.hypot(e.clientX - it.sx, e.clientY - it.sy) < 4) return;
            it.started = true;
            setDragging(true);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* synthetic pointer */
            }
          }
          setItemDrag({ kind: it.kind, id: it.id, x: it.ox + (e.clientX - it.sx) / view.k, y: it.oy + (e.clientY - it.sy) / view.k });
          return;
        }
        const gd = gdragRef.current;
        if (gd) {
          if (!gd.started) {
            if (Math.hypot(e.clientX - gd.sx, e.clientY - gd.sy) < 4) return;
            gd.started = true;
            setDragging(true);
            try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* synthetic pointer */
          }
          }
          const h = toHall(e.clientX, e.clientY);
          let table = null;
          let bd = Infinity;
          for (const t of liveTables) {
            if (!inTable(t, h.x, h.y, 8)) continue;
            const dd = Math.hypot(t.x - h.x, t.y - h.y);
            if (dd < bd) {
              bd = dd;
              table = t;
            }
          }
          let swap: string | undefined;
          if (table) {
            for (const [id, tid] of Object.entries(layout.assignment)) {
              if (tid !== table.id || id === gd.gid) continue;
              const s = layout.seats.get(id);
              if (s === undefined) continue;
              const sp = seatXY(table, s);
              if (Math.hypot(sp.x - h.x, sp.y - h.y) <= SEAT_R + 3) swap = id;
            }
          }
          const verdict = table && p.checkDrop ? p.checkDrop(gd.gid, table.id, swap) : undefined;
          setGdrag({ gid: gd.gid, x: h.x, y: h.y, table: table?.id ?? null, swap, verdict });
          return;
        }
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved) {
          if (Math.hypot(dx, dy) < 4) return;
          d.moved = true;
          setDragging(true);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* synthetic pointer */
          }
        }
        setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
      }}
      onPointerUp={() => {
        const it = itemRef.current;
        if (it) {
          itemRef.current = null;
          if (it.started && itemDrag) {
            suppressClick.current = true;
            const snap = (v: number) => Math.round(v / 10) * 10;
            const x = clamp(snap(itemDrag.x), 20, W - 20);
            const y = clamp(snap(itemDrag.y), 20, venue.height - 20);
            if (it.kind === 'table') p.onMoveTable?.(it.id, x, y);
            else p.onMoveHeater?.(Number(it.id), x, y);
          }
          setItemDrag(null);
          setDragging(false);
          return;
        }
        const gd = gdragRef.current;
        if (gd) {
          gdragRef.current = null;
          if (gd.started) {
            suppressClick.current = true;
            if (gdrag?.table && gdrag.verdict?.level !== 'same' && p.onMoveGuest) p.onMoveGuest(gd.gid, gdrag.table, gdrag.swap);
          }
          setGdrag(null);
          setDragging(false);
          return;
        }
        if (drag.current?.moved) suppressClick.current = true;
        drag.current = null;
        setDragging(false);
      }}
      onClickCapture={(e) => {
        if (suppressClick.current) {
          e.stopPropagation();
          suppressClick.current = false;
        }
      }}
    >
      <svg className="canvas-svg" role="img" aria-label="Wedding hall floor plan">
        <defs>
          <radialGradient id="heat">
            <stop offset="0%" stopColor="#f5a742" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#f5a742" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="chill">
            <stop offset="0%" stopColor="#6aa6e0" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#6aa6e0" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="stageGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8e2748" />
            <stop offset="100%" stopColor="#6a1a35" />
          </linearGradient>
          <filter id="lift" x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="3" stdDeviation="8" floodColor="#5a3040" floodOpacity="0.08" />
          </filter>
          <clipPath id="hallClip">
            <rect x="0" y="0" width={W} height={venue.height} rx="22" />
          </clipPath>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0L10 5L0 10z" fill="#e0457b" />
          </marker>
        </defs>

        <rect className="canvas-hit" width="100%" height="100%" onClick={() => p.onSelectTable(null)} />

        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          <rect className="hall" x="0" y="0" width={W} height={venue.height} rx="22" filter="url(#lift)" onClick={() => p.onSelectTable(null)} />

          <g clipPath="url(#hallClip)" pointerEvents="none">
            {liveHeaters.map((h, i) => (
              <circle key={`hg${i}`} cx={h.x} cy={h.y} r="150" fill="url(#heat)" className="heat-glow" />
            ))}
            {venue.draughts.map((d, i) => (
              <circle key={`dg${i}`} cx={d.x} cy={d.y} r="170" fill="url(#chill)" />
            ))}
          </g>

          {venue.stage && (
            <g pointerEvents="none">
              <rect x={venue.stage.x} y={venue.stage.y} width={venue.stage.w} height={venue.stage.h} rx="16" className="stage-rect" />
              <text x={venue.stage.x + 16} y={venue.stage.y + venue.stage.h / 2 + 6} textAnchor="start" className="stage-label small">
                ✦ {venue.stage.label ?? 'Mandap'}
              </text>
              <Couple cx={venue.stage.x + venue.stage.w / 2 + 30} cy={venue.stage.y + venue.stage.h / 2 - 6} s={Math.min(1, (venue.stage.h - 8) / 66)} />
            </g>
          )}

          {liveHeaters.map((h, i) => (
            <g key={`h${i}`} className={`heater-badge ${p.editLayout ? 'movable' : ''}`} data-heater={i} pointerEvents={p.editLayout ? 'all' : 'none'}>
              <circle cx={h.x} cy={h.y} r="13" />
              <text x={h.x} y={h.y + 4.5} textAnchor="middle">
                🔥
              </text>
              <title>Heater</title>
            </g>
          ))}

          {venue.draughts.map((d, i) => {
            const lx = clamp(d.x, 70, W - 70);
            const ly = venue.height - 4;
            return (
              <g key={`d${i}`} className="draught" pointerEvents="none">
                {[0, 1].map((k) => (
                  <path
                    key={k}
                    className="wind"
                    style={{ animationDelay: `${k * 0.8}s` }}
                    d={`M${lx - 30 + k * 12} ${ly - 30 - k * 9} q 10 -7 20 0 t 20 0 t 20 0`}
                  />
                ))}
                <rect x={lx - 50} y={ly - 13} width="100" height="22" rx="11" />
                <text x={lx} y={ly + 2} textAnchor="middle">
                  ❄ {d.label}
                </text>
              </g>
            );
          })}

          {/* Tables with numbered empty seats */}
          {liveTables.map((t) => {
            const band = warmthBand(t.warmth ?? 0.5);
            const n = counts.get(t.id) ?? 0;
            const shape = shapeOf(t);
            const size = tableSize(t);
            const box = tableBox(t);
            const cls = [
              'table',
              `shape-${shape}`,
              p.editLayout && 'movable',
              itemDrag?.id === t.id && 'lifting',
              p.selectedTable === t.id && 'selected',
              p.problemTables.has(t.id) && 'problem',
              hoverTable === t.id && !gdrag && 'hover',
              gdrag?.table === t.id && gdrag.verdict && `drop-${gdrag.verdict.level}`,
            ]
              .filter(Boolean)
              .join(' ');
            // corner badge position for wheelchair spaces
            const bx = shape === 'round' ? t.x + TABLE_R - 2 : t.x + box.hw - 2;
            const by = shape === 'round' ? t.y - TABLE_R + 2 : t.y - (shape === 'row' ? 14 : size.h / 2);
            return (
              <g
                key={t.id}
                data-tid={t.id}
                className={cls}
                onClick={() => p.onSelectTable(t.id)}
                onMouseEnter={() => setHoverTable(t.id)}
                onMouseLeave={() => setHoverTable(null)}
                tabIndex={0}
                role="button"
                aria-label={`${t.label}, ${band}, ${n} of ${t.seats} seats`}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && p.onSelectTable(t.id)}
              >
                {shape === 'round' ? (
                  <circle cx={t.x} cy={t.y} r={SEAT_RING + SEAT_R + 3} className="table-hit" />
                ) : (
                  <rect x={t.x - box.hw - 3} y={t.y - box.hh - 3} width={box.hw * 2 + 6} height={box.hh * 2 + 6} rx="8" className="table-hit" />
                )}
                {Array.from({ length: t.seats }).map((_, i) => {
                  const s = seatXY(t, i);
                  return (
                    <g key={i}>
                      <circle cx={s.x} cy={s.y} r={SEAT_R} className="chair" />
                      {view.k >= 1.25 && (
                        <text x={s.x} y={s.y + 2} className="seat-no">
                          {i + 1}
                        </text>
                      )}
                    </g>
                  );
                })}
                {shape === 'round' && (
                  <>
                    <circle cx={t.x} cy={t.y} r={TABLE_R + 3} className={`warm-ring band-${band}`} />
                    <circle cx={t.x} cy={t.y} r={TABLE_R} className="table-top" />
                    <text x={t.x} y={t.y + 2} className="table-num">
                      {t.id.slice(1)}
                    </text>
                    <text x={t.x} y={t.y + 13} className="table-count">
                      {n}/{t.seats}
                    </text>
                  </>
                )}
                {shape === 'rect' && (
                  <>
                    <rect x={t.x - size.w / 2 - 3} y={t.y - size.h / 2 - 3} width={size.w + 6} height={size.h + 6} rx="9" className={`warm-ring band-${band}`} />
                    <rect x={t.x - size.w / 2} y={t.y - size.h / 2} width={size.w} height={size.h} rx="6" className="table-top" />
                    <text x={t.x - 6} y={t.y + 5} className="table-num" textAnchor="end">
                      {t.id.slice(1)}
                    </text>
                    <text x={t.x + 2} y={t.y + 3} className="table-count" textAnchor="start">
                      {n}/{t.seats}
                    </text>
                  </>
                )}
                {shape === 'row' && (
                  <>
                    <line x1={t.x - box.hw + 6} x2={t.x + box.hw - 6} y1={t.y + SEAT_R + 5} y2={t.y + SEAT_R + 5} className={`warm-line band-${band}`} />
                    <text x={t.x - box.hw - 6} y={t.y + 4} className="row-label" textAnchor="end">
                      Row {t.id.slice(1)}
                    </text>
                    <text x={t.x - box.hw - 6} y={t.y + 14} className="table-count" textAnchor="end">
                      {n}/{t.seats}
                    </text>
                  </>
                )}
                {t.wheelchairSpaces > 0 && (
                  <g className="wc-badge">
                    <circle cx={bx} cy={by} r="7" />
                    <text x={bx} y={by + 3} textAnchor="middle">
                      ♿
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Entrance, where guests wait before they're seated */}
          <g className="lobby" pointerEvents="none">
            <rect x="0" y={venue.height + 18} width={W} height={LOBBY_H - 24} rx="18" />
            <text x="22" y={venue.height + 44} className="lobby-title">
              Entrance
            </text>
            <text x={W - 22} y={venue.height + 44} className="lobby-sub" textAnchor="end">
              {unseated.length
                ? `${unseated.length} guest${unseated.length > 1 ? 's' : ''} waiting for a seat`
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

          {/* Guests: one marker each, animated from the entrance to their seat */}
          {guests.map(({ g, party }) => {
            const seated = posOf(g.id, layout.assignment, layout.seats);
            const pos = seated ?? lobbyXY(venue, lobbyIndex.get(g.id) ?? 0, Math.max(unseated.length, 1));
            const wasSeated = !!layout.prevAssignment[g.id];
            const ti = tableOrder.get(layout.assignment[g.id] ?? '') ?? 0;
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
              searching && !p.highlightGuests.has(g.id) && 'dim',
              party.late && 'late',
              hoverParty === party.id && !gdrag && 'family',
              gdrag?.gid === g.id && 'lifted',
              gdrag?.swap === g.id && 'swap-target',
              p.away?.has(g.id) && 'away',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <g
                key={g.id}
                data-gid={g.id}
                className={cls}
                style={{ transform: `translate(${pos.x}px, ${pos.y}px)`, transitionDelay: `${delay}ms` }}
                onMouseEnter={() => setHoverParty(party.id)}
                onMouseLeave={() => setHoverParty(null)}
                onClick={() => layout.assignment[g.id] && p.onSelectTable(layout.assignment[g.id])}
              >
                <circle r={SEAT_R} />
                <text y="2.2">{g.wheelchair ? '♿' : initials(g.name)}</text>
                <title>{`${g.name} · ${party.name}${g.elder ? ' · elder' : ''}${g.wheelchair ? ' · wheelchair' : ''}${
                  g.child ? ' · child' : ''
                }${p.moved.has(g.id) ? ' · moved' : ''}`}</title>
              </g>
            );
          })}

          {/* Names around the hovered / selected table */}
          {labelTable && (
            <g className="names" pointerEvents="none">
              {labelGuests.map(({ g }) => {
                const s = layout.seats.get(g.id);
                if (s === undefined) return null;
                const sp = seatXY(labelTable, s);
                const a = sp.angle;
                const r = SEAT_R + 4;
                const c = Math.cos(a);
                const anchor = c > 0.35 ? 'start' : c < -0.35 ? 'end' : 'middle';
                const dy = Math.sin(a) > 0.35 ? 9 : Math.sin(a) < -0.35 ? -2 : 3;
                const tilt = shapeOf(labelTable) !== 'round' ? (Math.sin(a) < 0 ? -40 : 40) : 0;
                return (
                  <text
                    key={g.id}
                    x={sp.x + c * r}
                    y={sp.y + Math.sin(a) * r + dy}
                    textAnchor={tilt ? 'start' : anchor}
                    transform={tilt ? `rotate(${tilt} ${sp.x + c * r} ${sp.y + Math.sin(a) * r + dy})` : undefined}
                    className="name-label"
                  >
                    {shortName(g.name)}
                  </text>
                );
              })}
            </g>
          )}

          {gdrag && (
            <g className={`ghost drop-${gdrag.verdict?.level ?? 'none'}`} transform={`translate(${gdrag.x} ${gdrag.y})`} pointerEvents="none">
              <circle r={SEAT_R + 2} />
            </g>
          )}
        </g>
      </svg>

      {gdrag && (
        <div
          className={`float drop-tip level-${gdrag.verdict?.level ?? 'none'}`}
          style={(() => {
            const sx = view.x + gdrag.x * view.k;
            const sy = view.y + gdrag.y * view.k;
            const cw = wrapRef.current?.clientWidth ?? 9999;
            const ch = wrapRef.current?.clientHeight ?? 9999;
            return { left: sx + 300 > cw ? sx - 298 : sx + 18, top: sy + 150 > ch ? sy - 140 : sy + 18 };
          })()}
        >
          {gdrag.verdict ? (
            <>
              <b>{gdrag.verdict.title}</b>
              {gdrag.verdict.reasons.slice(0, 4).map((r) => (
                <span key={r.text} className={r.ok ? 'ok' : 'no'}>
                  {r.ok ? '✓' : '✕'} {r.text}
                </span>
              ))}
            </>
          ) : (
            <b>Drop on a table, or on a guest to swap</b>
          )}
        </div>
      )}

      <div className="float zoom" role="group" aria-label="Zoom">
        <button className="icon-btn" onClick={() => zoomCentre(1 / 1.25)} aria-label="Zoom out">
          <Icon name="minus" />
        </button>
        <span className="pct">{Math.round(view.k * 100)}%</span>
        <button className="icon-btn" onClick={() => zoomCentre(1.25)} aria-label="Zoom in">
          <Icon name="plus" />
        </button>
        <span className="sep" />
        <button className="icon-btn fit" onClick={fit} aria-label="Fit the hall to the screen">
          <Icon name="fit" /> Fit
        </button>
      </div>
      {p.children}
    </div>
  );
}
