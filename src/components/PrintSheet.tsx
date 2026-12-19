import type { Assignment, Party, Table } from '../solver/types';

/** Hidden on screen; this is what prints: an A–Z "find your name" list, then every table's guests. */
export function PrintSheet({
  title,
  event,
  parties,
  tables,
  assignment,
}: {
  title: string;
  event: string;
  parties: Party[];
  tables: Table[];
  assignment: Assignment;
}) {
  const rows = parties
    .flatMap((p) => p.guests.map((g) => ({ g, p, t: assignment[g.id] })))
    .sort((a, b) => a.g.name.localeCompare(b.g.name));
  const label = new Map(tables.map((t) => [t.id, t.label]));
  return (
    <div className="print-sheet" aria-hidden>
      <header>
        <p>{event}</p>
        <h1>{title}</h1>
        <p>Find your name, then your table.</p>
      </header>
      <ol className="print-escort">
        {rows.map(({ g, p, t }) => (
          <li key={g.id}>
            <span>
              {g.name}
              <small> · {p.name}</small>
            </span>
            <b>{t ? label.get(t) : 'Ask at entrance'}</b>
          </li>
        ))}
      </ol>
      <h2 className="print-break">Table by table</h2>
      <div className="print-tables">
        {tables.map((t) => {
          const here = rows.filter((r) => r.t === t.id);
          if (!here.length) return null;
          return (
            <section key={t.id}>
              <h3>
                {t.label} <small>{here.length}/{t.seats}</small>
              </h3>
              <ul>
                {here.map(({ g }) => (
                  <li key={g.id}>
                    {g.name}
                    {g.wheelchair ? ' ♿' : ''}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** Spreadsheet of the plan: opens in Excel or Google Sheets. */
export function downloadCsv(file: string, parties: Party[], tables: Table[], assignment: Assignment) {
  const label = new Map(tables.map((t) => [t.id, t.label]));
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [['Guest', 'Family', 'Side', 'Table', 'Elder', 'Wheelchair', 'Child'].join(',')];
  for (const p of parties)
    for (const g of p.guests)
      lines.push(
        [g.name, p.name, p.side, assignment[g.id] ? label.get(assignment[g.id])! : 'Not seated', g.elder ? 'yes' : '', g.wheelchair ? 'yes' : '', g.child ? 'yes' : '']
          .map(esc)
          .join(','),
      );
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
