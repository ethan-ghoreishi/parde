<script lang="ts">
  import type { Title } from '../lib/db';
  import { filmReviews } from '../lib/api/wiki';
  import { errorText } from '../lib/ui.svelte';

  let { title, exclude }: { title: Title; exclude?: string } = $props();
  let lookup = $state.raw<ReturnType<typeof filmReviews>>();
</script>

<div class="stack">
  {#if !lookup}
    <button class="small" onclick={() => lookup = filmReviews(title, exclude)}>{exclude ? 'Find another critic' : 'Find published reviews'}</button>
    <p class="small muted">Checks this film’s Wikipedia references. Reviews may contain spoilers.</p>
  {:else}
    {#await lookup}
      <p role="status" class="small">Checking Wikipedia…</p>
    {:then matches}
      <div role="status">
        {#if matches.length}
          <p class="small muted">Likely reviews linked from Wikipedia. Check the byline and film on the site. May contain spoilers.</p>
          {#each matches as match}
            <div><a class="small" href={match.url} target="_blank" rel="noopener noreferrer">{match.publication} ↗</a></div>
          {/each}
        {:else}
          <p class="small muted">No {exclude ? 'other ' : ''}clear match in the references checked.</p>
        {/if}
      </div>
    {:catch error}
      <p class="small" role="alert">{errorText(error)}</p>
      <button class="small" onclick={() => lookup = filmReviews(title, exclude)}>Try again</button>
    {/await}
  {/if}
</div>
