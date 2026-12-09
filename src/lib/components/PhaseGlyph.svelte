<script lang="ts">
  /** Paths from Phase `controls/phaseIcons.tsx` (Tabler Icons, MIT). */
  let { phase }: { phase: string } = $props();
</script>

<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if phase === 'Upkeep'}
    <path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37c1 .608 2.296.07 2.572-1.065" />
    <path d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0-6 0" />
  {:else if phase === 'Draw'}
    <path d="M19 5v14a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-14a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2" />
    <path d="M12 16l-3-4l3-4l3 4l-3 4" />
  {:else if phase === 'PreCombatMain' || phase === 'PostCombatMain'}
    <path d="M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-14a2 2 0 0 1-2-2v-14" />
    {#if phase === 'PreCombatMain'}<path d="M10 10l2-2v8" />
    {:else}<path d="M10 8h3a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-2a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h3" />{/if}
  {:else if phase === 'End'}
    <path d="M7 3h10M7 21h10M8 3v3l4 4l4-4V3M8 21v-3l4-4l4 4v3" />
  {/if}
</svg>

<style>svg { width:16px; height:16px; flex:none; }</style>
