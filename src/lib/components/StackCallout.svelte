<script lang="ts">
  import { onMount } from 'svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import { parseTarget } from '#lib/game/interaction.ts';
  import { isHidden } from '#lib/game/cards.ts';
  import type { GameObject } from '#lib/engine/types.ts';
  import type { StackRow } from '#lib/game/stackView.ts';
  import type { StackCalloutController } from '#lib/ui/stack-callout-controller.svelte.ts';

  let { row, floating = false, rail, callouts }: { row: StackRow; floating?: boolean; rail?: HTMLElement; callouts?: StackCalloutController } = $props();
  let node = $state<HTMLElement>();
  let left = $state(8);
  let top = $state(8);
  let bubbleWidth = $state(240);
  let contentMaxHeight = $state<number | null>(null);
  let tailAt = $state(24);
  let tailSide = $state<'left' | 'right' | 'top' | 'bottom'>('right');
  const objects = $derived(session.snapshot?.state.objects ?? {});
  // A focusout can run while the parent is withdrawing its selected row.
  const ability = $derived(!!row && row.type !== 'Spell');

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
  function close() {
    if (ability && callouts) {
      document.querySelector<HTMLButtonElement>(`.stack button[data-stack-entry-id="${row.id}"]`)?.focus({ preventScroll: true });
      callouts.dismiss(row.id);
    } else session.selectedStackEntryId = null;
  }

  // Fixed board layer escapes the rail's overflow. Measure the real panel,
  // keep the bubble in the viewport, and follow rail scroll/resize.
  function measure() {
    if (!floating || !rail || !node) return;
    const panel = rail.querySelector<HTMLElement>('.stack');
    if (!panel) return;
    const button = panel.querySelector<HTMLElement>(`button[data-stack-entry-id="${row.id}"]`);
    const anchor = button?.closest<HTMLElement>('li') ?? panel;
    const panelRect = panel.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    const edge = 8, gap = 10;
    const leftRoom = panelRect.left - edge - gap;
    const rightRoom = window.innerWidth - panelRect.right - edge - gap;
    const onLeft = leftRoom >= 160 || leftRoom >= rightRoom;
    const cardHeight = anchor.offsetHeight;
    const font = Math.max(10, Math.min(17, Math.max(11, Math.round(cardHeight * .036))) - 1) + 1;
    const preferred = Math.max(160, font * 20);
    const beside = Math.max(leftRoom, rightRoom) >= 160;
    const width = Math.max(0, Math.min(preferred, beside ? (onLeft ? leftRoom : rightRoom) : window.innerWidth - 2 * edge));
    bubbleWidth = width;
    const content = node.querySelector<HTMLElement>('.content');
    const naturalHeight = (content?.scrollHeight ?? node.offsetHeight) + 16;
    let height = Math.min(naturalHeight, window.innerHeight - 2 * edge);
    if (beside) {
      contentMaxHeight = null;
      const x = onLeft ? panelRect.left - gap - width : panelRect.right + gap;
      left = Math.max(edge, Math.min(x, window.innerWidth - edge - width));
      const step = parseFloat(getComputedStyle(anchor).getPropertyValue('--fan-step')) || 48;
      const anchorY = anchorRect.top + (row.isTop ? cardHeight / 4 : step / 2);
      top = Math.max(edge, Math.min(anchorY - 24, window.innerHeight - edge - height));
      tailAt = Math.max(16, Math.min(anchorY - top, height - 16));
      tailSide = onLeft ? 'right' : 'left';
    } else {
      // Phase falls back above or below the panel (then the card) when neither
      // side has room for a readable bubble, rather than squeezing the text.
      const anchorX = anchorRect.left + anchorRect.width / 2;
      left = Math.max(edge, Math.min(anchorX - width / 2, window.innerWidth - edge - width));
      const belowPanel = panelRect.bottom + gap;
      const dock = document.querySelector<HTMLElement>('.right-floating-dock')?.getBoundingClientRect();
      const bottom = dock && left < dock.right && left + width > dock.left && dock.top > belowPanel
        ? Math.min(window.innerHeight - edge, dock.top - gap) : window.innerHeight - edge;
      const belowRoom = Math.max(0, bottom - belowPanel);
      const aboveRoom = Math.max(0, panelRect.top - gap - edge);
      // On very narrow screens the action dock may occupy the only free
      // space below. Cap and scroll the bubble rather than cover the action.
      const below = belowRoom >= naturalHeight || (aboveRoom < naturalHeight && belowRoom >= aboveRoom);
      const room = below ? belowRoom : aboveRoom;
      if (room >= 64) {
        height = Math.min(height, room);
        contentMaxHeight = Math.max(48, height - 16);
        top = below ? belowPanel : panelRect.top - gap - height;
      } else {
        contentMaxHeight = null;
        top = Math.max(edge, Math.min(anchorRect.top - gap - height, window.innerHeight - edge - height));
      }
      tailAt = Math.max(16, Math.min(anchorX - left, width - 16));
      tailSide = below ? 'top' : 'bottom';
    }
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
  class:ability
  style:left={floating ? `${left}px` : undefined}
  style:top={floating ? `${top}px` : undefined}
  style:width={floating ? `${bubbleWidth}px` : undefined}
  style:--tail-at={`${tailAt}px`}
  data-tail-side={floating ? tailSide : undefined}
  aria-label={`Detalles de ${row.name}`}
  data-stack-entry-id={row.id}
  data-stack-callout
  data-placement={floating ? 'board' : 'rail'}
  onpointerenter={(event) => { if (ability && event.pointerType === 'mouse') callouts?.enter(row.id, false, false); }}
  onpointerleave={(event) => { if (ability && event.pointerType === 'mouse') callouts?.leave(row.id); }}
  onfocusin={() => { if (ability) callouts?.send({ type: 'focus', id: row.id }); }}
  onfocusout={(event) => {
    if (!ability) return;
    const next = event.relatedTarget;
    if (next instanceof Node && (event.currentTarget.contains(next) || (next instanceof Element && next.closest(`li:has(button[data-stack-entry-id="${row.id}"])`)))) return;
    callouts?.send({ type: 'blur', id: row.id });
  }}
>
  {#if floating && ability}<span class="tail" aria-hidden="true"></span>{/if}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex: capped content must be keyboard-scrollable -->
  <div class="content" style:max-height={contentMaxHeight !== null ? `${contentMaxHeight}px` : undefined} tabindex={contentMaxHeight !== null ? 0 : undefined}>
  <div class="inspection-title">
    <strong>{ability ? row.kind : row.name}</strong>
    {#if row.isPending}<span class="pending">En anuncio</span>{/if}
  </div>
  {#if !ability}<p>Fuente: {row.source?.name ?? row.name} · {row.kind} · Controla Jugador {row.controller + 1}{row.paid ? ` · ${row.paid} dato(s) de pago` : ''}</p>{/if}
  {#if row.description}<p class="description">{row.description}</p>{/if}
  {#if row.modes.length}<p>Modalidad elegida: {row.modes.join(', ')}</p>{/if}
  {#if ability && row.paid}<p class="paid">{row.paid} dato(s) de pago</p>{/if}
  {#if row.revealed.length}<p class:reveal-chip={ability} data-stack-revealed>Reveladas: {row.revealed.join(', ')}</p>{/if}
  {#if row.targets.length}
    <div class="targets" aria-label="Objetivos publicados por Phase">
      {#if !ability}<span class="target-label">Objetivos:</span>{/if}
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
  <button class="close-inspection" type="button" onclick={close}>Cerrar detalles</button>
  </div>
</section>

<style>
  .inspection { display: grid; gap: .2rem; margin-top: .35rem; padding: .45rem .55rem; border-radius: 9px; border: 1px solid rgb(255 255 255 / 16%); background: rgb(12 18 30 / 97%); color: #f8fafc; font-size: .71rem; max-height: min(34dvh, 220px); overflow: auto; transform-origin: right center; animation: arrive 150ms ease-out; }
  .inspection.floating { position: fixed; z-index: calc(var(--z-action-rail, 56) + 1); box-sizing: border-box; margin: 0; box-shadow: 0 10px 24px rgb(0 0 0 / 50%); }
  .content { display:grid; gap:.2rem; }
  .inspection.ability { gap:.25rem; padding:10px 12px 6px; border-color:rgb(196 181 253 / 55%); background:rgb(15 23 42 / 97%); font-size:12px; max-height:calc(100dvh - 16px); overflow:visible; }
  .ability .content { gap:.25rem; max-height:calc(100dvh - 32px); overflow:auto; }
  .ability .inspection-title { color:#d8b4fe; }
  .ability .reveal-chip, .ability .paid { justify-self:start; max-width:100%; padding:2px 6px; border-radius:4px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; background:#022c22; color:#d1fae5; font-size:10px; font-weight:700; }
  .ability .paid { background:#451a03; color:#fef3c7; }
  .ability .target { border-radius:4px; border-color:rgb(34 211 238 / 55%); background:#082f49; color:#ecfeff; }
  .ability .change-note { display:none; }
  .tail { position:absolute; width:12px; height:12px; top:calc(var(--tail-at) - 6px); transform:rotate(45deg); background:#0f172a; border-color:rgb(196 181 253 / 55%); pointer-events:none; }
  [data-tail-side='right'] .tail { right:-7px; border-top:1px solid; border-right:1px solid; }
  [data-tail-side='left'] .tail { left:-7px; border-bottom:1px solid; border-left:1px solid; }
  [data-tail-side='top'] .tail { top:-7px; left:calc(var(--tail-at) - 6px); border-top:1px solid; border-left:1px solid; }
  [data-tail-side='bottom'] .tail { top:auto; bottom:-7px; left:calc(var(--tail-at) - 6px); border-bottom:1px solid; border-right:1px solid; }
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
