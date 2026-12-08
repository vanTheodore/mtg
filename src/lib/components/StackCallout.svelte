<script lang="ts">
  import { onMount } from 'svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import { parseTarget } from '#lib/game/interaction.ts';
  import { isHidden } from '#lib/game/cards.ts';
  import type { GameObject } from '#lib/engine/types.ts';
  import type { StackRow } from '#lib/game/stackView.ts';

  let { row, floating = false, rail }: { row: StackRow; floating?: boolean; rail?: HTMLElement } = $props();
  let node = $state<HTMLElement>();
  let left = $state(8);
  let top = $state(8);
  const objects = $derived(session.snapshot?.state.objects ?? {});

  function objectId(target: unknown): number | undefined {
    const parsed = parseTarget(target);
    return parsed?.kind === 'object' ? parsed.id : undefined;
  }
  function canInspect(target: unknown): boolean {
    const id = objectId(target);
    const object = id === undefined ? undefined : objects[String(id)] as GameObject | undefined;
    return !!object && !isHidden(object);
  }
  function inspect(target: unknown) {
    const id = objectId(target);
    if (id !== undefined && canInspect(target)) session.inspect = id;
  }

  // Fixed board layer escapes the rail's overflow. Measure the real panel,
  // keep the bubble in the viewport, and follow rail scroll/resize.
  function measure() {
    if (!floating || !rail || !node) return;
    const panel = rail.querySelector<HTMLElement>('.stack');
    if (!panel) return;
    const anchor = panel.querySelector<HTMLElement>(`[data-stack-entry-id="${row.id}"]`) ?? panel;
    const panelRect = panel.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    // Layout size is stable while the arrival animation scales the painted box.
    const width = node.offsetWidth, height = node.offsetHeight;
    const edge = 8, gap = 10;
    const leftRoom = panelRect.left - edge - gap;
    const rightRoom = window.innerWidth - panelRect.right - edge - gap;
    const x = leftRoom >= width || leftRoom >= rightRoom
      ? panelRect.left - gap - width
      : panelRect.right + gap;
    left = Math.max(edge, Math.min(x, window.innerWidth - edge - width));
    top = Math.max(edge, Math.min(anchorRect.top, window.innerHeight - edge - height));
  }
  onMount(() => {
    const observer = new ResizeObserver(measure);
    if (rail) observer.observe(rail);
    if (node) observer.observe(node);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('mesa:stack-layout', measure);
    const frame = requestAnimationFrame(measure);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('mesa:stack-layout', measure);
    };
  });
  $effect(() => { void row.id; void rail; if (floating && node) requestAnimationFrame(measure); });
</script>

<section
  bind:this={node}
  class="inspection"
  class:floating
  style:left={floating ? `${left}px` : undefined}
  style:top={floating ? `${top}px` : undefined}
  aria-label={`Detalles de ${row.name}`}
  data-stack-entry-id={row.id}
  data-stack-callout
  data-placement={floating ? 'board' : 'rail'}
>
  <div class="inspection-title">
    <strong>{row.name}</strong>
    {#if row.isPending}<span class="pending">En anuncio</span>{/if}
  </div>
  <p>Fuente: {row.source?.name ?? row.name} · {row.kind} · Controla Jugador {row.controller + 1}{row.paid ? ` · ${row.paid} dato(s) de pago` : ''}</p>
  {#if row.description}<p class="description">{row.description}</p>{/if}
  {#if row.modes.length}<p>Modalidad elegida: {row.modes.join(', ')}</p>{/if}
  {#if row.revealed.length}<p data-stack-revealed>Reveladas: {row.revealed.join(', ')}</p>{/if}
  {#if row.targets.length}
    <div class="targets" aria-label="Objetivos publicados por Phase">
      <span class="target-label">Objetivos:</span>
      {#each row.targets as target, i (`${row.id}:${i}`)}
        {#if canInspect(target.target)}
          <button type="button" class="target" data-target-object-id={objectId(target.target)} onclick={() => inspect(target.target)} aria-label={`Inspeccionar objetivo ${target.label}`}>{target.label}</button>
        {:else}
          <span class="target">{target.label}</span>
        {/if}
      {/each}
    </div>
    <p class="change-note">Los objetivos pueden cambiar antes de resolver.</p>
  {/if}
  <button class="close-inspection" type="button" onclick={() => session.selectedStackEntryId = null}>Cerrar detalles</button>
</section>

<style>
  .inspection { display: grid; gap: .2rem; margin-top: .35rem; padding: .45rem .55rem; border-radius: 9px; border: 1px solid rgb(255 255 255 / 16%); background: rgb(12 18 30 / 97%); color: #f8fafc; font-size: .71rem; max-height: min(34dvh, 220px); overflow: auto; transform-origin: right center; animation: arrive 150ms ease-out; }
  .inspection.floating { position: fixed; z-index: calc(var(--z-action-rail, 56) + 1); box-sizing: border-box; width: min(260px, calc(100vw - 16px)); margin: 0; box-shadow: 0 10px 24px rgb(0 0 0 / 50%); }
  @keyframes arrive { from { opacity: 0; transform: scale(.94); } to { opacity: 1; transform: scale(1); } }
  @media (prefers-reduced-motion: reduce) { .inspection { animation: none; } }
  p { margin: 0; color: #cbd5e1; line-height: 1.35; }
  .description { color: #f8fafc; white-space: pre-wrap; }
  .inspection-title { display: flex; justify-content: space-between; gap: .3rem; }
  .pending { color: #fbbf24; font-size: .64rem; }
  .targets { display: flex; align-items: center; flex-wrap: wrap; gap: .25rem; }
  .target-label { color: #94a3b8; }
  .target { border: 1px solid rgb(167 139 250 / 55%); border-radius: 999px; padding: .12rem .45rem; color: #f5f3ff; background: rgb(139 92 246 / 22%); font-size: .68rem; }
  .change-note { font-size: .64rem; }
  .close-inspection { margin-top: .2rem; min-height: 28px; border: 0; background: transparent; color: #67e8f9; font-size: .7rem; text-decoration: underline; }
</style>
