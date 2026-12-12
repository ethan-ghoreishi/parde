import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Title } from '../../src/lib/db';
import { filmReviews, parseClaims, normaliseScore, tidyGenre, type Claims } from '../../src/lib/api/wiki';
import { showToMeta, toEpisode, type TvmShow } from '../../src/lib/api/tvmaze';
import { stripHtml } from '../../src/lib/api/http';

const dune = JSON.parse(readFileSync('tests/fixtures/wd-dune2.json', 'utf8')) as { claims: Claims };
const sev = JSON.parse(readFileSync('tests/fixtures/tvm-severance.json', 'utf8')) as TvmShow;

describe('Wikidata claims', () => {
  const p = parseClaims(dune.claims);
  it('reads the core facts, skipping deprecated release dates', () => {
    expect(p.year).toBe(2024);
    expect(p.runtime).toBe(165);
    expect(p.imdb).toBe('tt15239678');
    expect(p.people).toContainEqual({ qid: 'Q548823', role: 'director' });
    expect(p.people.filter((x) => x.role === 'cast').length).toBeLessThanOrEqual(10);
    expect(p.genreIds.length).toBeGreaterThan(0);
  });
  it('takes only critic scores, normalised, one per source', () => {
    const by = Object.fromEntries(p.critics.map((c) => [c.source, c.score]));
    expect(by['Rotten Tomatoes']).toBe(92);
    expect(by.Metacritic).toBe(79);
    expect(by.IMDb).toBeGreaterThanOrEqual(80);
    expect(p.critics.length).toBe(new Set(p.critics.map((c) => c.source)).size);
  });
  it('uses a YouTube id only when it is a trailer, not the full film', () => {
    expect(p.trailer).toBeUndefined(); // Dune: Part Two's id on Wikidata is the 2h46m film
    const yt = (qualifiers: Claims[string][number]['qualifiers']): Claims => ({ P1651: [{ mainsnak: { snaktype: 'value', datavalue: { value: 'abc' } }, qualifiers }] });
    const item = (id: string) => [{ snaktype: 'value', datavalue: { value: { id } } }];
    const secs = (amount: string) => [{ snaktype: 'value', datavalue: { value: { amount, unit: 'http://www.wikidata.org/entity/Q11574' } } }];
    expect(parseClaims(yt({ P3831: item('Q622550') })).trailer).toBe('abc');
    expect(parseClaims(yt({ P2047: secs('+150') })).trailer).toBe('abc');
    expect(parseClaims(yt({ P2047: secs('+9948') })).trailer).toBeUndefined();
    expect(parseClaims(yt(undefined)).trailer).toBeUndefined();
  });
  it('converts hour and second durations', () => {
    const c = (amount: string, unit: string): Claims => ({ P2047: [{ mainsnak: { snaktype: 'value', datavalue: { value: { amount, unit: `http://www.wikidata.org/entity/${unit}` } } } }] });
    expect(parseClaims(c('+2', 'Q25235')).runtime).toBe(120);
    expect(parseClaims(c('+5400', 'Q11574')).runtime).toBe(90);
  });
  it('normalises score formats', () => {
    expect(normaliseScore('92%')).toBe(92);
    expect(normaliseScore('79/100')).toBe(79);
    expect(normaliseScore('8.4/10')).toBe(84);
    expect(normaliseScore('wertvoll')).toBeUndefined();
  });
  it('tidies genre labels', () => {
    expect(tidyGenre('science fiction film')).toBe('Science fiction');
    expect(tidyGenre('drama television series')).toBe('Drama');
  });
});

