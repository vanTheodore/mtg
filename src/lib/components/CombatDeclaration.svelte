<script lang="ts">
  /**
   * UX-COMBAT-DECLARATION 1.0 · declaración de combate.
   *
   * Dirección C: el campo sigue siendo la interacción principal (tocar la
   * criatura, elegir destino, tocar bloqueadora) y esta hoja compacta es la
   * **vista relacional** del mismo borrador — nunca un segundo estado. Lee
   * `session.attacks` y `session.blocks` y escribe sólo a través de los métodos
   * del `session`, así que un clic en una carta y un clic aquí producen
   * exactamente la misma declaración.
   *
   * Lo que se muestra viene del motor: `valid_attack_targets_by_attacker`,
   * `block_requirements`, `block_capacities`, `must_be_blocked_targets` y los
   * conjuntos legales por bloqueadora. Aquí no se re-deriva ninguna regla; el
   * módulo `combat.ts` sólo hace la aritmética del borrador (cuántos van
   * asignados) y Phase conserva la autoridad final al confirmar.
   *
   * Teclado: cada lista es un único punto de tabulación con *roving tabindex*
   * (flechas mueven, Inicio/Fin saltan, Enter/Espacio actúan), lo que reduce las
   * 11 tabulaciones medidas en la auditoría a un puñado de paradas semánticas.
   */
  import { session } from '#lib/game/session.svelte.ts';
  import {
    attackTargetLabel,
    blockCapacity,
    blockPairsOf,
    declarationModel,
    isAssigned,
    legalBlockTargets
  } from '#lib/game/combat.ts';
  import type { GameObject, ObjectId } from '#lib/engine/types.ts';

  const s = $derived(session.snapshot);
  const objects = $derived((s?.state.objects ?? {}) as Record<string, GameObject>);
  const model = $derived(declarationModel(s, session.blocks, objects as Record<string, GameObject>));
  const attackMode = $derived(s?.state.waiting_for.type === 'DeclareAttackers');
  const authority = $derived(session.combatAuthority);
  const attackCount = $derived(Object.keys(session.attacks).length);
  /** Cuántas criaturas propias publicó Phase como atacables posibles. */
  const attackerPool = $derived(
    ((s?.state.waiting_for.data as { valid_attacker_ids?: ObjectId[] } | undefined)?.valid_attacker_ids ?? []).length
  );
  const blockCount = $derived(model.blockers.reduce((sum, row) => sum + row.attackers.length, 0));

  /** Bloqueadora pendiente: el paso «elige bloqueadora, luego atacante» sin arrastre. */
  let pendingBlocker = $state<ObjectId | null>(null);
  /** Índice con foco por lista (roving tabindex). */
  let attackerFocus = $state(0);
  let blockerFocus = $state(0);

  const nameOf = (id: ObjectId) => objects[String(id)]?.name ?? `Objeto ${id}`;

  /** Atacantes que Phase acepta para la bloqueadora pendiente y que aún caben en su cupo. */
  const pendingAtCapacity = $derived(
    pendingBlocker !== null && (session.blocks[String(pendingBlocker)] ?? []).length >= blockCapacity(s, pendingBlocker)
  );
  const pendingLegal = $derived(
    pendingAtCapacity || pendingBlocker === null
      ? []
      : legalBlockTargets(s, pendingBlocker).filter((id) => !isAssigned(session.blocks, pendingBlocker!, id))
  );

  function moveFocus(list: 'attacker' | 'blocker', delta: number, length: number) {
    if (!length) return;
    if (list === 'attacker') attackerFocus = (attackerFocus + delta + length) % length;
    else blockerFocus = (blockerFocus + delta + length) % length;
  }

  function onKey(event: KeyboardEvent, list: 'attacker' | 'blocker', index: number, length: number, activate: () => void) {
    const current = list === 'attacker' ? attackerFocus : blockerFocus;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        event.preventDefault();
        moveFocus(list, 1, length);
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        event.preventDefault();
        moveFocus(list, -1, length);
        break;
      case 'Home':
        event.preventDefault();
        if (list === 'attacker') attackerFocus = 0;
        else blockerFocus = 0;
        break;
      case 'End':
        event.preventDefault();
        if (list === 'attacker') attackerFocus = length - 1;
        else blockerFocus = length - 1;
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (index !== current) {
          if (list === 'attacker') attackerFocus = index;
          else blockerFocus = index;
        }
        activate();
        break;
    }
  }

  function pickBlocker(id: ObjectId) {
    pendingBlocker = pendingBlocker === id ? null : id;
  }

  function assignTo(attacker: ObjectId) {
    if (pendingBlocker === null) return;
    session.assignBlock(attacker, pendingBlocker);
    if (blockCapacity(s, pendingBlocker) <= (session.blocks[String(pendingBlocker)] ?? []).length) pendingBlocker = null;
  }
</script>

