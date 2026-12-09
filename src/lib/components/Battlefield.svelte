<script lang="ts">
  /**
   * Phase-Svelte 1.0 Battlefield (`PlayerArea.tsx` + `BattlefieldRow.tsx`).
   *
   * Symmetric two-row arena layout per player:
   * - Opponent (`side="opponent"`): Back row (`lands` + `support`) on top,
   *   Front row (`creatures`) facing the center combat horizon.
   * - Player (`side="player"`): Front row (`creatures`) facing the center
   *   combat horizon, Back row (`lands` + `support`) above the HUD/hand.
   *
   * PlayerArea's flex bands and measured BattlefieldRow sizing are kept
   * separate: middle-row paint clearance does not consume a HUD column.
   */
  import { onMount, type Snippet } from 'svelte';
  import BoardCard from './BoardCard.svelte';
  import PhaseCollapsedPermanent from './PhaseCollapsedPermanent.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import {
    phaseCreatureSizing
  } from '#lib/ui/board-sizing.ts';
  import type { CardMeta, GameObject } from '#lib/engine/types.ts';
  import { phaseGroupByName, phaseGroupMode, phaseGroupStagger, phasePartitionByType, type BattlefieldRow, type CounterDisplays, type PhaseGroup } from '#lib/ui/phase-battlefield.ts';

  let {
    objects,
    metas,
    owner,
    label,
    side = 'player',
    focusId = null,
    hud,
    onselect
  }: {
    objects: GameObject[];
    metas: Record<string, CardMeta>;
    owner: number;
    label: string;
    side?: 'player' | 'opponent';
    focusId?: number | null;
    hud?: Snippet;
    onselect?: (id: number) => void;
  } = $props();

  let sectionEl = $state<HTMLElement | undefined>();
  let frontEl = $state<HTMLElement | undefined>();
  let frontRowEl = $state<HTMLElement | undefined>();
  let middleScrollEl = $state<HTMLElement | undefined>();
  let middleContentEl = $state<HTMLElement | undefined>();
  let frontOverflows = $state(false);
  let middleOverflows = $state(false);
  let frontW = $state(960);
  let frontH = $state(210);
  let viewportW = $state(1024);
  let viewportH = $state(768);
  // Phase keys expansion by the first object identity, not the changing
  // characteristics used to group it (tap, counters, damage, and so on).
  let expandedIds = $state<Set<number>>(new Set());

  onMount(() => {
    const sync = () => {
      viewportW = window.innerWidth; viewportH = window.innerHeight;
      if (!sectionEl) return;
      if (frontEl) {
        const front = frontEl.getBoundingClientRect();
        if (front.width > 0) frontW = Math.max(1, front.width - 16);
        if (front.height > 0) frontH = front.height;
        if (frontRowEl) frontOverflows = frontRowEl.scrollHeight > frontEl.clientHeight + 1;
      }
    };
    sync();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    if (sectionEl) ro?.observe(sectionEl);
    if (frontEl) ro?.observe(frontEl);
    window.addEventListener('resize', sync);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', sync);
    };
  });

  $effect(() => {
    const row = frontRowEl, band = frontEl;
    if (!row || !band || typeof ResizeObserver === 'undefined') return;
    const measure = () => { frontOverflows = row.scrollHeight > band.clientHeight + 1; };
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    measure();
    return () => observer.disconnect();
  });

  // Middle rows may be constrained by the creature band. Expose the actual
  // scrollport to keyboard users only when it really clips content, including
  // after a group expands or the viewport changes.
  $effect(() => {
    const port = middleScrollEl, content = middleContentEl;
    if (!port || !content || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const overflow = getComputedStyle(port).overflowY;
      middleOverflows = (overflow === 'auto' || overflow === 'scroll') && port.scrollHeight > port.clientHeight + 1;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(port); observer.observe(content);
    measure();
    return () => observer.disconnect();
  });

  const allById = $derived.by(() => {
    const map = new Map<number, GameObject>();
    for (const o of objects) map.set(o.id, o);
    const snapObjs = session.snapshot?.state.objects;
    if (snapObjs) {
      for (const o of Object.values(snapObjs)) {
        if (!map.has(o.id)) map.set(o.id, o);
      }
    }
    return map;
  });

  const attachmentsByHost = $derived.by(() => {
    const map = new Map<number, GameObject[]>();
    for (const o of allById.values()) {
      if (o.zone === 'Battlefield' && typeof o.attached_to === 'number' && allById.has(o.attached_to) &&
        o.card_types?.subtypes?.some(t => ['Aura', 'Equipment', 'Fortification'].includes(t))) {
        const list = map.get(o.attached_to) ?? [];
        list.push(o);
        map.set(o.attached_to, list);
      }
    }
    return map;
  });

  // Top-level battlefield permanents controlled by `owner` (excluding attached Auras/Equipment).
  const mine = $derived(
    objects.filter(
      (o) =>
        o.controller === owner &&
        !(typeof o.attached_to === 'number' && allById.has(o.attached_to) &&
          o.card_types?.subtypes?.some(t => ['Aura', 'Equipment', 'Fortification'].includes(t)))
    )
  );

  // Phase groups by engine-published characteristics first; render mode is a
  // separate decision and never removes an engine identity from the group.
  const groupOptions = $derived.by(() => {
    const s = session.snapshot;
    const ring = s?.state.ring_bearer ?? {};
    return {
      ringBearers: new Set(Object.values(ring).filter((id): id is number => typeof id === 'number')),
      unbounded: new Set((s?.derived.unbounded_pile ?? []) as number[]),
      counterDisplay: s?.derived.counter_display as CounterDisplays | undefined
    };
  });
  const partition = $derived(phasePartitionByType(mine));
  const creatureGroups = $derived(phaseGroupByName(partition.creatures, groupOptions));
  const landGroups = $derived(phaseGroupByName(partition.lands, groupOptions));
  // Phase builds each partition independently, then appends planeswalkers to
  // the support cluster. Keep other permanents in their own outer row.
  const supportGroups = $derived([...phaseGroupByName(partition.support, groupOptions), ...phaseGroupByName(partition.planeswalkers, groupOptions)]);
  const otherGroups = $derived(phaseGroupByName(partition.other, groupOptions));

  // Like BattlefieldRow's Phase cleanup, forget expansion when its leading
  // permanent is no longer the first identity of any current group.
  $effect(() => {
    const current = new Set([...creatureGroups, ...landGroups, ...supportGroups, ...otherGroups].map(g => g.primary.id));
    const remaining = [...expandedIds].filter(id => current.has(id));
    if (remaining.length !== expandedIds.size) expandedIds = new Set(remaining);
  });

  function mode(group: PhaseGroup, row: BattlefieldRow) {
    const waiting = session.snapshot?.state.waiting_for;
    const targets = waiting?.type === 'DeclareBlockers' ? Object.values(waiting.data?.valid_block_targets ?? {}).flat() : [];
    const blockable = row === 'creatures' && group.members.some(o => targets.includes(o.id));
    return phaseGroupMode(group.members.length, expandedIds.has(group.primary.id), blockable);
  }
  function slots(groups: PhaseGroup[], row: BattlefieldRow) {
    return groups.reduce((n, g) => n + (mode(g, row) === 'expanded' ? g.members.length : 1), 0);
  }
  function staggerWidth(groups: PhaseGroup[], row: BattlefieldRow) {
    return groups.reduce((n, g) => n + (mode(g, row) === 'staggered' ? (g.members.length - 1) * phaseGroupStagger(row) : 0), 0);
  }

  const compactHeight = $derived(viewportH < 500);
  // Reserve a second row only when the readable floor cannot fit horizontally.
  // A height-derived wrap flag would itself change the flex height and can
  // alternate between one and two rows on every ResizeObserver delivery.
  const frontWidthWrap = $derived.by(() => {
    const count = slots(creatureGroups, 'creatures');
    const slotWidth = creatureGroups.reduce((n, g) => n + (mode(g, 'creatures') === 'expanded' ? g.members.length : 1) * (g.primary.merge_kind === 'Meld' ? 1.4 : 1), 0);
    const available = frontW - (side === 'player' && viewportW < 1024 && viewportW > viewportH && compactHeight && creatureGroups.some(g => expandedIds.has(g.primary.id)) ? Math.min(272, viewportW - 24) : 0);
    return slotWidth * (compactHeight ? 56 : 80) * 4 / 3 + Math.max(0, count - 1) * 8 + staggerWidth(creatureGroups, 'creatures') > available;
  });
  const frontScrollable = $derived(frontWidthWrap || creatureGroups.some(g => mode(g, 'creatures') === 'expanded'));
  // BattlefieldRow measures the full flex creature band, not a guessed half
  // of PlayerArea. Its card height is derived from that actual available box.
  const frontSizing = $derived(phaseCreatureSizing({
    // The same compact rail width as the CSS track below. Compute from the
    // stable parent instead of observing the child: measuring the child made
    // the row and the flex band's overflow alternate indefinitely.
    width: Math.max(1, frontW - (side === 'player' && viewportW < 1024 && viewportW > viewportH && compactHeight && creatureGroups.some(g => expandedIds.has(g.primary.id)) ? Math.min(272, viewportW - 24) : 0)), height: frontH,
    slots: slots(creatureGroups, 'creatures'),
    staggerWidth: staggerWidth(creatureGroups, 'creatures'),
    slotWidth: creatureGroups.reduce((n, g) => n + (mode(g, 'creatures') === 'expanded' ? g.members.length : 1) * (g.primary.merge_kind === 'Meld' ? 1.4 : 1), 0),
    tallestScale: creatureGroups.some(g => g.primary.merge_kind === 'Meld') ? 1.4 : 1,
    viewportWidth: viewportW, viewportHeight: viewportH
  }));

  // A tilted creature's painted bounds exceed its unrotated flex slot. Reserve
  // that exact 17-degree envelope at both edges so it cannot cross the seat
  // boundary, without shifting rows with no tilted members.
  const frontTapClearance = $derived(creatureGroups.some(g => g.members.some(o => o.tapped))
    ? Math.max(0, (frontSizing.tileWidth * Math.sin(17 * Math.PI / 180) + frontSizing.tileHeight * Math.cos(17 * Math.PI / 180) - frontSizing.tileHeight) / 2)
    : 0);

  // PlayerArea.zoneStyle: separate counts/scales for land and support tracks,
  // using the same responsive --art-crop-base as Phase, not a lane budget.
  const artBase = $derived.by(() => {
    const w = viewportW, h = viewportH;
    const clamp = (min:number, value:number, max:number) => Math.max(min, Math.min(value,max));
    if (w / h <= 10 / 11) return w >= 900 ? clamp(84, .0775*w, 116) : clamp(84, .11*w, 120);
    if (w >= 1200) return Math.max(clamp(104, (.082*w+.155*h)/2, 160), Math.min(.1482*h,.0833*w));
    if (w >= 768) return clamp(100, (.088*w+.15*h)/2, 156);
    return clamp(96, (.10*w+.14*h)/2, 152);
  });
  function middleSizing(count:number, base:number) {
    const scale = count <= 3 ? base : Math.max(.35, base / Math.sqrt(1 + (count - 3)*.2));
    // Phase shrinks its compact-height middle row to 0.42; on a phone in
    // landscape that can produce 42–51px cards. Keep a readable 70px floor;
    // overflow belongs to the row's scrollport rather than to the next band.
    const width = Math.max(70, artBase * session.cardScale * scale);
    return {tileWidth: width, tileHeight: width * .85, gap: 8, attachmentPeekPx: 20};
  }
  const landSizing = $derived(middleSizing(landGroups.length, compactHeight ? .42 : .82));
  const supportSizing = $derived(middleSizing(supportGroups.length, compactHeight ? .42 : .92));
  const otherSizing = $derived(middleSizing(otherGroups.length, compactHeight ? .42 : .92));

  // OpponentPaintRow reserves the full swept MTGA tap envelope and badge
  // outsets, before the row wraps within its half of the middle band.
  function paintPadding(groups: PhaseGroup[], width: number, height: number) {
    if (!groups.length || side !== 'opponent') return {block: 0, inline: 0};
    const springOvershoot = 1 + Math.exp(-Math.PI * 20 / Math.sqrt(4 * 300 - 20 ** 2));
    const sweep = Math.min(Math.PI / 2, (compactHeight ? 12 : 17) * Math.PI / 180 * springOvershoot);
    const blockAngle = Math.min(sweep, Math.atan2(width, height));
    const inlineAngle = Math.min(sweep, Math.atan2(height, width));
    const badge = groups.some(g => g.members.length >= 5) ? 20 : 0;
    return {
      block: Math.max(0, (width*Math.sin(blockAngle) + height*Math.cos(blockAngle) - height)/2) + badge,
      inline: Math.max(8, Math.max(0, (height*Math.sin(inlineAngle) + width*Math.cos(inlineAngle) - width)/2) + badge)
    };
  }
  const landPaint = $derived(paintPadding(landGroups,landSizing.tileWidth,landSizing.tileHeight));
  const supportPaint = $derived(paintPadding(supportGroups,supportSizing.tileWidth,supportSizing.tileHeight));

  function metaFor(obj: GameObject): CardMeta | undefined {
    return metas[obj.printed_ref?.oracle_id ?? ''] ?? metas[obj.name.toLowerCase()];
  }

  function toggleGroup(id: number) {
    const next = new Set(expandedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    expandedIds = next;
  }
</script>

<section
  bind:this={sectionEl}
  class="battlefield"
  class:opponent-side={side === 'opponent'}
  class:player-side={side === 'player'}
  class:front-overflows={frontScrollable && frontOverflows}
  class:front-width-wrap={frontWidthWrap}
  class:front-scrollable={frontScrollable}
  style:--front-readable-height={`${frontSizing.tileHeight + 8 + 2 * frontTapClearance}px`}
  style:--front-tap-clearance={`${frontTapClearance}px`}
  aria-label={label}
  data-side={side}
>
  <h2 class="sr-only">{label} ({mine.length})</h2>

  {#snippet renderGroupList(groups: PhaseGroup[], peekPx: number, row: BattlefieldRow)}
    {#each groups as group (group.primary.id)}
      {@const renderMode = mode(group, row)}
      <div class="group-cell" class:staggered={renderMode === 'staggered'} class:expanded={renderMode === 'expanded'}
        data-phase-group-mode={renderMode} data-group-ids={group.members.map(o => o.id).join(' ')}
        style:--stagger={`${phaseGroupStagger(row)}px`}
        style:--extra={`${renderMode === 'staggered' ? (group.members.length - 1) * phaseGroupStagger(row) : 0}px`}>
        {#if renderMode === 'staggered' || renderMode === 'expanded'}
          {#each group.members as member, i (member.id)}
            <div class="group-member" style:--member-index={i} style:z-index={i + 1}>
              <BoardCard object={member} meta={metaFor(member)} attachments={attachmentsByHost.get(member.id) ?? []}
                {metas} variant="tile" attachmentPeekPx={peekPx} highlight={focusId === member.id} {onselect} />
            </div>
          {/each}
        {:else if renderMode === 'collapsed'}
          <PhaseCollapsedPermanent {group} {metas} meta={metaFor(group.primary)} attachments={attachmentsByHost.get(group.primary.id) ?? []}
            {peekPx} highlight={focusId === group.primary.id} onexpand={() => toggleGroup(group.primary.id)} {onselect} />
        {:else}
          <BoardCard object={group.primary} meta={metaFor(group.primary)} attachments={attachmentsByHost.get(group.primary.id) ?? []}
            {metas} variant="tile" attachmentPeekPx={peekPx} highlight={focusId === group.primary.id} {onselect} />
        {/if}
        {#if group.members.length > 1 && renderMode !== 'collapsed'}
          <button type="button" class="group-toggle"
            aria-expanded={renderMode === 'expanded'} aria-label={`${renderMode === 'expanded' ? 'Agrupar' : 'Expandir grupo'} ${group.primary.name} ${group.unbounded ? '∞' : group.members.length}`}
            aria-describedby={`pile-size-${group.primary.id}`}
            onclick={() => toggleGroup(group.primary.id)}>
            <span aria-hidden="true">{group.unbounded ? '∞' : group.members.length}</span>
            <span class="sr-only" id={`pile-size-${group.primary.id}`}>{group.unbounded ? 'Cantidad ilimitada' : `${group.members.length} permanentes`}</span>
          </button>
        {:else if group.unbounded && renderMode === 'single'}
          <span class="group-toggle" aria-label="Cantidad ilimitada">∞</span>
        {/if}
      </div>
    {/each}
  {/snippet}

  {#snippet frontRow()}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex: keyboard users must be able to scroll an overflowing region. -->
    <div class="front-band" bind:this={frontEl} tabindex={frontScrollable && frontOverflows ? 0 : undefined}
      role={frontScrollable && frontOverflows ? 'region' : undefined} aria-label={frontScrollable && frontOverflows ? `Criaturas de ${label}, desplazable` : undefined}>
    {#if creatureGroups.length > 0}
      <div
        class="row front-row" class:multi-row={frontSizing.wrap} bind:this={frontRowEl}
        aria-label="Criaturas"
        data-zone="creatures"
        style:--tile-w={`${frontSizing.tileWidth}px`}
        style:--tile-h={`${frontSizing.tileHeight}px`}
        style:--row-gap={`${frontSizing.gap}px`}
      >
        {@render renderGroupList(creatureGroups, frontSizing.attachmentPeekPx, 'creatures')}
      </div>
    {:else}
      <div class="row front-row is-empty" data-zone="creatures" aria-hidden="true"></div>
    {/if}
    </div>
  {/snippet}

  {#snippet backRow()}
    <div class="middle-anchor">
      <!-- svelte-ignore a11y_no_noninteractive_tabindex: an overflowing middle row must be scrollable by keyboard. -->
      <div class="middle-scroll" bind:this={middleScrollEl} tabindex={middleOverflows ? 0 : undefined}
        role={middleOverflows ? 'region' : undefined} aria-label={middleOverflows ? `Tierras y permanentes de ${label}, desplazable` : undefined}>
      <div class="back-lanes" data-zone="middle" bind:this={middleContentEl}>
        <div class="middle-cell land-cell">
          {#if landGroups.length}
            <div class="paint-row" style:padding-block={`${landPaint.block}px`} style:padding-inline={`${landPaint.inline}px`}>
              <div class="row back-cluster" aria-label="Tierras" data-zone="lands"
                style:--tile-w={`${landSizing.tileWidth}px`} style:--tile-h={`${landSizing.tileHeight}px`} style:--row-gap="8px">
                {@render renderGroupList(landGroups, landSizing.attachmentPeekPx, 'lands')}
              </div>
            </div>
          {/if}
        </div>
        <div class="middle-cell support-cell">
          {#if supportGroups.length}
            <div class="paint-row" style:padding-block={`${supportPaint.block}px`} style:padding-inline={`${supportPaint.inline}px`}>
              <div class="row back-cluster" aria-label="Otros permanentes" data-zone="support"
                style:--tile-w={`${supportSizing.tileWidth}px`} style:--tile-h={`${supportSizing.tileHeight}px`} style:--row-gap="8px">
                {@render renderGroupList(supportGroups, supportSizing.attachmentPeekPx, 'support')}
              </div>
            </div>
          {/if}
        </div>
        <div class="command-cell" aria-hidden="true"></div>
      </div>
      </div>
      {#if hud}<div class="hud-band">{@render hud()}</div>{/if}
    </div>
  {/snippet}

  {#if side === 'opponent'}
    {#if otherGroups.length}
      <div class="row other-row" aria-label="Otros permanentes" data-zone="other" style:--tile-w={`${otherSizing.tileWidth}px`} style:--tile-h={`${otherSizing.tileHeight}px`} style:--row-gap={`${otherSizing.gap}px`}>
        {@render renderGroupList(otherGroups, otherSizing.attachmentPeekPx, 'other')}
      </div>
    {/if}
    {@render backRow()}
    {@render frontRow()}
  {:else}
    {@render frontRow()}
    {@render backRow()}
    {#if otherGroups.length}
      <div class="row other-row" aria-label="Otros permanentes" data-zone="other" style:--tile-w={`${otherSizing.tileWidth}px`} style:--tile-h={`${otherSizing.tileHeight}px`} style:--row-gap={`${otherSizing.gap}px`}>
        {@render renderGroupList(otherGroups, otherSizing.attachmentPeekPx, 'other')}
      </div>
    {/if}
  {/if}
</section>

<style>
  /* PlayerArea: mirrored row order, flex creature band and a zero-footprint
     HUD anchored to the middle row. The HUD is not a third grid column. */
  .battlefield {
    position: relative; width: 100%; height: 100%; min-height: 0; min-width: 0;
    display: flex; flex-direction: column; gap: 8px; padding: 4px 4px 32px;
    overflow: visible;
  }
  .battlefield.opponent-side { padding: 4px; justify-content: flex-end; }
  .battlefield:has(:global(.seat-zones[open])) { z-index: 30; }
  /* The scrollport's geometry must not depend on its own overflow flag.
     Otherwise growing the band clears the flag, shrinking it makes it overflow
     again, and rows oscillate every frame. The measured flag controls
     keyboard/region affordances and opponent content alignment, not the
     band's minimum layout budget. */
  /* Phase's ordinary creature band is overflow-visible: group badges and
     combat adornments are deliberately painted outside their card bounds.
     Scrolling is needed for our currently wrapped dense-row fallback only;
     clipping every ordinary row made even its expansion control inaccessible. */
  .front-band { flex: 1 1 0%; min-height: min(50%, var(--front-readable-height)); min-width: 0;
    padding: var(--front-tap-clearance) 8px; overflow: visible; }
  .front-scrollable .front-band { overflow: auto; overscroll-behavior: contain; }
  .opponent-side .front-band { display: flex; align-items: flex-end; }
  /* Phase gives the creature band priority when a row must wrap. Reserve up to
     two readable rows before sharing the remainder with lands/support, then
     scroll rather than paint across the other seat. The reservation depends on
     wrapping, not on the overflow measurement, avoiding resize oscillation. */
  .battlefield.front-width-wrap .front-band {
    min-height: min(65%, calc(2 * var(--front-readable-height) + 12px));
  }
  .front-overflows.opponent-side .front-band { align-items: flex-start; }
  /* Clip only the scrollport, never its sibling HUD: the HUD is positioned
     outside the middle band just as in Phase and must remain visible/hittable
     when dense creature rows constrain that band. */
  .middle-anchor { flex: 0 1 auto; min-height: 0; }
  .middle-scroll { max-height: 100%; overflow-y: auto; overscroll-behavior: contain; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--row-gap, 8px); min-width: 0; }
  .front-row { justify-content: center; align-items: flex-end; flex-wrap: nowrap; width: 100%; }
  .front-row.multi-row { flex-wrap: wrap; row-gap: 12px; }
  .middle-anchor { position: relative; }
  .opponent-side .middle-anchor { display: flex; flex-direction: column; max-height: 50%; }
  .opponent-side .middle-scroll { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  .paint-row { min-width: 0; }
  .opponent-side .paint-row { width: 100%; }
  .command-cell { flex: 0 0 auto; padding-right: 8px; align-self: center; }
  .back-lanes { display: flex; min-width: 0; min-height: 0; align-items: stretch; justify-content: space-between; gap: 8px; }
  .middle-cell { flex: 1 1 0%; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; align-content: center; gap: 8px; }
  .land-cell { justify-content: flex-start; padding-left: 8px; }
  .support-cell { justify-content: flex-end; }
  .back-cluster { min-width: 0; min-height: calc(var(--tile-h) + 8px); }
  .support-cell .back-cluster { justify-content: flex-end; }
  .hud-band { position: absolute; left: 50%; top: 165%; transform: translate(-50%, -100%); z-index: calc(var(--z-hand, 30) + 2); }
  .opponent-side .hud-band { top: auto; bottom: 130%; transform: translate(-50%, 100%); }
  /* PlayerArea's Tailwind translate utilities and the portrait HUD transform
     are separate CSS transform properties in Phase; both contribute. */
  @media (width < 64rem) and (orientation: portrait) {
    .player-side .hud-band { translate: -50% -100%; transform: translate(calc(-50% + 1.125rem), calc(-100% - .5rem)); }
  }
  @media (width < 64rem) and (orientation: portrait) and (max-aspect-ratio: 10/11) {
    .player-side .hud-band { transform: translate(calc(-50% + 1.5rem), calc(-100% - 1.25rem)); }
  }
  @media (width < 64rem) and (orientation: portrait) and (max-height: 500px) {
    .player-side .hud-band { transform: translate(calc(-50% + .75rem), calc(-100% - .25rem)); }
  }
  .other-row { justify-content: flex-end; }
  @media (width < 64rem) and (max-height: 499px) and (orientation: landscape) {
    .player-side .front-row:has(.group-cell.expanded) { width: calc(100% - 272px); }
  }
  @media (max-height: 499px) {
    .battlefield { gap: 2px; padding: 0 4px 2px; }
    .battlefield.opponent-side { padding: 0 4px; }
    .opponent-side .middle-anchor { max-height: 40%; }
    .middle-cell { flex-wrap: nowrap; }
  }

  .group-cell { position: relative; display: inline-flex; align-items: end; flex: 0 0 auto; }
  .group-cell.staggered { width: calc(var(--tile-w, 108px) + var(--extra)); height: var(--tile-h, 96px); }
  .group-member { display: flex; }
  .staggered .group-member { position: absolute; top: 0; left: calc(var(--member-index) * var(--stagger)); }
  .group-cell.expanded { flex: 0 1 auto; max-width: 100%; flex-wrap: wrap; gap: 4px; }
  .group-toggle { position: absolute; left: 4px; top: 4px; z-index: 30; display: grid; place-items: center;
    width: 20px; height: 20px; padding: 0; border-radius: 50%; background: rgb(0 0 0 / 80%);
    color: white; border: 1px solid #6b7280; font-size: 10px; font-weight: 800; }
</style>
