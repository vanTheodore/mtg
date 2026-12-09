<script lang="ts">
  /** Phase MobileHandDrawer: a modal view of the *viewer's hand*, not wings.
   * Legality and consuming-cost flags come from the same snapshot as the fan. */
  import CardView from './CardView.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import { canDecideFor } from '#lib/game/authority.ts';
  import { sheetActions, type SheetActionChoice } from '#lib/game/handSheetActions.ts';
  import { cardConsumesSource } from '#lib/game/decisionProjection.ts';
  import { phasePaymentAction } from '#lib/game/phase-payment.ts';
  import type { CardMeta, GameObject } from '#lib/engine/types.ts';

  let { objects, metas, handOwner, open = $bindable(false) }: {
    objects: GameObject[]; metas: Record<string, CardMeta>; handOwner?: number; open: boolean;
  } = $props();
  let dialog = $state<HTMLDialogElement>();
  let closeButton = $state<HTMLButtonElement>();
  let chosen = $state<number | null>(null);
  let order = $state<'hand' | 'name'>('hand');
  let playableOnly = $state(false);
  let opener: HTMLElement | null = null;
  let openedViewer: number | undefined;
  let openedHandOwner: number | undefined;
  let swipeStart: { y: number; time: number } | null = null;
  let hold: { pointer: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
  const snapshot = $derived(session.snapshot);
  const waiting = $derived(snapshot?.state.waiting_for.type);
  const forbidden = $derived(['TargetSelection', 'TriggerTargetSelection', 'ChooseXValue', 'PayAmountChoice'].includes(waiting ?? ''));
  const hasPriority = $derived(!!snapshot && waiting === 'Priority' &&
    canDecideFor(snapshot, (snapshot.state.waiting_for.data?.player as number | undefined) ?? snapshot.state.priority_player) && !session.needsHandoff && !snapshot.outcome);
  // Unlike Phase's separate discard grid, Mesa's discard prompt selects from
  // the hand. The mobile drawer must offer the exact same engine-published
  // candidates; merely opening an inspector would strand the decision.
  const discard = $derived(session.discardPrompt);
  const canDiscard = $derived(!!snapshot && !!discard && canDecideFor(snapshot, discard.player) && !session.needsHandoff);
  const visible = $derived.by(() => {
    const pending = waiting === 'TargetSelection' ? snapshot?.state.waiting_for.data?.pending_cast?.object_id : undefined;
    const cards = objects.filter(o => o.id !== pending && (!playableOnly || (hasPriority && sheetActions(snapshot, o.id).choices.length > 0)));
    return order === 'name' ? [...cards].sort((a, b) => a.name.localeCompare(b.name)) : cards;
  });
  const choices = $derived(chosen === null ? [] : sheetActions(snapshot, chosen).choices);
  const chosenObject = $derived(objects.find(o => o.id === chosen));

  $effect(() => {
    if (open && (!snapshot || session.needsHandoff || snapshot.outcome || forbidden ||
      (openedViewer !== undefined && openedViewer !== snapshot.viewer) ||
      (openedHandOwner !== undefined && openedHandOwner !== (handOwner ?? snapshot.viewer)))) open = false;
  });
  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      openedViewer = snapshot?.viewer;
      openedHandOwner = handOwner ?? snapshot?.viewer;
      dialog.showModal();
      // Initial focus is outside the scrolling card grid. Do not let the
      // explicit focus move an ancestor when the drawer opens on a small screen.
      closeButton?.focus({ preventScroll: true });
    } else if (!open && dialog.open) dialog.close();
  });
  // A chooser must never survive a changed offer or an object leaving the hand.
  $effect(() => { if (chosen !== null && (!hasPriority || !chosenObject || choices.length === 0)) chosen = null; });
  // A priority-only filter must not hide candidates when a mandatory decision
  // takes over the hand while the drawer is open.
  $effect(() => { if (!hasPriority && playableOnly) playableOnly = false; });

  function cancelHold() { if (hold) clearTimeout(hold.timer); hold = null; }
  function beginHold(e: PointerEvent, id: number) {
    if (e.pointerType !== 'touch') return;
    cancelHold();
    const timer = setTimeout(() => { hold = null; close(); session.inspect = id; }, 500);
    hold = { pointer: e.pointerId, x: e.clientX, y: e.clientY, timer };
  }
  function moveHold(e: PointerEvent) {
    if (hold && hold.pointer === e.pointerId && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) cancelHold();
  }
  $effect(() => () => cancelHold());
  function close() { cancelHold(); open = false; chosen = null; }
  function onClose() { open = false; chosen = null; openedViewer = undefined; openedHandOwner = undefined; opener?.focus(); opener = null; }
  function metaFor(obj: GameObject) { return metas[obj.printed_ref?.oracle_id ?? ''] ?? metas[obj.name.toLowerCase()]; }
  function select(id: number) {
    const current = session.snapshot;
    const obj = objects.find(o => o.id === id);
    if (!current || !obj || session.busy) return;
    if (canDiscard && discard) {
      // Never submit or toggle a card not offered to this viewer by Phase.
      if (discard.cards.includes(id)) session.selectObject(id);
      return;
    }
    const actions = sheetActions(current, id).choices;
    if (!hasPriority || actions.length === 0) { close(); session.inspect = id; return; }
    if (actions.length === 1 && !cardConsumesSource(actions[0].action, current.state.objects)) {
      close(); void session.dispatch(actions[0].action); return;
    }
    chosen = id;
  }
  // A one-shot manual cast, distinct from Phase's persistent per-game Manual
  // toggle. Offer it only when the engine published one unambiguous cast and
  // it does not consume the source; ambiguous/sacrificial offers retain their
  // explicit chooser and confirmation path.
  function manualCast(id: number): SheetActionChoice | undefined {
    const current = session.snapshot;
    if (!current || !hasPriority || !objects.some(o => o.id === id)) return;
    const actions = sheetActions(current, id).choices;
    const only = actions.length === 1 ? actions[0] : undefined;
    return only?.kind === 'cast' && !cardConsumesSource(only.action, current.state.objects) ? only : undefined;
  }
  function castManually(id: number) {
    const choice = manualCast(id); // Re-read the current legal offer at dispatch.
    if (!choice || session.busy) return;
    close(); void session.dispatch(phasePaymentAction(choice.action, true));
  }
  function commit(choice: SheetActionChoice) {
    const current = session.snapshot;
    if (!current || !hasPriority || chosen === null || !objects.some(o => o.id === chosen)) return;
    // Re-read the current offer, not a stale action captured before a revision.
    const match = sheetActions(current, chosen).choices.find(c => JSON.stringify(c.action) === JSON.stringify(choice.action));
    if (!match) { chosen = null; return; }
    close(); void session.dispatch(match.action);
  }
  function startSwipe(e: PointerEvent) { if (e.pointerType === 'touch') swipeStart = {y: e.clientY, time: performance.now()}; }
  function endSwipe(e: PointerEvent) {
    if (!swipeStart) return;
    const dy = e.clientY - swipeStart.y;
    if (dy > 120 || (dy > 30 && dy / Math.max(1, performance.now() - swipeStart.time) > .6)) close();
    swipeStart = null;
  }
