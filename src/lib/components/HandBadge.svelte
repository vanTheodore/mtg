<script lang="ts">
  /** Phase hand/HandBadge: a single access to the viewer's hand. */
  let { count, onclick }: { count: number; onclick: () => void } = $props();
</script>
{#if count > 0}
  <button class="hand-badge" type="button" aria-label={`Mano ${count}, ver toda la mano`} {onclick}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="11" height="16" rx="2" /><path d="M9 7l11 3-3 11-7-2" /></svg>
    <span data-count={count}>Mano {count}</span>
  </button>
{/if}
<style>
  .hand-badge { display: flex; flex: none; align-items: center; justify-content: center; gap: 6px; min-width: 44px; min-height: 44px; padding: 4px 12px; border: 1px solid rgb(34 211 238 / 20%); border-radius: 999px; background: rgb(2 6 23 / 64%); box-shadow: 0 0 0 1px rgb(34 211 238 / 15%); color: #cbd5e1; font: inherit; font-size: 10px; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; pointer-events: auto; cursor: pointer; backdrop-filter: blur(16px); }
  svg { width: 12px; height: 12px; color: #67e8f9; }
  @media (min-width: 64rem) { .hand-badge { padding: 6px 14px; font-size: 11px; } }
  @media (width < 64rem) and (max-height: 500px) { .hand-badge { padding-inline: 8px; } .hand-badge span { font-size: 0; } .hand-badge span::after { content: attr(data-count); font-size: 10px; } }
</style>
