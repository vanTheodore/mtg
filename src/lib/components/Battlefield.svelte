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
   * Uses `ResizeObserver` + `computeBattlefieldRowSizing` so permanents scale
   * continuously as Phase `4:3` `ArtCropCard` tiles with zero horizontal scroll
   * and zero overlap, nesting Auras/Equipment into their host's `AttachmentFan`.
   */
  import { onMount, type Snippet } from 'svelte';
  import BoardCard from './BoardCard.svelte';
  import PhaseCollapsedPermanent from './PhaseCollapsedPermanent.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import {
    computeBattlefieldRowSizing,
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
  let hudEl = $state<HTMLElement | undefined>();
  let hudW = $state(0);
  let boxW = $state(960);
  let boxH = $state(210);
  let viewportW = $state(1024);
  let viewportH = $state(768);
  let expandedKeys = $state<Record<string, boolean>>({});

  onMount(() => {
    const sync = () => {
      viewportW = window.innerWidth; viewportH = window.innerHeight;
      if (!sectionEl) return;
      const r = sectionEl.getBoundingClientRect();
      if (hudEl) hudW = hudEl.getBoundingClientRect().width;
      if (r.width > 0) boxW = r.width;
      if (r.height > 0) boxH = r.height;
    };
    sync();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    if (sectionEl) ro?.observe(sectionEl);
    if (hudEl) ro?.observe(hudEl);
    window.addEventListener('resize', sync);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', sync);
    };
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

  function mode(group: PhaseGroup, row: BattlefieldRow) {
    const waiting = session.snapshot?.state.waiting_for;
    const targets = waiting?.type === 'DeclareBlockers' ? Object.values(waiting.data?.valid_block_targets ?? {}).flat() : [];
    const blockable = row === 'creatures' && group.members.some(o => targets.includes(o.id));
    return phaseGroupMode(group.members.length, Boolean(expandedKeys[group.key]), blockable);
  }
  function slots(groups: PhaseGroup[], row: BattlefieldRow) {
    return groups.reduce((n, g) => n + (mode(g, row) === 'expanded' ? g.members.length : 1), 0);
  }
  function staggerWidth(groups: PhaseGroup[], row: BattlefieldRow) {
    return groups.reduce((n, g) => n + (mode(g, row) === 'staggered' ? (g.members.length - 1) * phaseGroupStagger(row) : 0), 0);
  }

  const compactViewport = $derived(boxW <= 680 || boxH <= 155);
  const activeLaneCount = $derived(
    (creatureGroups.length > 0 ? 1 : 0) + (landGroups.length > 0 || supportGroups.length > 0 ? 1 : 0)
  );
  const rowBudgetH = $derived(
    activeLaneCount >= 2 ? Math.floor((boxH - 8) * 0.52) : Math.max(54, boxH - 8)
  );
  const backBudgetH = $derived(
    activeLaneCount >= 2 ? Math.floor((boxH - 8) * 0.46) : Math.max(50, boxH - 8)
  );

  const creatureAttachmentTotal = $derived(
    creatureGroups.reduce((acc, g) => acc + (attachmentsByHost.get(g.primary.id)?.length ?? 0), 0)
  );
  const backItemCount = $derived(landGroups.length + supportGroups.length);
  const backAttachmentTotal = $derived(
    [...landGroups, ...supportGroups].reduce(
      (acc, g) => acc + (attachmentsByHost.get(g.primary.id)?.length ?? 0),
      0
    )
  );

  const frontSizing = $derived(
    phaseCreatureSizing({
      width: Math.max(1, boxW - 16), height: rowBudgetH,
      // A tapped slot reserves 5px on each side for its rotated frame.
      // Account for that space in sizing; otherwise a nominal single row
      // wraps on mobile and can collide with the player HUD.
      slots: slots(creatureGroups, 'creatures'), attachmentWidth: creatureAttachmentTotal * 20 + creatureGroups.filter(g => g.primary.tapped).length * 10 + staggerWidth(creatureGroups, 'creatures'),
      viewportWidth: viewportW, viewportHeight: viewportH, userScale: session.cardScale,
      preferSingleRow: Boolean(session.boardChoice)
    })
  );

  const backSizing = $derived.by(() => {
    const base = computeBattlefieldRowSizing({
      containerWidth: boxW,
      containerHeight: backBudgetH,
      itemCount: backItemCount,
      attachmentCount: backAttachmentTotal,
      // In Phase's default desktop layout the land/support art crop is much
      // smaller than a creature (0.82 × the responsive base). The previous
      // 0.88 × our 140px cap produced 138px-wide lands against Phase's ~110px.
      // Retain the compact floor on phones until a separate responsive fit is
      // available; shrinking both axes below touch size would hide identities.
      zoneScale: compactViewport ? 0.88 : 0.68,
      userScale: session.cardScale,
      compactViewport
    });
    if (!hud || hudW <= 0) return base;
    // Fit sparse middle tracks around the measured HUD, including tapped-slot
    // margins, attachments and group disclosures. If one row would create
    // targets under 44px, keep the normal wrapping/scrolling path instead.
    const trackWidth = Math.max(0, (boxW - 16 - hudW - 8) / 2);
    let cap = base.tileWidth;
    for (const groups of [landGroups, supportGroups]) {
      if (!groups.length) continue;
      const extraFor = (g: PhaseGroup) => (g.primary.tapped ? 10 + Math.ceil(base.tileHeight * .16) : 0)
        + (attachmentsByHost.get(g.primary.id)?.length ?? 0) * base.attachmentPeekPx
        + (mode(g, groups === landGroups ? 'lands' : 'support') === 'staggered' ? (g.members.length - 1) * phaseGroupStagger(groups === landGroups ? 'lands' : 'support') : 0);
      const extra = groups.reduce((sum, g) => sum + extraFor(g), 0);
      const fit = (trackWidth - extra - Math.max(0, groups.length - 1) * base.gap) / groups.length;
      // A multi-row group still has to fit its widest swept slot in its track.
      const singleFit = trackWidth - Math.max(...groups.map(extraFor));
      if (singleFit >= 44) cap = Math.min(cap, Math.floor(singleFit));
      if (fit >= 44) cap = Math.min(cap, Math.floor(fit));
    }
    if (cap >= base.tileWidth) return base;
    return { ...base, tileWidth: cap, tileHeight: Math.round(cap / (base.tileWidth / base.tileHeight)) };
  });

  function metaFor(obj: GameObject): CardMeta | undefined {
    return metas[obj.printed_ref?.oracle_id ?? ''] ?? metas[obj.name.toLowerCase()];
  }

  function toggleGroup(key: string) {
    expandedKeys[key] = !expandedKeys[key];
  }
</script>

<section
  bind:this={sectionEl}
  class="battlefield"
  class:opponent-side={side === 'opponent'}
  class:player-side={side === 'player'}
  class:allow-overflow={frontSizing.rows === 1 && backItemCount <= 2}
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
            {peekPx} highlight={focusId === group.primary.id} onexpand={() => toggleGroup(group.key)} {onselect} />
        {:else}
          <BoardCard object={group.primary} meta={metaFor(group.primary)} attachments={attachmentsByHost.get(group.primary.id) ?? []}
            {metas} variant="tile" attachmentPeekPx={peekPx} highlight={focusId === group.primary.id} {onselect} />
        {/if}
        {#if group.members.length > 1 && renderMode !== 'collapsed'}
          <button type="button" class="group-toggle"
            aria-expanded={renderMode === 'expanded'} aria-label={`${renderMode === 'expanded' ? 'Agrupar' : 'Expandir grupo'} ${group.primary.name}`}
            onclick={() => toggleGroup(group.key)}>
            {group.unbounded ? '∞' : group.members.length}
          </button>
        {:else if group.unbounded && renderMode === 'single'}
          <span class="group-toggle" aria-label="Cantidad ilimitada">∞</span>
        {/if}
      </div>
    {/each}
  {/snippet}

  {#snippet frontRow()}
    {#if creatureGroups.length > 0}
      <div
        class="row front-row"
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
  {/snippet}

  {#snippet backRow()}
    {#if landGroups.length > 0 || supportGroups.length > 0 || hud}
      <div
        class="back-lanes"
        class:with-hud={Boolean(hud)}
        data-zone="middle"
        style:--tile-w={`${backSizing.tileWidth}px`}
        style:--tile-h={`${backSizing.tileHeight}px`}
        style:--row-gap={`${backSizing.gap}px`}
      >
        {#if landGroups.length > 0}
          <div class="row back-cluster" aria-label="Tierras" data-zone="lands">
            {@render renderGroupList(landGroups, backSizing.attachmentPeekPx, 'lands')}
          </div>
        {/if}
        {#if supportGroups.length > 0}
          <div class="row back-cluster" aria-label="Otros permanentes" data-zone="support">
            {@render renderGroupList(supportGroups, backSizing.attachmentPeekPx, 'support')}
          </div>
        {/if}
        {#if hud}<div class="hud-band" bind:this={hudEl}>{@render hud()}</div>{/if}
      </div>
    {:else}
      <div class="back-lanes is-empty" data-zone="middle" aria-hidden="true"></div>
    {/if}
  {/snippet}

  {#if side === 'opponent'}
    {#if otherGroups.length}
      <div class="row other-row" aria-label="Otros permanentes" data-zone="other" style:--tile-w={`${backSizing.tileWidth}px`} style:--tile-h={`${backSizing.tileHeight}px`} style:--row-gap={`${backSizing.gap}px`}>
        {@render renderGroupList(otherGroups, backSizing.attachmentPeekPx, 'other')}
      </div>
    {/if}
    {@render backRow()}
    {@render frontRow()}
  {:else}
    {@render frontRow()}
    {@render backRow()}
    {#if otherGroups.length}
      <div class="row other-row" aria-label="Otros permanentes" data-zone="other" style:--tile-w={`${backSizing.tileWidth}px`} style:--tile-h={`${backSizing.tileHeight}px`} style:--row-gap={`${backSizing.gap}px`}>
        {@render renderGroupList(otherGroups, backSizing.attachmentPeekPx, 'other')}
      </div>
    {/if}
  {/if}
</section>

<style>
  .battlefield {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 112px;
    display: flex;
    flex-direction: column;
    justify-content: space-evenly;
    gap: 4px;
    padding: 2px 8px;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .battlefield.allow-overflow,
  .battlefield:has(:global(.seat-zones[open])) { overflow: visible; }
  .battlefield.player-side:has(.back-lanes.is-empty) { justify-content: flex-start; }
  .battlefield.opponent-side:has(.back-lanes.is-empty) { justify-content: flex-end; }

  .row {
    flex-shrink: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--row-gap, 8px);
    min-height: 0;
  }

  .row.is-empty,
  .back-lanes.is-empty {
    min-height: 8px;
  }

  .back-lanes {
    flex-shrink: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    gap: calc(var(--row-gap, 8px) * 2.2);
    min-height: 0;
  }

  .back-cluster {
    /* Phase defaults to lands on the left, support on the right, even when
     * one of those zones is empty. Keep the clusters bounded on small screens. */
    min-width: 0;
    max-width: 48%;
  }
  .back-cluster[data-zone='lands'] { justify-content: flex-start; }
  .back-cluster[data-zone='support'] { justify-content: flex-end; margin-left: auto; }

  /* Phase anchors the seat HUD to the middle row of each PlayerArea, rather
     than translating an unrelated screen row by a viewport percentage. Give
     that anchor its own centre track so it cannot paint over permanents. */
  .back-lanes.with-hud {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    column-gap: 4px;
  }
  .with-hud .back-cluster { max-width: 100%; }
  .with-hud .back-cluster[data-zone='lands'] { grid-column: 1; grid-row: 1; }
  .with-hud .back-cluster[data-zone='support'] { grid-column: 3; grid-row: 1; }
  .hud-band { grid-column: 2; grid-row: 1; justify-self: center; z-index: var(--z-hud, 24); }

  .group-cell { position: relative; display: inline-flex; align-items: end; flex: 0 0 auto; }
  .group-cell.staggered { width: calc(var(--tile-w, 108px) + var(--extra)); height: var(--tile-h, 96px); }
  .staggered .group-member { position: absolute; top: 0; left: calc(var(--member-index) * var(--stagger)); }
  .group-cell.expanded { flex-wrap: wrap; gap: 4px; }
  .group-toggle { position: absolute; left: 4px; top: 4px; z-index: 30; display: grid; place-items: center;
    width: 20px; height: 20px; padding: 0; border-radius: 50%; background: rgb(0 0 0 / 80%);
    color: white; border: 1px solid #6b7280; font-size: 10px; font-weight: 800; }
</style>
