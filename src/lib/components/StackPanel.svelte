<script lang="ts">
  /**
   * Phase-Svelte 1.0 Floating Stack Dock (`StackDisplay.tsx` + `StackEntry.tsx`).
   *
   * Zero visual footprint (`height: 0; overflow: hidden`) when `count === 0`.
   * When `count > 0`, floats on the right rail above the Action Pod, ordered
   * from next-to-resolve (`PRIMERO`) downward, with direct click-to-target
   * (`Counterspell`) and click-to-inspect details.
   */
  import { session } from '#lib/game/session.svelte.ts';
  import { targetActionFor } from '#lib/game/targeting.ts';
  import { seatStatus } from '#lib/ui/phases.ts';
  import { groupStackRows, stackRows, visibleStackRows } from '#lib/game/stackView.ts';
  import type { ObjectId } from '#lib/engine/types.ts';
  import StackCallout from './StackCallout.svelte';

  let { floatingCallout = false }: { floatingCallout?: boolean } = $props();

  const snapshot = $derived(session.snapshot);
  const rows = $derived(stackRows(snapshot));
  const count = $derived(rows.length);
  let expanded = $state(false);

  const displayRows = $derived(groupStackRows(rows, snapshot?.derived.stack_display_groups, (id) => !!targetFor(id)));
  const visibleRows = $derived(visibleStackRows(displayRows, expanded));
  const selectedRow = $derived(rows.find((row) => row.id === session.selectedStackEntryId) ?? null);
  const status = $derived(snapshot ? seatStatus(snapshot.state.waiting_for, snapshot.viewer) : null);
  const waitingForDecision = $derived(!!snapshot && snapshot.state.waiting_for.type !== 'Priority');

  function select(id: ObjectId) {
    session.selectedStackEntryId = session.selectedStackEntryId === id ? null : id;
  }

  function targetFor(id: ObjectId) {
    return targetActionFor(snapshot, { Object: id });
  }

  function chooseTarget(id: ObjectId) {
    const action = targetFor(id);
    if (!action || session.busy) return;
    void session.dispatch(action);
  }

  $effect(() => {
    if (session.selectedStackEntryId !== null && !rows.some((row) => row.id === session.selectedStackEntryId)) {
      session.selectedStackEntryId = null;
    }
    if (count === 0) expanded = false;
  });
</script>

<section
  class="stack phase-glass-plate"
  aria-label="Pila"
  data-empty={count === 0}
  data-count={count}