describe('TVmaze', () => {
  it('maps a streaming show', () => {
    const m = showToMeta(sev);
    expect(m.kind).toBe('show');
    expect(m.webChannel).toBe('Apple TV');
    expect(m.network).toBeUndefined();
    expect(m.imdb).toBe('tt11280740');
    expect(m.people.some((p) => p.role === 'creator')).toBe(true);
    expect(m.overview).not.toMatch(/<[a-z]/);
  });
  it('maps episodes and skips unnumbered specials', () => {
    const ep = toEpisode('tvm:1', sev._embedded!.episodes![0])!;
    expect(ep).toMatchObject({ season: 1, number: 1, titleId: 'tvm:1' });
    expect(toEpisode('tvm:1', { ...sev._embedded!.episodes![0], number: null })).toBeNull();
  });
  it('strips html to inert text', () => {
    expect(stripHtml('<p>A &amp; B</p><p><script>x</script>C</p>')).toBe('A & B\n\nxC');
  });
});

import { rankByTitle } from '../../src/lib/api/wiki';
describe('film search ranking', () => {
  const P = (...t: string[]) => t.map((title) => ({ title }));
  it('drops body-only matches and puts closer titles first', () => {
    expect(rankByTitle('past lives', P('The Past-Master', 'Past Lives (film)', 'Criminal Passion')).map((p) => p.title)).toEqual(['Past Lives (film)', 'The Past-Master']);
    expect(rankByTitle('severance', P('The Runestone', 'Severance (2006 film)')).map((p) => p.title)).toEqual(['Severance (2006 film)']);
  });
  it('ignores accents and keeps everything when nothing matches', () => {
    expect(rankByTitle('amelie', P('Amélie')).length).toBe(1);
    expect(rankByTitle('jodaeiye', P('A Separation')).length).toBe(1);
  });
});

import { splitYear, rankHits, parseCredits } from '../../src/lib/api/wiki';
describe('search ranking', () => {
  it('reads a trailing year in any common form', () => {
    expect(splitYear('heat 1995')).toEqual({ text: 'heat', year: 1995 });
    expect(splitYear('Heat (1995)')).toEqual({ text: 'Heat', year: 1995 });
    expect(splitYear('2001: A Space Odyssey')).toEqual({ text: '2001: A Space Odyssey' });
    expect(splitYear('1917')).toEqual({ text: '1917' });
    expect(splitYear('Blade Runner 2049')).toEqual({ text: 'Blade Runner 2049' }); // a year still to come is part of the title
  });
  it('puts the exact title first, then the matching year, otherwise keeps source order', () => {
    const hits = [{ name: 'Talk to Her', year: 2002 }, { name: 'Her', year: 2013 }, { name: 'Her', year: 1999 }];
    expect(rankHits('her', hits).map((h) => h.year)).toEqual([2013, 1999, 2002]);
    expect(rankHits('Her 1999', hits)[0].year).toBe(1999);
    expect(rankHits('amelie', [{ name: 'Romance with Amelie' }, { name: 'Amélie' }])[0].name).toBe('Amélie');
    expect(rankHits('Wonder Woman 1984', [{ name: 'Wonder Woman', year: 1984 }, { name: 'Wonder Woman 1984', year: 2020 }])[0].name).toBe('Wonder Woman 1984');
  });
});

describe('credits', () => {
  const b = (w: string, label: string, prop: string, type: string, extra: Record<string, string> = {}) => ({
    w: { value: `http://www.wikidata.org/entity/${w}` }, wLabel: { value: label }, prop: { value: `http://www.wikidata.org/prop/direct/${prop}` },
    type: { value: `http://www.wikidata.org/entity/${type}` }, person: { value: 'http://www.wikidata.org/entity/Q548823' },
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { value: v }])),
  });
  it('merges roles per work, most telling first, and spots series with their TVmaze id', () => {
    const c = parseCredits([
      b('Q1', 'Dune', 'P58', 'Q11424', { y: '2021', article: 'https://en.wikipedia.org/wiki/Dune_(2021_film)' }),
      b('Q1', 'Dune', 'P57', 'Q11424', { y: '2021' }),
      b('Q2', 'Severance', 'P57', 'Q5398426', { tvm: '44933' }),
      b('Q3', 'Q3', 'P57', 'Q11424'),
    ]);
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ qid: 'Q1', kind: 'film', roles: ['directed', 'wrote'], year: 2021, wiki: 'Dune (2021 film)', via: 'Q548823' });
    expect(c[1]).toMatchObject({ kind: 'show', tvmaze: 44933 });
  });
});

