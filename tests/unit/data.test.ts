import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, getSetting, setSetting, type Episode, type Title } from '../../src/lib/db';
import { buildBackup, parseBackup, restore, undoRestore, undoInfo } from '../../src/lib/backup';
import { onCalendar } from '../../src/lib/schedule';
import { editLink, movedText, logWatch, setSeen, seenUpTo, moveDomain, addLink, removeTitle, setStatus, setSeasonSeen, setProgress, reconcile, reconcileShows, refreshTitle, seenAllAired } from '../../src/lib/actions';

const T = (id: string, o: Partial<Title> = {}): Title => ({
  id, kind: 'film', name: id, genres: [], people: [], subjects: [], countries: [], languages: [], critics: [],
  status: 'want', addedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...o,
});
const E = (id: number, number: number, o: Partial<Episode> = {}): Episode => ({ id, titleId: 'tvm:1', season: 1, number, name: `E${number}`, airdate: '2020-01-01', airtime: '', ...o });

/** A full backup file: every section present. */
const file = (data: Record<string, unknown[]>) =>
  JSON.stringify({ app: 'parde', schemaVersion: 1, exportedAt: '', data: { titles: [], episodes: [], seen: [], watches: [], links: [], settings: [], dismissed: [], ...data } });
const problems = (data: Record<string, unknown[]>) => {
  const p = parseBackup(file(data));
  return p.ok ? p.problems : [p.error];
};

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('backup', () => {
  it('round-trips everything', async () => {
    await db.titles.add(T('wd:Q1', { rating: 8 }));
    await addLink('wd:Q1', 'https://a.org/x');
    const b = await buildBackup();
    const parsed = parseBackup(JSON.stringify(b));
    expect(parsed.ok).toBe(true);
    await Promise.all(db.tables.map((t) => t.clear()));
    if (parsed.ok) await restore(parsed.backup, 'replace');
    expect((await db.titles.get('wd:Q1'))?.rating).toBe(8);
    expect(await db.links.count()).toBe(1);
  });

  it.each([
    ['{', 'not valid JSON'],
    ['{"app":"other","data":{}}', 'not a Parde backup'],
    ['{"app":"parde","schemaVersion":99,"data":{}}', 'newer version'],
  ])('rejects %s', (text, msg) => {
    const r = parseBackup(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(msg);
  });

  it('finds duplicates, bad ratings and unsafe links, and never lets such a file replace anything', async () => {
    const link = (o: object) => ({ id: 'l', titleId: 'wd:Q1', url: 'https://a.org/', addedAt: '2026-01-01', ...o });
    expect(problems({ titles: [T('wd:Q1'), T('wd:Q1')] })).toEqual([expect.stringMatching(/listed twice/)]);
    expect(problems({ titles: [T('wd:Q1', { rating: 11 })] })).toEqual([expect.stringMatching(/rating/)]);
    expect(problems({ titles: [T('wd:Q1')], links: [link({ url: 'javascript:alert(1)' })] })).toEqual([expect.stringMatching(/unsafe/)]);
    await db.titles.add(T('wd:Q9'));
    const p = parseBackup(file({ titles: [T('wd:Q1')], links: [link({ url: 'javascript:alert(1)' })] }));
    if (!p.ok) throw new Error(p.error);
    expect(p.backup.data.links).toEqual([]);
    await expect(restore(p.backup, 'replace')).rejects.toThrow(/cannot replace/);
    expect((await db.titles.toCollection().primaryKeys())).toEqual(['wd:Q9']);
  });

  it('merge keeps local data and lets the newer title edit win', async () => {
    await db.titles.bulkAdd([T('wd:Q1', { rating: 5, updatedAt: '2026-03-01' }), T('wd:Q2', { rating: 7, updatedAt: '2026-01-01' })]);
    await db.links.add({ id: 'local', titleId: 'wd:Q1', url: 'https://a.org/', addedAt: '2026-01-01', broken: true });
    const p = parseBackup(file({
      titles: [T('wd:Q1', { rating: 9, updatedAt: '2026-02-01' }), T('wd:Q2', { rating: 3, updatedAt: '2026-02-01' }), T('wd:Q3')],
      links: [{ id: 'local', titleId: 'wd:Q1', url: 'https://a.org/', addedAt: '2026-01-01' }],
    }));
    if (!p.ok) throw new Error(p.error);
    await restore(p.backup, 'merge');
    expect((await db.titles.get('wd:Q1'))?.rating).toBe(5); // local newer
    expect((await db.titles.get('wd:Q2'))?.rating).toBe(3); // file newer
    expect(await db.titles.get('wd:Q3')).toBeTruthy();
    expect((await db.links.get('local'))?.broken).toBe(true); // existing record untouched
  });
});

describe('backup integrity', () => {
  it('keeps records whose title is not in the file, and finds malformed themes', () => {
    const stray = parseBackup(file({ titles: [T('wd:Q1')], seen: [{ episodeId: 1, titleId: 'tvm:9', seenAt: '2026-01-01' }] }));
    expect(stray.ok && stray.problems).toEqual([]);
    expect(stray.ok && stray.counts.seen).toBe(1);
    expect(problems({ titles: [T('wd:Q1', { themes: ['memory', 3 as unknown as string] })] })).toHaveLength(1);
    expect(problems({ titles: [T('wd:Q1', { themes: ['memory'] })] })).toEqual([]);
  });
  it('a replace can be undone, and the undo copy never ends up inside backups', async () => {
    await db.titles.add(T('wd:Q1', { rating: 8 }));
    const p = parseBackup(file({ titles: [T('wd:Q2')] }));
    if (!p.ok) throw new Error(p.error);
    await restore(p.backup, 'replace');
    expect(await db.titles.get('wd:Q1')).toBeUndefined();
    expect((await buildBackup()).data.settings).toEqual([]);
    expect(await undoRestore()).toBe(true);
    expect((await db.titles.get('wd:Q1'))?.rating).toBe(8);
    expect(await db.titles.get('wd:Q2')).toBeUndefined();
  });
  it('undo never silently throws away what you did after the restore: it can be redone', async () => {
    await db.titles.add(T('wd:Q1', { rating: 8 }));
    const p = parseBackup(file({ titles: [T('wd:Q2')] }));
    if (!p.ok) throw new Error(p.error);
    await restore(p.backup, 'replace');
    await db.titles.add(T('wd:Q3', { note: 'added after the restore' }));
    expect(await undoInfo()).toMatchObject({ kind: 'restore' });
    await undoRestore();
    expect((await db.titles.toCollection().primaryKeys()).sort()).toEqual(['wd:Q1']);
    expect(await undoInfo()).toMatchObject({ kind: 'undo' });
    await undoRestore(); // redo
    expect((await db.titles.toCollection().primaryKeys()).sort()).toEqual(['wd:Q2', 'wd:Q3']);
    expect((await buildBackup()).data.settings).toEqual([]);
  });
  it('reads an undo copy saved by the previous version', async () => {
    await db.settings.put({ key: 'beforeRestore', value: { at: '2026-11-01T00:00:00Z', data: { titles: [T('wd:Q9')], episodes: [], seen: [], watches: [], links: [], settings: [], dismissed: [] } } });
    expect(await undoInfo()).toEqual({ at: '2026-11-01T00:00:00Z', kind: 'restore' });
    await undoRestore();
    expect(await db.titles.get('wd:Q9')).toBeTruthy();
  });

  it('accepts its own backups, including marks for episodes TVmaze has since removed', async () => {
    await db.titles.bulkAdd([
      T('tvm:7', { kind: 'show', tvmaze: 7, qid: 'Q5', followed: true, status: 'watching', themes: ['work'], people: [{ name: 'A', role: 'creator', qid: 'Q6' }], critics: [{ source: 'TVmaze', value: '8/10', score: 80 }] }),
      T('wd:Q1', { status: 'watched', rating: 9, expectation: 4, expectedAt: '2026-01-01', note: 'n', finishedAt: '2026-02-01', trailer: 'dQw4w9WgXcQ', imdb: 'tt1', year: 2020, runtime: 100 }),
    ]);
    await db.episodes.bulkAdd([E(70, 1, { titleId: 'tvm:7', airstamp: '2020-01-01T21:00:00Z', airtime: '21:00', runtime: 50, summary: 's' }), E(71, 2, { titleId: 'tvm:7' })]);
    await setSeen(E(70, 1, { titleId: 'tvm:7' }), true);
    await db.seen.put({ episodeId: 999, titleId: 'tvm:7', seenAt: '2026-01-01' }); // an episode that no longer exists
    await addLink('tvm:7', 'https://a.org/s{ss}e{ee}');
    await addLink('tvm:7', 'https://a.org/x', { season: 1, episode: 2 }, 'HD');
    await db.watches.add({ id: 'w', titleId: 'wd:Q1', date: '2026-02-01', together: true });
    await db.settings.bulkPut([{ key: 'sites', value: [{ name: 'JW', url: 'https://jw.com/?q={q}' }] }, { key: 'partner', value: 'Sam' }]);
    const p = parseBackup(JSON.stringify(await buildBackup()));
    expect(p.ok && p.counts).toMatchObject({ titles: 2, episodes: 2, seen: 2, links: 2, watches: 1, settings: 2 });
    expect(p.ok && p.problems).toEqual([]);
  });
  it('drops a malformed fetched detail but rejects malformed records of yours', () => {
    const p = parseBackup(file({ titles: [T('wd:Q1', { trailer: 'x?autoplay=1&list=evil', people: [{ name: 'A', role: 'director' }, { name: 3 } as never] })] }));
    expect(p.ok).toBe(true);
    if (p.ok) {
      expect(p.backup.data.titles[0]).not.toHaveProperty('trailer');
      expect((p.backup.data.titles[0] as Title).people).toHaveLength(1);
    }
    for (const bad of [
      { titles: [T('wd:Q1', { note: 5 as never })] },
      { titles: [T('wd:Q1', { kind: 'show' })] },
      { titles: [T('wd:Q1')], seen: [{ episodeId: 1, titleId: 'wd:Q1', seenAt: '2026-01-01' }] },
      { settings: [{ key: 'sites', value: 'oops' }] },
      { titles: [T('wd:Q1')], links: [{ id: 'l', titleId: 'wd:Q1', url: 'https://a.org/', addedAt: '2026-01-01', episode: 2 }] },
    ]) expect(problems(bad), JSON.stringify(bad)).toHaveLength(1);
  });
  it('a mark from an older backup moves to the same episode under its new id, and only to that', async () => {
    await db.titles.add(T('tvm:7', { kind: 'show', status: 'watching', showStatus: 'Running', updatedAt: '2026-05-01' }));
    await db.episodes.bulkAdd([E(201, 1, { titleId: 'tvm:7' }), E(202, 2, { titleId: 'tvm:7' })]);
    const old = parseBackup(file({
      titles: [T('tvm:7', { kind: 'show', status: 'watching', updatedAt: '2026-01-01' })],
      episodes: [E(101, 1, { titleId: 'tvm:7' }), E(202, 2, { titleId: 'tvm:7' })],
      seen: [{ episodeId: 101, titleId: 'tvm:7', seenAt: '2026-01-01' }],
    }));
    if (!old.ok) throw new Error(old.error);
    await restore(old.backup, 'merge');
    expect(await db.episodes.get(101)).toMatchObject({ missingSince: expect.any(String) }); // set aside, never deleted
    expect(await db.seen.get(201)).toMatchObject({ seenAt: '2026-01-01' });
    expect(await db.seen.get(202)).toBeUndefined();
  });
});

describe('series progress', () => {
  const FUTURE = '2999-01-01';
  beforeEach(async () => {
    await db.titles.add(T('tvm:1', { kind: 'show', showStatus: 'Running', followed: true }));
    await db.episodes.bulkAdd([E(1, 1), E(2, 2), E(3, 1, { season: 2 }), E(4, 2, { season: 2, airdate: FUTURE })]);
  });
  const status = async () => (await db.titles.get('tvm:1'))?.status;
  const seenIds = async () => (await db.seen.toCollection().primaryKeys()).sort();

  it('bulk marks never touch episodes that are not out yet', async () => {
    await setSeasonSeen('tvm:1', 2, true);
    expect(await seenIds()).toEqual([3]);
    await seenAllAired('tvm:1');
    expect(await seenIds()).toEqual([1, 2, 3]);
    expect(await status()).toBe('watching'); // caught up on a running show
  });
  it('"Finished" marks what is out, and a new episode airing reopens the show', async () => {
    await setStatus((await db.titles.get('tvm:1'))!, 'watched');
    expect(await seenIds()).toEqual([1, 2, 3]);
    await reconcile('tvm:1', false);
    expect(await status()).toBe('watched');
    await db.episodes.update(4, { airdate: '2020-02-01' }); // the next episode is now out
    await reconcile('tvm:1', false);
    expect(await status()).toBe('watching');
  });
  it('a background refresh never un-pauses a show; marking an episode does', async () => {
    await setSeen(E(1, 1), true);
    await db.titles.update('tvm:1', { status: 'paused' });
    await reconcile('tvm:1', false);
    expect(await status()).toBe('paused');
    await setSeen(E(2, 2), true);
    expect(await status()).toBe('watching');
  });
  it('"up to here" sets the exact position, and can be undone', async () => {
    await setSeen(E(3, 1, { season: 2 }), true);
    const undo = await setProgress('tvm:1', E(2, 2));
    expect(await seenIds()).toEqual([1, 2]);
    expect(await status()).toBe('watching');
    await undo();
    expect(await seenIds()).toEqual([3]);
    await setProgress('tvm:1', null);
    expect(await seenIds()).toEqual([]);
    expect(await status()).toBe('watching');
  });
  it('"up to here" keeps the dates of marks you already had', async () => {
    await db.seen.put({ episodeId: 1, titleId: 'tvm:1', seenAt: '2021-05-05T00:00:00Z' });
    await setProgress('tvm:1', E(3, 1, { season: 2 }));
    expect((await db.seen.get(1))?.seenAt).toBe('2021-05-05T00:00:00Z');
    expect(await seenIds()).toEqual([1, 2, 3]);
  });
  it('a background refresh never touches a dropped show, and only reopens a finished one still on the calendar', async () => {
    await setStatus((await db.titles.get('tvm:1'))!, 'watched');
    await db.titles.update('tvm:1', { followed: false });
    await db.episodes.update(4, { airdate: '2020-02-01' });
    await reconcile('tvm:1', false);
    expect(await status()).toBe('watched'); // you took it off the calendar: a new season does not pull it back
    await reconcileShows();
    expect(await status()).toBe('watched');
    await db.titles.update('tvm:1', { followed: true });
    await reconcileShows(); // no network: the episode simply came out
    expect(await status()).toBe('watching');
    await db.titles.update('tvm:1', { status: 'dropped', showStatus: 'Ended' });
    await setSeasonSeen('tvm:1', 2, true);
    await reconcile('tvm:1', false);
    expect(await status()).toBe('dropped');
  });
});

describe('skipped episodes', () => {
  beforeEach(async () => {
    await db.titles.add(T('tvm:1', { kind: 'show', showStatus: 'Ended', endedOn: '2020-01-01', episodeOrders: [4], followed: true, status: 'watching' }));
    await db.episodes.bulkAdd([E(1, 1), E(2, 2), E(3, 3), E(4, 4)]);
  });
  it('an unmarked earlier episode does not hold back Up next, but prevents automatic finish', async () => {
    await db.seen.bulkPut([1, 3].map((episodeId) => ({ episodeId, titleId: 'tvm:1', seenAt: 'x' })));
    const { progress } = await import('../../src/lib/schedule');
    const p = progress(await db.episodes.toArray(), new Set([1, 3]));
    expect(p.next?.id).toBe(4);
    expect(p.skipped).toBe(1);
    expect(p.unseenAired).toBe(1);
    await setSeen(E(4, 4), true);
    expect((await db.titles.get('tvm:1'))?.status).toBe('watching');
    await setSeen(E(2, 2), true);
    expect((await db.titles.get('tvm:1'))?.status).toBe('watched');
  });
  it('ticking the last episode by mistake and unticking it leaves no finish date behind', async () => {
    await seenUpTo(E(3, 3));
    await setSeen(E(4, 4), true);
    expect(await db.titles.get('tvm:1')).toMatchObject({ status: 'watched', finishedAt: expect.any(String) });
    await setSeen(E(4, 4), false);
    expect((await db.titles.get('tvm:1'))?.status).toBe('watching');
    expect((await db.titles.get('tvm:1'))?.finishedAt).toBeUndefined();
  });
});

describe('episode refresh', () => {
  it('a mark follows its episode to a new id in the same place, with the same date and name', async () => {
    await db.titles.add(T('tvm:7', { kind: 'show', tvmaze: 7, status: 'watching', enrichedAt: new Date().toISOString() }));
    await db.episodes.bulkAdd([E(70, 1, { titleId: 'tvm:7' }), E(71, 2, { titleId: 'tvm:7' })]);
    await setSeen(E(70, 1, { titleId: 'tvm:7' }), true);
    const ep = (id: number, number: number) => ({ id, name: `E${number}`, season: 1, number, airdate: '2020-01-01', airtime: '', airstamp: null, runtime: 30, summary: null });
    const show = { id: 7, name: 'Show', genres: [], status: 'Running', premiered: '2020-01-01', averageRuntime: 30, runtime: 30, rating: { average: null }, network: null, webChannel: null, externals: { imdb: null }, image: null, summary: null, updated: 2, _embedded: { episodes: [ep(80, 1), ep(71, 2)] } };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(show))));
    try {
      await refreshTitle((await db.titles.get('tvm:7'))!);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(await db.episodes.get(70)).toMatchObject({ missingSince: expect.any(String) });
    expect(await db.seen.get(80)).toMatchObject({ titleId: 'tvm:7' });
    expect(await db.seen.get(70)).toBeUndefined();
  });
  it('a different episode in the same place takes no mark', async () => {
    await db.titles.add(T('tvm:7', { kind: 'show', tvmaze: 7, status: 'watching', enrichedAt: new Date().toISOString() }));
    await db.episodes.bulkAdd([E(70, 1, { titleId: 'tvm:7' }), E(71, 2, { titleId: 'tvm:7' })]);
    await setSeen(E(70, 1, { titleId: 'tvm:7' }), true);
    const ep = (id: number, number: number, name: string) => ({ id, name, season: 1, number, airdate: '2020-01-01', airtime: '', airstamp: null, runtime: 30, summary: null });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(show([ep(80, 1, 'Another pilot'), ep(71, 2, 'E2')])))));
    try {
      await refreshTitle((await db.titles.get('tvm:7'))!);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(await db.seen.get(80)).toBeUndefined();
    expect(await db.seen.get(70)).toBeTruthy();
  });

  const show = (eps: unknown[] | undefined, imdb: string | null = null) => ({
    id: 7, name: 'Show', genres: [], status: 'Running', premiered: '2020-01-01', averageRuntime: 30, runtime: 30, rating: { average: null },
    network: null, webChannel: null, externals: { imdb }, image: null, summary: null, updated: 2, ...(eps ? { _embedded: { episodes: eps } } : {}),
  });
  const refreshWith = async (body: unknown, deep = false) => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => (String(u).includes('tvmaze') ? new Response(JSON.stringify(body)) : new Response('busy', { status: 503 }))));
    try {
      await refreshTitle((await db.titles.get('tvm:7'))!, deep);
    } finally {
      vi.unstubAllGlobals();
    }
  };
  it('an empty or missing episode list from TVmaze keeps the episodes and marks you have', async () => {
    await db.titles.add(T('tvm:7', { kind: 'show', tvmaze: 7, status: 'watching', enrichedAt: new Date().toISOString() }));
    await db.episodes.bulkAdd([E(70, 1, { titleId: 'tvm:7' }), E(71, 2, { titleId: 'tvm:7' })]);
    await setSeen(E(70, 1, { titleId: 'tvm:7' }), true);
    await expect(refreshWith(show([]))).rejects.toThrow(/empty schedule/);
    await expect(refreshWith(show(undefined))).rejects.toThrow(/incomplete/);
    expect(await db.episodes.where('titleId').equals('tvm:7').count()).toBe(2);
    expect(await db.seen.get(70)).toBeTruthy();
  });
  it('a failed Wikidata lookup keeps the people, subjects and scores found before', async () => {
    const people = [{ name: 'Dan Erickson', role: 'creator' as const, qid: 'Q1' }];
    const critics = [{ source: 'Rotten Tomatoes', value: '97%', score: 97 }];
    await db.titles.add(T('tvm:7', { kind: 'show', tvmaze: 7, qid: 'Q9', status: 'watching', people, subjects: ['work'], critics, enrichedAt: '2000-01-01T00:00:00Z' }));
    await db.episodes.add(E(70, 1, { titleId: 'tvm:7' }));
    await refreshWith(show([{ id: 70, name: 'E1', season: 1, number: 1, airdate: '2020-01-01', airtime: '', airstamp: null, runtime: 30, summary: null }], 'tt1'), true);
    const t = await db.titles.get('tvm:7');
    expect(t?.people).toEqual(people);
    expect(t?.subjects).toEqual(['work']);
    expect(t?.critics).toEqual(critics);
    expect(t?.enrichedAt).toBe('2000-01-01T00:00:00Z'); // retried next time
  });
});