>
  <span class="sr-only" aria-live="polite" aria-atomic="true">
    {count === 0 ? 'La pila está vacía.' : `${count} objetos pendientes. ${rows[0]?.name} se resolverá primero.`}
  </span>

  {#if count > 0}
    <header class="stack-head">
      <h2>Pila <span class="count" aria-label={`${count} objetos pendientes`}>{count}</span></h2>
      <span class="stack-status" data-tone={status?.tone}>
        {waitingForDecision
          ? 'Decisión'
          : snapshot?.state.priority_player === snapshot?.viewer
            ? 'Tu respuesta'
            : 'Rival'}
      </span>
    </header>

    <ol class="stack-list" aria-label="Objetos pendientes, de resolución más próxima a más lejana">
      {#each visibleRows as row, index (row.id)}
        {@const stackTarget = row.choiceId === null ? null : targetFor(row.choiceId)}
        <li class:top={row.isTop} class:selected={session.selectedStackEntryId === row.id} class:targetable={!!stackTarget}>
          <button
            class="stack-object"
            class:targetable={!!stackTarget}
            type="button"
            aria-pressed={!stackTarget && session.selectedStackEntryId === row.id}
            data-stack-entry-id={row.id}
            data-stack-target-id={stackTarget ? row.choiceId : undefined}
            data-stack-group-count={row.groupCount}
            data-stack-member-ids={row.memberIds.join(' ')}
            onclick={() => (stackTarget && row.choiceId !== null ? chooseTarget(row.choiceId) : select(row.id))}
          >
            <span class="sr-only">{stackTarget ? 'Elegir como objetivo: ' : row.isTop ? 'Se resolverá primero: ' : `Posición ${index + 1}: `}</span>
            <span class="rank" aria-hidden="true">{row.isTop ? '1º' : `#${index + 1}`}</span>
            <span class="object-copy">
              <strong>{row.name}{#if row.groupCount > 1} <span class="group-count">×{row.groupCount}</span>{/if}</strong>
              <span class="object-meta">{row.kind} · Jugador {row.controller + 1}</span>
            </span>
            <span class="inspect-mark" aria-hidden="true">{stackTarget ? '◎' : session.selectedStackEntryId === row.id ? '−' : 'i'}</span>
          </button>
          {#if stackTarget || row.type !== 'Spell'}
            <button
              class="details-toggle"
              type="button"
              data-stack-details={row.id}
              aria-label={`Ver detalles de ${row.name}`}
              aria-expanded={session.selectedStackEntryId === row.id}
              onclick={() => select(row.id)}
            >{row.type !== 'Spell' ? 'ϟ' : '⋯'}</button>
          {/if}
        </li>
      {/each}
    </ol>

    {#if displayRows.length > 3}
      <button class="expand" type="button" aria-expanded={expanded} onclick={() => expanded = !expanded}>
        {expanded ? 'Mostrar pila compacta' : `Ver los ${displayRows.length} objetos`}
      </button>
    {/if}

    {#if selectedRow && !floatingCallout}
      <StackCallout row={selectedRow} />
    {/if}
  {/if}
</section>

<style>
  .stack[data-empty='true'] {
    height: 0;
    min-height: 0;
    padding: 0;
    margin: 0;
    border: 0;
    overflow: hidden;
    box-shadow: none;
    background: transparent;
    pointer-events: none;
  }

  .stack:not([data-empty='true']) {
    position: relative;
    width: min(290px, calc(100vw - 16px));
    border-radius: 14px;
    padding: 0.5rem 0.6rem;
    background: var(--phase-glass-strong, rgb(8 12 20 / 92%));
    border: 1px solid rgb(167 139 250 / 38%);
    color: var(--phase-ink, #f1f5f9);
    box-shadow: 0 12px 28px rgb(0 0 0 / 60%);
  }

  .stack-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
    margin-bottom: 0.35rem;
  }
  h2 {
    margin: 0;
    font-size: 0.78rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #e2e8f0;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
  .count {
    display: inline-grid;
    place-items: center;
    min-width: 1.2rem;
    height: 1.2rem;
    padding: 0 0.25rem;
    border-radius: 999px;
    background: rgb(167 139 250 / 24%);
    border: 1px solid rgb(167 139 250 / 50%);
    color: #ede9fe;
    font-size: 0.68rem;
  }
  .stack-status {
    font-size: 0.66rem;
    font-weight: 700;
    color: #67e8f9;
  }

  .stack-list {
    display: grid;
    gap: 0.25rem;
    list-style: none;
    margin: 0;
    padding: 0;
    /* Expanded stacks stay inside the viewport while every entry remains
       reachable by pointer, touch and keyboard. */
    max-height: min(35dvh, 300px);
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .stack-list li {
    display: flex;
    align-items: stretch;
    gap: 0.25rem;
    min-width: 0;
  }
  .stack-list li > .stack-object {
    flex: 1;
    min-width: 0;
  }
  .stack-object {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    width: 100%;
    min-height: 36px;
    padding: 0.28rem 0.45rem;
    border-radius: 8px;
    border: 1px solid rgb(255 255 255 / 14%);
    background: rgb(19 27 42 / 90%);
    color: #f8fafc;
    text-align: left;
  }
  .stack-list li.top .stack-object {
    border-inline-start: 3px solid #a78bfa;
  }
  .stack-list li.selected .stack-object {
    border-color: #c084fc;
    box-shadow: 0 0 0 1.5px rgb(192 132 252 / 48%);
  }
  li.targetable .stack-object {
    border-color: #22d3ee;
    box-shadow: 0 0 0 2px rgb(34 211 238 / 45%);
  }
  .rank {
    flex: 0 0 auto;
    min-width: 1.6rem;
    font-size: 0.62rem;
    font-weight: 800;
    color: #c4b5fd;
  }
  .object-copy {
    display: grid;
    min-width: 0;
  }
  .object-copy strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.76rem;
  }
  .object-meta {
    font-size: 0.64rem;
    color: #94a3b8;
  }
  .inspect-mark {
    margin-inline-start: auto;
    font-size: 0.74rem;
    color: #94a3b8;
  }
  .details-toggle {
    border: 1px solid rgb(255 255 255 / 18%);
    background: rgb(19 27 42 / 90%);
    color: #cbd5e1;
    border-radius: 8px;
    padding: 0 0.4rem;
  }
  .expand {
    margin-top: 0.2rem;
    min-height: 28px;
    border: 0;
    background: transparent;
    color: #67e8f9;
    font-size: 0.7rem;
    text-decoration: underline;
  }
</style>