</script>

<dialog bind:this={dialog} class="hand-drawer" aria-labelledby="hand-drawer-title" onclose={onClose} oncancel={() => { open = false; }}>
  {#if open}
  <header role="presentation" onpointerdown={startSwipe} onpointerup={endSwipe} onpointercancel={() => { swipeStart = null; }}>
    <div class="heading"><h2 id="hand-drawer-title">Mano ({objects.length})</h2><button type="button" bind:this={closeButton} onclick={close}>Cerrar</button></div>
    <div class="organizer">
      <label>Orden <select bind:value={order}><option value="hand">Orden de mano</option><option value="name">Nombre</option></select></label>
      <label><input type="checkbox" bind:checked={playableOnly} /> Solo jugables</label>
    </div>
  </header>
  {#if canDiscard && discard}
    <section class="choices" aria-label="Seleccionar cartas para descartar" data-drawer-discard>
      <strong aria-live="polite">Descartar {session.choosing.length}/{discard.count}</strong>
      <button type="button" disabled={session.busy || !session.discardReady} onclick={() => { close(); session.confirmDiscard(); }}>
        {discard.upTo && !session.choosing.length ? 'No descartar' : 'Confirmar descarte'}
      </button>
    </section>
  {/if}
  {#if chosenObject}
    <section class="choices" aria-label={`Acciones de ${chosenObject.name}`}>
      <h3>{chosenObject.name}</h3>
      {#each choices as choice, i (i)}<button type="button" disabled={session.busy} onclick={() => commit(choice)}>{choice.label}</button>{/each}
      <button type="button" onclick={() => { chosen = null; }}>Cancelar</button>
    </section>
  {/if}
  <div class="grid" aria-label="Cartas de tu mano">
    {#each visible as obj (obj.id)}
      <div class="drawer-card" class:playable={hasPriority && sheetActions(snapshot, obj.id).choices.length > 0} style:--card-w="100%"
        role="presentation" onpointerdown={(e) => beginHold(e, obj.id)} onpointermove={moveHold}
        onpointerup={cancelHold} onpointercancel={cancelHold}>
        <CardView object={obj} meta={metaFor(obj)} variant="full"
          playable={hasPriority && sheetActions(snapshot, obj.id).choices.length > 0}
          targetable={canDiscard && !!discard?.cards.includes(obj.id)}
          selected={canDiscard && session.choosing.includes(obj.id)} choiceActive={chosen === obj.id}
          onselect={() => select(obj.id)} oninspect={() => { close(); session.inspect = obj.id; }} />
        {#if manualCast(obj.id)}
          <button type="button" class="manual-cast" disabled={session.busy} onclick={() => castManually(obj.id)}
            aria-label={`Lanzar ${obj.name} con maná manual`}>Maná manual</button>
        {/if}
      </div>
    {/each}
  </div>
  {/if}
</dialog>

<style>
  .hand-drawer { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); border: 0; background: rgb(11 16 32 / 97%); color: #f8fafc; overflow: hidden; pointer-events: auto; }
  .hand-drawer[open] { display: flex; flex-direction: column; }
  .hand-drawer::backdrop { background: rgb(0 0 0 / 60%); }
  header { flex: none; padding: 12px 16px 8px; touch-action: pan-y; }
  .heading, .organizer { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  h2 { font-size: .95rem; margin: 0; } h3 { font-size: .9rem; margin: 0; }
  button, select { min-height: 44px; padding: .45rem .75rem; border: 1px solid #64748b; border-radius: 8px; background: #1e293b; color: #f8fafc; font: inherit; }
  .organizer { justify-content: flex-start; flex-wrap: wrap; font-size: .85rem; }
  .organizer label { display: inline-flex; align-items: center; gap: .5rem; min-height: 44px; }
  .organizer input { width: 20px; height: 20px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(170px, 100%), 1fr)); align-content: start; gap: 12px; overflow-y: auto; overscroll-behavior: contain; padding: 12px; }
  .drawer-card { min-width: 0; border-radius: 8px; }
  /* Unlike the fan, the drawer clips its scrolling grid below a fixed header.
     Keep contextual tools inside their own card so the first row is reachable. */
  .drawer-card :global(.card-tools) { top: 4px; bottom: auto; right: 4px; }
  .drawer-card.playable { outline: 2px solid #22d3ee; }
  .manual-cast { width: 100%; margin-top: 4px; }
  .choices { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 16px; border-block: 1px solid #475569; }
  .choices button { max-width: 100%; }
</style>
