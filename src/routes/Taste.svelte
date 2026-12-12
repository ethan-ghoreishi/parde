<script lang="ts">
  import { db, getSetting, type Dismissed, type Title } from '../lib/db';
  import { live } from '../lib/live.svelte';
  import { titleHref, personHref } from '../lib/router.svelte';
  import {
    trailerInstinct, versusCritics, makerAffinity, castAffinity, genreAffinity, themeAffinity, contradictions, scoreBands, scoreRules, compare, drawnOutcomes,
    partnerSplits, counts, tasteContrasts, tomatometer, rated, mean, reliable, uncountedChoices, type Affinity, type Gap, type ScoreRule, type Tally,
  } from '../lib/taste';
  import Poster from '../components/Poster.svelte';
  import { readings } from '../data/readings';
  import DiscoverTabs from '../components/DiscoverTabs.svelte';

  const data = live(
    () => async () => ({ titles: await db.titles.toArray(), dismissed: await db.dismissed.toArray(), partner: await getSetting('partner', '') }),
    { titles: [] as Title[], dismissed: [] as Dismissed[], partner: '' },
  );

  const titles = $derived(data.value.titles);
  const r = $derived(rated(titles));
  const watched = $derived(titles.filter((t) => t.status === 'watched'));
  const avg = $derived(mean(r.map((t) => t.rating!)));
  const instinct = $derived(trailerInstinct(titles));
  const critics = $derived(versusCritics(titles));
  const bands = $derived(scoreBands(titles, data.value.dismissed));
  const rules = $derived(scoreRules(titles, data.value.dismissed));
  const drawn = $derived(drawnOutcomes(titles).filter((d) => d.n >= 2));
  const makers = $derived(makerAffinity(titles));
  const actors = $derived(castAffinity(titles, 3).filter((a) => a.lift > 0.4).slice(0, 6));
  const genresA = $derived(genreAffinity(titles));
  const themesA = $derived(themeAffinity(titles));
  const themeCounts = $derived(counts(titles.flatMap((t) => t.themes ?? []), 12).filter(([, n]) => n >= 2));
  const contra = $derived(contradictions(titles));
  const splits = $derived(partnerSplits(titles));
  const comparisons = $derived(tasteContrasts(titles));
  let turn = $state(0);
  const contrast = $derived(comparisons.length ? comparisons[turn % comparisons.length] : undefined);
  const films = $derived(watched.filter((t) => t.kind === 'film').sort((a, b) =>
    (b.finishedAt ?? b.addedAt).localeCompare(a.finishedAt ?? a.addedAt)));
  const exception = $derived(films.find((t) => (t.rating ?? 0) >= 8 && (tomatometer(t.critics) ?? 100) < 60));
  const focus = $derived(exception ?? films[0]);
  const reading = (t: Title) => '#/after?title=' + encodeURIComponent(t.id);

  const liked = $derived(makers.filter((m) => m.lift > 0.3).slice(0, 8));
  const notYours = $derived(makers.filter((m) => m.lift < -0.5).slice(-4).reverse());
  const above = $derived(genresA.filter((g) => g.lift > 0.3).slice(0, 6));
  const below = $derived(genresA.filter((g) => g.lift < -0.3).slice(-6).reverse());

  /** A few titles are a clue, however neat they look. */
  const early = (n: number) => (n < 4 ? ', an early sign' : '');
  const describeR = (x: number, n: number) => (!reliable(x, n) ? 'has no clear link yet with' : x > 0 ? 'goes with' : 'runs against');
  const ratedN = $derived(r.length);
  const withMakers = $derived(r.filter((t) => t.people.some((p) => p.role !== 'cast' && p.role !== 'composer')).length);
  const likedIds = $derived(new Set(liked.map((m) => m.qid ?? m.key)));
  // Already on your list, by people you rate highly: the most actionable thing here.
  const queued = $derived(titles.filter((t) => t.status === 'want' && t.people.some((p) => p.role !== 'cast' && likedIds.has(p.qid ?? p.name))).slice(0, 5));

  // ----- Scores and you -----
  const sourceName: Record<string, string> = { Metacritic: 'Metacritic', 'Rotten Tomatoes': 'the Tomatometer', 'Rotten Tomatoes average': 'the critics’ average on Rotten Tomatoes' };
  const chosen = $derived(bands.reduce((n, b) => n + b.blind.n + b.aware.n, 0));
  const of = (t: Tally) => (t.n ? `${t.yes} of ${t.n}` : '–');
  const inBand = $derived(bands.reduce((n, b) => n + b.ratings.length, 0));
  const showBands = $derived(inBand >= 5 || chosen >= 4);
  // The top band against the lowest one with enough in it to compare.
  const other = $derived(bands[2].ratings.length >= 5 ? bands[2] : bands[1]);
  const enjoy = $derived(compare(bands[0].ratings, other.ratings));
  const tested = $derived(rules.filter((r) => r.fit.length || r.knowing.n));
  const showScores = $derived(showBands || tested.length > 0 || critics.n >= 8);
  const uncounted = $derived(uncountedChoices(titles, data.value.dismissed));
  const VERDICT = { few: 'too few to tell', unclear: 'no clear difference yet', higher: 'you rate these higher', lower: 'you rate these lower' } as const;
  const outcome = (r: ScoreRule) => {
    const n = r.fit.length;
    if (!n) return 'None rated yet.';
    const avgs = `${n} rated, ${mean(r.fit.map((t) => t.rating!)).toFixed(1)} on average`;
    return r.rest.length ? `${avgs}; ${mean(r.rest).toFixed(1)} for the other ${r.rest.length} with those scores: ${VERDICT[compare(r.fit.map((t) => t.rating!), r.rest)]}.` : `${avgs}. Nothing to compare with yet.`;
  };

