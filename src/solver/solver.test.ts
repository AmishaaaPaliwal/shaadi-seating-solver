import { describe, expect, it } from 'vitest';
import { lateKhannaFamily, sampleWedding } from '../data/sample';
import { runPipeline } from './pipeline';
import { solve } from './solver';
import { computeWarmth, DRAUGHTY } from './warmth';

describe('seating solver', () => {
  const w = sampleWedding();

  it('generates 400 guests', () => {
    expect(w.parties.flatMap((p) => p.guests)).toHaveLength(400);
  });

  it('finds a plan with no hard violations', () => {
    const r = solve({ mode: 'solve', ...w });
    console.log('solve', r.stats, r.metrics);
    const hard = r.violations.filter((v) => v.hard);
    expect(hard).toEqual([]);
    expect(r.metrics.seated).toBe(400);

    // capacity never exceeded
    const counts: Record<string, number> = {};
    for (const t of Object.values(r.assignment)) counts[t] = (counts[t] ?? 0) + 1;
    for (const t of w.venue.tables) expect(counts[t.id] ?? 0).toBeLessThanOrEqual(t.seats);

    // the two uncles are apart
    const rak = w.parties.find((p) => p.id === 'p-rakesh')!.guests[0].id;
    const sur = w.parties.find((p) => p.id === 'p-suresh')!.guests[0].id;
    expect(r.assignment[rak]).not.toBe(r.assignment[sur]);

    // no elder at a draughty table
    const venue = computeWarmth(w.venue);
    const warmth = new Map(venue.tables.map((t) => [t.id, t.warmth!]));
    for (const g of w.parties.flatMap((p) => p.guests).filter((g) => g.elder)) {
      expect(warmth.get(r.assignment[g.id])!).toBeGreaterThanOrEqual(DRAUGHTY);
    }
    expect(r.metrics.partiesTogether / r.metrics.parties).toBeGreaterThan(0.85);
  });

  it('reseats a late RSVP without reshuffling the hall', () => {
    const first = solve({ mode: 'solve', ...w });
    const late = lateKhannaFamily();
    const r = solve({
      mode: 'reseat',
      venue: w.venue,
      parties: [...w.parties, late],
      rules: w.rules,
      previous: first.assignment,
    });
    console.log('reseat', r.stats, r.metrics);
    expect(r.violations.filter((v) => v.hard)).toEqual([]);
    expect(r.metrics.seated).toBe(406);
    for (const g of late.guests) expect(r.assignment[g.id]).toBeDefined();
    expect(r.moved.length).toBeLessThan(25);
  });

  it('pipeline explains the plan', () => {
    const out = runPipeline({ mode: 'solve', ...w });
    expect(out.trace.map((t) => t.step)).toHaveLength(3);
    expect(out.headline).toMatch(/Seated 400\/400/);
  });
});