describe('episodes', () => {
  beforeEach(async () => {
    await db.titles.add(T('tvm:1', { kind: 'show', showStatus: 'Ended', endedOn: '2020-01-01', episodeOrders: [3], followed: true }));
    await db.episodes.bulkAdd([E(1, 1), E(2, 2), E(3, 3)]);
  });
  it('starting a show moves it to watching; finishing an ended one marks it watched', async () => {
    await setSeen(E(1, 1), true);
    expect((await db.titles.get('tvm:1'))?.status).toBe('watching');
    await seenUpTo(E(3, 3));
    const t = await db.titles.get('tvm:1');
    expect(t?.status).toBe('watched');
    expect(t?.followed).toBe(true);
    expect(await db.seen.count()).toBe(3);
  });
  it('removing a title removes all its records', async () => {
    await setSeen(E(1, 1), true);
    await addLink('tvm:1', 'https://a.org/{s}/{e}');
    await removeTitle('tvm:1');
    expect(await db.episodes.count()).toBe(0);
    expect(await db.seen.count()).toBe(0);
    expect(await db.links.count()).toBe(0);
  });
  it('dropping a show takes it off the calendar', async () => {
    await setStatus((await db.titles.get('tvm:1'))!, 'dropped');
    expect(onCalendar((await db.titles.get('tvm:1'))!)).toBe(false);
  });
});

