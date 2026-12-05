<script lang="ts">
  import CardView from '../CardView.svelte';
  import { hoverPreview } from '#lib/ui/hover-preview.svelte.ts';
  import { isHidden } from '#lib/game/cards.ts';
  import { impressions } from '#lib/game/impressions.svelte.ts';

  const obj = $derived(hoverPreview.object);
  const visible = $derived(Boolean(obj && !isHidden(obj)));
  const spanishText = $derived(obj ? impressions.lookup.text(obj.name) : undefined);
</script>

{#if visible && obj}
  <aside
    class="hover-preview"
    class:left={hoverPreview.side === 'left'}
    class:right={hoverPreview.side === 'right'}
    aria-hidden="true"
  >
    <div class="preview-card" style="--card-w: 228px">
      <CardView object={obj} meta={hoverPreview.meta} variant="full" disablePreview />
    </div>
    {#if spanishText}
      <div class="preview-es phase-glass-plate">
        <span class="es-tag">Texto en español</span>
        <p lang="es">{spanishText}</p>
      </div>
    {/if}
  </aside>
{/if}

<style>
  .hover-preview {
    position: fixed;
    top: 68px;
    z-index: var(--z-preview, 88);
    pointer-events: none;
    display: grid;
    gap: 0.45rem;
    width: 228px;
    animation: preview-in 110ms ease-out;
  }
  .hover-preview.left { left: 16px; }
  .hover-preview.right { right: 16px; }
  .preview-card {
    filter: drop-shadow(0 18px 36px rgb(0 0 0 / 72%));
  }
  .preview-es {
    border-radius: 10px;
    padding: 0.5rem 0.65rem;
    font-size: 0.74rem;
    line-height: 1.35;
  }
  .es-tag {
    display: inline-block;
    font-size: 0.64rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--phase-cyan, #22d3ee);
    margin-bottom: 0.2rem;
  }
  .preview-es p {
    margin: 0;
    color: var(--phase-ink, #f1f5f9);
  }
  @keyframes preview-in {
    from { opacity: 0; transform: translateY(4px) scale(0.97); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @media (hover: none), (max-width: 820px) {
    .hover-preview { display: none; }
  }
</style>
