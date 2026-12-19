import type { Guest, Party, Rule, Side, Table, Venue } from '../solver/types';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SURNAMES = [
  'Sharma', 'Verma', 'Gupta', 'Agarwal', 'Mehta', 'Iyer', 'Nair', 'Reddy', 'Kapoor', 'Malhotra',
  'Chopra', 'Bhatia', 'Joshi', 'Patel', 'Shah', 'Desai', 'Kulkarni', 'Banerjee', 'Mukherjee', 'Das',
  'Singh', 'Gill', 'Sethi', 'Saxena', 'Tiwari', 'Mishra', 'Pandey', 'Rao', 'Menon', 'Bhalla',
  'Arora', 'Chawla', 'Dutta', 'Grover', 'Jain', 'Kohli', 'Luthra', 'Oberoi', 'Puri', 'Wadhwa',
];
const MEN = [
  'Amit', 'Rahul', 'Vikram', 'Arjun', 'Rohan', 'Karan', 'Sanjay', 'Manish', 'Deepak', 'Anil',
  'Nikhil', 'Varun', 'Siddharth', 'Kunal', 'Pranav', 'Harsh', 'Gaurav', 'Ajay', 'Ravi', 'Mohit',
];
const WOMEN = [
  'Priya', 'Neha', 'Anjali', 'Pooja', 'Sneha', 'Kavya', 'Riya', 'Meera', 'Divya', 'Shreya',
  'Ananya', 'Isha', 'Nisha', 'Swati', 'Aditi', 'Tanvi', 'Ritu', 'Sunita', 'Rekha', 'Shalini',
];
const ELDERS = [
  'Dadi Kamla', 'Dadaji Om Prakash', 'Nani Savitri', 'Nanaji Harish', 'Badi Bua Pushpa',
  'Tauji Ramesh', 'Taiji Shanti', 'Dadi Lakshmi', 'Nani Kusum', 'Dadaji Brij Mohan',
];
const KIDS = ['Aarav', 'Vihaan', 'Myra', 'Kiara', 'Ishaan', 'Anika', 'Reyansh', 'Saanvi', 'Advik', 'Pari'];

/** Hall: stage at the top, heaters on the walls, main door and side door letting in cold air. */
export function sampleVenue(): Venue {
  const tables: Table[] = [];
  const cols = 7;
  const rows = 6;
  // Wheelchair-friendly tables: by the ramp at the main door (draughty!) and by the side heaters (warm).
  const wheelchair = new Set(['T1', 'T7', 'T15', 'T21', 'T38', 'T39', 'T40', 'T25']);
  let n = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const id = `T${n}`;
      tables.push({
        id,
        label: `Table ${n}`,
        x: 110 + c * 130,
        y: 190 + r * 100,
        seats: 10,
        wheelchairSpaces: wheelchair.has(id) ? 2 : 0,
      });
      n++;
    }
  }
  return {
    width: 1000,
    height: 760,
    stage: { x: 340, y: 30, w: 320, h: 78 },
    tables,
    heaters: [
      { x: 26, y: 230 },
      { x: 974, y: 230 },
      { x: 500, y: 126 },
      { x: 26, y: 440 },
      { x: 974, y: 440 },
    ],
    draughts: [
      { x: 500, y: 760, label: 'Main door' },
      { x: 1000, y: 700, label: 'Side door' },
      { x: 0, y: 710, label: 'Window' },
    ],
  };
}

export interface Wedding {
  venue: Venue;
  parties: Party[];
  rules: Rule[];
}