import { searchFilms } from '../../src/lib/api/wiki';
import { vi, afterEach as after } from 'vitest';
describe('search finds things to watch, not franchises', () => {
  after(() => vi.unstubAllGlobals());
  it('uses a disambiguating release year even when the description refers to an earlier work', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => Response.json(new URL(u).hostname === 'en.wikipedia.org'
      ? { query: { pages: [{ title: 'Heat (1995 film)', description: 'Remake of a 1989 film', pageprops: { wikibase_item: 'Q42198' } }] } }
      : { search: [] })));
    expect((await searchFilms('Heat 1995')).films[0]).toMatchObject({ name: 'Heat', year: 1995 });
  });
  it('leaves out a film series whose article carries the film infobox', async () => {
    const page = (title: string, description: string, q: string, index: number) => ({ title, description, index, pageprops: { wikibase_item: q } });
    vi.stubGlobal('fetch', vi.fn(async (u: string) => new Response(JSON.stringify(new URL(u).hostname === 'en.wikipedia.org'
      ? { query: { pages: [page('Dungeons & Dragons (film series)', 'Series of American fantasy films', 'Q1', 1), page('Dungeons & Dragons: Honor Among Thieves', '2023 film by John Francis Daley and Jonathan Goldstein', 'Q2', 2), page('Star Wars', 'Epic space opera media franchise', 'Q3', 3)] } }
      : { search: [] }))));
    const { films } = await searchFilms('Dungeons & Dragons');
    expect(films.map((f) => f.qid)).toEqual(['Q2']);
  });
});

describe('published film reviews', () => {
  after(() => vi.unstubAllGlobals());
  const film = { id: 'wd:Q42198', qid: 'Q42198', kind: 'film', status: 'watched', wiki: 'Heat (1995 film)', year: 1995, note: 'private' } as Title;
  const article = (qid = film.qid) => {
    const extlinks = ['http://www.rogerebert.com/reviews/heat-1995', 'https://www.rogerebert.com/reviews/heat-1986',
      'https://www.rogerebert.com/reviews/the-heat-1995', 'https://www.rogerebert.com.other.org/reviews/heat-1995',
      'https://www.theguardian.com/film/1996/jan/07/heat-review-mann', 'https://www.theguardian.com/film/1996/jan/07/heat-wave-review',
      'https://www.theguardian.com/film/1996/jan/07/heat-review?redirect=bad'].map(url => ({ url }));
    const request = vi.fn(async (_url: string) => Response.json({ query: { pages: [{ pageprops: { wikibase_item: qid }, extlinks }] } }));
    vi.stubGlobal('fetch', request);
    return request;
  };
  it('keeps exact film, date and publisher matches only and never sends notes or history', async () => {
    const request = article();
    expect(await filmReviews(film)).toEqual([
      { publication: 'RogerEbert.com', url: 'https://www.rogerebert.com/reviews/heat-1995' },
      { publication: 'The Guardian', url: 'https://www.theguardian.com/film/1996/jan/07/heat-review-mann' },
    ]);
    expect(request.mock.calls[0][0]).not.toMatch(/private|watched|Q42198/);
    expect(await filmReviews(film, 'https://www.rogerebert.com/reviews/heat-1995')).toHaveLength(1);
    article('Q1');
    expect(await filmReviews(film)).toEqual([]);
  });
  it('never queries a series or unfinished film', async () => {
    const request = article();
    await filmReviews({ ...film, status: 'watching' });
    await filmReviews({ ...film, kind: 'show' });
    expect(request).not.toHaveBeenCalled();
  });
});
