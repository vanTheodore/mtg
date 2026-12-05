<script lang="ts">
  /**
   * UX-TARGETING 1.0 · the target announcement, as its own surface.
   *
   * What this panel is allowed to say is exactly what Phase published for the
   * live slot:
   *
   *   - **what is being aimed** — the source of the pending cast (or the top of
   *     the stack for a trigger), and the slot's own `mode_labels` when modal;
   *   - **what kind of thing is eligible** — `derived.current_target_kind`, which
   *     classifies the LIVE offer (CR 115.1 / 109.1), not the card's filter;
   *   - **what will happen** — `target_slots[i].effect_kind` + `effect_detail`;
   *   - **whether it is optional** — `target_slots[i].optional` (CR 115.6), with
   *     the skip button appearing only because Phase also published
   *     `ChooseTarget { target: null }`;
   *   - **who announces it** — `target_slots[i].chooser` (CR 601.2c).
   *
   * What it deliberately does NOT do: cancel the spell, undo a slot, walk back
   * to a previous target, or confirm anything Phase did not offer. `CancelCast`
   * is accepted by the reducer during `TargetSelection` but suppressed from
   * `legal_actions`, so no such control exists here.
   *
   * The list of legal targets is an always-visible alternative to the board, the
   * stack, the seat bar and the zone viewer — not a collapsed fallback.
   */
  import { session } from '#lib/game/session.svelte.ts';
  import { targetingPrompt } from '#lib/game/targeting.ts';
  import { parseTarget } from '#lib/game/interaction.ts';
  import type { GameAction, TargetRef } from '#lib/engine/types.ts';

  const prompt = $derived(targetingPrompt(session.snapshot));
  const mine = $derived(prompt !== null && prompt.authorized);
  const objects = $derived(session.snapshot?.state.objects ?? {});
  let list = $state<HTMLElement | null>(null);

  /**
   * Answer by TARGET, not by the action object this render captured.
   *
   * `legal.actions` belongs to the snapshot that produced it, and Mesa's own
   * preference sync (`SetPriorityPassingMode`, `SetPhaseStops`) advances the
   * engine revision between renders. Dispatching a captured action then loses the
   * race and Phase rejects it as stale. Every other surface (board, seat bar,
   * zone viewer) already re-resolves the action from the live snapshot — the
   * announcement does the same through those same entry points, so the answer is
   * always Phase's current one.
   */
  function sendTarget(target: TargetRef) {
    if (session.busy) return;
    const parsed = parseTarget(target);
    if (!parsed) return;
    if (parsed.kind === 'player') session.selectPlayer(parsed.id);
    else session.selectObject(parsed.id);
  }

  /** The empty answer is re-read from the live snapshot for the same reason. */
  function sendSkip() {
    if (session.busy) return;
    const action: GameAction | null = targetingPrompt(session.snapshot)?.skipAction ?? null;
    if (action) void session.dispatch(action);
  }

  const slotText = $derived.by(() => {
    if (!prompt) return '';
    if (prompt.slotCount <= 1) return 'Objetivo';
    return `Objetivo ${prompt.slotIndex + 1} de ${prompt.slotCount}`;
  });
  const obligation = $derived.by(() => {
    if (!prompt) return '';
    if (prompt.canSkip) return 'Puedes omitirlo';
    return prompt.optional ? 'Opcional' : 'Obligatorio';
  });
</script>