{#if authority.canAct}
  <section class="combat" aria-label={attackMode ? 'Declaración de atacantes' : 'Declaración de bloqueos'}>
    {#if attackMode}
      <div class="head">
        <strong>Atacantes</strong>
        <span class="count" data-combat-count>{attackCount} de {attackerPool}</span>
      </div>
      {#if attackCount}
        <ul class="rows" aria-label="Atacantes elegidos">
          {#each Object.entries(session.attacks) as [id, destination] (id)}
            <li>
              <span class="who">{objects[id]?.name ?? `Objeto ${id}`}</span>
              <span class="where">→ {attackTargetLabel(destination, objects)}</span>
              <button type="button" class="chip" aria-label={`Quitar ${objects[id]?.name ?? id} del ataque`} onclick={() => session.removeAttack(Number(id))}>Quitar</button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">Toca tus criaturas en el campo; si hay varios destinos, elige después el jugador o planeswalker.</p>
      {/if}
    {:else}
      <div class="head">
        <strong>Bloqueos</strong>
        <span class="count" data-combat-count>{blockCount} {blockCount === 1 ? 'asignación' : 'asignaciones'}</span>
      </div>

      {#if model.attackers.length}
        <ul class="rows" role="list" aria-label="Atacantes a bloquear">
          {#each model.attackers as row, index (row.id)}
            <li class="row" class:unmet={row.required > row.blockers.length}>
              <span class="who">{nameOf(row.id)}</span>
              <span class="where">→ {attackTargetLabel(row.target, objects)}</span>
              <span class="meta">
                {row.blockers.length} bloqueadora{row.blockers.length === 1 ? '' : 's'}{#if row.required > 0} · necesita {row.required}{/if}{#if row.mustBeBlockedBy.length} · debe ser bloqueado{/if}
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
              {#if pendingBlocker !== null && pendingLegal.includes(row.id)}
                <button type="button" class="assign" onclick={() => assignTo(row.id)} data-combat-assign={row.id}>
                  Bloquear con {nameOf(pendingBlocker)}
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">No hay atacantes que bloquear.</p>
      {/if}

      <div class="head">
        <strong>Bloqueadoras</strong>
        <span class="muted small">Elige una y luego el atacante.</span>
      </div>
      <ul class="rows" aria-label="Bloqueadoras disponibles">
        {#each model.blockers as row, index (row.id)}
          <li class="row" class:picked={pendingBlocker === row.id}>
            <button
              type="button"
              class="picker"
              aria-pressed={pendingBlocker === row.id}
              aria-label={`${nameOf(row.id)}: ${row.attackers.length} de ${Number.isFinite(row.capacity) ? row.capacity : 'cualquier'} bloqueo(s)`}
              tabindex={index === blockerFocus ? 0 : -1}
              data-combat-blocker={row.id}
              onclick={() => pickBlocker(row.id)}
              onkeydown={(event) => onKey(event, 'blocker', index, model.blockers.length, () => pickBlocker(row.id))}
            >{nameOf(row.id)}</button>
            <span class="meta">
              {row.attackers.length}/{Number.isFinite(row.capacity) ? row.capacity : '∞'}{#if row.legal.length === 0} · sin atacantes legales{/if}{#if row.constraint?.kind === 'MustBlock'} · debe bloquear{/if}{#if row.constraint?.kind === 'CantBlock'} · no puede bloquear{/if}
            </span>
          </li>
        {/each}
        {#if !model.blockers.length}<li class="muted">No tienes bloqueadoras válidas.</li>{/if}
      </ul>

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

      {#if pendingBlocker !== null}
        <p class="hint" role="status" data-combat-hint>
          {#if pendingAtCapacity}
            {nameOf(pendingBlocker)} ya bloquea al máximo que permite Phase ({Number.isFinite(blockCapacity(s, pendingBlocker)) ? blockCapacity(s, pendingBlocker) : '∞'}).
          {:else}
            {nameOf(pendingBlocker)} seleccionada: elige el atacante en la lista o en el campo.
          {/if}
          <button type="button" class="chip" onclick={() => (pendingBlocker = null)}>Cancelar</button>
        </p>
      {/if}

      {#if model.notes.length}
        <ul class="notes" aria-live="polite">
          {#each model.notes as note, i (i)}<li>{note}</li>{/each}
        </ul>
      {/if}
    {/if}

    {#if (attackMode ? attackCount : blockCount) > 0}
      <div class="footer">
        <button type="button" class="chip" disabled={session.busy} data-combat-clear onclick={() => { session.clearCombatDraft(); pendingBlocker = null; }}>Limpiar borrador</button>
        <span class="muted small">La confirmación es el botón principal de la decisión: el mismo borrador que ves aquí.</span>
      </div>
    {/if}

  </section>
{:else}
  <section class="combat waiting" aria-label="Ventana de combate de otro asiento" data-combat-waiting>
    <strong>{attackMode ? 'Declaración de atacantes' : 'Declaración de bloqueos'} del jugador {(authority.actor ?? 0) + 1}</strong>
    <p class="muted">
      Phase asignó esta ventana al jugador {(authority.actor ?? 0) + 1}; tu asiento ({((authority.viewer ?? 0) + 1)}) puede verla pero no declarar en ella.
      {#if attackMode}Los atacantes aparecerán con sus destinos cuando se confirme. {:else}Los bloqueos aparecerán cuando se confirmen. {/if}
      Puedes seguir inspeccionando el campo.
    </p>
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
    max-height: min(42vh, 320px);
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
    color: var(--muted, #9aa4b2);
    font-size: 0.85rem;
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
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
  .row.unmet {
    border-color: var(--warn-border, #a2701f);
  }
  .row.picked {
    border-color: var(--accent, #4f9cf9);
  }
  .who {
    font-weight: 600;
  }
  .where,
  .meta {
    color: var(--muted, #9aa4b2);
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
    color: #06121f;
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
    color: var(--muted, #9aa4b2);
    font-size: 0.85rem;
  }
  .hint {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .muted {
    color: var(--muted, #9aa4b2);
  }
  .small {
    font-size: 0.8rem;
  }
  .waiting strong {
    display: block;
    margin-bottom: 0.25rem;
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      transition: none !important;
    }
  }
</style>
