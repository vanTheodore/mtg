<script lang="ts">
  /**
   * Phase-Svelte 1.0 Floating Primary Action Button (`ActionButton.tsx`).
   */
  import type { GameAction } from '#lib/engine/types.ts';
  import type { ProjectedAction } from '#lib/game/decisionProjection.ts';

  let {
    action,
    disabled = false,
    onplay
  }: {
    action: ProjectedAction | null;
    disabled?: boolean;
    onplay: (action: GameAction) => void;
  } = $props();

  const isCombat = $derived(
    action?.action.type === 'DeclareAttackers' || action?.action.type === 'DeclareBlockers'
  );
</script>

{#if action}
  <div class="primary-block" data-decision-surface-primary>
    <button
      type="button"
      class="primary"
      class:combat-btn={isCombat}
      data-tier="primary"
      data-decision-primary={action.key}
      data-origin={action.origin}
      aria-describedby={action.hint ? 'decision-primary-hint' : undefined}
      disabled={disabled || action.unavailable}
      onclick={() => onplay(action.action)}
    >{action.label}</button>
    {#if action.hint}<span id="decision-primary-hint" class="sr-only">{action.hint}</span>{/if}
  </div>
{/if}

<style>
  .primary-block {
    display: grid;
    min-width: 0;
  }
  button.primary {
    width: 100%;
    text-align: center;
    min-height: 44px;
    padding: 0.5rem 0.85rem;
    border: 1.5px solid #38bdf8;
    border-radius: 999px;
    background: linear-gradient(180deg, #0284c7 0%, #0369a1 100%);
    color: #f8fafc;
    font: inherit;
    font-size: 0.86rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    box-shadow: 0 4px 16px rgb(2 132 199 / 42%), inset 0 1px 0 rgb(255 255 255 / 26%);
    cursor: pointer;
    transition: transform 110ms ease, filter 110ms ease, box-shadow 110ms ease;
  }
  button.primary.combat-btn {
    border-color: #fbbf24;
    background: linear-gradient(180deg, #d97706 0%, #b45309 100%);
    box-shadow: 0 4px 16px rgb(217 119 6 / 45%), inset 0 1px 0 rgb(255 255 255 / 24%);
  }
  button.primary:hover:not(:disabled) {
    filter: brightness(1.08);
    transform: translateY(-1px);
  }
  button.primary:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
  button.primary:disabled {
    opacity: 0.55;
    cursor: wait;
  }
</style>
