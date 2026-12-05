<script lang="ts">
  /**
   * UX-COMBAT-DECLARATION · declaración de combate.
   *
   * Dirección C: el campo sigue siendo una vía completa (tocar cartas) y esta
   * hoja es **otra vía completa** sobre el mismo borrador — nunca un segundo
   * estado. Lee `session.attacks`/`session.blocks`/`session.selected` y escribe
   * sólo a través del `session`, así que un clic en una carta y un clic aquí
   * producen exactamente la misma declaración.
   *
   * Qué se muestra viene del motor: `valid_attacker_ids`,
   * `valid_attack_targets_by_attacker`, `valid_block_targets`, `block_capacities`,
   * `block_requirements`, `must_be_blocked_targets` y las restricciones
   * publicadas. Aquí no se re-deriva ninguna regla; Phase conserva la autoridad
   * final al confirmar y la hoja no bloquea la confirmación por una regla
   * recalculada: informa de condiciones y errores de los conjuntos publicados.
   *
   * Teclado: cada lista es un único punto de tabulación con *roving tabindex*
   * real — las flechas mueven el foco del documento, Inicio/Fin saltan, Enter y
   * Espacio activan la criatura enfocada. El foco se reubica si la opción
   * desaparece, y el destino y la confirmación son alcanzables sin ratón.
   */
  import { tick } from 'svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import {
    attackTargetLabel,
    authorityLabel,
    blockCapacity,
    blockPairsOf,
    declarationModel,
    eligibleAttackers,
    eligibleBlockers,
    isAssigned,
    legalBlockTargets,
    sameAttackTarget
  } from '#lib/game/combat.ts';
  import type { AttackTarget, GameObject, ObjectId } from '#lib/engine/types.ts';

  const s = $derived(session.snapshot);
  const objects = $derived((s?.state.objects ?? {}) as Record<string, GameObject>);
  const authority = $derived(session.combatAuthority);
  const attackMode = $derived(s?.state.waiting_for.type === 'DeclareAttackers');
  const eligible = $derived(eligibleAttackers(s, session.attacks, objects));
  const model = $derived(declarationModel(s, session.blocks, objects, session.attacks));
  const blockerIds = $derived(model.blockers.map((row) => row.id));
  const eligibleIds = $derived(eligible.map((row) => row.id));
  const attackCount = $derived(Object.keys(session.attacks).length);
  const blockCount = $derived(model.blockers.reduce((sum, row) => sum + row.attackers.length, 0));

  /**
   * La selección intermedia es **una sola**: `session.selected`. La hoja no
   * guarda su propia bloqueadora pendiente, así que una selección iniciada en el
   * campo se completa aquí y viceversa, y ninguna sobrevive a un cambio de
   * ventana, de revisión o de asiento (`session.apply` las limpia).
   */
  const pendingBlocker = $derived(
    session.selected !== null && !attackMode && legalBlockTargets(s, session.selected).length > 0
      ? session.selected
      : null
  );
  /** Atacante cuyo destino se está eligiendo (o ya elegido con varios destinos). */
  const destinationOwner = $derived(
    attackMode && session.selected !== null && eligible.some((row) => row.id === session.selected)
      ? session.selected
      : null
  );
  const pendingAtCapacity = $derived(
    pendingBlocker !== null && (session.blocks[String(pendingBlocker)] ?? []).length >= blockCapacity(s, pendingBlocker)
  );

  const nameOf = (id: ObjectId) => objects[String(id)]?.name ?? `Objeto ${id}`;
  const targetKey = (id: ObjectId, target: AttackTarget) => `${id}:${target.type}:${target.data}`;

  /* ---------------------------------------------------------------- */
  /* Roving tabindex con foco real                                     */
  /* ---------------------------------------------------------------- */

  let attackerListEl = $state<HTMLUListElement | null>(null);
  let assignListEl = $state<HTMLUListElement | null>(null);
  let assignFocusId = $state<ObjectId | null>(null);
  let blockerListEl = $state<HTMLUListElement | null>(null);
  let destinationListEl = $state<HTMLUListElement | null>(null);
  let attackerFocusId = $state<ObjectId | null>(null);
  let blockerFocusId = $state<ObjectId | null>(null);
  let destinationFocusKey = $state<string | null>(null);

  const attackerTabId = $derived(attackerFocusId !== null && eligibleIds.includes(attackerFocusId) ? attackerFocusId : eligibleIds[0] ?? null);
  /** Atacantes que aceptan el par con la bloqueadora pendiente, en orden de Phase. */
  const assignableIds = $derived(
    pendingBlocker === null || pendingAtCapacity
      ? []
      : model.attackers
          .filter((row) => legalBlockTargets(s, pendingBlocker).includes(row.id) && !isAssigned(session.blocks, pendingBlocker, row.id))
          .map((row) => row.id)
  );
  const assignTabId = $derived(assignFocusId !== null && assignableIds.includes(assignFocusId) ? assignFocusId : assignableIds[0] ?? null);
  const blockerTabId = $derived(blockerFocusId !== null && blockerIds.includes(blockerFocusId) ? blockerFocusId : blockerIds[0] ?? null);
  const destinationKeys = $derived(
    destinationOwner === null
      ? []
      : (eligible.find((row) => row.id === destinationOwner)?.targets ?? []).map((target) => targetKey(destinationOwner, target))
  );
  const destinationTabKey = $derived(
    destinationFocusKey !== null && destinationKeys.includes(destinationFocusKey) ? destinationFocusKey : destinationKeys[0] ?? null
  );

  function nodeIn(container: HTMLElement | null, attribute: string, value: string | number | null): HTMLElement | null {
    if (!container || value === null) return null;
    return container.querySelector<HTMLElement>(`[${attribute}="${String(value).replace(/"/g, '\\"')}"]`);
  }

  /**
   * Mueve el foco **del documento** a la opción `index` de la lista. El estado
   * sólo recuerda dónde estaba el foco; el movimiento lo hace `focus()`.
   */
  function moveFocus(
    list: 'attacker' | 'blocker' | 'destination' | 'assign',
    index: number,
    activate: () => void
  ): void {
    if (list === 'attacker') {
      const id = eligibleIds[index];
      if (id === undefined) return;
      attackerFocusId = id;
      nodeIn(attackerListEl, 'data-combat-attacker', id)?.focus();
      return;
    }
    if (list === 'assign') {
      const id = assignableIds[index];
      if (id === undefined) return;
      assignFocusId = id;
      nodeIn(assignListEl, 'data-combat-assign', id)?.focus();
      return;
    }
    if (list === 'blocker') {
      const id = blockerIds[index];
      if (id === undefined) return;
      blockerFocusId = id;
      nodeIn(blockerListEl, 'data-combat-blocker', id)?.focus();
      return;
    }
    const key = destinationKeys[index];
    if (key === undefined) {
      activate();
      return;
    }
    destinationFocusKey = key;
    nodeIn(destinationListEl, 'data-combat-destination', key)?.focus();
  }

  function handleKey(
    event: KeyboardEvent,
    list: 'attacker' | 'blocker' | 'destination' | 'assign',
    index: number,
    length: number,
    activate: () => void
  ) {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        event.preventDefault();
        moveFocus(list, (index + 1) % length, activate);
        return;
      case 'ArrowUp':
      case 'ArrowLeft':
        event.preventDefault();
        moveFocus(list, (index - 1 + length) % length, activate);
        return;
      case 'Home':
        event.preventDefault();
        moveFocus(list, 0, activate);
        return;
      case 'End':
        event.preventDefault();
        moveFocus(list, length - 1, activate);
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        activate();
        return;
    }
  }

  /**
   * Si la opción enfocada desaparece (el prompt cambió, el cupo se agotó), el
   * foco no se queda perdido: se reubica en la opción más cercana que quede.
   */
  $effect(() => {
    if (attackerFocusId !== null && !eligibleIds.includes(attackerFocusId)) {
      attackerFocusId = attackerTabId;
    }
    if (blockerFocusId !== null && !blockerIds.includes(blockerFocusId)) {
      blockerFocusId = blockerTabId;
    }
    if (destinationFocusKey !== null && !destinationKeys.includes(destinationFocusKey)) {
      destinationFocusKey = destinationTabKey;
    }
    if (assignFocusId !== null && !assignableIds.includes(assignFocusId)) {
      assignFocusId = assignTabId;
    }
  });

  /* ---------------------------------------------------------------- */
  /* Acciones — todas pasan por el mismo `session`                     */
  /* ---------------------------------------------------------------- */

  function toggleAttacker(id: ObjectId) {
    if (!authority.canAct) return;
    const row = eligible.find((entry) => entry.id === id);
    if (!row) return;
    if (row.selected) {
      // Deseleccionar es reversible: quita el atacante del borrador.
      session.removeAttack(id);
      if (session.selected === id) session.selected = null;
      return;
    }
    session.selected = session.selected === id ? null : id;
    // Un único destino legal no es una decisión: se elige por el jugador.
    if (row.targets.length === 1) session.chooseAttackDestination(id, row.targets[0]);
  }

  function chooseDestination(id: ObjectId, target: AttackTarget) {
    if (!authority.canAct) return;
    session.chooseAttackDestination(id, target);
  }

  /**
   * Elegir una bloqueadora es el primer paso de un par. Si hay atacantes
   * legales, el foco (y el siguiente Tab) continúa en ellos: sin esto el usuario
   * de teclado tendría que volver atrás en el orden del documento.
   */
  async function toggleBlocker(id: ObjectId) {
    if (!authority.canAct) return;
    const picking = session.selected !== id;
    session.selected = picking ? id : null;
    if (!picking) return;
    await tick();
    assignListEl?.querySelector<HTMLElement>('[data-combat-assign]')?.focus();
  }

  function assignTo(attacker: ObjectId) {
    if (pendingBlocker === null) return;
    session.assignBlock(attacker, pendingBlocker);
    if (blockCapacity(s, pendingBlocker) <= (session.blocks[String(pendingBlocker)] ?? []).length) session.selected = null;
  }
