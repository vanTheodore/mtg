<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import { isHidden } from '#lib/game/cards.ts';
  import { session } from '#lib/game/session.svelte.ts';
  import { targetActionFor } from '#lib/game/targeting.ts';
  import { groupStackRows, stackRowLabel, stackRowVisibleText, stackRows, type DisplayStackRow } from '#lib/game/stackView.ts';
  import { stackFanLayout } from '#lib/ui/stack-layout.ts';
  import { StackCalloutController } from '#lib/ui/stack-callout-controller.svelte.ts';
  import type { ObjectId } from '#lib/engine/types.ts';
  import StackCallout from './StackCallout.svelte';
  import StackFace from './StackFace.svelte';

  let { floatingCallout = false, rail, callouts = new StackCalloutController() }: { floatingCallout?: boolean; rail?: HTMLElement; callouts?: StackCalloutController } = $props();
  const snapshot = $derived(session.snapshot);
  const rows = $derived(stackRows(snapshot));
  const displayRows = $derived(groupStackRows(rows, snapshot?.derived.stack_display_groups, (id) => !!targetFor(id)));
  const selectedRow = $derived(rows.find((row) => row.id === (callouts.selection.visible ?? session.selectedStackEntryId)) ?? null);
  let width = $state(1440);
  let height = $state(900);
  let list = $state<HTMLOListElement>();
  let panel = $state<HTMLElement>();
  let avoidRail = $state(false);
  let aboveRail = $state(false);
  let railTop = $state(0);
  let collapsedTab = $state<HTMLButtonElement>();
  let collapseButton = $state<HTMLButtonElement>();
  let collapsed = $state(false);
  let dockLeft = $state(false);
  const liveLayout = $derived(stackFanLayout(displayRows.length, width, height));
  // The last panel geometry is retained only while the empty panel exits. No
  // card content is retained here; authority is still read from the snapshot.
  let exitingLayout = $state<ReturnType<typeof stackFanLayout> | null>(null);
  const layout = $derived(displayRows.length === 0 && exitingLayout ? exitingLayout : liveLayout);
  const count = $derived(rows.length);

  // Visual-only departures never retain a row, description, image, target or
  // reveal. Their label is re-read from the *current* filtered snapshot, so
  // revoking visibility during the animation removes it in the same update.
  type Footprint = { id: ObjectId; sourceId: ObjectId; memberIds: ObjectId[]; top: number; left: number; z: number; width: number; height: number; isTop: boolean; groupCount: number };
  type Departure = Footprint & { token: number };
  let departures = $state<Departure[]>([]);
  let prior: Footprint[] = [];
  let priorViewer: number | undefined;
  let priorGame = -1;
  let priorRevision = -1;
  let priorLayout: ReturnType<typeof stackFanLayout> | null = null;
  let sequence = 0;
  onDestroy(() => callouts.reset());
  // Preference changes may cancel CSS before animationstart, so an animation
  // event alone cannot reliably retire exits when reduced motion is enabled.
  $effect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const changed = () => { if (motion.matches) { departures = []; exitingLayout = null; } };
    motion.addEventListener('change', changed);
    return () => motion.removeEventListener('change', changed);
  });
  function departureRow(departure: Departure): DisplayStackRow {
    const object = snapshot?.state.objects[String(departure.sourceId)];
    const source = object && !isHidden(object) ? object : undefined;
    // Only the current filtered source can authorize a face. No prior row,
    // targets, description, artwork URL or revealed names survive the exit.
    return { id: departure.id, sourceId: departure.sourceId,
      name: source?.name ?? 'Objeto en la pila', controller: source?.controller ?? 0,
      kind: '', type: '', description: '', modes: [], targets: [], paid: 0,
      isPending: false, source, isTop: departure.isTop, revealed: [], artIdentity: null,
      memberIds: departure.memberIds, choiceId: null, groupCount: departure.groupCount };
  }
  $effect.pre(() => {
    const current = displayRows;
    const viewer = snapshot?.viewer;
    const revision = snapshot?.revision ?? -1;
    const game = session.presentationGameId;
    const geometry = liveLayout;
    const blocked = session.needsHandoff;
    const currentFootprints = current.map((row, index) => {
      const offset = current.length - 1 - index;
      return { id: row.id, sourceId: row.sourceId, memberIds: [...row.memberIds],
        top: offset * geometry.step + 10, left: geometry.padding + offset * geometry.stagger, z: offset + 1,
        width: geometry.cardWidth, height: geometry.cardHeight, isTop: row.isTop, groupCount: row.groupCount };
    });
    untrack(() => {
      const reset = blocked || viewer === undefined || viewer !== priorViewer || game !== priorGame || revision < priorRevision;
      const liveIds = new Set(current.flatMap(row => row.memberIds));
      if (reset) { departures = []; exitingLayout = null; }
      else {
        // A representative can change while its members remain alive. That is
        // a regroup, not a resolved card, and must not create a second copy.
        departures = departures.filter(d => !d.memberIds.some(id => liveIds.has(id)));
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!reduce) for (const old of prior) {
          if (old.memberIds.some(id => liveIds.has(id))) continue;
          departures = [...departures, { ...old, token: ++sequence }];
        }
        exitingLayout = !current.length && departures.length ? priorLayout : null;
      }
      if (current.length) priorLayout = geometry;
      else if (reset || !departures.length) priorLayout = null;
      prior = blocked ? [] : currentFootprints;
      priorViewer = viewer;
      priorGame = game;
      priorRevision = revision;
    });
  });

  let policyGame = -1;
  let policyViewer: number | undefined;
  $effect.pre(() => {
    const game = session.presentationGameId, viewer = snapshot?.viewer;
    const entries = displayRows.map(row => ({ id: row.id, members: row.memberIds, ability: row.type !== 'Spell', top: row.isTop }));
    untrack(() => {
      if (game !== policyGame || viewer !== policyViewer || session.needsHandoff) callouts.reset();
      policyGame = game; policyViewer = viewer;
      const focused = callouts.state.focused;
      if (focused !== null && !entries.some(entry => entry.id === focused)) {
        const active = document.activeElement;
        if (active instanceof HTMLElement && (active.closest(`[data-stack-entry-id="${focused}"]`) || active.closest('[data-stack-callout]'))) {
          if (entries.length && panel) panel.focus({ preventScroll: true }); else active.blur();
        }
      }
      callouts.send({ type: 'sync', entries });
    });
  });
  function select(id: ObjectId) {
    const row = displayRows.find(item => item.id === id);
    if (row?.type !== 'Spell') {
      session.selectedStackEntryId = null;
      callouts.send({ type: 'tap', id });
    } else session.selectedStackEntryId = session.selectedStackEntryId === id ? null : id;
  }
  function toggleAbility(id: ObjectId) {
    if (callouts.selection.visible === id) callouts.dismiss(id);
    else { session.selectedStackEntryId = null; callouts.send({ type: 'claim', id }); }
  }
  function targetFor(id: ObjectId) { return targetActionFor(snapshot, { Object: id }); }
  function chooseTarget(id: ObjectId) {
    const action = targetFor(id);
    if (action && !session.busy) void session.dispatch(action);
  }
  async function toggleCollapsed() {
    collapsed = !collapsed;
    if (collapsed) session.selectedStackEntryId = null;
    await tick();
    (collapsed ? collapsedTab : collapseButton)?.focus({ preventScroll: true });
  }
  function switchDock() {
    dockLeft = !dockLeft;
    void tick().then(() => window.dispatchEvent(new Event('mesa:stack-layout')));
  }
  $effect.pre(() => {
    const selected = session.selectedStackEntryId;
    if (selected !== null && !rows.some((row) => row.id === selected)) {
      // Hand focus to the live panel before removing the entry/callout. A
      // departed engine object is never left interactive or selected.
      const active = document.activeElement;
      if (active instanceof HTMLElement && (active.closest(`[data-stack-entry-id="${selected}"]`) || active.closest('[data-stack-callout]'))) {
        if (count && panel) panel.focus({ preventScroll: true });
        else active.blur();
      }
      session.selectedStackEntryId = null;
    } else if (selected !== null) {
      const representative = displayRows.find((row) => row.memberIds.includes(selected));
      if (representative && representative.id !== selected) session.selectedStackEntryId = representative.id;
    }
    if (!count) collapsed = false;
  });
  // Auto-open only if a readable bubble fits beside the actual panel. The
  // same measurement is refreshed on dock/rail changes and viewport resize.
  $effect(() => {
    const host = panel, isCollapsed = collapsed;
    void width; void height; void dockLeft; void avoidRail; void aboveRail;
    if (!host) return;
    const measure = () => {
      const rect = host.getBoundingClientRect();
      const fits = rect.width > 0 && Math.max(rect.left - 18, window.innerWidth - rect.right - 18) >= 160;
      untrack(() => {
        if (callouts.state.fits !== fits || callouts.state.collapsed !== isCollapsed)
          callouts.send({ type: 'layout', fits, collapsed: isCollapsed });
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    window.addEventListener('mesa:stack-layout', measure);
    const frame = requestAnimationFrame(measure);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('mesa:stack-layout', measure); };
  });
  $effect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('.stack, [data-stack-callout]')) return;
      if (callouts.state.pinned !== null || callouts.state.claimed !== null) callouts.send({ type: 'outside' });
    };
    window.addEventListener('pointerdown', outside, true);
    return () => window.removeEventListener('pointerdown', outside, true);
  });
  // The action rail can expand far above its normal anchor. Test the panel's
  // default right-hand position rather than its current side, avoiding a
  // resize/position feedback loop when it moves out of the rail's way.
  $effect(() => {
    const host = panel, action = rail;
    const w = width, h = height, geometry = layout;
    if (!host || !action) return;
    let previousPlacement = '';
    const measure = () => {
      const rect = action.getBoundingClientRect();
      const maxPile = h < 500 ? h * .42 : w < 640 ? h * .48 : Math.min(h * .58, 600);
      const panelHeight = 46 + Math.min(geometry.pileHeight + 20, maxPile);
      const offset = w < 640 ? 12 : Math.min(112, Math.max(12, w * .078));
      const right = w - offset;
      const left = right - geometry.panelWidth;
      const centre = h * (w < 640 ? .38 : .5);
      const overlap = rect.width > 0 && rect.height > 0 && left < rect.right && right > rect.left &&
        centre - panelHeight / 2 < rect.bottom && centre + panelHeight / 2 > rect.top;
      // On a short wide screen, Phase keeps its header above the action rail
      // and lets the fan scroll in the remaining height. Otherwise move aside.
      const above = overlap && w >= 700 && rect.top >= 120;
      const avoid = overlap && !above;
      aboveRail = above;
      avoidRail = avoid;
      railTop = rect.top;
      const placement = `${above}:${avoid}:${rect.top}`;
      if (placement !== previousPlacement) {
        previousPlacement = placement;
        void tick().then(() => window.dispatchEvent(new Event('mesa:stack-layout')));
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host); observer.observe(action);
    measure();
    return () => observer.disconnect();
  });
  // Follow the next-to-resolve card only when the live top changes, not when a
  // user scrolls or changes an unrelated setting.
  $effect(() => {
    const topId = rows[0]?.id;
    const element = list;
    if (topId === undefined || !element) return;
    void tick().then(() => { if (element.isConnected) element.scrollTop = element.scrollHeight; });
  });
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height} />
<section
  bind:this={panel}
  class="stack"
  class:avoid-rail={avoidRail}
  class:above-rail={aboveRail && !dockLeft}
  class:dock-left={dockLeft}
  class:collapsed
  class:leaving={count === 0 && departures.length > 0}
  onanimationend={(event) => {
    if (event.target === event.currentTarget && count === 0) { departures = []; exitingLayout = null; }
  }}
  aria-label="Pila"
  data-empty={count === 0}
  data-count={count}
  style:--panel-width={`${layout.panelWidth}px`}
  style:--card-width={`${layout.cardWidth}px`}
  style:--card-height={`${layout.cardHeight}px`}
  style:--stack-name-font={`${layout.nameFont}px`}
  style:--rail-top={`${railTop}px`}
  tabindex="-1"
