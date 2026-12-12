<script lang="ts">
  let { current }: { current: 'discover' | 'taste' | 'after' } = $props();
</script>

<nav class="halves" aria-label="Discover">
  <a href="#/discover" aria-current={current === 'discover' ? 'page' : undefined}>Discover</a>
  <a href="#/after" aria-current={current === 'after' ? 'page' : undefined}>After the credits</a>
  <a href="#/taste" aria-current={current === 'taste' ? 'page' : undefined}>Your taste</a>
</nav>

<style>
  .halves { display: inline-flex; max-width: 100%; padding: 3px; gap: 3px; border-radius: 999px; background: var(--surface-2); border: 1px solid var(--line); margin-bottom: 1rem; }
  a { display: grid; place-items: center; text-align: center; line-height: 1.15; min-height: 42px; padding: .35rem clamp(.34rem, 2vw, 1.1rem); border-radius: 999px; color: var(--muted); text-decoration: none; font-size: 0.95rem; }
  @media (max-width: 410px) { a { font-size: .85rem; } }
  a[aria-current='page'] { background: var(--bg); color: var(--text); font-weight: 600; }
</style>
