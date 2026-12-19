import type { Table } from '../solver/types';
import { warmthBand } from '../solver/warmth';
import { Icon } from './Icon';
import { SEAT_LIMITS, shapeOf, type Shape } from './seating';

export type AddKind = Shape | 'heater';

const ITEMS: { kind: AddKind; title: string; sub: string; short: string }[] = [
  { kind: 'round', title: 'Round table', sub: '10 seats', short: 'Round' },
  { kind: 'rect', title: 'Rectangular table', sub: '8 seats', short: 'Rectangle' },
  { kind: 'row', title: 'Chair row', sub: '10 chairs', short: 'Chair row' },
  { kind: 'heater', title: 'Heater', sub: 'warms nearby tables', short: 'Heater' },
];

function ShapeIcon({ kind }: { kind: AddKind }) {
  return (
    <svg viewBox="0 0 24 24" className="shape-ico" aria-hidden>
      {kind === 'round' && <circle cx="12" cy="12" r="8" />}
      {kind === 'rect' && <rect x="3" y="8" width="18" height="8" rx="2" />}
      {kind === 'row' && [4, 9, 14, 19].map((x) => <circle key={x} cx={x + 0.5} cy="12" r="2.2" />)}
      {kind === 'heater' && <path d="M12 3c3 4 5 6 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-5 .5 2 1.5 3 3 3-1-3 0-6 0-8z" />}
    </svg>
  );
}

/** Toolbox shown while editing the layout: click an item to add it, then drag it into place. */
export function AddMenu({ onAdd, onDone }: { onAdd: (k: AddKind) => void; onDone: () => void }) {
  return (
    <div className="float add-menu" role="menu" aria-label="Add to plan">
      <b className="add-title">Add</b>
      {ITEMS.map((it) => (
        <button key={it.kind} className="add-item" role="menuitem" onClick={() => onAdd(it.kind)} title={`Add a ${it.title.toLowerCase()} (${it.sub})`}>
          <ShapeIcon kind={it.kind} />
          <span>{it.short}</span>
        </button>
      ))}
      <button className="add-done" onClick={onDone} title="Finish editing the layout">
        <Icon name="check" />
        <span>Done</span>
      </button>
    </div>
  );
}

/** Hint strip at the bottom while editing. */
export function EditHint() {
  return <div className="float edit-hint">Drag tables and 🔥 heaters to move them · click a table to change its shape and seats</div>;
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="stepper">
      <span>{label}</span>
      <button className="icon-btn tiny" disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer ${label}`}>
        <Icon name="minus" />
      </button>
      <b>{value}</b>
      <button className="icon-btn tiny" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More ${label}`}>
        <Icon name="plus" />
      </button>
    </div>
  );
}

/** Edit one table: shape, seats, wheelchair spaces, delete. */
export function TableEditor({
  table,
  seated,
  onChange,
  onDelete,
  onClose,
}: {
  table: Table;
  seated: number;
  onChange: (t: Table) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const shape = shapeOf(table);
  const [lo, hi] = SEAT_LIMITS[shape];
  const band = warmthBand(table.warmth ?? 0.5);
  const setShape = (s: Shape) => {
    const [l, h] = SEAT_LIMITS[s];
    onChange({ ...table, shape: s, seats: Math.min(h, Math.max(l, table.seats)) });
  };
  return (
    <div className="float inspector table-editor">
      <div className="card-head">
        <h2>
          {shape === 'row' ? `Row ${table.id.slice(1)}` : table.label} <span className={`band band-${band}`}>{band}</span>
        </h2>
        <button className="icon-btn tiny" onClick={onClose} aria-label="Close">
          <Icon name="x" />
        </button>
      </div>
      <p className="muted small">
        {seated} guests seated here · warmth {(table.warmth ?? 0).toFixed(2)}
      </p>
      <div className="seg shape-seg" role="group" aria-label="Table shape">
        {(['round', 'rect', 'row'] as Shape[]).map((s) => (
          <button key={s} className={shape === s ? 'on' : ''} onClick={() => setShape(s)}>
            <ShapeIcon kind={s} />
            {s === 'round' ? 'Round' : s === 'rect' ? 'Rectangle' : 'Row'}
          </button>
        ))}
      </div>
      <Stepper label="Seats" value={table.seats} min={lo} max={hi} onChange={(v) => onChange({ ...table, seats: v })} />
      <Stepper
        label="♿ spaces"
        value={table.wheelchairSpaces}
        min={0}
        max={Math.min(3, table.seats - 1)}
        onChange={(v) => onChange({ ...table, wheelchairSpaces: v })}
      />
      {seated > table.seats && <p className="warn small">{seated - table.seats} guests will go back to the entrance.</p>}
      <button className="btn danger-outline" onClick={onDelete}>
        Delete {shape === 'row' ? 'row' : 'table'}
        {seated > 0 && ` (${seated} guests go to the entrance)`}
      </button>
    </div>
  );
}
