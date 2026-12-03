<script lang="ts">
  import type { Link, Title } from '../lib/db';
  import { resolveLinks, hostOf, isPattern, suggestPattern, openExternal, cleanUrl, expand, type Level } from '../lib/links';
  import { code } from '../lib/schedule';
  import { addLink, deleteLink, editLink, markSource, moveDomain, movedText } from '../lib/actions';
  import { copy, toast, undoable, errorText } from '../lib/ui.svelte';
  import { now } from '../lib/db';
  import { live } from '../lib/live.svelte';
  import { getSetting } from '../lib/db';
  import { DEFAULT_SITES, searches, siteUrl, validSite, type Site } from '../lib/sites';

  let {
    title,
    links,
    season,
    episode,
    heading = 'Where to watch',
    next,
  }: { title: Title; links: Link[]; season?: number; episode?: number; heading?: string; next?: { season: number; number: number } } = $props();

  const uidp = $props.id();
  const resolved = $derived(resolveLinks(links, season, episode));
  const isEpisode = $derived(season !== undefined && episode !== undefined);
  const sites = live(() => () => getSetting<Site[]>('sites', DEFAULT_SITES), DEFAULT_SITES);

  let adding = $state(false);
  let focusLink = true;
  let manualCopy = $state('');
  let url = $state('');
  let label = $state('');
  let scope = $state<'episode' | 'season' | 'show'>('episode');
  let editing = $state<string | null>(null);
  let editUrl = $state('');
  let editLabel = $state('');
  let showBroken = $state(false);

  const working = $derived(resolved.filter((r) => !r.broken));
  const broken = $derived(resolved.filter((r) => r.broken));
  /** The source you just said does not work; with none working at all, the first that does not. */
  let failed = $state<string | null>(null);
  const stuck = $derived(broken.find((r) => r.link.id === failed)?.link ?? (!working.length ? (broken[0]?.link ?? null) : null));
  let moving = $state(false);
  let newHost = $state('');
  const suggestion = $derived(isEpisode && scope === 'episode' ? suggestPattern(url.trim(), season!, episode!) : null);

  const levelText: Record<Level, string> = { episode: 'this episode', season: 'this season', show: 'whole series', title: '' };

  /** A series-wide pattern listed outside an episode opens (and copies) as the episode you are up to. */
  const target = (r: (typeof resolved)[number]) => (isPattern(r.url) && next ? expand(r.url, next.season, next.number) : r.url);

  async function open(r: (typeof resolved)[number]) {
    if (isPattern(target(r))) return toast('This is a pattern for every episode: open it from an episode below.', 'error');
    if (!openExternal(target(r))) return toast('This link is not a valid web address. Edit it.', 'error');
    await editLink(r.link.id, { usedAt: now() }).catch((e) => toast(errorText(e), 'error'));
  }

  async function save(asPattern = false) {
    try {
      const raw = asPattern && suggestion ? suggestion : url;
      const s = asPattern || !isEpisode ? {} : scope === 'episode' ? { season, episode } : scope === 'season' ? { season } : {};
      await addLink(title.id, raw, s, label);
      url = '';
      label = '';
      manualCopy = '';
      adding = false;
      toast(asPattern ? 'Pattern saved: every episode now has this source' : 'Source saved');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  async function saveEdit(l: Link) {
    try {
      await editLink(l.id, { url: editUrl, label: editLabel.trim() || undefined, broken: false, failedEpisodes: undefined });
      editing = null;
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  async function markBroken(l: Link, on: boolean) {
    try {
      await markSource(l, on, season, episode);
    } catch (e) {
      toast(errorText(e), 'error');
      return;
    }
    failed = on ? l.id : null;
    moving = false;
  }

  async function move() {
    if (!stuck) return;
    const from = hostOf(stuck.url);
    try {
      const moved = await moveDomain(from, newHost);
      undoable(movedText(moved), moved.undo);
      failed = null;
      moving = false;
      newHost = '';
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  /** A home page cannot be told what to search for: the title goes on the clipboard, to paste into its search. */
  function find(s: Site) {
    const ep = isEpisode ? { season: season!, number: episode! } : next;
    const query = ep ? `${title.name} ${code(ep)}` : title.name;
    if (!searches(s)) void copy(query, `Copied “${query}” for ${s.name}`, () => (manualCopy = query));
    focusLink = false;
    adding = true; // ready for the page you find there
  }

  function add() {
    focusLink = true;
    adding = true;
  }

  async function remove(l: Link) {
    undoable('Source removed', await deleteLink(l.id));
  }

  /** A search site can place the episode too, with the same {s}/{e} marks as a source. */
  const siteHref = (s: Site) => {
    const u = siteUrl(s, title.name);
    const sNo = season ?? next?.season;
    const eNo = episode ?? next?.number;
    return isPattern(u) ? sNo !== undefined && eNo !== undefined ? expand(u, sNo, eNo) : undefined : u;
  };
  const destinations = $derived(sites.value.filter(validSite).flatMap((site) => {
    const href = siteHref(site);
    return href ? [{ site, href }] : [];
  }));
</script>

<section class="sources" aria-label={heading}>
  <div class="spread">
    <h3>{heading}</h3>
    {#if !adding}<button class="small" onclick={add}>+ Add source</button>{/if}
  </div>

  {#if working.length}
    <ul>
      {#each working as r (r.link.id)}
        {@render row(r)}
      {/each}
    </ul>
  {:else if !adding && !stuck}
    <p class="muted small">No {broken.length ? 'working ' : ''}source saved{isEpisode ? ' for this episode' : ''}. Add the link you watch on, or find one below.</p>
  {/if}

  {#if broken.length}
    <button class="ghost small" onclick={() => (showBroken = !showBroken)} aria-expanded={showBroken}>
      {broken.length} broken {broken.length === 1 ? 'link' : 'links'} {showBroken ? '▴' : '▾'}
    </button>
    {#if showBroken}
      <ul class="broken">
        {#each broken as r (r.link.id)}
          {@render row(r)}
        {/each}
      </ul>
    {/if}
  {/if}

  {#if stuck && !adding}
    {@const name = stuck.label || hostOf(stuck.url)}
    {@const other = working.find((r) => r.link.id !== stuck.id)}
    <div class="rescue card" role="group" aria-label="Find another way to watch">
      <div class="spread">
        <p class="small"><strong>{name} isn’t working{isEpisode ? ' for this episode' : ''}.</strong></p>
        {#if failed}<button class="small ghost" onclick={() => (failed = null)} aria-label="Close">✕</button>{/if}
      </div>
      <div class="row">
        {#if other}<button class="small primary wrap" onclick={() => open(other)}>Try {other.link.label || hostOf(other.url)} ↗</button>{/if}
        {@render findOn()}
        <button class="small" onclick={add}>Paste a page you found</button>
      </div>
      {#if moving}
        <form class="row" onsubmit={(e) => { e.preventDefault(); move(); }}>
          <label class="sr-only" for="host-{uidp}">New address for {hostOf(stuck.url)}</label>
          <input id="host-{uidp}" type="text" inputmode="url" autocapitalize="off" spellcheck="false" bind:value={newHost} placeholder="new-address.example" autocomplete="off" {@attach (el) => el.focus()} />
          <button class="small primary" type="submit" disabled={!newHost.trim()}>Move my links</button>
        </form>
        <p class="small muted">Every saved link and search site on {hostOf(stuck.url)} will use the new address with the same page path. If the site rearranged its pages, one may still not open: find it there and paste it. You can undo this.</p>
      {:else}
        <button class="small ghost moved" onclick={() => (moving = true)}>{hostOf(stuck.url)} moved to a new address?</button>
      {/if}
    </div>
  {/if}

  {#if adding}
    <form class="add card" onsubmit={(e) => { e.preventDefault(); save(); }}>
      {#if manualCopy}
        <label for="copy-{uidp}">Copy this into the backup site’s search</label>
        <input id="copy-{uidp}" type="text" readonly value={manualCopy} onclick={(e) => e.currentTarget.select()} />
      {/if}
      <label for="src-url-{uidp}">Link</label>
      <input id="src-url-{uidp}" type="text" inputmode="url" autocapitalize="off" spellcheck="false" bind:value={url} placeholder="https://…" autocomplete="off" required {@attach (el) => { if (focusLink) el.focus(); }} />
      <label for="src-label-{uidp}" style="margin-top: 0.5rem">Name (optional)</label>
      <input id="src-label-{uidp}" type="text" bind:value={label} placeholder={url && cleanUrl(url) ? hostOf(cleanUrl(url)!) : 'e.g. Site name, 1080p'} />
      {#if isEpisode}
        <fieldset class="row scope">
          <legend class="small muted">Applies to</legend>
          <label class="row"><input type="radio" bind:group={scope} value="episode" /> This episode</label>
          <label class="row"><input type="radio" bind:group={scope} value="season" /> Season {season}</label>
          <label class="row"><input type="radio" bind:group={scope} value="show" /> Whole series</label>
        </fieldset>
      {:else if title.kind === 'show'}
        <p class="small muted">Tip: use <code>{'{s}'}</code> and <code>{'{e}'}</code> (or <code>{'{ss}'}</code>/<code>{'{ee}'}</code> for 01, 02…) where the season and episode numbers go, and every episode gets this link.</p>
      {/if}
      {#if suggestion}
        <div class="suggest">
          <p class="small">This link looks like it follows a pattern. Save it once for every episode?</p>
          <code class="small">{suggestion}</code>
          <div class="row" style="margin-top: 0.4rem">
            <button type="button" class="small primary" onclick={() => save(true)}>Use for every episode</button>
          </div>
        </div>
      {/if}
      <div class="row" style="margin-top: 0.75rem">
        <button class="primary small" type="submit" disabled={!cleanUrl(url)}>Save</button>
        <button class="small ghost" type="button" onclick={() => { adding = false; manualCopy = ''; }}>Cancel</button>
        {#if url && !cleanUrl(url)}<span class="small" role="alert" style="color: var(--danger)">Needs a full web address</span>{/if}
      </div>
    </form>
  {/if}

  {#if !stuck || adding}
    <div class="find row small">
      <span class="muted">Find on</span>
      {#each destinations as { site, href }}
        <a href={href} target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" onclick={() => find(site)}>{site.name} ↗</a>
      {/each}
      <a href="#/settings" class="muted">edit sites</a>
    </div>
  {/if}
</section>

{#snippet findOn()}
  {#each destinations as { site, href }}
    <a class="btn small wrap" href={href} target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" onclick={() => find(site)}>{searches(site) ? 'Search' : 'Open'} {site.name} ↗</a>
  {/each}
{/snippet}

{#snippet row(r: (typeof resolved)[number])}
  <li class:dim={r.broken}>
    {#if editing === r.link.id}
      <form class="edit" onsubmit={(e) => { e.preventDefault(); saveEdit(r.link); }}>
        <input type="text" inputmode="url" autocapitalize="off" spellcheck="false" bind:value={editUrl} aria-label="Link" />
        <input type="text" bind:value={editLabel} aria-label="Name" placeholder="Name (optional)" />
        <div class="row">
          <button class="small primary" type="submit">Save</button>
          <button class="small ghost" type="button" onclick={() => (editing = null)}>Cancel</button>
        </div>
      </form>
    {:else}
      <div class="main">
        <button class="open" onclick={() => open(r)} disabled={!!r.broken} title={target(r)}>
          <span class="host">{r.link.label || hostOf(r.url)}</span>
          {#if r.link.label}<span class="muted small">{hostOf(r.url)}</span>{/if}
          {#if isEpisode && r.level !== 'episode'}<span class="chip">{levelText[r.level]}</span>{/if}
          {#if isPattern(r.link.url)}<span class="chip">{!isEpisode && next ? `pattern · opens ${code({ season: next.season, number: next.number })}` : 'pattern'}</span>{/if}
          <span aria-hidden="true">↗</span>
        </button>
        <div class="row tools">
          <button class="small ghost" onclick={() => copy(target(r))} aria-label="Copy link to {r.link.label || hostOf(r.url)}">Copy</button>
          {#if r.broken}
            <button class="small ghost" onclick={() => markBroken(r.link, false)}>Works again</button>
          {:else}
            <button class="small ghost" onclick={() => markBroken(r.link, true)} aria-label="{r.link.label || hostOf(r.url)} does not work">{isEpisode && r.level !== 'episode' ? 'Fails for this episode' : "Doesn't work"}</button>
          {/if}
          <button class="small ghost" onclick={() => { editing = r.link.id; editUrl = r.link.url; editLabel = r.link.label ?? ''; }}>Edit</button>
          <button class="small ghost danger" onclick={() => remove(r.link)} aria-label="Remove {r.link.label || hostOf(r.url)}">✕</button>
        </div>
      </div>
    {/if}
  </li>
{/snippet}

<style>
  .sources { display: grid; gap: 0.5rem; }
  h3 { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.4rem; }
  li { border: 1px solid var(--line); border-radius: 10px; padding: 0.4rem; background: var(--surface); }
  li.dim { border-style: dashed; }
  li.dim .host { color: var(--muted); text-decoration: line-through; }
  .main { display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap; justify-content: space-between; }
  .open { background: transparent; border: none; padding: 0.2rem 0.5rem; gap: 0.5rem; flex: 1 1 14rem; justify-content: flex-start; min-width: 0; flex-wrap: wrap; white-space: normal; text-align: left; }
  .open:not(:disabled) .host { color: var(--accent); font-weight: 600; }
  .tools { gap: 0.1rem; }
  .tools button { padding: 0.25rem 0.55rem; }
  .add { display: grid; gap: 0.15rem; }
  .scope { border: none; padding: 0; margin: 0.5rem 0 0; gap: 1rem; }
  .scope label { color: var(--text); margin: 0; gap: 0.35rem; }
  .suggest { margin-top: 0.75rem; padding: 0.75rem; border-radius: 10px; background: var(--surface-2); }
  .suggest code { word-break: break-all; }
  .edit { display: grid; gap: 0.4rem; }
  .find { gap: 0.75rem; margin-top: 0.25rem; }
  .rescue { display: grid; gap: 0.5rem; border-color: var(--accent); }
  .rescue p { margin: 0; }
  .moved { justify-self: start; color: var(--accent); white-space: normal; text-align: left; }
  .rescue input { flex: 1 1 12rem; width: auto; min-width: 0; }
  .find a { text-decoration: none; }
</style>
