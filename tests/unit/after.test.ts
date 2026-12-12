import { expect, it } from 'vitest';
import { angle, connection, dayNumber, entries, exercises, programme } from '../../src/lib/after';
import { pilots, readings } from '../../src/data/readings';
import { scoreCue, tasteContrasts } from '../../src/lib/taste';
import type { Episode, Title } from '../../src/lib/db';

const film = (id: string, patch: Partial<Title> = {}): Title => ({
  id, kind: 'film', name: 'Arrival', status: 'watched', genres: [], critics: [], people: [], countries: [],
  subjects: [], languages: [], addedAt: '2026-01-01', updatedAt: '2026-01-01', ...patch,
});
const arrival = film('wd:Q1', { imdb: 'tt2543164' });
const show = film('tvm:30770', { kind: 'show', name: 'Chernobyl', status: 'watched', imdb: 'tt7366338', episodeOrders: [5], showStatus: 'Ended' });
const eps: Episode[] = [1, 2, 3, 4, 5].map((id) => ({ id, titleId: show.id, season: 1, number: id, name: '', airdate: '2019-06-03', airtime: '' }));

it('uses stable identities and only opens watched films, even on a direct link', () => {
  const other = film('wd:Q2');
  const items = entries([arrival, other, { ...arrival, status: 'watching' }, { ...arrival, status: 'want' }, show], eps, new Set());
  expect(items).toHaveLength(2);
  expect(items[0].reading).toBe(readings.tt2543164);
  expect(items[1].reading).toBeUndefined();
  expect(connection(items[0], items)).toBeUndefined();
});

it('requires the pilot for a reading and the real finale plus every intervening mark for outside criticism', () => {
  const entry = (marks: number[], list = eps, t = show) => entries([t], list, new Set(marks))[0];
  expect(entry([2]).reading).toBeUndefined();
  expect(entry([1, 2, 4, 5])).toMatchObject({ reading: pilots.tt7366338, complete: false });
  expect(entry([1], eps.slice(0, 1), { ...show, episodeOrders: [1] }).complete).toBe(false);
  const all = eps.map((e) => e.id);
  expect(entry(all, eps, { ...show, status: 'watching' }).complete).toBe(false);
  expect(entry(all, eps, { ...show, showStatus: 'Running' }).complete).toBe(false);
  expect(entry(all, eps.map((e) => e.id === 2 ? { ...e, missingSince: '2026-01-01' } : e)).complete).toBe(false);
  expect(entry(all).complete).toBe(true);
  for (const p of Object.values(pilots)) if (p.further) expect(p.finale).toMatch(/^S\d\dE\d\d$/);
});

it('rotates readings and other titles without starving either, and offers every exercise exactly once', () => {
  const items = entries([arrival, film('wd:Q2', { imdb: 'tt19770238' }), film('wd:Q3'), film('wd:Q4'), film('wd:Q5')], [], new Set());
  const day = dayNumber(new Date(2026, 2, 29, 23));
  expect(dayNumber(new Date(2026, 2, 30, 1)) - day).toBe(1);
  for (const list of [items, items.slice(1), items.slice(2), items.slice(0, 2)]) {
    expect(new Set(programme(list, day))).toEqual(new Set(list));
    expect(new Set(Array.from({ length: 12 }, (_, i) => programme(list, day + i)[0]))).toEqual(new Set(list));
  }
  for (const entry of items) {
    const angles = Array.from({ length: exercises.length + Number(!!entry.reading) }, (_, n) => angle(entry, day, n));
    expect(new Set(angles).size).toBe(angles.length);
    expect(angles).toEqual(expect.arrayContaining(exercises));
  }
  expect(connection(items[0], items)).toMatchObject({ label: 'Family time', other: items[1] });
  expect(connection(items[1], items)?.other).toBe(items[0]);
  const pilot = entries([film('a', { imdb: 'tt0133093' }), { ...show, imdb: 'tt11280740' }], eps, new Set([2]));
  expect(connection(pilot[0], pilot)).toBeUndefined();
});

it('pairs different reactions only on known shared credits or personal themes and removes duplicates', () => {
  const director = { name: 'A', qid: 'Q42', role: 'director' as const };
  const a = film('a', { rating: 9, people: [director] });
  const b = film('b', { rating: 6, people: [director] });
  expect(tasteContrasts([a, b])).toMatchObject([{ kind: 'maker', high: a, low: b }]);
  expect(tasteContrasts([{ ...a, themes: ['Time'] }, { ...b, themes: ['Time'] }])).toMatchObject([{ kind: 'theme' }]);
  for (const patch of [{ status: 'want' as const }, { rating: 7 }, { people: [{ ...director, qid: undefined }] }, { people: [{ ...director, qid: 'Q43' }] }])
    expect(tasteContrasts([a, { ...b, ...patch }])).toEqual([]);
});

it('does not substitute an average rating for the Tomatometer or combine scores from incompatible dates', () => {
  const score = (source: string, score: number, asOf = '2025-06') => ({ source, score, value: String(score), asOf });
  const critics = (n: number) => score('Rotten Tomatoes', n);
  expect(scoreCue([score('Rotten Tomatoes average', 43)])).toBeUndefined();
  expect(scoreCue([critics(40), score('Rotten Tomatoes audience', 85)])).toMatch(/warmer audience/);
  expect(scoreCue([critics(84), score('Rotten Tomatoes audience', 50)])).toMatch(/second look/);
  expect(scoreCue([critics(84), score('IMDb', 81)])).toMatch(/Strong/);
  expect(scoreCue([critics(84), score('IMDb', 81, '2019-02')])).toBeUndefined();
});
