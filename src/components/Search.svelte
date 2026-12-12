<script lang="ts">
  import { trailerUrl } from '../lib/links';
  import { ui, toast, errorText } from '../lib/ui.svelte';
  import { exactTitle, searchFilms, type FilmHit, type PersonHit } from '../lib/api/wiki';
  import { searchShows, type ShowHit } from '../lib/api/tvmaze';
  import { addFilm, addShow, update, setExpectation } from '../lib/actions';
  import { db, type Status } from '../lib/db';
  import { live } from '../lib/live.svelte';
  import { titleHref, personHref, go } from '../lib/router.svelte';
  import Poster from './Poster.svelte';
  import Scale from './Scale.svelte';
  import ProgressPicker from './ProgressPicker.svelte';
  import Toast from './Toast.svelte';
  import { EXPECTATIONS } from '../lib/taste';

  let dialog: HTMLDialogElement;
  let input = $state<HTMLInputElement>();
  let films = $state<FilmHit[]>([]);
  let shows = $state<ShowHit[]>([]);
  let people = $state<PersonHit[]>([]);
  let loading = $state(false);
  let error = $state('');
  let busy = $state<Record<string, boolean>>({});
  /** Items added in this session, so the row can ask a follow-up question */
  let added = $state<Record<string, Status>>({});
  let seq = 0;
  const seriesFirst = $derived(shows.some((s) => exactTitle(ui.searchQuery, s)) && !films.some((f) => exactTitle(ui.searchQuery, f)));

  const ids = $derived([...films.map((f) => `wd:${f.qid}`), ...shows.map((s) => `tvm:${s.tvmaze}`)]);
  const owned = live(() => {
    const list = ids;
    const qids = films.map((f) => f.qid);
    // A film hit may be a work you have as a series (Wikidata calls some miniseries films).
    return async () => [...(await db.titles.bulkGet(list)), ...(await db.titles.where('qid').anyOf(qids).toArray())];
  }, []);
  const byId = $derived(new Map(owned.value.filter((t) => !!t).flatMap((t) => [[t!.id, t!] as const, ...(t!.qid ? [[`wd:${t!.qid}`, t!] as const] : [])])));

  $effect(() => {
    if (ui.searchOpen && !dialog.open) {
      dialog.showModal();
      input?.select();
    } else if (!ui.searchOpen && dialog.open) dialog.close();
  });

  $effect(() => {
    const close = () => (ui.searchOpen = false);
    addEventListener('hashchange', close);
    return () => removeEventListener('hashchange', close);
  });

  let timer: ReturnType<typeof setTimeout>;
  function onInput() {
    clearTimeout(timer);
    seq++;
    films = [];
    shows = [];
    people = [];
    error = '';
    loading = ui.searchQuery.trim().length >= 2;
    if (loading) timer = setTimeout(run, 350);
  }

  async function run() {
    const q = ui.searchQuery.trim();
    const mine = ++seq;
    if (q.length < 2) {
      films = [];
      shows = [];
      people = [];
      error = '';
      loading = false;
      return;
    }
    loading = true;
    error = '';
    const [f, s] = await Promise.allSettled([searchFilms(q), searchShows(q)]);
    if (mine !== seq) return;
    loading = false;
    films = f.status === 'fulfilled' ? f.value.films.slice(0, 8) : [];
    people = f.status === 'fulfilled' ? f.value.people : [];
    shows = s.status === 'fulfilled' ? s.value.slice(0, 6) : [];
    // Say which half is missing rather than showing an empty list as if nothing matched.
    if (f.status === 'rejected' && s.status === 'rejected') error = errorText(f.reason);
    else if (f.status === 'rejected') error = `Films and people unavailable just now: ${errorText(f.reason)}`;
    else if (s.status === 'rejected') error = `Series unavailable just now: ${errorText(s.reason)}`;
    if (f.status === 'fulfilled' && f.value.partial) error = [error, 'Some film or people results are unavailable. Try again later.'].filter(Boolean).join(' ');
  }

  async function add(kind: 'film' | 'show', key: string | number, status: Status, trigger: HTMLButtonElement) {
    if (busy[key]) return;
    const row = trigger.closest('li');
    busy[key] = true;
    try {
      // "Seen all" of a running show means caught up: marking its episodes leaves it in progress for the next season.
      const id = kind === 'film' ? await addFilm(key as string, { status }) : await addShow(key as number, { status: status === 'watched' ? 'watching' : status }, status === 'watched' ? 'all' : undefined);
      added[id] = status;
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      busy[key] = false;
      if (dialog.open && row?.isConnected && (document.activeElement === document.body || document.activeElement === dialog)) row.focus({ preventScroll: true });
    }
  }

  function open(id: string) {
    ui.searchOpen = false;
    go(titleHref(id).slice(1));
  }
</script>