describe('logging a viewing', () => {
  it('saves the dialog as left: themes and a cleared rating; an older viewing does not move the finish date back', async () => {
    await db.titles.add(T('wd:Q1', { rating: 7, themes: ['grief'], finishedAt: '2026-03-01' }));
    await logWatch((await db.titles.get('wd:Q1'))!, { date: '2026-01-01', together: false, themes: ['memory'] });
    const t = await db.titles.get('wd:Q1');
    expect(t).toMatchObject({ status: 'watched', themes: ['memory'], finishedAt: '2026-03-01' });
    expect(t?.rating).toBeUndefined();
    expect(await db.watches.count()).toBe(1);
  });
});

describe('links', () => {
  it('refuses unsafe URLs', async () => {
    await expect(addLink('wd:Q1', 'javascript:alert(1)')).rejects.toThrow();
  });
  it('moves a domain across all links and clears broken marks', async () => {
    await db.titles.bulkAdd(['wd:Q1', 'wd:Q2', 'wd:Q3'].map((id) => T(id)));
    await addLink('wd:Q1', 'https://old.to/a');
    const l = await addLink('wd:Q2', 'https://www.old.to/{s}/{e}');
    await db.links.update(l.id, { broken: true });
    await addLink('wd:Q3', 'https://other.to/a');
    await setSetting('sites', [{ name: 'Old', url: 'https://old.to/search?k={q}' }, { name: 'Other', url: 'https://other.to/?q={q}' }]);
    const moved = await moveDomain('old.to', 'https://new.se/');
    expect([moved.n, moved.sites, moved.to]).toEqual([2, 1, 'new.se']);
    expect(movedText(moved)).toBe('2 saved links and 1 search site now point to new.se');
    expect(movedText({ n: 1, sites: 0, to: 'x.org' })).toBe('1 saved link now points to x.org');
    const urls = (await db.links.toArray()).map((x) => x.url).sort();
    expect(urls).toEqual(['https://new.se/a', 'https://new.se/{s}/{e}', 'https://other.to/a']);
    expect((await db.links.get(l.id))?.broken).toBe(false);
    expect((await getSetting<{ url: string }[]>('sites', []))[0].url).toBe('https://new.se/search?k={q}');
    await expect(moveDomain('old.to', 'not a domain')).rejects.toThrow();
    await expect(moveDomain('new.se', 'new.se')).rejects.toThrow();

    // Undo puts back the old addresses and marks, except on a link you have changed since.
    const first = (await db.links.toArray()).find((x) => x.url === 'https://new.se/a')!;
    await editLink(first.id, { label: 'Mine now' });
    const extra = { name: 'Later', url: 'https://later.example' };
    await setSetting('sites', [...await getSetting('sites', [] as typeof extra[]), extra]);
    expect(await moved.undo()).toBe('2 restored. Later changes were kept.');
    expect((await db.links.toArray()).map((x) => x.url).sort()).toEqual(['https://new.se/a', 'https://other.to/a', 'https://www.old.to/{s}/{e}']);
    expect((await db.links.get(l.id))?.broken).toBe(true);
    expect((await getSetting<{ url: string }[]>('sites', []))[0].url).toBe('https://old.to/search?k={q}');
    expect((await getSetting('sites', [] as typeof extra[])).at(-1)).toEqual(extra);
  });
});

