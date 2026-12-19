import { useMemo, useRef, useState } from 'react';
import { parseGuestList, TEMPLATE } from '../data/importGuests';
import type { Party } from '../solver/types';
import { Icon } from './Icon';

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

/** Upload a CSV or paste from a spreadsheet to replace the sample guests. */
export function ImportGuests({ seats, onImport }: { seats: number; onImport: (parties: Party[]) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => (text.trim() ? parseGuestList(text) : null), [text]);
  const counts = parsed && {
    elders: parsed.parties.flatMap((p) => p.guests).filter((g) => g.elder).length,
    wc: parsed.parties.flatMap((p) => p.guests).filter((g) => g.wheelchair).length,
    kids: parsed.parties.flatMap((p) => p.guests).filter((g) => g.child).length,
  };

  function template() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
    a.download = 'guest-list-template.csv';
    a.click();
  }

  if (!open)
    return (
      <div className="card import-card">
        <div>
          <h2>Your own guest list</h2>
          <p className="muted small">Upload a CSV or paste rows from Excel or Google Sheets.</p>
        </div>
        <button className="btn" onClick={() => setOpen(true)}>
          <Icon name="upload" /> Import
        </button>
      </div>
    );

  return (
    <div className="card import">
      <div className="card-head">
        <h2>Import guest list</h2>
        <button className="icon-btn tiny" onClick={() => setOpen(false)} aria-label="Close import">
          <Icon name="x" />
        </button>
      </div>
      <p className="muted small">
        One guest per row. Columns: <b>name</b>, <b>family</b>, <b>side</b> (bride/groom), <b>tags</b> (elder, wheelchair, child). Guests with the
        same family sit together.
      </p>
      <div className="import-actions">
        <button className="btn" onClick={() => input.current?.click()}>
          <Icon name="upload" /> Upload CSV
        </button>
        <button className="btn" onClick={template}>
          <Icon name="download" /> Template
        </button>
        <input
          ref={input}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setFile(f.name);
            setText(await f.text());
            e.target.value = '';
          }}
        />
      </div>
      <textarea
        className="import-text"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setFile(null);
        }}
        placeholder={'Paste here, e.g.\nKamla Sharma, Sharma family, bride, elder\nAarav Sharma, Sharma family, bride, child'}
        rows={7}
        spellCheck={false}
      />
      {file && <p className="small muted">Loaded {file}</p>}
      {parsed && counts && (
        <div className="import-preview">
          <p>
            <b>{parsed.guests}</b> {plural(parsed.guests, 'guest')} in <b>{parsed.parties.length}</b> {plural(parsed.parties.length, 'family', 'families')} ·{' '}
            {counts.elders} {plural(counts.elders, 'elder')} · {counts.wc} {plural(counts.wc, 'wheelchair')} · {counts.kids}{' '}
            {plural(counts.kids, 'child', 'children')}
          </p>
          {parsed.skipped > 0 && <p className="small muted">{parsed.skipped} empty rows skipped</p>}
          {parsed.guests > seats && (
            <p className="small warn">
              That's more guests than the {seats} seats in this hall. Add tables with Edit layout after importing.
            </p>
          )}
          <ul className="import-sample">
            {parsed.parties.slice(0, 4).map((p) => (
              <li key={p.id}>
                <b>{p.name}</b> <span className="muted">({p.side})</span>: {p.guests.map((g) => g.name).join(', ')}
              </li>
            ))}
            {parsed.parties.length > 4 && <li className="muted">…and {parsed.parties.length - 4} more families</li>}
          </ul>
          <button
            className="btn primary block"
            disabled={!parsed.guests}
            onClick={() => {
              onImport(parsed.parties);
              setOpen(false);
              setText('');
            }}
          >
            Replace sample guests with these {parsed.guests}
          </button>
          <p className="small muted">This replaces the guests at Mehendi, Sangeet and the Wedding, and clears their plans and family rules.</p>
        </div>
      )}
    </div>
  );
}