<dialog bind:this={dialog} onclose={() => (ui.searchOpen = false)} aria-labelledby="search-h">
  <div class="dialog-body">
    <div class="spread search-head">
      <h2 id="search-h">Add a film or series</h2>
      <button class="ghost icon" onclick={() => (ui.searchOpen = false)} aria-label="Close">✕</button>
    </div>
    <label class="sr-only" for="q">Title</label>
    <input id="q" type="search" bind:this={input} bind:value={ui.searchQuery} oninput={onInput} placeholder="Title or person…" autocomplete="off" enterkeyhint="search" onkeydown={(e) => e.key === 'Enter' && (clearTimeout(timer), run())} />

    <div class="results" aria-live="polite" aria-busy={loading}>
      {#if loading}<p class="muted small">Searching…</p>{/if}
      {#if error}<p class="small" style="color: var(--danger)">{error}</p>{/if}

      {#snippet hitRow(id: string, kind: 'film' | 'show', key: string | number, name: string, desc: string, poster: string | undefined, year: number | undefined)}
        {@const own = byId.get(id)}
        <li class="hit" tabindex="-1">
          <Poster src={poster} {name} size="xs" />
          <div class="info">
            <div class="name">{name}</div>
            <div class="muted small">{#if year && !desc.includes(String(year))}{year}{desc ? ' · ' : ''}{/if}{desc}</div>
            {#if added[id] === 'want' && own}
              <div class="follow">
                <span class="small muted">After the trailer, how keen are you?</span>
                <Scale max={5} value={own.expectation} labels={EXPECTATIONS} onpick={(v) => setExpectation(id, v)} compact />
                <a class="small" href={trailerUrl(own)} target="_blank" rel="noopener noreferrer">Watch trailer ↗</a>
              </div>
            {:else if added[id] === 'watching' && own?.kind === 'show'}
              <div class="follow">
                <ProgressPicker titleId={id} label="Where are you up to?" />
              </div>
            {:else if added[id] === 'watched' && own}
              <div class="follow">
                <span class="small muted">Your rating</span>
                <Scale max={10} value={own.rating} onpick={(v) => update(id, { rating: v })} compact />
              </div>
            {/if}
          </div>
          <div class="acts">
            {#if own}
              <button class="small" onclick={() => open(own.id)}>Open</button>
              {#if !added[id]}<span class="small muted">{own.status === 'want' ? 'On list' : 'In library'}</span>{/if}
            {:else if busy[key]}
              <span class="small muted">Adding…</span>
            {:else}
              <a class="btn small" href={trailerUrl({ name, year, kind })} target="_blank" rel="noopener noreferrer">Trailer ↗</a>
              <button class="small primary" onclick={(e) => add(kind, key, 'want', e.currentTarget)}>Want</button>
              {#if kind === 'show'}
                <button class="small" onclick={(e) => add(kind, key, 'watching', e.currentTarget)}>Watching</button>
              {/if}
              <button class="small" onclick={(e) => add(kind, key, 'watched', e.currentTarget)}>{kind === 'show' ? 'Seen all' : 'Seen'}</button>
            {/if}
          </div>
        </li>
      {/snippet}

      {#snippet filmResults()}
        {#if films.length}
        <h3 class="sub">Films</h3>
        <ul>
          {#each films as f (f.qid)}
            {@render hitRow(`wd:${f.qid}`, 'film', f.qid, f.name, f.description, f.poster, f.year)}
          {/each}
        </ul>
        {/if}
      {/snippet}
      {#snippet seriesResults()}
        {#if shows.length}
        <h3 class="sub">Series</h3>
        <ul>
          {#each shows as s (s.tvmaze)}
            {@render hitRow(`tvm:${s.tvmaze}`, 'show', s.tvmaze, s.name, s.description, s.poster, s.year)}
          {/each}
        </ul>
        {/if}
      {/snippet}
      {#if seriesFirst}
        {@render seriesResults()}
        {@render filmResults()}
      {:else}
        {@render filmResults()}
        {@render seriesResults()}
      {/if}
      {#if people.length}
        <h3 class="sub">People</h3>
        <ul class="people">
          {#each people as p (p.qid)}
            <li><a href={personHref(p.qid, p.name)}><strong>{p.name}</strong> <span class="muted small">{p.description}</span></a></li>
          {/each}
        </ul>
      {/if}
      {#if !loading && !error && ui.searchQuery.trim().length >= 2 && !films.length && !shows.length && !people.length}
        <p class="muted small">Nothing found. Try the original title, fewer words, or add the year (e.g. “Heat 1995”).</p>
      {/if}
    </div>
    <Toast />
    <p class="muted small credit">Search titles or people (directors, writers, actors). Films from Wikipedia & Wikidata, series from TVmaze.</p>
  </div>
</dialog>

<style>
  dialog { margin-top: min(5vh, 24px); max-height: calc(100dvh - 48px); scroll-padding-top: 3.25rem; }
  .search-head { position: sticky; top: 0; z-index: 1; margin: -1.25rem -1.25rem 0; padding: 0.5rem 1.25rem; background: var(--bg); }
  .search-head h2 { margin: 0; }
  .results { margin-top: 0.75rem; min-height: 4rem; }
  .sub { margin: 1rem 0 0.4rem; font-size: 0.9rem; color: var(--muted); font-family: var(--sans); text-transform: uppercase; letter-spacing: 0.06em; }
  ul { list-style: none; padding: 0; margin: 0; }
  .hit { display: flex; gap: 0.75rem; align-items: flex-start; padding: 0.6rem 0; border-bottom: 1px solid var(--line); }
  .info { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .name { font-weight: 600; }
  .acts { display: flex; gap: 0.35rem; flex-wrap: wrap; justify-content: flex-end; align-items: center; max-width: 45%; }
  .follow { margin-top: 0.4rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.3rem; }
  .credit { margin: 1rem 0 0; }
  .people li { border-bottom: 1px solid var(--line); }
  .people a { display: block; padding: 0.6rem 0; color: var(--text); text-decoration: none; }
  @media (max-width: 520px) {
    .hit { flex-wrap: wrap; }
    .acts { max-width: none; width: 100%; justify-content: flex-start; padding-left: clamp(0px, 100vw - 370px, 60px); }
  }
</style>