import { syncShows } from '../../src/lib/actions';
describe('show sync', () => {
  it('records a failed sync so tab focus does not refetch everything, and never throws', async () => {
    await db.titles.add(T('tvm:1', { kind: 'show', tvmaze: 1, followed: true, status: 'watching' }));
    const fetchMock = vi.fn(async () => new Response('down', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      expect(await syncShows()).toEqual({ refreshed: 0, failed: 1 });
      const calls = fetchMock.mock.calls.length;
      expect(await syncShows()).toEqual({ refreshed: 0, failed: 0 });
      expect(fetchMock.mock.calls.length).toBe(calls);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

import { newSite, validSite } from '../../src/lib/sites';
describe('backup sites', () => {
  it('takes a search you ran for "parde", a {q} address, or a plain home page', () => {
    expect(newSite(' Mirror ', 'https://parde-mirror.example/search?keyword=parde').url).toBe('https://parde-mirror.example/search?keyword={q}');
    expect(newSite('A', 'https://a.example/s/{q}?parde=1').url).toBe('https://a.example/s/{q}?parde=1');
    expect(newSite('Home', 'backup.example')).toEqual({ name: 'Home', url: 'https://backup.example' });
    expect(validSite(newSite('Home', 'backup.example'))).toBe(true);
    expect(validSite(newSite('', 'backup.example'))).toBe(false);
    expect(validSite(newSite('Bad', 'javascript:alert(1)'))).toBe(false);
  });
});
