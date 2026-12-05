<script lang="ts">
  /**
   * Phase-Svelte 1.0 Parabolic Player Hand (`PlayerHand.tsx` + `fanGeometry.ts`).
   *
   * Renders the viewer's hand as a bottom-anchored parabolic arc of full `5:7`
   * cards that tightens its overlap dynamically via `ResizeObserver` so even
   * 15–30+ cards fit inside any viewport (`320px` to `2560px`) with zero
   * horizontal page overflow and zero `78dvh` blocking sheet.
   *
   * Also surfaces Phase's playable Exile / Graveyard side-wing cards whenever
   * `snapshot.legal.by_object` publishes legal actions for non-hand cards owned
   * or controlled by the viewer (Impulse draw, Adventure, Flashback, Escape).
   */
  import { onMount } from 'svelte';
  import CardView from './CardView.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import { canSelectObject, objectSelectLabel } from '#lib/game/interaction.ts';
  import { sheetActions } from '#lib/game/handSheetActions.ts';
  import { computeHandFanGeometry } from '#lib/ui/fan-geometry.ts';
  import type { CardMeta, GameObject } from '#lib/engine/types.ts';

  let {
    objects,
    metas,
    title,
    focusId = null,
    onselect
  }: {
    objects: GameObject[];
    metas: Record<string, CardMeta>;
    title: string;
    focusId?: number | null;
    onselect?: (id: number) => void;
  } = $props();

  let containerEl = $state<HTMLElement | undefined>();
  // Avoid rendering a desktop-width fan before ResizeObserver measures a phone.
  let containerWidth = $state(typeof window === 'undefined' ? 320 : window.innerWidth);
  let viewportHeight = $state(860);
  let hoveredId = $state<number | null>(null);

  onMount(() => {
    const sync = () => {
      if (containerEl) {
        const w = containerEl.getBoundingClientRect().width;
        if (w > 0) containerWidth = w;
      }
      viewportHeight = window.innerHeight;
    };
    sync();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    if (containerEl) ro?.observe(containerEl);
    window.addEventListener('resize', sync);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', sync);
    };
  });

  const s = $derived(session.snapshot);
  const compactViewport = $derived(containerWidth <= 680 || viewportHeight <= 560);

  // Cards castable/activatable from Exile or Graveyard (Adventure, Impulse, Flashback, Escape)
  const wingCards = $derived.by(() => {
    if (!s) return [] as GameObject[];
    const viewer = s.viewer;
    const handIds = new Set(objects.map((o) => o.id));
    const list: GameObject[] = [];
    for (const [idStr, acts] of Object.entries(s.legal.by_object ?? {})) {
      if (!acts?.length) continue;
      const id = Number(idStr);
      if (handIds.has(id)) continue;
      const obj = s.state.objects[idStr];
      if (!obj) continue;
      if (obj.zone === 'Exile' || obj.zone === 'Graveyard') {
        if (obj.owner === viewer || obj.controller === viewer || acts.length > 0) {
          list.push(obj);
        }
      }
    }
    return list;
  });

  const wingReservePx = $derived(wingCards.length > 0 ? Math.min(200, wingCards.length * (compactViewport ? 62 : 84) + 18) : 0);
  const layout = $derived(
    computeHandFanGeometry({
      count: objects.length,
      containerWidth: Math.max(180, containerWidth - wingReservePx),
      compactViewport,
      userScale: session.cardScale
    })
  );
  // In a packed fan the exposed strip can be only a few pixels wide. Keep
  // each card independently targetable rather than forcing precision taps.
  const scrollHand = $derived(objects.length > 1 && (layout.stepPx < 44 || layout.cardWidth < 44));
  const scrollCardWidth = $derived(Math.round((compactViewport ? 72 : 96) * Math.min(1.2, Math.max(0.8, session.cardScale))));
  const selectedChoices = $derived(s && session.selected !== null ? sheetActions(s, session.selected).choices.length : 0);
  // Reserve space inside the horizontal scroller for the selected card's
  // actions; overflow-x establishes vertical clipping too in browsers.
  const scrollTrayReserve = $derived(Math.max(48, Math.min(200, selectedChoices * 47 + 12)));

  function metaFor(obj: GameObject): CardMeta | undefined {
    return metas[obj.printed_ref?.oracle_id ?? ''] ?? metas[obj.name.toLowerCase()];
  }

  function cardPlayable(id: number): boolean {
    if (!s) return false;
    return sheetActions(s, id).choices.length > 0 || canSelectObject(s, id);
  }
