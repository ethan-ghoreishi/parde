<script lang="ts">
  import { db } from '../lib/db';
  import { live } from '../lib/live.svelte';
  import { byOrder, code, isAired, isListed } from '../lib/schedule';
  import { setProgress } from '../lib/actions';
  import { toast, undoable, errorText } from '../lib/ui.svelte';

  /** One choice records where you are in a series: everything up to it seen, nothing after. */
  let { titleId, label = 'Seen up to' }: { titleId: string; label?: string } = $props();
  const uid = $props.id();

  const data = live(
    () => {
      const id = titleId;
      return async () => ({
        orders: (await db.titles.get(id))?.episodeOrders,
        eps: (await db.episodes.where('titleId').equals(id).toArray()).sort(byOrder),
        seen: new Set(await db.seen.where('titleId').equals(id).primaryKeys()),
      });
    },
    { eps: [] as import('../lib/db').Episode[], seen: new Set<number>(), orders: undefined as number[] | undefined },
  );

  const seen = $derived(data.value.seen);
  const eps = $derived(data.value.eps.filter((e) => isListed(e, seen)));
  // Only what is out (or already marked) can be "where you are".
  const choices = $derived(eps.filter((e) => !e.missingSince && isAired(e)));
  let saving = $state(false);
  const seasons = $derived([...new Set(choices.map((e) => e.season))]);
  /** The last seen episode, if everything before it is seen too; '' when marks have gaps. */
  const current = $derived.by(() => {
    const last = choices.findLastIndex((e) => seen.has(e.id));
    if (last < 0) return 'none';
    return choices.slice(0, last + 1).every((e) => seen.has(e.id)) ? String(choices[last].id) : '';
  });
  const seasonDone = (s: number) => {
    const inSeason = eps.filter((e) => e.season === s && !e.missingSince);
    const order = data.value.orders?.[s - 1];
    return (order === undefined ? eps.some((e) => e.season > s && !e.missingSince && isAired(e)) : inSeason.length === order) &&
      inSeason.every((e, i) => e.number === i + 1 && isAired(e));
  };

  async function pick(v: string) {
    if (saving) return;
    const ep = choices.find((e) => String(e.id) === v);
    if (v !== 'none' && !ep) return;
    saving = true;
    try {
      const undo = await setProgress(titleId, ep ?? null);
      undoable(ep ? `Seen up to ${code(ep)}` : 'Episode progress cleared', undo);
    } catch (e) {
      toast(`Not saved: ${errorText(e)}`, 'error');
      const select = document.getElementById(`up-${uid}`) as HTMLSelectElement | null;
      if (select) select.value = current;
    } finally {
      saving = false;
    }
  }
</script>

{#if choices.length}
  <div class="picker">
    <label for="up-{uid}">{label}</label>
    <select id="up-{uid}" value={current} disabled={saving} onchange={(e) => pick(e.currentTarget.value)}>
      {#if current === ''}<option value="" disabled>Some episodes skipped</option>{/if}
      <option value="none">Not started</option>
      {#each seasons as s (s)}
        {@const list = choices.filter((e) => e.season === s)}
        <optgroup label="Season {s}">
          {#each list as e, i (e.id)}
            <option value={String(e.id)}>{code(e)}{i === list.length - 1 && seasonDone(s) ? ` · end of season ${s}` : e.name ? ` · ${e.name}` : ''}</option>
          {/each}
        </optgroup>
      {/each}
    </select>
  </div>
{:else if data.ready}
  <p class="small muted">No released episodes are available to mark yet.</p>
{:else}
  <p class="small muted" role="status">Loading episodes…</p>
{/if}

<style>
  .picker { display: flex; align-items: center; gap: 0.35rem 0.5rem; flex-wrap: wrap; min-width: 0; max-width: 100%; }
  label { margin: 0; color: var(--muted); font-size: 0.85rem; }
  select { width: 0; min-width: 0; max-width: 100%; min-height: 40px; padding: 0.25rem 0.5rem; flex: 1 1 12rem; text-overflow: ellipsis; }
</style>
