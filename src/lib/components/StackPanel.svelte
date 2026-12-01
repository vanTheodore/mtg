<script lang="ts">
  import { session } from '#lib/game/session.svelte.ts';
  import { parseTarget } from '#lib/game/interaction.ts';
  import { targetActionFor } from '#lib/game/targeting.ts';
  import { seatStatus } from '#lib/ui/phases.ts';
  import { stackRowLabel, stackRows, visibleStackRows } from '#lib/game/stackView.ts';
  import { isHidden } from '#lib/game/cards.ts';
  import type { GameObject, ObjectId } from '#lib/engine/types.ts';

  const snapshot = $derived(session.snapshot);
  const objects = $derived(snapshot?.state.objects ?? {});
  const stack = $derived(snapshot?.state.stack ?? []);
  const rows = $derived(stackRows(snapshot));
  const count = $derived(rows.length);
  let expanded = $state(false);

  const visibleRows = $derived(visibleStackRows(rows, expanded));
  const selectedRow = $derived(rows.find((row) => row.id === session.selectedStackEntryId) ?? null);
  const status = $derived(snapshot ? seatStatus(snapshot.state.waiting_for, snapshot.viewer) : null);
  const waitingForDecision = $derived(!!snapshot && snapshot.state.waiting_for.type !== 'Priority');

  function select(id: ObjectId) {
    session.selectedStackEntryId = session.selectedStackEntryId === id ? null : id;
  }

  /**
   * UX-TARGETING 1.0 · CR 115.1: a spell on the stack is a legal target
   * ("counter target spell"), and the engine publishes that `ChooseTarget` with
   * the stack object's id. The row therefore answers the announcement directly
   * instead of forcing the player into a collapsed list. The action is Phase's
   * own — `targetActionFor` only looks it up.
   */
  function targetFor(id: ObjectId) {
    return targetActionFor(snapshot, { Object: id });
  }

  function chooseTarget(id: ObjectId) {
    const action = targetFor(id);
    if (!action || session.busy) return;
    void session.dispatch(action);
  }

  function inspectTarget(target: unknown) {
    const parsed = parseTarget(target);
    if (!parsed || parsed.kind !== 'object') return;
    const object = objects[String(parsed.id)] as GameObject | undefined;
    // Details from Phase are already viewer-filtered. Do not open the inspector
    // for an object Phase marks hidden to this viewer.
    if (!object || isHidden(object)) return;
    session.inspect = parsed.id;
  }

  function objectTargetId(target: unknown): ObjectId | undefined {
    const parsed = parseTarget(target);
    return parsed?.kind === 'object' ? parsed.id : undefined;
  }

  function canInspect(target: unknown): boolean {
    const id = objectTargetId(target);
    if (id === undefined) return false;
    const object = objects[String(id)] as GameObject | undefined;
    return !!object && !isHidden(object);
  }

  $effect(() => {
    if (session.selectedStackEntryId !== null && !rows.some((row) => row.id === session.selectedStackEntryId)) {
      session.selectedStackEntryId = null;
    }
    if (count === 0) expanded = false;
  });
</script>