/** 400 guests across ~110 parties, both sides, with the classic feuds. */
export function sampleWedding(seed = 7, total = 400): Wedding {
  const r = rng(seed);
  const pick = <T,>(xs: T[]) => xs[(r() * xs.length) | 0];
  const parties: Party[] = [];
  let gid = 0;
  const guest = (name: string, extra: Partial<Guest> = {}): Guest => ({
    id: `g${++gid}`,
    name,
    ...extra,
  });
  let count = 0;
  const add = (party: Party) => {
    parties.push(party);
    count += party.guests.length;
  };

  // The two uncles who must not share a table (property dispute, 2009).
  const rakesh = guest('Rakesh Chacha');
  const suresh = guest('Suresh Chacha');
  add({
    id: 'p-rakesh',
    name: "Rakesh Chacha's family",
    side: 'groom',
    guests: [rakesh, guest('Seema Chachi'), guest('Kabir', { child: true })],
  });
  add({
    id: 'p-suresh',
    name: "Suresh Chacha's family",
    side: 'groom',
    guests: [suresh, guest('Manju Chachi'), guest('Dadaji Om Prakash', { elder: true })],
  });
  const bua = guest('Pinky Bua');
  const mami = guest('Neelam Mami');
  add({ id: 'p-bua', name: "Pinky Bua's family", side: 'bride', guests: [bua, guest('Fufaji Ashok')] });
  add({
    id: 'p-mami',
    name: "Neelam Mami's family",
    side: 'bride',
    guests: [mami, guest('Mamaji Vinod'), guest('Nani Savitri', { elder: true, wheelchair: true })],
  });

  let pi = 0;
  while (count < total) {
    const side: Side = r() < 0.05 ? 'both' : r() < 0.52 ? 'bride' : 'groom';
    const sur = pick(SURNAMES);
    const kind = r();
    const guests: Guest[] = [];
    let name: string;
    if (kind < 0.45) {
      // family: parents, kids, maybe grandparents
      name = `${sur} family`;
      guests.push(guest(`${pick(MEN)} ${sur}`), guest(`${pick(WOMEN)} ${sur}`));
      const kids = (r() * 3) | 0;
      for (let k = 0; k < kids; k++) guests.push(guest(`${pick(KIDS)} ${sur}`, { child: true }));
      const elders = r() < 0.4 ? (r() < 0.5 ? 1 : 2) : 0;
      for (let e = 0; e < elders; e++)
        guests.push(guest(`${pick(ELDERS)} ${sur}`, { elder: true, wheelchair: r() < 0.08 }));
    } else if (kind < 0.7) {
      name = `${sur} couple`;
      guests.push(guest(`${pick(MEN)} ${sur}`), guest(`${pick(WOMEN)} ${sur}`));
    } else if (kind < 0.85) {
      name = side === 'groom' ? 'Groom’s college friends' : 'Bride’s office friends';
      const n = 3 + ((r() * 4) | 0);
      for (let k = 0; k < n; k++) {
        const s = pick(SURNAMES);
        guests.push(guest(`${pick(r() < 0.5 ? MEN : WOMEN)} ${s}`));
      }
    } else {
      name = `${pick(ELDERS)} ${sur}`;
      guests.push(guest(name, { elder: true, wheelchair: r() < 0.1 }));
      if (r() < 0.6) guests.push(guest(`${pick(MEN)} ${sur}`));
    }
    const room = total - count;
    guests.splice(room);
    add({ id: `p${++pi}`, name, side, guests });
  }

  const rules: Rule[] = [
    { id: 'r1', kind: 'apart', a: rakesh.id, b: suresh.id, note: 'The two uncles: separate tables' },
    { id: 'r2', kind: 'apart', a: bua.id, b: mami.id, note: 'Bua and Mami: not after last Diwali' },
  ];
  return { venue: sampleVenue(), parties, rules };
}

export const KHANNA_ID = 'late-khanna';
/** A family that RSVPs the morning of the wedding. */
export function lateKhannaFamily(): Party {
  const id = (s: string) => `khanna-${s}`;
  return {
    id: KHANNA_ID,
    name: 'Khanna family (late RSVP)',
    side: 'groom',
    late: true,
    guests: [
      { id: id('dadi'), name: 'Dadi Kamla Khanna', elder: true, wheelchair: true },
      { id: id('nana'), name: 'Dadaji Harbans Khanna', elder: true },
      { id: id('dad'), name: 'Sanjay Khanna' },
      { id: id('mum'), name: 'Ritu Khanna' },
      { id: id('k1'), name: 'Myra Khanna', child: true },
      { id: id('k2'), name: 'Advik Khanna', child: true },
    ],
  };
}

/** Families on the waitlist, hoping seats free up on the day. */
export function sampleWaitlist(): Party[] {
  const fam = (id: string, name: string, side: Party['side'], people: [string, Partial<Party['guests'][number]>?][]): Party => ({
    id: `wait-${id}`,
    name: `${name} (waitlist)`,
    side,
    late: true,
    guests: people.map(([n, extra], i) => ({ id: `wait-${id}-${i}`, name: n, ...extra })),
  });
  return [
    fam('bansal', 'Bansal family', 'bride', [
      ['Nani Sushila Bansal', { elder: true }],
      ['Vikram Bansal'],
      ['Neha Bansal'],
      ['Kiara Bansal', { child: true }],
    ]),
    fam('mehta', 'Mehta family', 'groom', [['Dadaji Ramesh Mehta', { elder: true, wheelchair: true }], ['Alok Mehta'], ['Priya Mehta']]),
    fam('office', "Kapoor's office friends", 'groom', [
      ['Arjun Rao'],
      ['Sana Sheikh'],
      ['Dev Malhotra'],
      ['Ishita Ghosh'],
      ['Kabir Sethi'],
    ]),
  ];
}

/** A repeatable "who has arrived" for the demo: about 1 in 9 families is running late. */
export function simulatedArrivals(parties: Party[]): Record<string, boolean> {
  const arrived: Record<string, boolean> = {};
  parties.forEach((p, i) => {
    let h = 7;
    for (const c of p.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    if (p.late || p.id.startsWith('p-') || (h + i) % 9 !== 4) arrived[p.id] = true;
  });
  return arrived;
}
