<script lang="ts">
  /**
   * UX-COMBAT-RESOLUTION · editor del reparto de daño.
   *
   * Sustituye la lista de candidatos de Phase (`legal.actions`) por una hoja
   * compacta sobre **el mismo contrato**: la ventana publica la fuente, el
   * total, los destinos y la sugerencia; la hoja sólo escribe un borrador y lo
   * traduce a la acción exacta (`resolution.ts`). El motor conserva la
   * autoridad: nada de lo que aquí se muestre como válido está aprobado hasta
   * que Phase responde.
   *
   * Reglas de la entrega que se ven en el código:
   *  - reparto **libre**: no hay orden letal obligatorio (Foundations 2024);
   *  - el exceso de arrollar exige cubrir el mínimo letal de cada bloqueadora
   *    (CR 702.19b), y se dice con palabras, no con un color;
   *  - `AsThoughUnblocked` no tiene controles de reparto: se responde vacío;
   *  - total cero se confirma con reparto vacío;
   *  - la sugerencia es un atajo que **escribe el borrador** y nunca confirma;
   *  - cero destinos inventados: si una bloqueadora abandonó el combate, no
   *    aparece porque Phase no la publica.
   *
   * A11Y-1: cada fila es un grupo con etiqueta, los números son controles
   * semánticos, los modos son radios, el restante se anuncia con retardo (no en
   * cada tecla), todos los objetivos son ≥ 44 px y el movimiento se reduce con
   * `prefers-reduced-motion`. No se capturan atajos globales: mientras el foco
   * está en el editor, las teclas son del editor.
   */
  import { session } from '#lib/game/session.svelte.ts';
  import {
    applyLethalMinimums,
    applySuggestion,
    assignRemainder,
    assignedAmount,
    bumpAmount,
    canConfirm,
    clearAll,
    damageAuthority,
    clearRow,
    createDraft,
    describeDraft,
    draftIssues,
    draftTotal,
    overAssigned,
    projectDamageWindow,
    remainingTotal,
    setAmount,
    setMode,
    suggestionFits,
    type DamageDraft,
    type DamageMode
  } from '#lib/game/resolution.ts';
  import type { GameObject, ObjectId } from '#lib/engine/types.ts';

  const s = $derived(session.snapshot);
  const window_ = $derived(projectDamageWindow(s));
  const objects = $derived((s?.state.objects ?? {}) as Record<string, GameObject>);

  /** Un borrador por identidad de ventana: la anterior no se reutiliza. */
  let draft = $state<DamageDraft | null>(null);
  let draftIdentity = $state<string | null>(null);
  let announced = $state('');

  $effect(() => {
    const live = window_;
    if (!live) {
      draft = null;
      draftIdentity = null;
      return;
    }
    if (draftIdentity !== live.identity) {
      draft = createDraft(live);
      draftIdentity = live.identity;
    }
  });

  const active = $derived<DamageDraft | null>(window_ && draftIdentity === window_.identity ? draft : null);
  const total = $derived(window_ && active ? draftTotal(window_, active) : null);
  const remaining = $derived(window_ && active ? remainingTotal(window_, active) : 0);
  const over = $derived(window_ && active ? overAssigned(window_, active) : 0);
  const issues = $derived(window_ && active ? draftIssues(window_, active) : []);
  const confirmable = $derived(Boolean(window_ && active && canConfirm(window_, active)));
  /**
   * Autoridad publicada por Phase (`player`). Un asiento que no decide **no**
   * ve el editor: enseñar controles que no pueden enviarse sería prometer algo
   * que el motor no acepta.
   */
  const foreign = $derived(window_ ? damageAuthority(window_, s?.viewer) : null);
  const own = $derived(Boolean(window_ && !foreign));
  const atuSelected = $derived(active?.mode === 'AsThoughUnblocked');
  const suggestionAvailable = $derived(Boolean(window_ && active && suggestionFits(window_, active)));

  function nameOf(id: ObjectId | null): string {
    if (id === null) return 'la fuente';
    return objects[String(id)]?.name ?? `Objeto ${id}`;
  }

  function defenderName(): string {
    if (!window_) return 'el defensor';
    const target = window_.attackTarget;
    if (target?.type === 'Planeswalker' && typeof target.data === 'number') return nameOf(target.data);
    if (target?.type === 'Player' && typeof target.data === 'number') return `Jugador ${target.data + 1}`;
    if (window_.defendingPlayer !== null) return `Jugador ${window_.defendingPlayer + 1}`;
    return 'el defensor';
  }

  function edit(next: DamageDraft | null) {
    if (next) draft = next;
  }

  function onAmount(id: ObjectId, raw: string) {
    if (!window_ || !active) return;
    const parsed = raw.trim() === '' ? 0 : Number.parseInt(raw, 10);
    edit(setAmount(window_, active, id, Number.isNaN(parsed) ? 0 : parsed));
  }

  function onExtra(field: 'trample' | 'controller', raw: string) {
    if (!window_ || !active) return;
    const parsed = raw.trim() === '' ? 0 : Number.parseInt(raw, 10);
    const value = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
    edit({ ...active, [field === 'trample' ? 'trampleDamage' : 'controllerDamage']: value });
  }

  async function confirm() {
    if (!window_ || !active) return;
    // `submitDamageAssignment` vuelve a comprobar asiento, identidad y
    // duplicados, y rechaza localmente un reparto incompleto: la acción que
    // sale de aquí es exactamente la que el editor muestra.
    await session.submitDamageAssignment(window_, active);
    if (window_ && session.snapshot?.state.waiting_for.type === window_.kind) {
      announced = `Reparto enviado: ${describeDraft(window_, active)}.`;
    }
  }

  // El anuncio del restante se agrupa: una frase por pausa de edición, no una
  // por tecla. La cifra visible, en cambio, está siempre en el pie.
  let announceTimer: ReturnType<typeof setTimeout> | null = null;
  $effect(() => {
    const value = remaining;
    const live = Boolean(window_ && active);
    if (!live) return;
    if (announceTimer) clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      announced = value > 0 ? `Quedan ${value} de daño por repartir.` : 'No queda daño por repartir.';
    }, 400);
    return () => {
      if (announceTimer) clearTimeout(announceTimer);
    };
  });