</script>

<section
  bind:this={containerEl}
  class="hand-zone"
  class:compact-hand={compactViewport}
  aria-label={title}
>
  <h2 class="sr-only">{title} ({objects.length})</h2>

  <div class="hand-stage">
    {#if objects.length === 0}
      <p class="empty-hand">Mano vacía</p>
    {:else}
      <div
        class="hand-scroll"
        class:fan={!scrollHand}
        class:scrollable={scrollHand}
        style:width={scrollHand ? '100%' : `${layout.totalWidth}px`}
        style:height={`${scrollHand ? Math.round(scrollCardWidth * 7 / 5) + scrollTrayReserve : layout.cardHeight + (compactViewport ? 10 : 18)}px`}
        style:--card-w={`${scrollHand ? scrollCardWidth : layout.cardWidth}px`}
      >
        {#each objects as obj, i (obj.id)}
          {@const pose = layout.poses[i]}
          {@const isSelected = session.selected === obj.id || session.choosing.includes(obj.id)}
          {@const isLifted = hoveredId === obj.id || isSelected || focusId === obj.id}
          {@const acts = s && session.selected === obj.id ? sheetActions(s, obj.id) : null}
          <div
            class="hand-card"
            class:lifted={isLifted}
            role="presentation"
            style:left={scrollHand ? undefined : `${(layout.totalWidth - layout.cardWidth) / 2 + (pose?.xPx ?? 0)}px`}
            style:--fan-y={`${pose?.yArcPx ?? 0}px`}
            style:--fan-rot={`${pose?.angleDeg ?? 0}deg`}
            style:z-index={isLifted ? 60 : i + 1}
            onpointerenter={() => { hoveredId = obj.id; }}
            onpointerleave={() => { if (hoveredId === obj.id) hoveredId = null; }}
          >
            {#if acts && acts.choices.length > 0 && !onselect}
              <div class="quick-cast-tray" role="group" aria-label={`Acciones rápidas de ${obj.name}`}>
                {#each acts.choices as choice, ci (ci)}
                  <button
                    type="button"
                    class="quick-cast-pill"
                    data-action-kind={choice.kind}
                    disabled={session.busy}
                    onclick={(e) => { e.stopPropagation(); void session.dispatch(choice.action); }}
                  >
                    {choice.label}
                  </button>
                {/each}
              </div>
            {/if}

            <CardView
              object={obj}
              meta={metaFor(obj)}
              variant="full"
              playable={cardPlayable(obj.id)}
              selected={isSelected}
              targetable={canSelectObject(s, obj.id)}
              selectLabel={objectSelectLabel(s, obj.id)}
              highlight={focusId === obj.id}
              onselect={(id) => (onselect ? onselect(id) : session.selectObject(id))}
              oninspect={(id) => { session.inspect = id; }}
            />
          </div>
        {/each}
      </div>
    {/if}

    {#if wingCards.length > 0}
      <div class="playable-wing" role="group" aria-label="Jugables desde exilio o cementerio">
        {#each wingCards as wObj (wObj.id)}
          {@const wSelected = session.selected === wObj.id}
          <div class="wing-card" style:--card-w={`${Math.round(layout.cardWidth * 0.84)}px`}>
            <span class="wing-tag">{wObj.zone === 'Exile' ? 'Exilio' : 'Cem.'}</span>
            <CardView
              object={wObj}
              meta={metaFor(wObj)}
              variant="full"
              playable
              selected={wSelected}
              onselect={(id) => (onselect ? onselect(id) : session.selectObject(id))}
              oninspect={(id) => { session.inspect = id; }}
            />
          </div>
        {/each}
      </div>
    {/if}
  </div>
</section>

<style>
  .hand-zone {
    position: relative;
    width: 100%;
    display: flex;
    justify-content: center;
    align-items: flex-end;
    padding: 0 8px 2px;
    overflow-x: clip;
    overflow-y: visible;
    pointer-events: none;
  }

  .hand-stage {
    display: flex;
    width: 100%;
    align-items: flex-end;
    justify-content: center;
    gap: 12px;
    max-width: 100%;
    pointer-events: none;
  }

  .empty-hand {
    margin: 0 0 6px;
    padding: 3px 12px;
    border-radius: 999px;
    background: rgb(10 15 24 / 72%);
    border: 1px solid rgb(255 255 255 / 12%);
    color: #94a3b8;
    font-size: 0.72rem;
    pointer-events: auto;
  }

  .hand-scroll.fan {
    position: relative;
    flex: 0 0 auto;
    pointer-events: none;
  }

  .hand-scroll.scrollable {
    display: flex;
    flex: 1 1 auto;
    align-items: flex-end;
    gap: 6px;
    min-width: 0;
    padding: 0 4px 2px;
    overflow-x: auto;
    overflow-y: hidden;
    overscroll-behavior-x: contain;
    touch-action: pan-x pan-y;
    pointer-events: auto;
  }

  .hand-card {
    position: absolute;
    bottom: -14px;
    transform: translateY(var(--fan-y, 0px)) rotate(var(--fan-rot, 0deg));
    transform-origin: 50% 115%;
    transition: transform 140ms cubic-bezier(0.2, 0.85, 0.25, 1);
    pointer-events: auto;
  }

  .compact-hand .hand-card {
    /* Keep the bottom of the fanned cards on screen on a phone. */
    bottom: 10px;
  }

  .hand-card:hover,
  .hand-card:focus-within,
  .hand-card.lifted {
    transform: translateY(-22px) rotate(0deg) scale(1.14);
    z-index: 60 !important;
  }

  .compact-hand .hand-card:hover,
  .compact-hand .hand-card:focus-within,
  .compact-hand .hand-card.lifted {
    transform: translateY(-16px) rotate(0deg) scale(1.16);
  }

  .scrollable .hand-card,
  .scrollable .hand-card:hover,
  .scrollable .hand-card:focus-within,
  .scrollable .hand-card.lifted {
    position: relative;
    flex: 0 0 var(--card-w);
    bottom: 0;
    transform: none;
  }

  .quick-cast-tray {
    position: absolute;
    bottom: calc(100% + 6px);
    left: 50%;
    transform: translateX(-50%);
    z-index: 70;
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: max-content;
  }

  .quick-cast-pill {
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid #67e8f9;
    background: linear-gradient(180deg, #0e7490, #155e75);
    color: #ecfeff;
    font-size: 0.7rem;
    font-weight: 750;
    box-shadow: 0 6px 16px rgb(0 0 0 / 65%);
    white-space: nowrap;
  }
  .scrollable .quick-cast-tray {
    max-height: 194px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  @media (pointer: coarse) {
    .quick-cast-pill { min-height: 44px; }
  }
  .quick-cast-pill:hover:not(:disabled) {
    background: linear-gradient(180deg, #0891b2, #0e7490);
  }

  .playable-wing {
    display: inline-flex;
    align-items: flex-end;
    gap: 6px;
    padding: 4px 6px 2px;
    border-radius: 10px 10px 4px 4px;
    background: rgb(15 23 42 / 76%);
    border: 1px dashed rgb(167 139 250 / 48%);
    pointer-events: auto;
  }
  .wing-card {
    position: relative;
  }
  .wing-tag {
    position: absolute;
    top: -8px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 8;
    padding: 0 5px;
    border-radius: 999px;
    background: #4c1d95;
    border: 1px solid #c4b5fd;
    color: #f5f3ff;
    font-size: 0.54rem;
    font-weight: 700;
  }
</style>