>
  <span class="sr-only" aria-live="polite" aria-atomic="true">
    {count === 0 ? 'La pila está vacía.' : `${count} objetos pendientes. ${rows[0]?.name} se resolverá primero.`}
  </span>
  {#if count > 0 || departures.length > 0}
    {#if collapsed && count > 0}
      <button bind:this={collapsedTab} class="collapsed-tab" type="button" aria-label={`Expandir pila: ${count} objetos, sigue ${rows[0]?.name}`} onclick={toggleCollapsed}>
        <span>{count}</span> {dockLeft ? '▶' : '◀'}
      </button>
    {:else}
      <header class="stack-head" inert={count === 0} aria-hidden={count === 0}>
        <h2>Pila <span class="count" aria-label={`${count} objetos pendientes`}>{count}</span></h2>
        <div class="controls">
          <button type="button" aria-label={dockLeft ? 'Mover pila a la derecha' : 'Mover pila a la izquierda'} onclick={switchDock}>⇄</button>
          <button bind:this={collapseButton} type="button" aria-label="Contraer pila" onclick={toggleCollapsed}>{dockLeft ? '‹' : '›'}</button>
        </div>
      </header>
      <ol bind:this={list} class="stack-list" aria-label="Objetos pendientes, de resolución más próxima a más lejana" style:--pile-height={`${layout.pileHeight}px`} style:--fan-step={`${layout.step}px`}>
        {#each displayRows as row, index (row.id)}
          {@const offset = displayRows.length - 1 - index}
          {@const stackTarget = row.choiceId === null ? null : targetFor(row.choiceId)}
          <li class:top={row.isTop} class:selected={session.selectedStackEntryId === row.id} class:targetable={!!stackTarget}
            style:top={`${offset * layout.step + 10}px`} style:left={`${layout.padding + offset * layout.stagger}px`} style:z-index={offset + 1}
            onfocusin={() => callouts.send({ type: 'focus', id: row.id })}
            onfocusout={(event) => {
              const next = event.relatedTarget;
              if (next instanceof Node && (event.currentTarget.contains(next) || (next instanceof Element && next.closest(`[data-stack-callout][data-stack-entry-id="${row.id}"]`)))) return;
              callouts.send({ type: 'blur', id: row.id });
            }}>
            <span class="card-art" aria-hidden="true"><StackFace {row} /></span>
            {#if row.isTop}<span class="next-badge" aria-hidden="true">Siguiente</span>{/if}
            {#if row.groupCount > 1}<span class="multiple-badge" aria-hidden="true">×{row.groupCount}</span>{/if}
            <button class="stack-object" type="button"
              aria-label={stackTarget ? `Elegir como objetivo: ${stackRowVisibleText(row)}` : stackRowLabel(row, index)}
              aria-pressed={!stackTarget && (row.type === 'Spell' ? session.selectedStackEntryId === row.id : callouts.selection.visible === row.id)}
              data-stack-entry-id={row.id} data-stack-target-id={stackTarget ? row.choiceId : undefined}
              data-stack-group-count={row.groupCount} data-stack-member-ids={row.memberIds.join(' ')}
              onpointerenter={(event) => { if (event.pointerType === 'mouse') callouts.enter(row.id, !row.isTop); }}
              onpointerleave={(event) => { if (event.pointerType === 'mouse') callouts.leave(row.id); }}
              onclick={() => { callouts.send({ type: 'ask', id: row.id }); if (stackTarget && row.choiceId !== null) chooseTarget(row.choiceId); else select(row.id); }}>
              <span class="sr-only">{row.name}{#if row.groupCount > 1} ×{row.groupCount}{/if}</span>
            </button>
            {#if stackTarget || row.type !== 'Spell'}
              <button class="details-toggle" type="button" data-stack-details={row.id}
                aria-label={row.type !== 'Spell' && callouts.selection.visible === row.id ? `Ocultar detalles de ${row.name}` : `Ver detalles de ${row.name}`}
                aria-expanded={row.type === 'Spell' ? session.selectedStackEntryId === row.id : callouts.selection.visible === row.id}
                onmousedown={(event) => { if (row.type !== 'Spell') event.preventDefault(); }}
                onclick={() => row.type === 'Spell' ? select(row.id) : toggleAbility(row.id)}>{row.type !== 'Spell' ? 'ϟ' : '⋯'}</button>
            {/if}
          </li>
        {/each}
        {#each departures as departure (departure.token)}
          <li class="departure" inert aria-hidden="true" data-stack-departure={departure.id}
            onanimationend={(event) => {
              if (event.target === event.currentTarget && count > 0) departures = departures.filter(item => item.token !== departure.token);
            }}
            style:top={`${departure.top}px`} style:left={`${departure.left}px`} style:z-index={departure.z}
            style:width={`${departure.width}px`} style:height={`${departure.height}px`}>
            <span class="card-art"><StackFace row={departureRow(departure)} /></span>
            {#if departure.isTop}<span class="next-badge">Siguiente</span>{/if}
            {#if departure.groupCount > 1}<span class="multiple-badge">×{departure.groupCount}</span>{/if}
          </li>
        {/each}
      </ol>
      {#if selectedRow && !floatingCallout}<StackCallout row={selectedRow} {callouts} />{/if}
    {/if}
  {/if}
</section>

<style>
  .stack { position:fixed; z-index:var(--z-action-rail, 56); right:clamp(12px, 7.8vw, 112px); top:50%; transform:translateY(-50%); width:var(--panel-width); max-width:calc(100vw - 24px); box-sizing:border-box; border-radius:10px; border:1px solid rgb(255 255 255 / 14%); background:rgb(3 7 18 / 68%); color:#f1f5f9; box-shadow:0 16px 36px rgb(0 0 0 / 25%); backdrop-filter:blur(8px); }
  .stack.dock-left { right:auto; left:clamp(12px, 7.8vw, 112px); }
  /* The decision banner sits above the stack in the z-order. Move the stack
     out of that banner when its cards are legal direct targets. */
  .stack:not(.dock-left):has([data-stack-target-id]), .stack:not(.dock-left).avoid-rail { right:340px; }
  .stack.above-rail:not(:has([data-stack-target-id])) { top:12px; transform:none; }
  .stack.above-rail:not(:has([data-stack-target-id])) .stack-list { max-height:max(44px, calc(var(--rail-top) - 68px)); }
  .stack[data-empty='true']:not(:has(.departure)) { width:0; height:0; border:0; box-shadow:none; background:transparent; pointer-events:none; }
  .stack.collapsed { width:44px; background:transparent; border:0; }
  .stack-head { height:44px; display:flex; align-items:center; justify-content:space-between; padding:0 10px; border-bottom:1px solid rgb(255 255 255 / 10%); }
  h2 { display:flex; align-items:center; gap:8px; margin:0; color:#94a3b8; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.22em; }
  .count, .collapsed-tab span { border-radius:999px; padding:3px 8px; background:rgb(6 182 212 / 20%); color:#a5f3fc; letter-spacing:0; font-size:10px; }
  .controls { display:flex; }
  .controls button, .collapsed-tab { display:grid; place-items:center; min-width:44px; min-height:44px; border:0; border-radius:6px; background:transparent; color:#94a3b8; font-size:18px; }
  .controls button:hover, .controls button:focus-visible { color:white; background:rgb(255 255 255 / 10%); }
  .collapsed-tab { height:64px; background:#030712; border:1px solid rgb(255 255 255 / 14%); }
  .stack-list { position:relative; display:block; list-style:none; padding:0; margin:0; height:calc(var(--pile-height) + 20px); max-height:min(58dvh, 600px); overflow:auto; overscroll-behavior:contain; }
  li { position:absolute; width:var(--card-width); height:var(--card-height); animation:arrive 220ms ease-out; transition:top 220ms ease-out, left 220ms ease-out; }
  li.departure { pointer-events:none; animation:depart 260ms ease-in forwards; transition:none; }
  /* Phase exits the empty panel as a unit with a stiffness-300, damping-30
     spring. Sample that damped response for CSS rather than retaining a
     separate animation engine; rows remain filtered and non-interactive. */
  .stack.leaving { --exit-x:60px; pointer-events:none; animation:panel-depart 600ms linear(0, .228 8.333%, .561 16.667%, .796 25%, .923 33.333%, .979 41.667%, .9996 50%, 1.0042 58.333%, 1.0037 66.667%, 1.0022 75%, 1.0011 83.333%, 1.0004 91.667%, 1) forwards; }
  .stack.leaving.dock-left { --exit-x:-60px; }
  .stack.leaving li.departure { animation:none; }
  .card-art { position:absolute; inset:0; pointer-events:none; }
  .next-badge, .multiple-badge { position:absolute; z-index:2; top:-7px; right:0; padding:2px 7px; border-radius:999px; background:#f59e0b; color:#1c1000; font-size:10px; font-weight:800; pointer-events:none; }
  .multiple-badge { left:-5px; right:auto; background:#a21caf; color:white; }
  /* Only the exposed strip is a hit target for a covered card; the top card
     remains fully clickable. This makes every legal target independently hit. */
  .stack-object { position:absolute; top:0; left:0; display:block; width:100%; height:var(--fan-step); padding:0; border:0; background:transparent; cursor:pointer; border-radius:7px; }
  li.top .stack-object { height:100%; }
  .stack-object:focus-visible { outline:3px solid #fbbf24; outline-offset:2px; }
  li.selected .stack-object { outline:2px solid #c084fc; }
  li.targetable .stack-object { outline:3px solid #22d3ee; }
  .details-toggle { position:absolute; left:-10px; top:12px; z-index:2; width:28px; height:32px; border:1px solid #64748b; border-radius:6px; background:#1e293b; color:#f8fafc; }
  @keyframes arrive { from { opacity:0; transform:translateX(30px) scale(.9); } to { opacity:1; transform:none; } }
  @keyframes depart { from { opacity:1; transform:none; } to { opacity:0; transform:translateX(30px) scale(.9); } }
  @keyframes panel-depart { from { opacity:1; translate:0 0; } to { opacity:0; translate:var(--exit-x) 0; } }
  @media (max-width:699px) { .stack:not(.dock-left):has([data-stack-target-id]), .stack:not(.dock-left).avoid-rail { right:auto; left:12px; } }
  @media (max-width:639px) { .stack { right:12px; top:38%; } .stack.dock-left { left:12px; } .stack-list { max-height:48dvh; } }
  @media (max-height:500px) { .stack-list { max-height:42dvh; } }
  @media (prefers-reduced-motion:reduce) { li, .stack.leaving { animation:none; transition:none; } }
</style>
