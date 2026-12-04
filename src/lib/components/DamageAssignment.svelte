<script lang="ts">
  /**
   * UX-COMBAT-RESOLUTION 1.1 · editor del reparto de daño.
   *
   * Sustituye la lista de candidatos de Phase (`legal.actions`) por una hoja
   * compacta sobre **el mismo contrato**: la ventana publica la fuente, el
   * total, los destinos, el tipo de arrollar, la lealtad del planeswalker y el
   * destino efectivo; la hoja sólo escribe un borrador y lo traduce a la acción
   * exacta (`resolution.ts`). El motor conserva la autoridad: nada de lo que
   * aquí se muestre como válido está aprobado hasta que Phase responde.
   *
   * Contrato visible en el código (§A, §B, §D, §H):
   *  - el total es **el que publica Phase**: positivo, cero o ausente; la fuerza
   *    del atacante no lo sustituye y sin total el editor no confirma;
   *  - reparto **libre**: no hay orden letal obligatorio (Foundations 2024); el
   *    mínimo letal sólo condiciona el exceso (CR 702.19b) y se dice con
   *    palabras;
   *  - arrollar normal y «arrollar sobre planeswalkers» son cosas distintas: el
   *    derrame al controlador sólo aparece si la ventana publica controlador y
   *    lealtad, y nunca se ofrece por el simple hecho de atacar un planeswalker;
   *  - sin destino vivo no hay exceso: se explica, no se inventa un destinatario;
   *  - `AsThoughUnblocked` no tiene controles de reparto: se responde vacío;
   *  - total cero se confirma con reparto vacío;
   *  - la sugerencia es un atajo que **escribe el borrador** y nunca confirma;
   *  - el borrador conserva el ancla de la ventana en la que nació.
   *
   * A11Y-1: cada fila es un grupo con etiqueta, los números son controles
   * semánticos, los modos son radios, el restante se anuncia con retardo (no en
   * cada tecla), todos los objetivos son ≥ 44 px, el pie es fijo y el movimiento
   * se reduce con `prefers-reduced-motion`. No se capturan atajos globales:
   * mientras el foco está en el editor, las teclas son del editor.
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
    clearRow,
    controllerRoute,
    createDraft,
    damageAuthority,
    describeDraft,
    draftIssues,
    draftTotal,
    excessRoute,
    overAssigned,
    projectDamageWindow,
    remainingTotal,
    setAmount,
    setMode,
    suggestionFits,
    type DamageDraft,
    type DamageMode
  } from '#lib/game/resolution.ts';
  import { trace } from '#lib/game/dispatch-trace.ts';
  import type { GameObject, ObjectId } from '#lib/engine/types.ts';

  const s = $derived(session.snapshot);
  const window_ = $derived(projectDamageWindow(s));
  const objects = $derived((s?.state.objects ?? {}) as Record<string, GameObject>);

  /** Un borrador por identidad de ventana: la anterior no se reutiliza. */
  let draft = $state<DamageDraft | null>(null);
  let draftIdentity = $state<string | null>(null);
  let announced = $state('');
  let sent = $state(false);

  $effect(() => {
    const live = window_;
    if (!live) {
      draft = null;
      draftIdentity = null;
      return;
    }
    if (draftIdentity !== live.identity) {
      // RESOLUTION 1.2 §1: el ancla nace con el borrador y viaja dentro de él.
      const anchor = session.beginDamageDraft();
      draft = anchor ? createDraft(live, anchor) : null;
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
  const suggestionAvailable = $derived(Boolean(window_ && active && suggestionFits(window_, active.anchor)));
  const excess = $derived(window_ ? excessRoute(window_) : null);
  const controller = $derived(window_ ? controllerRoute(window_) : null);
  const blocking = $derived(window_?.destinations ?? []);
  const anyLethalMinimum = $derived(blocking.some((destination) => (destination.lethalMinimum ?? 0) > 0));
  /** ¿Hay algún destino de exceso publicado al que apuntar? */
  const excessTargetName = $derived.by(() => {
    if (!excess) return null;
    if (excess.to === 'planeswalker') return nameOf(excess.id);
    if (excess.to === 'battle') return nameOf(excess.id);
    return excess.player === null ? 'el jugador defensor' : `Jugador ${excess.player + 1}`;
  });
  const declaredName = $derived(
    window_?.declaredTarget
      ? window_.declaredTarget.kind === 'Planeswalker'
        ? nameOf(window_.declaredTarget.id)
        : window_.declaredTarget.kind === 'Battle'
          ? nameOf(window_.declaredTarget.id)
          : window_.declaredTarget.id === null
            ? 'el jugador defensor'
            : `Jugador ${window_.declaredTarget.id + 1}`
      : 'el defensor'
  );

  function nameOf(id: ObjectId | number | null): string {
    if (id === null) return 'la fuente';
    return objects[String(id)]?.name ?? `Objeto ${id}`;
  }

  function statsOf(id: number): string | null {
    const object = objects[String(id)];
    const power = object?.power;
    const toughness = object?.toughness;
    if (typeof power !== 'number' || typeof toughness !== 'number') return null;
    return `${power}/${toughness}`;
  }

  function edit(next: DamageDraft | null) {
    if (next) {
      draft = next;
      sent = false;
    }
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
    trace('ui/confirm-click', {
      hasWindow: !!window_,
      hasDraft: !!active,
      identity: window_?.identity.slice(0, 12) ?? null,
      draftIdentity: draftIdentity?.slice(0, 12) ?? null,
      confirmable: confirmable
    });
    if (!window_ || !active) return;
    // `submitDamageAssignment` comprueba asiento, ancla, identidad y duplicados,
    // y rechaza localmente un reparto incompleto: la acción que sale de aquí es
    // exactamente la que el editor muestra.
    const outcome = await session.submitDamageAssignment(window_, active);
    trace('ui/confirm-result', { kind: outcome.kind, code: (outcome as { code?: string }).code ?? null });
    if (outcome.kind === 'accepted') {
      sent = true;
      announced = `Reparto confirmado: ${describeDraft(window_, active)}.`;
    } else {
      // §F: un rechazo no se anuncia como éxito y no borra el borrador.
      sent = false;
      announced = outcome.message ?? 'Phase rechazó el reparto; corrige los importes y vuelve a intentarlo.';
    }
  }

  // El anuncio del restante se agrupa: una frase por pausa de edición, no una
  // por tecla. La cifra visible, en cambio, está siempre en el pie.
  let announceTimer: ReturnType<typeof setTimeout> | null = null;
  $effect(() => {
    const value = remaining;
    const live = Boolean(window_ && active) && !sent;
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
  data-damage-total={total ?? ''}
  data-damage-total-state={window_?.totalState ?? ''}
  data-damage-remaining={remaining}
  data-damage-mode={active?.mode ?? ''}
  data-damage-confirmable={confirmable ? 'true' : 'false'}
  data-damage-excess={excess ? excess.to : 'none'}
>
  {#if !window_ || !active}
    <p class="empty">La mesa no está repartiendo daño de combate.</p>
  {:else if !own}
    <p class="empty" data-damage-foreign>{foreign?.message ?? 'Este reparto pertenece a otro asiento.'}</p>
  {:else}
    <!-- El cuerpo se desplaza dentro de la hoja; el pie ya no flota sobre el
         contenido siguiente. Así la confirmación no puede quedar debajo del
         encabezado de otra zona (hallazgo §9.4: `topTag: HEADER`). -->
    <div class="body">
    <header class="head">
      <h2 id="resolution-title">
        {window_.kind === 'AssignCombatDamage' ? 'Daño de combate' : 'Daño de la bloqueadora'}
      </h2>
      <p class="source">
        <strong>{nameOf(window_.sourceId)}</strong>
        {#if statsOf(window_.sourceId ?? -1)}
          <span class="stats">{statsOf(window_.sourceId ?? -1)}</span>
        {/if}
        {#if total === null}
          — Phase no publica el total de este reparto
        {:else if window_.kind === 'AssignCombatDamage'}
          reparte <strong data-damage-source-total>{total}</strong> de daño
        {:else}
          reparte <strong data-damage-source-total>{total}</strong> entre las criaturas que bloquea
        {/if}
      </p>
      {#if window_.kind === 'AssignCombatDamage'}
        <p class="dest" data-damage-destination={excess ? excess.to : 'none'}>
          {#if excess}
            Ataca a <strong>{declaredName}</strong>; el exceso de arrollar va a
            <strong>{excessTargetName}</strong>.
          {:else}
            Ataca a <strong>{declaredName}</strong>. Phase no publica un destino vivo para el exceso: no se ofrece
            mandarlo a nadie.
          {/if}
        </p>
      {/if}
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
        Todo el daño va a <strong>{excessTargetName ?? declaredName}</strong> como si la criatura no estuviera bloqueada. No hay
        nada que repartir: se confirma con un reparto vacío.
      </p>
    {:else}
      {#if total === 0}
        <p class="atu" data-damage-zero-total>
          El total normal publicado es <strong>0</strong>{#if window_.publishedPower !== null && window_.publishedPower > 0}
            (la fuerza publicada, {window_.publishedPower}, no es el total){/if}: se confirma con un reparto vacío y
          Phase decide qué ocurre con el ataque.
        </p>
      {/if}

      <div class="rows" role="list">
        {#each blocking as destination (destination.id)}
          {@const amount = assignedAmount(active, destination.id)}
          {@const minimum = destination.lethalMinimum}
          <div class="row" role="listitem" data-damage-row={destination.id}>
            <div class="who">
              <span class="name" title={nameOf(destination.id)}>{nameOf(destination.id)}</span>
              <span class="status">
                {#if statsOf(destination.id)}<span class="stats">{statsOf(destination.id)}</span>{/if}
                {#if minimum !== null}
                  mínimo letal {minimum}
                {/if}
              </span>
            </div>
            <div class="stepper">
              <button
                type="button"
                class="step"
                aria-label="Quitar un punto a {nameOf(destination.id)}"
                disabled={amount <= 0}
                onclick={() => window_ && edit(bumpAmount(window_, active!, destination.id, -1))}
              >−</button>
              <input
                class="amount"
                type="number"
                inputmode="numeric"
                min="0"
                step="1"
                aria-label="Daño asignado a {nameOf(destination.id)}"
                value={amount}
                oninput={(event) => onAmount(destination.id, event.currentTarget.value)}
              />
              <button
                type="button"
                class="step"
                aria-label="Añadir un punto a {nameOf(destination.id)}"
                onclick={() => window_ && edit(bumpAmount(window_, active!, destination.id, 1))}
              >+</button>
              <button
                type="button"
                class="clear"
                aria-label="Limpiar el daño de {nameOf(destination.id)}"
                onclick={() => window_ && edit(clearRow(window_, active!, destination.id))}
              >Limpiar</button>
            </div>
          </div>
        {/each}

        {#if window_.trampleKind !== null && excess}
          <div class="row extra" role="listitem" data-damage-row="trample">
            <div class="who">
              <span class="name">
                {window_.trampleKind === 'OverPlaneswalkers' ? 'Arrollar sobre planeswalkers' : 'Arrollar'}
              </span>
              <span class="status">
                exceso a {excessTargetName}{#if controller} · cubre antes la lealtad {controller.loyalty}{/if}
              </span>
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
                aria-label="Daño de exceso de arrollar"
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
        {:else if window_.trampleKind !== null}
          <p class="atu" data-damage-excess-unavailable>
            Tiene arrollar, pero su destino ya no está vivo en el combate: Phase no acepta exceso y no se ofrece a nadie.
          </p>
        {/if}

        {#if controller}
          <div class="row extra" role="listitem" data-damage-row="controller">
            <div class="who">
              <span class="name">Controlador de {nameOf(controller.player)}</span>
              <span class="status">sólo el exceso sobre la lealtad publicada ({controller.loyalty})</span>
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
        {#if anyLethalMinimum && !atuSelected}
          <button
            type="button"
            data-damage-shortcut="lethal"
            onclick={() => window_ && edit(applyLethalMinimums(window_, active!))}
          >Mínimo letal</button>
        {/if}
        {#if blocking.length && total !== null && !excess}
          <button
            type="button"
            data-damage-shortcut="remainder"
            onclick={() => window_ && edit(assignRemainder(window_, active!, blocking[0].id))}
          >Resto a {nameOf(blocking[0].id)}</button>
        {/if}
        {#if window_.trampleKind !== null && excess}
          <button
            type="button"
            data-damage-shortcut="trample-remainder"
            onclick={() => window_ && edit(assignRemainder(window_, active!, 'trample'))}
          >Resto a {excessTargetName}</button>
        {/if}
        {#if suggestionAvailable}
          <button
            type="button"
            data-damage-shortcut="suggestion"
            onclick={() => window_ && active && edit(applySuggestion(window_, active.anchor))}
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
          <li data-damage-issue={issue.code}>{issue.message}</li>
        {/each}
      </ul>
    {/if}

    {#if session.damageNotice}
      <p class="notice" role="status" data-damage-notice>{session.damageNotice}</p>
    {/if}
    </div>

    <footer class="foot">
      <p class="remaining" data-damage-remaining-label>
        {#if atuSelected}
          Reparto vacío
        {:else if total === null}
          Total no publicado por Phase
        {:else if over > 0}
          Te pasas por <strong>{over}</strong>
        {:else if total === 0}
          Nada que repartir · total <strong>0</strong>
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
  .resolution {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    gap: .4rem;
    max-height: min(70vh, 620px);
    isolation: isolate;
  }
  .body {
    display: grid;
    gap: .5rem;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-right: .15rem;
  }
  .empty { margin: 0; font-size: .82rem; color: var(--ink-muted); }
  .head { display: grid; gap: .15rem; }
  .head h2 { margin: 0; font-size: .95rem; letter-spacing: .01em; }
  .source { margin: 0; font-size: .8rem; color: var(--ink-muted); }
  .dest { margin: 0; font-size: .76rem; color: var(--ink-muted); }
  .stats {
    font-variant-numeric: tabular-nums; font-size: .72rem; font-weight: 600;
    color: var(--ink); background: color-mix(in srgb, var(--ink) 8%, transparent);
    border-radius: 6px; padding: 0 .3rem;
  }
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
  .row.extra { border-style: dashed; }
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
    width: 3.4rem; height: 44px; text-align: center; font: inherit; font-size: .95rem;
    font-weight: 700; font-variant-numeric: tabular-nums;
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
    display: flex; flex-wrap: wrap; gap: .4rem; align-items: center;
    justify-content: space-between; padding: .4rem 0 .1rem; background: var(--surface);
    border-top: 1px solid var(--line);
    position: relative; z-index: 2;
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
