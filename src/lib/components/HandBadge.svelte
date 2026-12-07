<script lang="ts">
  let { count, onclick }: { count: number; onclick: () => void } = $props();
</script>
{#if count > 0}
  <button class="hand-badge" type="button" aria-label={`Mano ${count}, ver toda la mano`} {onclick}><span aria-hidden="true">✋</span> Mano {count}</button>
{/if}
<style>
  .hand-badge { flex: none; min-width: 44px; min-height: 44px; padding: 4px 9px; border: 1px solid #164e63; border-radius: 999px; background: #020617; color: #e2e8f0; font: inherit; font-size: .72rem; pointer-events: auto; cursor: pointer; }
</style>
