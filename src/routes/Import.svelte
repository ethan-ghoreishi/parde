<script lang="ts">
  import { readImport, scaleOf, ownedOf, likely, resolve, rowForMatch, commit, type Item, type Outcome, type Row, type ShowPlan } from '../lib/importer';
  import { setProgress } from '../lib/actions';
  import { code } from '../lib/schedule';
  import { titleHref } from '../lib/router.svelte';
  import { toast, undoable, errorText } from '../lib/ui.svelte';
  import ProgressPicker from '../components/ProgressPicker.svelte';
  import { db } from '../lib/db';

  let text = $state('');
  let fileName = $state('');
  let status = $state<Row['status']>('watched');
  /** For ratings written as bare numbers: undefined until the person says */
  let outOf = $state<5 | 10 | undefined>();
  let phase = $state<'input' | 'matching' | 'review' | 'adding' | 'done'>('input');
  let items = $state<Item[]>([]);
  let plans = $state<Record<number, ShowPlan>>({});
  let progress = $state({ done: 0, total: 0 });
  let outcome = $state<Outcome | null>(null);
  let names = $state<Record<string, string>>({});

  const read = $derived(readImport(text, status, outOf));
  const rows = $derived(read.rows);
  const scale = $derived(scaleOf(rows));
  const unread = $derived(rows.filter((r) => r.unread));
  const needsScale = $derived(scale.ambiguous && !outOf);
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const sure = $derived(items.filter((it) => it.sure && !ownedOf(it)));
  // Anything uncertain is shown, even when the best guess is already in your library: it may be the wrong one.
  const unsure = $derived(items.filter((it) => !it.sure && it.candidates.length));
  const unchosen = $derived(unsure.filter((it) => it.pick < 0));
  const guesses = $derived(unchosen.filter(likely));
  const missing = $derived(items.filter((it) => !it.candidates.length && !it.error));
  const unchecked = $derived(items.filter((it) => it.error && !it.candidates.length));
  const owned = $derived(items.filter((it) => it.sure && ownedOf(it)));
  const seenShows = $derived(items.filter((it) => it.pick >= 0 && it.candidates[it.pick]?.kind === 'show' && !ownedOf(it) && rowForMatch(it.row, it.candidates[it.pick]).status === 'watched' && !it.row.upTo));
  // Distinct titles: a diary's rewatches are one title.
  const picked = (it: Item) => {
    const m = it.candidates[it.pick];
    return m && (m.owned ?? `${m.kind}:${m.qid ?? m.tvmaze ?? m.name}`);
  };
  const toAdd = $derived(new Set(items.map(picked).filter(Boolean)).size);
  const toUpdate = $derived(new Set(items.map(ownedOf).filter(Boolean)).size);

  async function pick(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast('That file is too large for an import.', 'error');
    text = await file.text();
    fileName = file.name;
    // Letterboxd and IMDb watchlists have no ratings: they are things you want to see.
    status = /watchlist/i.test(file.name) ? 'want' : 'watched';
    outOf = undefined;
  }

  async function match() {
    if (navigator.onLine === false) return toast('You are offline. Matching needs Wikidata and TVmaze.', 'error');
    phase = 'matching';
    progress = { done: 0, total: rows.length };
    try {
      items = await resolve(rows, (done, total) => (progress = { done, total }));
      plans = {};
      phase = 'review';
    } catch (e) {
      toast(errorText(e), 'error');
      phase = 'input';
    }
  }

  /** Ask again about the lines a service did not answer for; the rest of the review is kept. */
  async function retry() {
    const again = unchecked;
    phase = 'matching';
    progress = { done: 0, total: again.length };
    try {
      const fresh = await resolve(again.map((it) => $state.snapshot(it.row)), (done, total) => (progress = { done, total }));
      for (const [i, it] of again.entries()) items[items.indexOf(it)] = fresh[i];
    } catch (e) {
      toast(errorText(e), 'error');
    }
    phase = 'review';
  }

  async function add() {
    phase = 'adding';
    progress = { done: 0, total: toAdd };
    try {
      outcome = await commit($state.snapshot(items), plans, (done, total) => (progress = { done, total }));
      names = Object.fromEntries((await db.titles.bulkGet(outcome.toPlace)).filter(Boolean).map((t) => [t!.id, t!.name]));
      phase = 'done';
    } catch (e) {
      toast(errorText(e), 'error');
      phase = 'review';
    }
  }

  const label = (it: Item, i: number) => {
    const m = it.candidates[i];
    const meaning = m.numbered ? ' · number is part of the title' : it.row.alt && it.row.rating ? ` · rated ${it.row.rating}/10` : '';
    return `${m.name}${m.year ? ` (${m.year})` : ''} · ${m.kind === 'show' ? 'series' : 'film'}${meaning}${m.owned ? ' · in your library' : m.note ? ` · ${m.note.slice(0, 40)}` : ''}`;
  };
  const showIndex = (it: Item) => items.indexOf(it);

  async function moveOn(a: Outcome['ahead'][number]) {
    try {
      undoable(`${a.name}: seen up to ${code(a.ep)}`, await setProgress(a.id, a.ep));
      outcome = outcome && { ...outcome, ahead: outcome.ahead.filter((x) => x !== a) };
    } catch (e) {
      toast(`Not saved: ${errorText(e)}`, 'error');
    }
  }