{#if prompt && !mine}
  <!-- The engine asks another seat. Nothing here is clickable: a target window
       belongs to the player Phase named, and the panel only reports it so a
       hot-seat viewer is not left staring at a frozen table. -->
  <div class="prompt other-seat" data-target-other-seat data-target-chooser={prompt.player}>
    <strong>Jugador {prompt.player + 1} elige objetivos</strong>
    <span>{prompt.sourceName ?? 'Un hechizo o habilidad'} espera su objetivo. Pasa el dispositivo.</span>
  </div>
{:else if prompt}
  <div
    class="prompt target-prompt"
    aria-label="Objetivos del hechizo"
    data-target-prompt
    data-target-slot={`${prompt.slotIndex + 1}/${Math.max(1, prompt.slotCount)}`}
    data-target-optional={String(prompt.optional)}
    data-target-can-skip={String(prompt.canSkip)}
    data-target-chooser={prompt.chooser ?? ''}
    data-target-kind={prompt.kindLabel ?? ''}
    data-target-intent={prompt.intentLabel ?? ''}
    data-target-source-id={prompt.sourceId ?? ''}
    data-target-count={prompt.choices.length}
  >
    <header class="target-head">
      <strong data-target-source>{prompt.sourceName ?? 'Elige un objetivo'}</strong>
      <span class="slot" data-target-progress>{slotText}</span>
      <span class="chip obligation" data-target-obligation={prompt.canSkip ? 'optional' : 'mandatory'}>{obligation}</span>
      {#if prompt.modeLabel}<span class="chip mode" data-target-mode>{prompt.modeLabel}</span>{/if}
      {#if prompt.kindLabel}<span class="chip kind" data-target-kind-label>{prompt.kindLabel}</span>{/if}
      {#if prompt.intentLabel}<span class="chip intent" data-target-intent-label>{prompt.intentLabel}</span>{/if}
    </header>

    <span class="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {slotText}. {prompt.choices.length} objetivo(s) legal(es). {obligation}.
    </span>

    {#if prompt.chooser !== null && prompt.chooser !== prompt.player}
      <p class="announcer" data-target-announcer>
        Este objetivo lo anuncia el Jugador {prompt.chooser + 1}.
      </p>
    {/if}

    {#if prompt.chosen.length}
      <ul class="draft" data-target-chosen aria-label="Objetivos ya elegidos">
        {#each prompt.chosen as entry (entry.index)}
          <li>Objetivo {entry.index + 1}: {entry.label}</li>
        {/each}
      </ul>
    {/if}

    <!-- `group` (not `region`) keeps the panel a single landmark; the buttons
         inside are the keyboard stops for the list, so the scroll box itself
         never needs to be focusable (axe `scrollable-region-focusable`). -->
    <section
      class="candidates"
      data-target-list
      role="group"
      aria-label={`Objetivos legales (${prompt.choices.length})`}
      bind:this={list}
    >
      {#if prompt.choices.length}
        {#each prompt.choices as choice, index (choice.label + index)}
          <button
            type="button"
            class="candidate"
            data-target-choice
            disabled={session.busy}
            aria-label={`Elegir ${choice.label} como objetivo`}
            onclick={() => sendTarget(choice.target)}
          >
            <span class="mark" aria-hidden="true">◎</span>
            <span class="name">{choice.label}</span>
          </button>
        {/each}
      {:else}
        <p class="empty" data-target-empty>
          Phase no ofrece ningún objetivo para este objetivo del anuncio; usa «Sin objetivo» si está disponible.
        </p>
      {/if}
    </section>

    <!-- CR 115.6: the empty answer is a real one, and only exists because Phase
         published it. It is a first-class button, never buried in a drawer. -->
    {#if prompt.canSkip}
      <div class="actions">
        <button type="button" class="primary skip" data-target-skip disabled={session.busy} onclick={sendSkip}>
          Sin objetivo · omitir este objetivo
        </button>
      </div>
    {/if}

    <p class="board-hint" data-board-hint>
      Toca un objetivo resaltado ◎ en el campo de batalla, la pila, la barra de asientos o una zona; o elígelo en la lista.
    </p>
    {#if !prompt.canSkip}
      <p class="irreversible" data-target-irreversible>
        Phase recibe el objetivo al elegirlo y el anuncio no se puede deshacer.
      </p>
    {/if}

    <p class="keys" data-target-keys>
      Teclado: <kbd>Tab</kbd> recorre los objetivos, <kbd>Enter</kbd> elige y <kbd>Mayús</kbd>+<kbd>Enter</kbd> inspecciona una carta.
    </p>
  </div>
{/if}

<style>
  .target-prompt {
    border-left: 4px solid var(--ok);
    display: grid;
    gap: .45rem;
  }
  .target-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: .45rem; }
  .slot { font-size: .8rem; color: var(--ink-muted); }
  .chip {
    font-size: .72rem; font-weight: 650; border-radius: 999px; padding: .05rem .5rem;
    border: 1px solid var(--line); color: var(--ink); background: var(--surface-2);
  }
  .chip.obligation[data-target-obligation='mandatory'] { border-color: var(--danger); }
  .chip.obligation[data-target-obligation='optional'] { border-color: var(--ok); color: var(--ok); }
  .chip.intent { border-style: dashed; }
  .announcer { margin: 0; font-size: .82rem; color: var(--ink); }
  .draft { margin: 0; padding-left: 1.1rem; font-size: .84rem; color: var(--ink); }
  .board-hint, .irreversible, .keys { margin: 0; font-size: .78rem; color: var(--ink-muted); }
  .irreversible { border-left: 2px solid var(--line); padding-left: .5rem; }
  .actions { display: flex; flex-wrap: wrap; gap: .4rem; }
  button.primary.skip {
    min-height: 44px;
    border: 1px solid var(--ok); background: color-mix(in srgb, var(--ok) 14%, transparent);
    color: var(--ink); border-radius: 8px; padding: .45rem .8rem; font: inherit; font-weight: 650; cursor: pointer;
  }
  .candidates {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: .35rem;
    max-height: 34dvh; overflow: auto; padding: .1rem;
  }
  button.candidate {
    display: flex; align-items: center; gap: .4rem; text-align: left;
    /* Measured touch target: the vertical screen's thumb needs 44 px, and the
       candidate row is the control a thumb actually hits. */
    min-height: 44px;
    border: 1px solid var(--line); background: var(--surface-2); color: var(--ink);
    border-radius: 8px; padding: .4rem .55rem; font: inherit; cursor: pointer;
  }
  button.candidate:hover, button.candidate:focus-visible { outline: 2px solid var(--ok); outline-offset: 1px; }
  button.candidate:disabled { opacity: .6; cursor: not-allowed; }
  .candidate .mark { color: var(--ok); font-weight: 800; }
  .candidate .name { flex: 1; }
  .empty { margin: 0; font-size: .82rem; color: var(--ink-muted); }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .other-seat { display: grid; gap: .2rem; }
  @media (max-width: 640px) {
    .candidates { grid-template-columns: 1fr; max-height: 30dvh; }
  }
  @media (prefers-reduced-motion: reduce) {
    button.candidate { transition: none !important; }
  }
</style>