</script>

{#if authority.canAct}
  <section class="combat" aria-label={attackMode ? 'Declaración de atacantes' : 'Declaración de bloqueos'} data-combat-authority={authority.reason}>
    {#if attackMode}
      <div class="head">
        <strong>Atacantes</strong>
        <span class="count" data-combat-count>{attackCount} de {eligibleIds.length}</span>
        <span class="muted small">Toca para elegir; el destino se elige aquí o en el campo.</span>
      </div>

      {#if eligible.length}
        <ul class="rows" aria-label="Atacantes elegibles" bind:this={attackerListEl} data-combat-list="attackers">
          {#each eligible as row, index (row.id)}
            <li class="row" class:picked={row.selected} class:pending={session.selected === row.id}>
              <button
                type="button"
                class="picker"
                data-combat-attacker={row.id}
                aria-pressed={row.selected}
                aria-label={`${nameOf(row.id)}: ${row.selected ? 'ataca' : 'sin declarar'}${row.targets.length === 1 ? `, destino ${attackTargetLabel(row.targets[0], objects)}` : `, ${row.targets.length} destinos`}`}
                tabindex={attackerTabId === row.id ? 0 : -1}
                onclick={() => toggleAttacker(row.id)}
                onkeydown={(event) => handleKey(event, 'attacker', index, eligible.length, () => toggleAttacker(row.id))}
              >{nameOf(row.id)}</button>
              <span class="meta">
                {#if row.target}
                  → {attackTargetLabel(row.target, objects)}
                {:else if row.targets.length}
                  {row.targets.length} destino{row.targets.length === 1 ? '' : 's'}
                {:else}
                  sin destinos legales
                {/if}
                {#if row.mustAttack} · debe atacar{/if}
                {#if row.cantAttack} · no puede atacar{/if}
              </span>
              {#if destinationOwner === row.id && row.targets.length}
                <ul class="destinations" aria-label={`Destino de ${nameOf(row.id)}`} bind:this={destinationListEl} data-combat-list="destinations">
                  {#each row.targets as target, targetIndex (targetKey(row.id, target))}
                    <li>
                      <button
                        type="button"
                        class="chip"
                        data-combat-destination={targetKey(row.id, target)}
                        aria-pressed={sameAttackTarget(row.target, target)}
                        tabindex={destinationTabKey === targetKey(row.id, target) ? 0 : -1}
                        onclick={() => chooseDestination(row.id, target)}
                        onkeydown={(event) => handleKey(event, 'destination', targetIndex, row.targets.length, () => chooseDestination(row.id, target))}
                      >{attackTargetLabel(target, objects)}</button>
                    </li>
                  {/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">Phase no publica criaturas propias que puedan atacar en esta ventana.</p>
      {/if}

      <ul class="pairs" aria-label="Atacantes elegidos">
        {#each Object.entries(session.attacks) as [id, destination] (id)}
          <li>
            <span>{objects[id]?.name ?? `Objeto ${id}`} ataca a {attackTargetLabel(destination, objects)}</span>
            <button type="button" class="chip" aria-label={`Quitar ${objects[id]?.name ?? id} del ataque`} onclick={() => session.removeAttack(Number(id))}>Quitar</button>
          </li>
        {:else}
          <li>No has elegido atacantes.</li>
        {/each}
      </ul>
    {:else}
      <div class="head">
        <strong>Bloqueos</strong>
        <span class="count" data-combat-count>{blockCount} {blockCount === 1 ? 'asignación' : 'asignaciones'}</span>
        <span class="muted small">Elige una bloqueadora y luego el atacante, aquí o en el campo.</span>
      </div>

      {#if model.attackers.length}
        <ul class="rows" class:assign-sticky={pendingBlocker !== null} aria-label="Atacantes a bloquear" bind:this={assignListEl} data-combat-list="assignable">
          {#each model.attackers as row, index (row.id)}
            <li class="row" class:obliged={row.mustBeBlockedBy.length > 0}>
              <span class="who">{nameOf(row.id)}</span>
              <span class="where">→ {attackTargetLabel(row.target, objects)}</span>
              <span class="meta">
                {row.blockers.length} bloqueadora{row.blockers.length === 1 ? '' : 's'}
                {#if row.required > 1} · mínimo {row.required}{/if}
                {#if row.mustBeBlockedBy.length} · {row.mustBeBlockedBy.map(nameOf).join(', ')} debe{row.mustBeBlockedBy.length === 1 ? '' : 'n'} bloquear{/if}
              </span>
              {#if row.blockers.length}
                <span class="chips">
                  {#each row.blockers as blocker (blocker)}
                    <button
                      type="button"
                      class="chip"
                      aria-label={`Quitar bloqueo de ${nameOf(blocker)} sobre ${nameOf(row.id)}`}
                      onclick={() => session.unassignBlock(row.id, blocker)}
                    >{nameOf(blocker)} ×</button>
                  {/each}
                </span>
              {/if}
              {#if assignableIds.includes(row.id)}
                <button
                  type="button"
                  class="assign"
                  data-combat-assign={row.id}
                  tabindex={assignTabId === row.id ? 0 : -1}
                  aria-label={`Bloquear con ${nameOf(pendingBlocker!)} · ${nameOf(row.id)}`}
                  onclick={() => assignTo(row.id)}
                  onkeydown={(event) => handleKey(event, 'assign', index, assignableIds.length, () => assignTo(row.id))}
                >
                  Bloquear con {nameOf(pendingBlocker!)}
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">No hay atacantes que bloquear.</p>
      {/if}

      <div class="head">
        <strong>Tus bloqueadoras</strong>
        <span class="muted small">Flechas para recorrer, Enter para elegir.</span>
      </div>
      {#if model.blockers.length}
        <ul class="rows" aria-label="Bloqueadoras disponibles" bind:this={blockerListEl} data-combat-list="blockers">
          {#each model.blockers as row, index (row.id)}
            <li class="row" class:picked={pendingBlocker === row.id} class:full={row.attackers.length >= row.capacity}>
              <button
                type="button"
                class="picker"
                data-combat-blocker={row.id}
                aria-pressed={pendingBlocker === row.id}
                aria-label={`${nameOf(row.id)}: ${row.attackers.length} de ${Number.isFinite(row.capacity) ? row.capacity : 'cualquier'} bloqueo(s), ${row.legal.length} atacante(s) legales`}
                tabindex={blockerTabId === row.id ? 0 : -1}
                onclick={() => toggleBlocker(row.id)}
                onkeydown={(event) => handleKey(event, 'blocker', index, model.blockers.length, () => toggleBlocker(row.id))}
              >{nameOf(row.id)}</button>
              <span class="meta">
                {row.attackers.length}/{Number.isFinite(row.capacity) ? row.capacity : '∞'}
                {#if row.legal.length === 0} · sin atacantes legales{/if}
                {#if row.constraint?.kind === 'MustBlock'} · debe bloquear{/if}
                {#if row.constraint?.kind === 'CantBlock'} · no puede bloquear{/if}
              </span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">No tienes bloqueadoras válidas.</p>
      {/if}

      <ul class="pairs" aria-label="Bloqueos elegidos">
        {#each blockPairsOf(session.blocks) as [blocker, attacker] (blocker + ':' + attacker)}
          <li>
            <span>{nameOf(blocker)} bloquea a {nameOf(attacker)}</span>
            <button type="button" class="chip" aria-label={`Quitar el bloqueo de ${nameOf(blocker)} sobre ${nameOf(attacker)}`} onclick={() => session.unassignBlock(attacker, blocker)}>Quitar</button>
          </li>
        {:else}
          <li>No has elegido bloqueos.</li>
        {/each}
      </ul>
    {/if}

    {#if pendingBlocker !== null}
      <p class="hint" role="status" data-combat-hint>
        {#if pendingAtCapacity}
          {nameOf(pendingBlocker)} ya bloquea al máximo que permite Phase ({Number.isFinite(blockCapacity(s, pendingBlocker)) ? blockCapacity(s, pendingBlocker) : '∞'}).
        {:else}
          {nameOf(pendingBlocker)} seleccionada: elige el atacante en la lista o en el campo.
        {/if}
        <button type="button" class="chip" onclick={() => (session.selected = null)}>Cancelar</button>
      </p>
    {/if}

    {#if model.conditionsText.length}
      <ul class="notes" aria-label="Condiciones publicadas por Phase">
        {#each model.conditionsText as note, i (i)}<li data-combat-condition>{note}</li>{/each}
      </ul>
    {/if}
    {#if model.warnings.length}
      <ul class="notes" aria-label="Avisos">
        {#each model.warnings as note, i (i)}<li data-combat-warning>{note}</li>{/each}
      </ul>
    {/if}
    {#if model.errors.length}
      <ul class="notes errors" aria-live="assertive" aria-label="Problemas de la declaración">
        {#each model.errors as note, i (i)}<li data-combat-error>{note}</li>{/each}
      </ul>
    {/if}

    {#if (attackMode ? attackCount : blockCount) > 0}
      <div class="footer">
        <button type="button" class="chip" disabled={session.busy} data-combat-clear onclick={() => session.clearCombatDraft()}>Limpiar borrador</button>
        <span class="muted small">La confirmación es el botón principal de la decisión: el mismo borrador que ves aquí.</span>
      </div>
    {/if}
  </section>
{:else}
  <section class="combat waiting" aria-label="Ventana de combate de otro asiento" data-combat-waiting data-combat-reason={authority.reason}>
    <strong>{attackMode ? 'Declaración de atacantes' : 'Declaración de bloqueos'}</strong>
    <p class="muted" data-combat-waiting-text>{authorityLabel(authority)}. {#if authority.reason === 'other-seat'}Puedes ver la mesa, pero esta ventana no es de tu asiento: {/if}{#if authority.reason === 'unknown-actor'}Phase no publicó el asiento de esta ventana, así que no se ofrece ningún control de declaración. {/if}{#if authority.reason === 'unknown-viewer'}No se puede determinar qué asiento está mirando la mesa. {/if}La declaración aparecerá cuando esté disponible.</p>
  </section>
{/if}

<style>
  .combat {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    min-width: 0;
    /* La hoja crece con las filas pero la decisión nunca debe empujar el campo
       fuera de la ventana: a partir de aquí se desplaza ella misma. */
    max-height: min(46vh, 360px);
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .head .count {
    font-variant-numeric: tabular-nums;
    color: var(--ink-muted, #5d6672);
    font-size: 0.85rem;
  }
  .rows,
  .pairs,
  .destinations {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }
  .destinations {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 0.25rem;
    width: 100%;
  }
  .pairs li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.85rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.2rem 0.45rem;
    padding: 0.2rem 0.45rem;
    border: 1px solid var(--line, #2a3038);
    border-radius: 0.5rem;
    min-width: 0;
  }
  .row.obliged {
    border-color: var(--warn-border, #a2701f);
  }
  .row.picked {
    border-color: var(--accent, #4f9cf9);
  }
  .row.pending {
    box-shadow: inset 0 0 0 1px var(--accent, #4f9cf9);
  }
  .row.full .picker {
    opacity: 0.72;
  }
  .who {
    font-weight: 600;
  }
  .where,
  .meta {
    color: var(--ink-muted, #5d6672);
    font-size: 0.8rem;
    line-height: 1.25;
  }
  .chips {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }
  /* CR 509.1a: 44 px como mínimo en cada control de combate. */
  button {
    min-height: 44px;
    min-width: 44px;
    padding: 0 0.7rem;
    border-radius: 0.5rem;
    border: 1px solid var(--line, #2a3038);
    background: var(--surface-2, #171b21);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  button:focus-visible {
    outline: 2px solid var(--accent, #4f9cf9);
    outline-offset: 2px;
  }
  .picker[aria-pressed='true'] {
    border-color: var(--accent, #4f9cf9);
    box-shadow: inset 0 0 0 1px var(--accent, #4f9cf9);
  }
  .assign {
    background: var(--accent, #4f9cf9);
    border-color: var(--accent, #4f9cf9);
    color: var(--accent-ink, #fff8ef);
    font-weight: 600;
  }
  .footer {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .notes {
    margin: 0;
    padding-left: 1rem;
    color: var(--ink-muted, #5d6672);
    font-size: 0.8rem;
  }
  .notes.errors {
    color: var(--danger, #f28b82);
  }
  .hint {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    font-size: 0.85rem;
  }
  .muted {
    color: var(--ink-muted, #5d6672);
  }
  .small {
    font-size: 0.8rem;
  }
  .waiting strong {
    display: block;
    margin-bottom: 0.25rem;
  }
  .waiting p {
    margin: 0;
    font-size: 0.85rem;
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      transition: none !important;
    }
  }
</style>