</script>

{#snippet gapList(items: Gap[])}
  <ul class="gaps small">
    {#each items as g (g.title.id)}
      <li><a href={titleHref(g.title.id)}>{g.title.name}</a> <span class="muted">{g.ref} · you {g.title.rating}/10</span></li>
    {/each}
  </ul>
{/snippet}

<!-- Every pattern opens to the titles and ratings it rests on. -->
{#snippet affList(items: Affinity[], people: boolean)}
  <ul class="aff small">
    {#each items as a (a.qid ?? a.key)}
      <li>
        <details>
          <summary><strong>{a.key}</strong> <span class="muted">{a.avg.toFixed(1)} over {a.n}{early(a.n)}</span></summary>
          <p>{#each a.of.slice(0, 8) as t, i (t.id)}<a href={titleHref(t.id)}>{t.name}</a> {t.rating}{i < Math.min(a.of.length, 8) - 1 ? ', ' : ''}{/each}{a.of.length > 8 ? '…' : ''}</p>
          {#if people}
            <p class="row">{#if a.qid}<a class="chip" href="#/discover?{new URLSearchParams({ from: `person:${a.qid}`, name: a.key })}">Explore their work</a>{/if}<a class="chip" href={personHref(a.qid, a.key)}>Filmography</a></p>
          {/if}
        </details>
      </li>
    {/each}
  </ul>
{/snippet}

<DiscoverTabs current="taste" />
<h1>Your taste</h1>

{#if !data.ready}
  <p role="status" class="small muted">Loading your library…</p>
{:else if !titles.length && !data.value.dismissed.length}
  <div class="empty">
    <p>What you rate and choose in Discover shows up here as patterns, each with the titles behind it.</p>
    <a class="btn primary" href="#/discover">Start with what you have seen</a>
  </div>
{:else}
  {#if contrast}
    {@const { a, high, low, kind } = contrast}
    <section class="card focus" aria-live="polite">
      <div>
        <p class="eyebrow small">{kind === 'theme' ? 'You tagged both' : 'Shared credit'} · {a.key}</p>
        <h2>What made the difference?</h2>
        <p>These are your highest and lowest ratings across {a.n} finished titles {kind === 'theme' ? 'with this theme' : 'with this credit'}.
          {kind === 'theme' ? 'Which made the idea feel personal? What did the other leave at a distance?' : 'Recall a scene where you knew what came next. In which did that make you lean in, and in which did you lose interest?'}</p>
        <div class="row">
          <a class="btn small" href="#/discover?{new URLSearchParams(kind === 'theme' ? { from: 'about:' + a.key } : { from: 'person:' + a.qid, name: a.key })}">{kind === 'theme' ? 'Explore this theme' : 'Explore their work'}</a>
          {#if comparisons.length > 1}<button class="small" onclick={() => turn++}>Another pair</button>{/if}
        </div>
      </div>
      <div class="pair">
        {#each [high, low] as t (t.id)}
          <div class="work">
            <Poster name={t.name} src={t.poster} size="xs" />
            <div>
              <a href={titleHref(t.id)}>{t.name}</a> · {t.rating}/10
              {#if t.kind === 'film'}<br /><a class="small" href={reading(t)} aria-label="Revisit {t.name}">Revisit →</a>{/if}
            </div>
          </div>
        {/each}
      </div>
    </section>
  {:else if focus}
    <section class="card focus">
      <div>
        <p class="eyebrow small">{exception ? 'A low score you might have skipped' : 'A scene to revisit'}</p>
        <h2>{focus.name}{focus.rating ? ' · ' + focus.rating + '/10' : ''}</h2>
        {#if exception}
          <p>Only {tomatometer(exception.critics)}% of critics on Rotten Tomatoes were positive. What would you have missed if you had stopped at that score?</p>
        {:else}
          <p>{readings[focus.imdb ?? '']?.question ?? 'Which moment has stayed with you? Is it the one that mattered most while you watched?'}</p>
        {/if}
        <div class="row">
          <a class="btn small wrap" href={reading(focus)}>Revisit {focus.name} →</a>
          {#if focus.qid}<a class="small" href="#/discover?{new URLSearchParams({ from: 'title:' + focus.qid, name: focus.name })}">Find related titles →</a>{/if}
        </div>
      </div>
      <a class="cover" href={titleHref(focus.id)} aria-label="Open {focus.name}"><Poster name={focus.name} src={focus.poster} size="sm" /></a>
    </section>
  {:else}
    <p>Compare your reactions when two finished titles share a writer, director or theme. Meanwhile, <a href="#/after">take another look at what you’ve seen</a>.</p>
  {/if}

  {#if r.length >= 2}
    <p class="small muted lead">Your average is {avg.toFixed(1)}/10 across {r.length} ratings. These comparisons cover only what you chose to rate.</p>
  {/if}

  <div class="cards">
    {#if liked.length || notYours.length}
      <section class="card">
        <h2>Directors, writers and creators</h2>
        {#if liked.length}<h3>Above your average</h3>{@render affList(liked, true)}{/if}
        {#if queued.length}
          <p class="small note">Already on your list by them: {#each queued as t, i}<a href={titleHref(t.id)}>{t.name}</a>{i < queued.length - 1 ? ', ' : ''}{/each}.</p>
        {/if}
        {#if notYours.length}<h3>Below your average</h3>{@render affList(notYours, true)}{/if}
        {#if withMakers < ratedN}<p class="small muted">From {withMakers} of your {ratedN} rated titles; the rest have no director or writer listed.</p>{/if}
      </section>
    {/if}

    {#if showScores}
      <details class="card score-card">
        <summary>How your choices compare with published scores</summary>
        {#if showBands}
          <div class="scroll">
            <table class="small">
              <caption class="sr-only">By Tomatometer: how you rated, and how often you saved a title in Discover before and after opening its scores</caption>
              <thead><tr><th scope="col">Tomatometer</th><th scope="col">You rated</th><th scope="col">Saved, scores closed</th><th scope="col">Saved, scores open</th></tr></thead>
              <tbody>
                {#each bands as b (b.label)}
                  <tr><th scope="row">{b.label}</th><td>{b.ratings.length ? `${mean(b.ratings).toFixed(1)} (${b.ratings.length})` : '–'}</td><td>{of(b.blind)}</td><td>{of(b.aware)}</td></tr>
                {/each}
              </tbody>
            </table>
          </div>
          <p class="small">
            {#if enjoy === 'few'}Too few rated so far to compare.
            {:else if enjoy === 'unclear'}No clear difference yet between how you rate 80% or more and {other.label}.
            {:else}Among what you chose to watch, titles at 80% or more get {enjoy} ratings from you: {mean(bands[0].ratings).toFixed(1)} on average over {bands[0].ratings.length}, against {mean(other.ratings).toFixed(1)} over {other.ratings.length} at {other.label}.{/if}
            {#if bands[2].ratings.length < 5}You have rated {bands[2].ratings.length || 'none'} under 60%: too few to say whether a low score steers you right.{/if}
          </p>
        {/if}
        {#if critics.n >= 8}<p class="small">Your order {describeR(critics.r, critics.n)} {sourceName[critics.source]} ({critics.n} of your {ratedN} rated titles have it).</p>{/if}
        {#if critics.n >= 8 && critics.warmer.length}<h3>You place higher than {sourceName[critics.source]} does</h3>{@render gapList(critics.warmer)}{/if}
        {#if critics.n >= 8 && critics.colder.length}<h3>You place lower</h3>{@render gapList(critics.colder)}{/if}
        {#if tested.length}
          <h3>Your rules of thumb</h3>
          <ul class="gaps small">
            {#each tested as r (r.label)}
              <li>
                <strong>{r.label}.</strong> {outcome(r)}{#if r.knowing.n}{' '}With the scores open you saved {of(r.knowing)}.{/if}
                {#if r.fit.length}<span class="muted">{#each r.fit.slice(0, 5) as t, i (t.id)}{i ? ', ' : ''}<a href={titleHref(t.id)}>{t.name}</a>{/each}{r.fit.length > 5 ? '…' : ''}</span>{/if}
              </li>
            {/each}
          </ul>
        {/if}
        <p class="small muted foot">
          Scores are as Wikidata last recorded them, and never order what Parde suggests.
          {#if uncounted}{uncounted} earlier Discover choice{uncounted === 1 ? ' is' : 's are'} not counted in the saved columns: the scores at the time were not kept with {uncounted === 1 ? 'it' : 'them'}.{/if}
        </p>
      </details>
    {/if}

    {#if drawn.length}
      <section class="card">
        <h2>What draws you in</h2>
        <ul class="gaps small">
          {#each drawn as d (d.why)}
            <li><strong>{d.why}</strong> <span class="muted">{d.n} chosen{d.ratings.length ? `, ${d.ratings.length} rated: ${mean(d.ratings).toFixed(1)} on average` : ', none rated yet'}{d.ratings.length ? early(d.ratings.length) : ''}</span></li>
          {/each}
        </ul>
        <p class="small muted">Against {Number.isNaN(avg) ? 'your average' : `${avg.toFixed(1)} overall`}. From the reasons you tapped before watching.</p>
      </section>
    {/if}

    {#if instinct.n >= 4}
      <section class="card">
        <h2>Trailer instinct</h2>
        <p>
          {#if instinct.keen.n}Of the <strong>{instinct.keen.n}</strong> you were keen on after the trailer, <strong>{instinct.keen.above}</strong> beat your average rating.{/if}
          {#if instinct.unsure.n}Of the <strong>{instinct.unsure.n}</strong> you doubted, <strong>{instinct.unsure.above}</strong> did.{/if}
        </p>
        {#if instinct.n >= 12}
          <p class="small">Across {instinct.n} titles, how keen you were {describeR(instinct.r, instinct.n)} how much you enjoyed them.</p>
        {:else}
          <p class="small muted">{instinct.n} titles so far. A firmer read comes at 12.</p>
        {/if}
        <p class="small muted">{instinct.blind} said before opening the scores, {instinct.aware} after{instinct.n - instinct.blind - instinct.aware ? `, ${instinct.n - instinct.blind - instinct.aware} from before Parde kept track` : ''}.{#if instinct.uncounted}{' '}{instinct.uncounted} more left out: nothing shows you said it before watching.{/if}</p>
        {#if instinct.surprises.length}<h3>Low expectations, above your average</h3>{@render gapList(instinct.surprises)}{/if}
        {#if instinct.letdowns.length}<h3>High expectations, below your average</h3>{@render gapList(instinct.letdowns)}{/if}
      </section>
    {/if}

    {#if themeCounts.length}
      <section class="card">
        <h2>Themes you return to</h2>
        <p class="small muted">From the words you chose after watching.</p>
        <div class="row">
          {#each themeCounts as [k, n]}
            {@const a = themesA.find((x) => x.key === k)}
            <a class="chip" href="#/library?theme={encodeURIComponent(k)}">{k} · {n}{a ? ` · ${a.avg.toFixed(1)} avg` : ''}</a>
          {/each}
        </div>
        {#each themesA.filter((a) => Math.abs(a.lift) >= 0.4).slice(0, 3) as a}
          <p class="small note">What you tagged <strong>{a.key}</strong> you rated {a.avg.toFixed(1)} on average over {a.n}, {a.lift > 0 ? 'above' : 'below'} your {avg.toFixed(1)} overall{early(a.n)}. <a href="#/discover?{new URLSearchParams({ from: `about:${a.key}` })}">Find others</a></p>
        {/each}
      </section>
    {/if}

    {#if above.length || below.length}
      <section class="card">
        <h2>Genres</h2>
        {#if above.length}<h3>Above your average</h3>{@render affList(above, false)}{/if}
        {#if below.length}<h3>Below</h3>{@render affList(below, false)}{/if}
        {#each contra as c}
          <p class="small note">You have {c.waiting} {c.genre.toLowerCase()} titles waiting on your list, yet rate the genre {c.avg.toFixed(1)} on average. Worth a second look at that list?</p>
        {/each}
      </section>
    {/if}

    {#if actors.length}
      <section class="card">
        <h2>Actors in higher-rated titles</h2>
        {@render affList(actors, true)}
      </section>
    {/if}

    {#if splits.length}
      <section class="card">
        <h2>Where you two disagree</h2>
        <ul class="gaps small">
          {#each splits as t}
            <li><a href={titleHref(t.id)}>{t.name}</a> <span class="muted">you {t.rating} · {data.value.partner || 'partner'} {t.partnerRating}</span></li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>

{/if}

<style>
  .focus { display: grid; grid-template-columns: 1.6fr 1fr; gap: 1.25rem; align-items: center; border-top: 3px solid var(--accent); padding: clamp(1rem, 3vw, 2rem); margin-bottom: 1rem; overflow-wrap: anywhere; }
  .focus p { max-width: 59ch; }
  .focus h2 { font-size: clamp(1.5rem, 3vw, 2.2rem); }
  .focus .eyebrow { color: var(--accent); font-weight: 600; }
  .cover { justify-self: center; }
  .pair { display: grid; gap: .85rem; }
  .work { display: flex; gap: .8rem; align-items: center; }
  .work a:first-child { color: var(--text); font-weight: 600; }
  @media (max-width: 680px) { .focus { grid-template-columns: minmax(0, 1fr); } .cover { display: none; } }
  .lead { max-width: 60ch; margin-bottom: 1.25rem; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 1rem; align-items: start; }
  @media (max-width: 400px) { .cards { grid-template-columns: 1fr; } }
  .cards h3 { font-family: var(--sans); font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin-top: 0.9rem; }
  .gaps, .aff { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.3rem; }
  .gaps a, .aff a { color: var(--text); }
  .note { margin-top: 0.75rem; padding: 0.6rem 0.75rem; background: var(--surface-2); border-radius: 8px; }
  summary { cursor: pointer; min-height: 36px; display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; }
  summary::-webkit-details-marker { display: none; }
  summary::before { content: '▸'; color: var(--muted); }
  details[open] > summary::before { content: '▾'; }
  .aff p { margin: 0.1rem 0 0.5rem 1rem; }
  .scroll { overflow-x: auto; margin-bottom: 0.75rem; }
  .score-card { grid-column: 1 / -1; }
  .score-card summary { font-weight: 600; }
  .score-card li .muted { display: block; }
  .foot { margin: 0.9rem 0 0; }
  table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 0.4rem 0.6rem 0.4rem 0; border-bottom: 1px solid var(--line); font-weight: 400; vertical-align: bottom; }
  thead th { color: var(--muted); }
  .empty p { margin-bottom: 0.75rem; }
</style>