<section class="stack" aria-label="Pila" data-empty={count === 0} data-count={count}>
  <header class="stack-head">
    <h2>Pila <span class="count" aria-label={`${count} objetos pendientes`}>{count}</span></h2>
  </header>
  <span class="sr-only" aria-live="polite" aria-atomic="true">
    {count === 0 ? 'La pila está vacía.' : `${count} objetos pendientes. ${rows[0]?.name} se resolverá primero.`}
  </span>

  {#if count === 0}
    <p class="muted empty-copy">Vacía</p>
  {:else}
    <div class="stack-context" data-tone={status?.tone} role="status" aria-live="polite">
      <strong>{status?.label}</strong>
      {#if waitingForDecision}
        <span>Decisión pendiente de Phase.</span>
      {:else if snapshot?.state.priority_player === snapshot?.viewer}
        <span>Puedes responder o pasar; Phase decide la resolución.</span>
      {:else}
        <span>Esperando al rival.</span>
      {/if}
    </div>

    <ol class="stack-list" aria-label="Objetos pendientes, de resolución más próxima a más lejana">
      {#each visibleRows as row, index (row.id)}
        {@const stackTarget = targetFor(row.id)}
        <li class:top={row.isTop} class:selected={session.selectedStackEntryId === row.id} class:targetable={!!stackTarget}>
          <button
            class="stack-object"
            class:targetable={!!stackTarget}
            type="button"
            aria-pressed={!stackTarget && session.selectedStackEntryId === row.id}
            aria-label={stackTarget ? `Elegir ${row.name} como objetivo` : stackRowLabel(row, index)}
            data-stack-entry-id={row.id}
            data-stack-target-id={stackTarget ? row.id : undefined}
            onclick={() => (stackTarget ? chooseTarget(row.id) : select(row.id))}
          >
            <span class="rank" aria-hidden="true">{row.isTop ? 'PRIMERO' : `#${index + 1}`}</span>
            <span class="object-copy">
              <strong>{row.name}</strong>
              <span class="object-meta">{row.kind} · Jugador {row.controller + 1}{row.groupCount > 1 ? ` · ×${row.groupCount}` : ''}</span>
            </span>
            <span class="inspect-mark" aria-hidden="true">{stackTarget ? '◎' : session.selectedStackEntryId === row.id ? '−' : '+'}</span>
          </button>
          {#if stackTarget}
            <!-- Selecting is the row itself; inspection stays a *separate* control
                 so a click can never be mistaken for the other. It only exists
                 while Phase is asking for a stack target — otherwise the row is
                 the inspection button, as it has always been. -->
            <button
              class="details-toggle"
              type="button"
              data-stack-details={row.id}
              aria-label={`Ver detalles de ${row.name}`}
              aria-pressed={session.selectedStackEntryId === row.id}
              onclick={() => select(row.id)}
            >⋯</button>
          {/if}
        </li>
      {/each}
    </ol>

    {#if rows.length > 3}
      <button class="expand" type="button" aria-expanded={expanded} onclick={() => expanded = !expanded}>
        {expanded ? 'Mostrar pila compacta' : `Ver los ${rows.length} objetos`}
      </button>
    {/if}

    {#if selectedRow}
      <section class="inspection" aria-label={`Detalles de ${selectedRow.name}`} data-stack-entry-id={selectedRow.id}>
        <div class="inspection-title">
          <strong>{selectedRow.name}</strong>
          {#if selectedRow.isPending}<span class="pending">Anuncio aún en curso</span>{/if}
        </div>
        <p>Fuente: {selectedRow.source?.name ?? selectedRow.name} · {selectedRow.kind} · Controla Jugador {selectedRow.controller + 1}{selectedRow.paid ? ` · ${selectedRow.paid} dato(s) de pago` : ''}</p>
        {#if selectedRow.description}<p class="description">{selectedRow.description}</p>{/if}
        {#if selectedRow.modes.length}<p>Modalidad elegida: {selectedRow.modes.join(', ')}</p>{/if}
        {#if selectedRow.targets.length}
          <div class="targets" aria-label="Objetivos publicados por Phase">
            <span class="target-label">Objetivos:</span>
            {#each selectedRow.targets as target, i (`${selectedRow.id}:${i}`)}
              {#if canInspect(target.target)}
                <button type="button" class="target" data-target-object-id={objectTargetId(target.target)} onclick={() => inspectTarget(target.target)} aria-label={`Inspeccionar objetivo ${target.label}`}>
                  {target.label}
                </button>
              {:else}
                <span class="target">{target.label}</span>
              {/if}
            {/each}
          </div>
          <p class="change-note">Los objetivos y el resultado pueden cambiar antes de resolver.</p>
        {/if}
        <button class="close-inspection" type="button" onclick={() => session.selectedStackEntryId = null}>Cerrar detalles</button>
      </section>
    {/if}
  {/if}
</section>

<style>
  .stack { min-width: 0; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: .65rem .75rem; }
  .stack-head { display: flex; align-items: baseline; justify-content: space-between; gap: .5rem; }
  h2 { margin: 0; font-size: .95rem; }
  .count { display: inline-grid; place-items: center; min-width: 1.35rem; min-height: 1.35rem; border-radius: 999px; padding: 0 .25rem; background: var(--surface-raised, rgb(255 255 255 / 8%)); color: var(--ink); font-size: .75rem; font-variant-numeric: tabular-nums; }
  .muted { color: var(--ink-muted); font-size: .75rem; }
  .empty-copy { margin: 0; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  .stack-context { display: flex; align-items: baseline; flex-wrap: wrap; gap: .2rem .45rem; margin: .35rem 0 .45rem; color: var(--ink-muted); font-size: .76rem; line-height: 1.35; }
  .stack-context strong { color: var(--ink); }
  .stack-context[data-tone='mine'] strong { color: var(--accent, #d8a35d); }
  .stack-list { display: grid; gap: .25rem; list-style: none; margin: 0; padding: 0; }
  .stack-list li { display: flex; align-items: stretch; gap: .25rem; min-width: 0; }
  .stack-list li > .stack-object { flex: 1; min-width: 0; }
  .details-toggle { border: 1px solid var(--line); background: var(--surface-2); color: var(--ink-muted); border-radius: 8px; padding: 0 .45rem; cursor: pointer; font: inherit; }
  .details-toggle:hover, .details-toggle:focus-visible { outline: 2px solid var(--focus); }
  li.targetable .stack-object { border-color: var(--ok); box-shadow: 0 0 0 2px color-mix(in srgb, var(--ok) 22%, transparent); }
  .stack-object { display: flex; align-items: center; gap: .5rem; width: 100%; min-height: 42px; padding: .35rem .5rem; border: 1px solid var(--line); border-radius: 9px; color: var(--ink); background: var(--surface-raised, rgb(255 255 255 / 5%)); text-align: left; cursor: pointer; }
  .stack-object:hover, .stack-object:focus-visible { border-color: var(--accent, #d8a35d); outline: 2px solid transparent; }
  .stack-list li.top .stack-object { border-inline-start: 3px solid var(--accent, #d8a35d); }
  .stack-list li.selected .stack-object { box-shadow: 0 0 0 2px rgb(167 139 250 / 45%); }
  .rank { flex: 0 0 auto; min-width: 3.4rem; color: var(--ink-muted); font-size: .61rem; font-weight: 800; letter-spacing: .04em; }
  /* Theme token, not the dark-theme gold: #d8a35d on the light surface is 2.21:1. */
  .top .rank { color: var(--accent, #d8a35d); }
  .object-copy { display: grid; min-width: 0; gap: .08rem; }
  .object-copy strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .82rem; }
  .object-meta { color: var(--ink-muted); font-size: .69rem; }
  .inspect-mark { margin-inline-start: auto; color: var(--ink-muted); font-size: 1rem; }
  .expand, .close-inspection { min-height: 36px; border: 0; background: transparent; color: var(--accent, #d8a35d); font: inherit; font-size: .75rem; text-decoration: underline; text-underline-offset: .15em; cursor: pointer; }
  .inspection { display: grid; gap: .22rem; margin-top: .4rem; padding: .55rem .6rem; border: 1px solid var(--line); border-radius: 10px; background: var(--surface-raised, rgb(255 255 255 / 5%)); font-size: .75rem; }
  .inspection p { margin: 0; color: var(--ink-muted); line-height: 1.4; }
  .inspection .description { color: var(--ink); white-space: pre-wrap; }
  .inspection-title { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .3rem; }
  .pending { color: var(--accent, #fbbf24); font-size: .68rem; }
  .targets { display: flex; align-items: center; flex-wrap: wrap; gap: .25rem; }
  .target-label { color: var(--ink-muted); }
  .target { border: 1px solid rgb(167 139 250 / 50%); border-radius: 999px; padding: .18rem .45rem; color: var(--ink); background: rgb(167 139 250 / 10%); font: inherit; font-size: .7rem; }
  button.target { cursor: pointer; }
  button.target:hover, button.target:focus-visible { outline: 2px solid #a78bfa; outline-offset: 2px; }
  .change-note { font-size: .68rem; }
  :global(.app[data-board-style='arena'] .stack[data-empty='true']) { padding: .28rem .55rem; }
  :global(.app[data-board-style='arena'] .stack[data-empty='true'] .stack-head) { align-items: center; }
  :global(.app[data-board-style='arena'] .stack[data-empty='true'] h2) { font-size: .82rem; }
  :global(.app[data-board-style='arena'] .stack[data-empty='true'] .empty-copy) { display: none; }
  @media (max-width: 640px) {
    .stack:not([data-empty='true']) { padding: .45rem .5rem; border-radius: 10px; }
    .stack-context { margin: .22rem 0 .3rem; font-size: .7rem; }
    .stack-object { min-height: 40px; padding: .3rem .4rem; gap: .35rem; }
    .rank { min-width: 3rem; font-size: .58rem; }
    .object-copy strong { font-size: .78rem; }
    .object-meta { font-size: .66rem; }
    .inspection { max-height: min(32vh, 230px); overflow: auto; overscroll-behavior: contain; }
  }
  @media (prefers-reduced-motion: reduce) {
    .stack-object, .target { scroll-behavior: auto; transition: none !important; animation: none !important; }
  }
</style>
