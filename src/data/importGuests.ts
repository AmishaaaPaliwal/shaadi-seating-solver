// Turn a pasted or uploaded guest list (CSV from Excel / Google Sheets, or plain lines) into families.
import type { Guest, Party, Side } from '../solver/types';

export interface ImportResult {
  parties: Party[];
  guests: number;
  skipped: number;
  columns: string[];
}

export const TEMPLATE = `name,family,side,tags
Kamla Sharma,Sharma family,bride,elder
Rajesh Sharma,Sharma family,bride,
Anita Sharma,Sharma family,bride,
Aarav Sharma,Sharma family,bride,child
Harbans Kapoor,Kapoor family,groom,elder wheelchair
Vikram Kapoor,Kapoor family,groom,
Rakesh Chacha,Rakesh Chacha's family,groom,
Suresh Chacha,Suresh Chacha's family,groom,
Priya Nair,Bride's office friends,bride,
`;

/** Minimal CSV/TSV line splitter that understands quoted cells. */
function cells(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const yes = (v = '') => /^(y|yes|true|1|x|✓|✔)$/i.test(v.trim());
const sideOf = (v = ''): Side => (/bride|ladki|girl|dulhan/i.test(v) ? 'bride' : /groom|ladka|boy|dulha/i.test(v) ? 'groom' : 'both');

export function parseGuestList(text: string, max = 2000): ImportResult {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) return { parties: [], guests: 0, skipped: 0, columns: [] };
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(',') ? ',' : lines[0].includes(';') ? ';' : '\u0000';
  let rows = lines.map((l) => cells(l, sep));
  const head = rows[0].map((h) => h.toLowerCase());
  const find = (re: RegExp) => head.findIndex((h) => re.test(h));
  const hasHeader = find(/name|guest/) >= 0;
  const col = hasHeader
    ? {
        name: find(/^(guest )?(full )?name|guest/),
        family: find(/family|party|group|household|invite/),
        side: find(/side/),
        tags: find(/tag|note|need|remark/),
        elder: find(/elder|senior/),
        wheel: find(/wheel|access|mobility/),
        child: find(/child|kid/),
        age: find(/^age/),
      }
    : { name: 0, family: 1, side: 2, tags: 3, elder: -1, wheel: -1, child: -1, age: -1 };
  if (hasHeader) rows = rows.slice(1);
  const columns = hasHeader ? Object.entries(col).filter(([, i]) => i >= 0).map(([k]) => k) : ['name', 'family', 'side', 'tags'];

  const byFamily = new Map<string, Party>();
  let guests = 0;
  let skipped = 0;
  for (const r of rows) {
    const name = (r[col.name] ?? '').trim();
    if (!name || guests >= max) {
      skipped++;
      continue;
    }
    const fam = (col.family >= 0 && r[col.family]?.trim()) || name;
    const tags = `${col.tags >= 0 ? (r[col.tags] ?? '') : r.slice(3).join(' ')}`.toLowerCase();
    const age = col.age >= 0 ? Number(r[col.age]) : NaN;
    const g: Guest = { id: `imp-g${++guests}`, name };
    if (yes(r[col.elder]) || /elder|senior|old/.test(tags) || age >= 65) g.elder = true;
    if (yes(r[col.wheel]) || /wheel|♿|\bwc\b/.test(tags)) g.wheelchair = true;
    if (yes(r[col.child]) || /child|kid|baby/.test(tags) || age < 13) g.child = true;
    const key = fam.toLowerCase();
    if (!byFamily.has(key))
      byFamily.set(key, { id: `imp-p${byFamily.size + 1}`, name: fam, side: sideOf(col.side >= 0 ? r[col.side] : ''), guests: [] });
    byFamily.get(key)!.guests.push(g);
  }
  return { parties: [...byFamily.values()], guests, skipped, columns };
}
