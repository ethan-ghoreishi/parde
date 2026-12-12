<script lang="ts">
  import type { CriticScore } from '../lib/db';
  import { toast, errorText } from '../lib/ui.svelte';
  import { scoreText, scoreCue } from '../lib/taste';

  /**
   * What others thought, closed until you ask: it is your own reaction Parde learns from, so it only notes whether
   * these were open when you chose. Open from the start once there is nothing left to influence.
   */
  let { critics, year, open = false, onsee }: { critics: CriticScore[]; year?: number; open?: boolean; onsee?: () => void | Promise<void> } = $props();
  let shown = $state(false);
  const cue = $derived(scoreCue(critics, year));
  const priority = ['Rotten Tomatoes', 'Rotten Tomatoes audience', 'IMDb'];
  const rank = (source: string) => priority.includes(source) ? priority.indexOf(source) : priority.length;
  const ordered = $derived([...critics].sort((a, b) => rank(a.source) - rank(b.source)));
  async function reveal(e: MouseEvent) {
    if (open || shown) return;
    e.preventDefault();
    try {
      await onsee?.();
      shown = true;
    } catch (error) {
      toast(`Could not record that you opened the scores. ${errorText(error)}`, 'error');
    }
  }
</script>

{#if critics.length}
  <details open={open || shown} ontoggle={(e) => { if (!open) shown = e.currentTarget.open; }}>
    <summary onclick={reveal}>What others thought</summary>
    {#if cue && !open}<p class="small cue">{cue}</p>{/if}
    <ul class="small">
      {#each ordered as c}
        <li>{scoreText(c)}{#if c.asOf}<span class="muted">, as of {c.asOf.slice(0, 4)}</span>{/if}</li>
      {/each}
    </ul>
    <p class="small muted">{critics.some((c) => c.source !== 'TVmaze') ? 'From Wikidata, which can lag the live sites and rarely has audience scores.' : 'From TVmaze.'} Different scales: not comparable with each other.</p>
  </details>
{/if}

<style>
  summary { cursor: pointer; color: var(--muted); font-size: 0.9rem; min-height: 36px; display: flex; align-items: center; gap: 0.35rem; }
  summary::before { content: '▸'; }
  details[open] summary::before { content: '▾'; }
  summary::-webkit-details-marker { display: none; }
  ul { margin: 0.1rem 0 0.4rem; padding-left: 1.1rem; }
  ul li::first-letter { text-transform: uppercase; }
  p { margin: 0; }
  .cue { color: var(--accent); font-weight: 600; margin-bottom: .4rem; }
</style>
