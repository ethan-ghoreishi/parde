<script lang="ts">
  import { db, type Episode, type Title } from '../lib/db';
  import { live } from '../lib/live.svelte';
  import { route, titleHref } from '../lib/router.svelte';
  import { angle, connection, dayNumber, entries, exercises, programme } from '../lib/after';
  import { clock } from '../lib/ui.svelte';
  import DiscoverTabs from '../components/DiscoverTabs.svelte';
  import FilmReviews from '../components/FilmReviews.svelte';
  import Poster from '../components/Poster.svelte';

  // Read the episode list and the marks together, including during a restore or an undo.
  const data = live(() => () => db.transaction('r', db.titles, db.episodes, db.seen, async () => ({
    titles: await db.titles.toArray(),
    episodes: await db.episodes.toArray(),
    seen: new Set(await db.seen.toCollection().primaryKeys()),
  })), { titles: [] as Title[], episodes: [] as Episode[], seen: new Set<number>() });

  const day = $derived(dayNumber(new Date(clock.now)));
  const items = $derived(programme(entries(data.value.titles, data.value.episodes, data.value.seen), day));
  const id = $derived(route.params.get('title'));
  const index = $derived(id ? items.findIndex((x) => x.title.id === id) : 0);
  const current = $derived(items[index]);
  const total = $derived(exercises.length + Number(!!current?.reading));
  const n = $derived(Number(route.params.get('angle')));
  const step = $derived(Number.isSafeInteger(n) && n > 0 ? n % total : 0);
  const piece = $derived(current && angle(current, day, step));
  const pair = $derived(current && connection(current, items));
  const href = (i: number, turn = 0) => '#/after?' + new URLSearchParams({
    title: items[(i + items.length) % items.length].title.id, ...(turn ? { angle: String(turn) } : {}),
  });
</script>

<DiscoverTabs current="after" />
<div class="spread head">
  <h1>After the credits</h1>
  {#if items.length > 1 && current}
    <nav class="row" aria-label="Watched titles">
      <a class="btn small" href={href(index - 1)} aria-label="Previous title">←</a>
      <span class="small muted">{index + 1} / {items.length}</span>
      <a class="btn small" href={href(index + 1)}>Next title →</a>
    </nav>
  {/if}
</div>

{#if !data.ready}
  <p class="muted" role="status">Opening your library…</p>
{:else if !current || !piece}
  <div class="empty">
    {#if items.length}
      <p>That title has no recorded viewing here.</p>
      <a class="btn" href="#/after">Browse watched titles</a>
    {:else}
      <p>A different way to see something you’ve watched. Mark a film or an episode seen to start. No rating needed.</p>
      <a class="btn primary wrap" href="#/discover">Find something you’ve seen</a>
    {/if}
  </div>
{:else}
  {@const t = current.title}
  {@const original = current.reading === piece}
  {#key t.id + '/' + step + '/' + piece.headline}
    <div class="layout fade">
      <article aria-live="polite" aria-atomic="true">
        <a class="work" href={titleHref(t.id)}>
          <Poster name={t.name} src={t.poster} size="xs" />
          <div>
            <strong>{t.name}</strong>
            <div class="muted small">{[t.year, t.kind === 'show' ? (original ? 'S01E01 only' : 'Seen episodes only') : original ? 'Film spoilers' : 'Film', t.rating && 'You gave it ' + t.rating + '/10'].filter(Boolean).join(' · ')}</div>
          </div>
        </a>
        <p class="kicker">{original ? 'Parde reading' : 'Try this'} · {piece.subject}</p>
        <h2>{piece.headline}</h2>
        <p class="prose">{piece.observation}</p>
        <p class="prose">{piece.counter}</p>
        <p class="question">{piece.question}</p>
        <div class="row">
          <a class="btn small" href={href(index, (step + 1) % total)}>{current.reading && step === total - 1 ? 'Back to the reading' : 'Another angle'}</a>
          {#if t.qid}<a class="small" href="#/discover?{new URLSearchParams({ from: 'title:' + t.qid, name: t.name })}">Find related titles →</a>{/if}
        </div>
      </article>
      <aside>
        {#if original && piece.further && current.complete}
          <div>
            <h3>Further reading</h3>
            <a class="byline" href={piece.further.url} target="_blank" rel="noopener noreferrer">{piece.further.author} ↗</a>
            <div class="muted small">{piece.further.publication} · {t.kind === 'show' ? 'Whole series spoilers' : 'Film spoilers'}</div>
          </div>
        {/if}
        {#if t.kind === 'film' && t.wiki && t.qid && t.year}
          <FilmReviews title={t} exclude={original ? piece.further?.url : undefined} />
        {/if}
        {#if pair}
          <div>
            <p class="kicker">In conversation · {pair.label}</p>
            <h3><a href="#/after?title={encodeURIComponent(pair.other.title.id)}">{pair.other.title.name} →</a></h3>
            <p>{pair.question}</p>
          </div>
        {/if}
        {#if t.note?.trim()}
          <details>
            <summary>Your note</summary>
            <p class="note">{t.note}</p>
          </details>
        {/if}
        <p class="muted small">{original ? 'An original interpretation from Parde.' : 'A viewing exercise you can use with any scene.'} {items.length > 1 ? 'The selection rotates each day.' : 'Choose another angle any time.'}</p>
      </aside>
    </div>
  {/key}
{/if}

<style>
  .head { margin-bottom: 1rem; }
  .head h1, p { margin: 0; }
  .layout { display: grid; gap: clamp(1rem, 4vw, 3rem); grid-template-columns: minmax(0, 2.4fr) minmax(0, 1fr); align-items: start; overflow-wrap: anywhere; }
  article { background: var(--surface); border: 1px solid var(--line); border-top: 3px solid var(--accent); border-radius: var(--radius); padding: clamp(1rem, 4vw, 2.75rem); }
  .work { display: flex; gap: .85rem; align-items: center; color: var(--text); text-decoration: none; margin-bottom: 1.35rem; }
  .work:hover strong { text-decoration: underline; }
  .kicker { font-size: .76rem; letter-spacing: .095em; font-weight: 650; color: var(--accent); text-transform: uppercase; margin-bottom: .4rem; }
  h2 { font-size: clamp(1.65rem, 3.4vw, 2.6rem); text-wrap: balance; margin-bottom: .9rem; }
  .prose { font: 1.17rem/1.52 var(--serif); margin: .75rem 0; }
  .question { padding: .15rem 0 .15rem 1rem; margin: 1.35rem 0; border-left: 3px solid var(--accent); font: 600 1.22rem/1.4 var(--serif); }
  aside > * { padding: 1.1rem 0; border-top: 1px solid var(--line); }
  aside h3 { font-size: 1.3rem; }
  .byline { display: inline-block; padding-bottom: .3rem; }
  .note { white-space: pre-wrap; }
  @media (max-width: 740px) {
    .layout { grid-template-columns: minmax(0, 1fr); }
    .head { gap: .7rem; }
    .work { margin-bottom: 1rem; }
  }
</style>
