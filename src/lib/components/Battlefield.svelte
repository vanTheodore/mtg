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
  import { session } from '#lib/game/session.svelte.ts';
  import { canSelectObject, combatRole } from '#lib/game/interaction.ts';
  import {
    computeBattlefieldRowSizing,
    phaseCreatureSizing,
    groupBattlefieldItems,
    type PermanentGroupItem
  } from '#lib/ui/board-sizing.ts';
  import type { CardMeta, GameObject } from '#lib/engine/types.ts';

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
      if (o.zone === 'Battlefield' && typeof o.attached_to === 'number' && allById.has(o.attached_to)) {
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
        !(typeof o.attached_to === 'number' && allById.has(o.attached_to))
    )
  );

  const uncollapsibleIds = $derived.by(() => {
    const ids = new Set<number>();
    const s = session.snapshot;
    if (focusId !== null) ids.add(focusId);
    if (session.selected !== null) ids.add(session.selected);
    for (const id of session.choosing) ids.add(id);
    // Phase offers individual identities in board-choice windows. Never hide
    // an eligible member behind a representative of a collapsed stack.
    for (const id of session.boardChoice?.eligible ?? []) ids.add(id);
    for (const k of Object.keys(session.attacks)) ids.add(Number(k));
    for (const [blk, targets] of Object.entries(session.blocks)) {
      ids.add(Number(blk));
      for (const t of targets) ids.add(t);
    }
    const badgeMap = s?.derived.battlefield_keyword_badges as Record<string, unknown[]> | undefined;
    for (const o of mine) {
      // Attachment links and rendered engine badges can differ even when the
      // base objects look alike. Never conceal them in a representative.
      if (attachmentsByHost.has(o.id) || (badgeMap?.[String(o.id)]?.length ?? 0) > 0) ids.add(o.id);
      if (s && (canSelectObject(s, o.id) || combatRole(s, o.id))) ids.add(o.id);
    }
    return ids;
  });

  const expandedSet = $derived(
    new Set(Object.entries(expandedKeys).filter(([, v]) => v).map(([k]) => k))
  );

  const rawCreatures = $derived(
    mine.filter((o) => o.card_types?.core_types?.includes('Creature'))
  );
  const rawLands = $derived(
    mine.filter(
      (o) =>
        o.card_types?.core_types?.includes('Land') &&
        !o.card_types?.core_types?.includes('Creature')
    )
  );
  const rawSupport = $derived(
    mine.filter(
      (o) =>
        !o.card_types?.core_types?.includes('Creature') &&
        !o.card_types?.core_types?.includes('Land')
    )
  );

  const creatureGroups = $derived(
    groupBattlefieldItems(rawCreatures, { expandedKeys: expandedSet, uncollapsibleIds })
  );
  const landGroups = $derived(
    groupBattlefieldItems(rawLands, { expandedKeys: expandedSet, uncollapsibleIds })
  );
  const supportGroups = $derived(
    groupBattlefieldItems(rawSupport, { expandedKeys: expandedSet, uncollapsibleIds })
  );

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
      slots: creatureGroups.length, attachmentWidth: creatureAttachmentTotal * 20 + creatureGroups.filter(g => g.primary.tapped).length * 10,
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
      const extraFor = (g: PermanentGroupItem) => (g.primary.tapped ? 10 + Math.ceil(base.tileHeight * .16) : 0)
        + (attachmentsByHost.get(g.primary.id)?.length ?? 0) * base.attachmentPeekPx
        + (g.collapsed || g.expandedGroupKey ? 48 : 0);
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

  {#snippet renderGroupList(groups: PermanentGroupItem[], peekPx: number)}
    {#each groups as group (group.primary.id)}
      <div class="group-cell">
        <BoardCard
          object={group.primary}
          meta={metaFor(group.primary)}
          attachments={attachmentsByHost.get(group.primary.id) ?? []}
          {metas}
          variant="tile"
          stackCount={group.collapsed ? group.members.length : 1}
          attachmentPeekPx={peekPx}
          highlight={focusId === group.primary.id}
          {onselect}
        />
        {#if group.collapsed || group.expandedGroupKey}
          <button
            type="button"
            class="group-toggle"
            aria-expanded={!group.collapsed}
            onclick={() => toggleGroup(group.expandedGroupKey ?? group.key)}
          >
            {#if group.collapsed}
              <span class="sr-only">Expandir grupo {group.primary.name} </span>× {group.members.length} <span aria-hidden="true">▸</span>
            {:else}
              <span class="sr-only">Agrupar {group.primary.name}</span><span aria-hidden="true">◂</span>
            {/if}
          </button>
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
        {@render renderGroupList(creatureGroups, frontSizing.attachmentPeekPx)}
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
            {@render renderGroupList(landGroups, backSizing.attachmentPeekPx)}
          </div>
        {/if}
        {#if supportGroups.length > 0}
          <div class="row back-cluster" aria-label="Otros permanentes" data-zone="support">
            {@render renderGroupList(supportGroups, backSizing.attachmentPeekPx)}
          </div>
        {/if}
        {#if hud}<div class="hud-band" bind:this={hudEl}>{@render hud()}</div>{/if}
      </div>
    {:else}
      <div class="back-lanes is-empty" data-zone="middle" aria-hidden="true"></div>
    {/if}
  {/snippet}

  {#if side === 'opponent'}
    {@render backRow()}
    {@render frontRow()}
  {:else}
    {@render frontRow()}
    {@render backRow()}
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

  .group-cell {
    position: relative;
    display: inline-flex;
    align-items: center;
  }

  .group-toggle {
    /* A 44px overlay on a 44px dense tile swallowed the representative's
     * entire hit target. Keep the disclosure beside the card instead. */
    position: relative;
    flex: none;
    margin-left: 4px;
    z-index: 10;
    padding: 0 5px;
    min-width: 44px;
    min-height: 44px;
    border-radius: 999px;
    border: 1px solid rgb(255 255 255 / 32%);
    background: rgb(9 13 22 / 92%);
    color: #fef3c7;
    font-size: 0.56rem;
    font-weight: 800;
    line-height: 1.2;
  }
</style>
