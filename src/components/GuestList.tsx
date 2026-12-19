import { useMemo, useState } from 'react';
import type { Assignment, Party, Rule, SolveResult, Table } from '../solver/types';
import { whyHere } from './explain';

type Filter = 'all' | 'elder' | 'wc' | 'child' | 'late' | 'moved' | 'issues';

interface Props {
  parties: Party[];
  tables: Table[];
  rules: Rule[];
  assignment: Assignment;
  prevAssignment: Assignment;
  result: SolveResult | null;
  onSelectTable: (id: string) => void;
}

export function GuestList(p: Props) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [seg, setSeg] = useState<'toseat' | 'seated' | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const tables = useMemo(() => new Map(p.tables.map((t) => [t.id, t])), [p.tables]);
  const nameOf = useMemo(
    () => new Map(p.parties.flatMap((x) => x.guests.map((g) => [g.id, g.name] as const))),
    [p.parties],
  );
  const moved = useMemo(() => new Set(p.result?.moved ?? []), [p.result]);
  const issues = useMemo(
    () => new Set((p.result?.violations ?? []).flatMap((v) => v.guestIds)),
    [p.result],
  );

  const all = useMemo(() => p.parties.flatMap((party) => party.guests.map((g) => ({ g, party }))), [p.parties]);
  const counts: Record<Filter, number> = {
    all: all.length,
    elder: all.filter((x) => x.g.elder).length,
    wc: all.filter((x) => x.g.wheelchair).length,
    child: all.filter((x) => x.g.child).length,
    late: all.filter((x) => x.party.late).length,
    moved: all.filter((x) => moved.has(x.g.id)).length,
    issues: all.filter((x) => issues.has(x.g.id)).length,
  };
  const ql = q.trim().toLowerCase();
  const seatedN = all.filter((x) => p.assignment[x.g.id]).length;
  const rows = all.filter(({ g, party }) => {
    if (seg === 'toseat' && p.assignment[g.id]) return false;
    if (seg === 'seated' && !p.assignment[g.id]) return false;
    if (ql && !g.name.toLowerCase().includes(ql) && !party.name.toLowerCase().includes(ql)) return false;
    switch (filter) {
      case 'elder':
        return g.elder;
      case 'wc':
        return g.wheelchair;
      case 'child':
        return g.child;
      case 'late':
        return party.late;
      case 'moved':
        return moved.has(g.id);
      case 'issues':
        return issues.has(g.id);
      default:
        return true;
    }
  });

  const chips: [Filter, string][] = [
    ['all', 'All'],
    ['elder', 'Elders'],
    ['wc', '♿ Wheelchair'],
    ['child', 'Kids'],
    ['late', 'Late RSVP'],
    ['moved', 'Moved'],
    ['issues', 'Needs attention'],
  ];

  return (
    <div className="card guests">
      <div className="seg" role="tablist" aria-label="Seated or not">
        {(
          [
            ['toseat', 'To seat', all.length - seatedN],
            ['seated', 'Seated', seatedN],
            ['all', 'All', all.length],
          ] as const
        ).map(([id, label, n]) => (
          <button key={id} role="tab" aria-selected={seg === id} className={seg === id ? 'on' : ''} onClick={() => setSeg(id)}>
            {label}
            <span className="n">{n}</span>
          </button>
        ))}
      </div>
      <input
        className="search full"
        placeholder={`Search ${all.length} guests or families…`}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="Search guests"
      />
      <div className="chips" role="tablist" aria-label="Filter guests">
        {chips
          .filter(([f]) => f === 'all' || counts[f] > 0)
          .map(([f, label]) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              className={`chip ${filter === f ? 'on' : ''}`}
              onClick={() => setFilter(f)}
            >
              {label} <span className="chip-n">{counts[f]}</span>
            </button>
          ))}
      </div>
      <ul className="guest-rows">
        {rows.slice(0, 250).map(({ g, party }) => {
          const tid = p.assignment[g.id];
          const isOpen = open === g.id;
          return (
            <li key={g.id} className={`${moved.has(g.id) ? 'moved' : ''} ${isOpen ? 'open' : ''}`}>
              <button className="row" onClick={() => setOpen(isOpen ? null : g.id)} aria-expanded={isOpen}>
                <span className={`avatar a-${g.wheelchair ? 'wc' : g.elder ? 'elder' : g.child ? 'child' : 'adult'}`}>
                  {g.wheelchair ? '♿' : g.name[0]}
                </span>
                <span className="who">
                  <span className="name">{g.name}</span>
                  <span className="party">{party.name}</span>
                </span>
                <span
                  className={`seat-chip ${tid ? '' : 'none'}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (tid) p.onSelectTable(tid);
                  }}
                >
                  {tid ? `T${tid.slice(1)}` : '—'}
                </span>
              </button>
              {isOpen && (
                <ul className="why">
                  <li className="why-title">Why here?</li>
                  {whyHere(g, party, p.assignment, p.prevAssignment, moved.has(g.id), tables, p.rules, nameOf).map((r) => (
                    <li key={r.text} className={r.ok ? 'ok' : 'bad'}>
                      {r.ok ? '✓' : '!'} {r.text}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
        {rows.length > 250 && <li className="muted small pad">Showing 250 of {rows.length}. Search to narrow down.</li>}
        {rows.length === 0 && <li className="muted small pad">No guests match.</li>}
      </ul>
    </div>
  );
}