</script>

<h1>Import your history</h1>

{#if phase === 'input'}
  <section class="card stack">
    <p>Bring in what you have already seen and rated, so Parde knows your taste from day one. Nothing is overwritten: titles already in your library only get a missing rating filled in.</p>
    <details>
      <summary><strong>From Letterboxd or IMDb</strong></summary>
      <ul class="small">
        <li><strong>Letterboxd</strong>: Settings → Data → Export your data. Unzip it and choose <code>ratings.csv</code> (or <code>watched.csv</code>, <code>diary.csv</code>, <code>watchlist.csv</code>).</li>
        <li><strong>IMDb</strong>: Your Ratings → ⋯ → Export (or your Watchlist → Export). IMDb ids match exactly, including series.</li>
      </ul>
    </details>
    <label class="btn file">Choose a CSV or text file…<input type="file" accept=".csv,.txt,text/csv,text/plain" onchange={pick} /></label>
    <label for="imp-text">…or type or paste a list, one per line</label>
    <textarea id="imp-text" bind:value={text} placeholder={'Heat 1995 9\nPast Lives 8/10\nAmélie ★★★★½\nSeverance S02E03\nThe Bear (series)'}></textarea>
    <p class="small muted">A year makes matching exact. A rating (out of 10, or stars) is optional. For a series, <code>S02E03</code> records where you are.</p>
    {#if scale.ambiguous}
      <div class="row" role="group" aria-label="Ratings are out of">
        <span class="small muted">Your ratings are out of</span>
        <button class="chip" class:on={outOf === 5} aria-pressed={outOf === 5} onclick={() => (outOf = 5)}>5 (stars)</button>
        <button class="chip" class:on={outOf === 10} aria-pressed={outOf === 10} onclick={() => (outOf = 10)}>10</button>
      </div>
    {/if}
    <div class="row" role="group" aria-label="These are">
      <span class="small muted">Lines without a rating are</span>
      <button class="chip" class:on={status === 'watched'} aria-pressed={status === 'watched'} onclick={() => (status = 'watched')}>Seen</button>
      <button class="chip" class:on={status === 'want'} aria-pressed={status === 'want'} onclick={() => (status = 'want')}>Want to watch</button>
    </div>
    {#if unread.length}<p class="small" role="status">{plural(unread.length, 'rating')} cannot be read (for example “{unread[0].unread}” for {unread[0].name}): not on a 10-point or 5-star scale. Those titles come in without one.</p>{/if}
    {#if read.skipped}<p class="small muted">{plural(read.skipped, 'line')} left out: episodes, games, or no title.</p>{/if}
    <div class="row">
      <button class="primary" onclick={match} disabled={!rows.length || needsScale}>Find {rows.length || ''} title{rows.length === 1 ? '' : 's'}</button>
      {#if needsScale}<span class="small">First say what your ratings are out of.</span>{:else if fileName}<span class="small muted">{fileName}</span>{/if}
    </div>
    <p class="small muted">Matching asks Wikidata, Wikipedia and TVmaze about each title. Large lists take a few minutes; keep this page open.</p>
  </section>
{:else if phase === 'matching' || phase === 'adding'}
  <section class="card stack" aria-live="polite">
    <p>{phase === 'matching' ? 'Matching' : 'Adding'} {progress.done} of {progress.total}…</p>
    <progress max={progress.total || 1} value={progress.done}></progress>
    <p class="small muted">Keep this page open. If you leave or the phone locks, run the same import again: anything already added is skipped.</p>
  </section>
{:else if phase === 'review'}
  <section class="stack">
    <p>
      <strong>{sure.length}</strong> ready ·
      <strong>{unsure.length}</strong> to check ·
      <strong>{missing.length}</strong> not found{owned.length ? ` · ${owned.length} already in your library` : ''}{unchecked.length ? ` · ${unchecked.length} not checked` : ''}
    </p>

    {#if unchecked.length}
      <div class="card stack" role="alert">
        <p>{plural(unchecked.length, 'line')} could not be checked: {unchecked[0].error}</p>
        <button onclick={retry}>Try {unchecked.length === 1 ? 'it' : 'them'} again</button>
      </div>
    {/if}

    {#if unsure.length}
      <div class="card stack">
        <h2>Check these</h2>
        <p class="small muted">More than one title could be meant, so nothing is chosen for you. Pick one, or leave it out.</p>
        {#if guesses.length > 1}<button class="small" onclick={() => guesses.forEach((it) => (it.pick = 0))}>Use the best guess for {guesses.length} of them</button>{/if}
        <ul class="rows">
          {#each unsure as it (it.row.line)}
            <li>
              <span class="raw">“{it.row.raw}”</span>
              <select aria-label="Match for {it.row.raw}" bind:value={it.pick}>
                <option value={-1}>Leave out</option>
                {#each it.candidates as _, i}<option value={i}>{label(it, i)}</option>{/each}
              </select>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if seenShows.length}
      <div class="card stack">
        <h2>Series you have seen</h2>
        <p class="small muted">All of it so far, or only some? If only some, you can set where you are right after.</p>
        <ul class="rows">
          {#each seenShows as it (it.row.line)}
            {@const i = showIndex(it)}
            <li>
              <span class="raw">{it.candidates[it.pick].name}</span>
              <span class="row">
                <button class="chip" class:on={plans[i] !== 'partly'} aria-pressed={plans[i] !== 'partly'} onclick={() => (plans[i] = 'all')}>All of it</button>
                <button class="chip" class:on={plans[i] === 'partly'} aria-pressed={plans[i] === 'partly'} onclick={() => (plans[i] = 'partly')}>Some</button>
              </span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    <details class="card">
      <summary>Ready to add ({sure.length})</summary>
      <ul class="rows small">
        {#each sure as it (it.row.line)}
          <li>
            <span class="raw">{label(it, it.pick >= 0 ? it.pick : 0)}{it.row.rating ? ` · ${it.row.rating}/10` : ''}</span>
            <label class="row keep"><input type="checkbox" checked={it.pick >= 0} onchange={(e) => (it.pick = e.currentTarget.checked ? 0 : -1)} /> add</label>
          </li>
        {/each}
      </ul>
    </details>

    {#if missing.length}
      <details class="card">
        <summary>Not found ({missing.length})</summary>
        <ul class="small">{#each missing as it}<li>{it.row.raw}</li>{/each}</ul>
        <p class="small muted">Try adding these one by one from Add, perhaps with the year or original title.</p>
      </details>
    {/if}

    <div class="row">
      <button class="primary" onclick={add} disabled={!toAdd}>{toAdd - toUpdate ? `Add ${toAdd - toUpdate} title${toAdd - toUpdate === 1 ? '' : 's'}` : 'Update'}{toAdd - toUpdate && toUpdate ? ` and update ${toUpdate}` : ''}</button>
      {#if unchosen.length}<span class="small muted">{unchosen.length} left out</span>{/if}
      <button class="ghost" onclick={() => (phase = 'input')}>Back</button>
    </div>
  </section>
{:else if outcome}
  <section class="card stack">
    <h2>Done</h2>
    <p>
      Added {outcome.added.length} title{outcome.added.length === 1 ? '' : 's'}{outcome.updated ? `, updated ${outcome.updated} already in your library (missing ratings, or watched)` : ''}.
      {#if outcome.merged}<span class="muted">{outcome.merged} repeated line{outcome.merged === 1 ? '' : 's'} (rewatches) counted once.</span>{/if}
    </p>
    {#if outcome.toPlace.length}
      <h3>Where are you in these?</h3>
      <ul class="rows">
        {#each outcome.toPlace as id (id)}
          <li><a href={titleHref(id)}>{names[id] ?? id}</a><ProgressPicker titleId={id} label="Seen up to" /></li>
        {/each}
      </ul>
    {/if}
    {#if outcome.ahead.length}
      <h3>Your list is further on in these</h3>
      <ul class="rows">
        {#each outcome.ahead as a (a.id)}
          <li><span class="raw"><a href={titleHref(a.id)}>{a.name}</a> <span class="small muted">here {a.here}, in your list {code(a.ep)}</span></span><button class="small" onclick={() => moveOn(a)}>Move to {code(a.ep)}</button></li>
        {/each}
      </ul>
    {/if}
    {#if outcome.failed.length}
      <details open>
        <summary>{outcome.failed.length} could not be added</summary>
        <ul class="small">{#each outcome.failed as f}<li>{f.row.raw} <span class="muted">— {f.error}</span></li>{/each}</ul>
      </details>
    {/if}
    <div class="row">
      <a class="btn primary" href="#/library">See your library</a>
      <a class="btn" href="#/taste">See your taste</a>
      <button class="ghost" onclick={() => { text = ''; fileName = ''; outOf = undefined; phase = 'input'; }}>Import more</button>
    </div>
  </section>
{/if}

<style>
  .file { position: relative; overflow: hidden; align-self: start; }
  .file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  details ul { margin: 0.5rem 0 0; padding-left: 1.1rem; }
  summary { cursor: pointer; }
  progress { width: 100%; height: 10px; accent-color: var(--accent); }
  .rows { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.5rem; }
  .rows li { display: flex; gap: 0.5rem; align-items: center; justify-content: space-between; flex-wrap: wrap; border-top: 1px solid var(--line); padding-top: 0.5rem; }
  .rows select { width: auto; flex: 1 1 16rem; }
  .raw { flex: 1 1 10rem; min-width: 0; overflow-wrap: anywhere; }
  .keep { margin: 0; gap: 0.3rem; color: var(--text); }
</style>