</script>

<section
  class="resolution"
  aria-label="Asignación de daño de combate"
  data-damage-window={window_?.kind ?? ''}
  data-window-identity={window_?.identity ?? ''}
  data-damage-remaining={remaining}
  data-damage-mode={active?.mode ?? ''}
  data-damage-confirmable={confirmable ? 'true' : 'false'}
>
  {#if !window_ || !active}
    <p class="empty">La mesa no está repartiendo daño de combate.</p>
  {:else if !own}
    <p class="empty" data-damage-foreign>{foreign?.message ?? 'Este reparto pertenece a otro asiento.'}</p>
  {:else}
    <header class="head">
      <h2 id="resolution-title">
        {window_.kind === 'AssignCombatDamage' ? 'Daño de combate' : 'Daño de la bloqueadora'}
      </h2>
      <p class="source">
        <strong>{nameOf(window_.sourceId)}</strong>
        {#if window_.kind === 'AssignCombatDamage'}
          reparte <strong>{total ?? window_.publishedPower ?? 0}</strong> de daño
        {:else}
          reparte <strong>{total ?? 0}</strong> entre las criaturas que bloquea
        {/if}
      </p>
    </header>

    {#if window_.modes.length > 1}
      <fieldset class="modes">
        <legend>Modo de asignación</legend>
        {#each window_.modes as mode (mode)}
          <label class="mode">
            <input
              type="radio"
              name="damage-mode"
              value={mode}
              checked={active.mode === mode}
              onchange={() => window_ && edit(setMode(window_, active!, mode as DamageMode))}
              data-damage-mode-option={mode}
            />
            <span>{mode === 'Normal' ? 'Reparto normal' : 'Como si no estuviera bloqueada'}</span>
          </label>
        {/each}
      </fieldset>
    {/if}

    {#if atuSelected}
      <p class="atu">
        Todo el daño va a <strong>{defenderName()}</strong> como si la criatura no estuviera bloqueada. No hay nada que
        repartir: se confirma con un reparto vacío.
      </p>
    {:else}
      {#if !window_.destinations.length && window_.trample === null}
        <p class="atu">
          Ninguna criatura sigue bloqueando: el reparto normal vale <strong>0</strong> y se confirma vacío.
        </p>
      {/if}

      <div class="rows" role="list">
        {#each window_.destinations as destination (destination.id)}
          {@const amount = assignedAmount(active, destination.id)}
          {@const minimum = destination.lethalMinimum}
          <div class="row" role="listitem" data-damage-row={destination.id}>
            <div class="who">
              <span class="name">{nameOf(destination.id)}</span>
              <span class="status" id={`row-status-${destination.id}`} data-damage-status={destination.id}>
                {#if minimum !== null}
                  <span data-damage-lethal={minimum}>
                    {amount >= minimum ? `letal (mínimo letal ${minimum})` : `faltan ${minimum - amount} (mínimo letal ${minimum})`}
                  </span>
                {/if}
              </span>
            </div>
            <div class="stepper">
              <button
                type="button"
                class="step"
                aria-label={`Quitar un punto de daño a ${nameOf(destination.id)}`}
                disabled={amount <= 0}
                onclick={() => window_ && edit(bumpAmount(window_, active!, destination.id, -1))}
              >−</button>
              <input
                class="amount"
                type="number"
                inputmode="numeric"
                min="0"
                step="1"
                max={total ?? undefined}
                aria-label={`Daño para ${nameOf(destination.id)}`}
                aria-describedby={`row-status-${destination.id}`}
                value={amount}
                oninput={(event) => onAmount(destination.id, event.currentTarget.value)}
              />
              <button
                type="button"
                class="step"
                aria-label={`Añadir un punto de daño a ${nameOf(destination.id)}`}
                onclick={() => window_ && edit(bumpAmount(window_, active!, destination.id, 1))}
              >+</button>
              <button
                type="button"
                class="clear"
                aria-label={`Limpiar el daño de ${nameOf(destination.id)}`}
                onclick={() => window_ && edit(clearRow(window_, active!, destination.id))}
              >Limpiar</button>
            </div>
          </div>
        {/each}

        {#if window_.trample !== null}
          <div class="row extra" role="listitem" data-damage-row="trample">
            <div class="who">
              <span class="name">Exceso a {defenderName()}</span>
              <span class="status">sólo tras el mínimo letal</span>
            </div>
            <div class="stepper">
              <button
                type="button"
                class="step"
                aria-label="Quitar un punto de exceso de arrollar"
                disabled={active.trampleDamage <= 0}
                onclick={() => window_ && edit({ ...active!, trampleDamage: Math.max(0, active!.trampleDamage - 1) })}
              >−</button>
              <input
                class="amount"
                type="number"
                inputmode="numeric"
                min="0"
                step="1"
                aria-label="Daño de exceso de arrollar al defensor"
                value={active.trampleDamage}
                oninput={(event) => onExtra('trample', event.currentTarget.value)}
              />
              <button
                type="button"
                class="step"
                aria-label="Añadir un punto de exceso de arrollar"
                onclick={() => window_ && edit({ ...active!, trampleDamage: active!.trampleDamage + 1 })}
              >+</button>
              <button
                type="button"
                class="clear"
                aria-label="Limpiar el exceso de arrollar"
                onclick={() => window_ && edit({ ...active!, trampleDamage: 0 })}
              >Limpiar</button>
            </div>
          </div>
        {/if}

        {#if window_.attackTarget?.type === 'Planeswalker'}
          <div class="row extra" role="listitem" data-damage-row="controller">
            <div class="who">
              <span class="name">Al controlador</span>
              <span class="status">sólo el exceso sobre la lealtad</span>
            </div>
            <div class="stepper">
              <button
                type="button"
                class="step"
                aria-label="Quitar un punto al controlador"
                disabled={active.controllerDamage <= 0}
                onclick={() => window_ && edit({ ...active!, controllerDamage: Math.max(0, active!.controllerDamage - 1) })}
              >−</button>
              <input
                class="amount"
                type="number"
                inputmode="numeric"
                min="0"
                step="1"
                aria-label="Daño al controlador del planeswalker"
                value={active.controllerDamage}
                oninput={(event) => onExtra('controller', event.currentTarget.value)}
              />
              <button
                type="button"
                class="step"
                aria-label="Añadir un punto al controlador"
                onclick={() => window_ && edit({ ...active!, controllerDamage: active!.controllerDamage + 1 })}
              >+</button>
              <button
                type="button"
                class="clear"
                aria-label="Limpiar el daño al controlador"
                onclick={() => window_ && edit({ ...active!, controllerDamage: 0 })}
              >Limpiar</button>
            </div>
          </div>
        {/if}
      </div>

      <div class="shortcuts">
        <button
          type="button"
          data-damage-shortcut="lethal"
          onclick={() => window_ && edit(applyLethalMinimums(window_, active!))}
        >Mínimo letal</button>
        {#if window_.destinations.length}
          <button
            type="button"
            data-damage-shortcut="remainder"
            onclick={() => window_ && edit(assignRemainder(window_, active!, window_.destinations[0].id))}
          >Asignar resto</button>
        {/if}
        {#if window_.trample !== null}
          <button
            type="button"
            data-damage-shortcut="trample-remainder"
            onclick={() => window_ && edit(assignRemainder(window_, active!, 'trample'))}
          >Resto a arrollar</button>
        {/if}
        {#if suggestionAvailable}
          <button
            type="button"
            data-damage-shortcut="suggestion"
            onclick={() => window_ && edit(applySuggestion(window_, active!))}
          >Sugerencia del motor</button>
        {/if}
        <button
          type="button"
          data-damage-shortcut="clear"
          onclick={() => window_ && edit(clearAll(window_, active!))}
        >Limpiar reparto</button>
      </div>
    {/if}

    {#if issues.length}
      <ul class="issues" aria-live="polite" data-damage-issues={issues.length}>
        {#each issues as issue (issue.code + (issue.destination ?? ''))}
          <li>{issue.message}</li>
        {/each}
      </ul>
    {/if}

    {#if session.damageNotice}
      <p class="notice" role="status" data-damage-notice>{session.damageNotice}</p>
    {/if}

    <footer class="foot">
      <p class="remaining" data-damage-remaining-label>
        {#if atuSelected}
          Reparto vacío
        {:else if total === null}
          Total no publicado por Phase
        {:else if over > 0}
          Te pasas por <strong>{over}</strong>
        {:else}
          Restante <strong data-damage-restante>{remaining}</strong> de {total}
        {/if}
      </p>
      <button
        type="button"
        class="confirm"
        data-damage-confirm
        disabled={!confirmable || session.busy}
        onclick={confirm}
      >
        {atuSelected ? 'Confirmar «como si no estuviera bloqueada»' : 'Confirmar reparto'}
      </button>
    </footer>
    <p class="sr-only" aria-live="polite" data-damage-announcement>{announced}</p>
    <p class="note">El motor valida el reparto al confirmar. La sugerencia rellena el editor; nunca confirma por ti.</p>
  {/if}
</section>

<style>
  .resolution { display: grid; gap: .5rem; }
  .empty { margin: 0; font-size: .82rem; color: var(--ink-muted); }
  .head { display: grid; gap: .15rem; }
  .head h2 { margin: 0; font-size: .95rem; letter-spacing: .01em; }
  .source { margin: 0; font-size: .8rem; color: var(--ink-muted); }
  .modes { border: 1px solid var(--line); border-radius: 10px; padding: .3rem .5rem .45rem; margin: 0; display: flex; gap: .75rem; flex-wrap: wrap; }
  .modes legend { font-size: .72rem; color: var(--ink-muted); padding: 0 .25rem; }
  .mode { display: flex; align-items: center; gap: .35rem; font-size: .8rem; min-height: 44px; }
  .mode input { width: 20px; height: 20px; }
  .atu { margin: 0; font-size: .8rem; border-left: 3px solid color-mix(in srgb, var(--accent) 55%, var(--line)); padding: .3rem .5rem; background: color-mix(in srgb, var(--accent) 8%, var(--surface)); }
  .rows { display: grid; gap: .3rem; }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: .2rem .45rem;
    align-items: center;
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: .3rem .45rem;
  }
  .who { display: grid; gap: .05rem; min-width: 0; }
  .name {
    font-size: .82rem; font-weight: 650; min-width: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .stepper { display: flex; align-items: center; gap: .2rem; }
  .step {
    width: 44px; height: 44px; border-radius: 10px; border: 1px solid var(--line);
    background: var(--surface); color: var(--ink); font: inherit; font-size: 1.1rem; cursor: pointer;
    flex: 0 0 auto;
  }
  .step:disabled { opacity: .45; cursor: default; }
  .amount {
    width: 3.4rem; height: 44px; text-align: center; font: inherit; font-size: .9rem;
    border: 1px solid var(--line); border-radius: 10px; background: var(--surface); color: var(--ink);
  }
  .status { font-size: .7rem; color: var(--ink-muted); line-height: 1.2; }
  .clear {
    flex: 0 0 auto; min-height: 44px; min-width: 44px; padding: 0 .4rem;
    border: 1px dashed var(--line); border-radius: 10px; background: transparent; color: var(--ink-muted);
    font: inherit; font-size: .7rem; cursor: pointer;
  }
  .shortcuts { display: flex; flex-wrap: wrap; gap: .3rem; }
  .shortcuts button {
    min-height: 44px; padding: 0 .6rem; border: 1px solid color-mix(in srgb, var(--accent) 35%, var(--line));
    border-radius: 10px; background: color-mix(in srgb, var(--accent) 6%, var(--surface)); color: var(--ink);
    font: inherit; font-size: .76rem; cursor: pointer;
  }
  .issues { margin: 0; padding-left: 1.1rem; font-size: .76rem; color: color-mix(in srgb, #b3261e 70%, var(--ink)); }
  .notice { margin: 0; font-size: .78rem; }
  .foot {
    position: sticky; bottom: 0; display: flex; flex-wrap: wrap; gap: .4rem; align-items: center;
    justify-content: space-between; padding: .4rem 0 .1rem; background: var(--surface);
    border-top: 1px solid var(--line);
  }
  .remaining { margin: 0; font-size: .82rem; }
  .confirm {
    min-height: 44px; padding: 0 .9rem; border-radius: 10px; border: 1px solid var(--accent);
    background: var(--accent); color: var(--accent-ink, #fff); font: inherit; font-weight: 650; font-size: .82rem; cursor: pointer;
  }
  .confirm:disabled { opacity: .5; cursor: default; }
  .step:focus-visible, .clear:focus-visible, .shortcuts button:focus-visible, .confirm:focus-visible,
  .amount:focus-visible, .mode input:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .note { margin: 0; font-size: .72rem; color: var(--ink-muted); }
  .sr-only {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden;
    clip: rect(0 0 0 0); white-space: nowrap; border: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    .step, .clear, .confirm, .shortcuts button, .amount { transition: none !important; }
  }
</style>
