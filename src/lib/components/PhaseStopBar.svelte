<script lang="ts">
  /**
   * Phase-Svelte 1.0 Phase Stop Bar (`PhaseStopBar.tsx`).
   *
   * Compact dark-glass phase pill strip cycling Phase's 3 stop scopes:
   * off -> AllTurns (amber) -> OwnTurn (emerald) -> OpponentsTurns (rose) -> off.
   */
  import { session } from '#lib/game/session.svelte.ts';
  import { PHASE_STEPS, stepRowFit } from '#lib/ui/phases.ts';

  let { phase, turn, activePlayer }: { phase: string; turn: number; activePlayer: number } = $props();

  const stopped = $derived(PHASE_STEPS.filter((step) => session.isStop(step.value)));
  const SCOPE_LABELS = {
    AllTurns: 'todos los turnos',
    OwnTurn: 'mi turno',
    OpponentsTurns: 'turnos de oponentes'
  } as const;

  function scopeLabel(scope: keyof typeof SCOPE_LABELS | undefined): string {
    return scope ? SCOPE_LABELS[scope] : 'sin parada';
  }

  let row = $state<HTMLOListElement | null>(null);
  let width = $state(760);

  $effect(() => {
    if (!row) return;
    const measure = () => {
      if (row && row.clientWidth > 0) width = row.clientWidth;
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(row);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  });

  const fit = $derived(stepRowFit(width));
  const layout = $derived(fit.layout);
  const abbreviated = $derived(fit.abbreviated);
  const compact = $derived(fit.compact);
  const current = $derived(PHASE_STEPS.find((step) => step.value === phase));
</script>

<section class="stop-bar phase-glass-plate" aria-label="Fases y paradas" data-current-phase={phase} data-compact={compact}>
  <p class="caption sr-only">
    <span class="turn">Turno {turn} · Jugador {activePlayer + 1}</span>
    <span class="state" data-active={session.stopActive}>
      {session.stopActive
        ? `Parada activa · ${current?.label ?? phase}`
        : stopped.length === 0
          ? 'Sin paradas configuradas'
          : `${stopped.length} parada${stopped.length === 1 ? '' : 's'} configurada${stopped.length === 1 ? '' : 's'}`}
    </span>
  </p>
  <span class="turn-pill" title={`Turno ${turn} · Jugador ${activePlayer + 1}`}>T{turn}</span>
  <ol class="steps" bind:this={row} data-fit={layout}>
    {#each PHASE_STEPS as step (step.value)}
      {@const label = abbreviated && step.tiny ? step.tiny : step.short}
      {@const scope = session.stopScope(step.value) ?? 'off'}
      <li>
        <button
          type="button"
          class="step"
          data-step={step.value}
          data-stop-scope={scope}
          aria-pressed={session.isStop(step.value)}
          aria-current={phase === step.value ? 'step' : undefined}
          aria-label={`Cambiar parada en ${label} (${step.label}). Estado: ${scopeLabel(session.stopScope(step.value))}`}
          title={`Parada en ${step.label} · ${scopeLabel(session.stopScope(step.value))}`}
          onclick={() => session.cycleStop(step.value)}
        >
          {label}
          {#if scope !== 'off'}<span class="stop-dot" data-scope={scope} aria-hidden="true"></span>{/if}
        </button>
      </li>
    {/each}
  </ol>
</section>

<style>
  .stop-bar {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.22rem 0.45rem;
    border-radius: 999px;
    background: var(--phase-glass, rgb(10 15 24 / 86%));
    border: 1px solid var(--phase-rim, rgb(255 255 255 / 14%));
    max-width: 100%;
  }

  .turn-pill {
    padding: 0.1rem 0.4rem;
    border-radius: 999px;
    background: rgb(251 191 36 / 16%);
    border: 1px solid rgb(251 191 36 / 42%);
    color: #fde68a;
    font-size: 0.64rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .steps {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 2px;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .step {
    position: relative;
    padding: 0.16rem 0.42rem;
    min-height: 22px;
    border-radius: 999px;
    border: 1px solid transparent;
    background: transparent;
    color: #94a3b8;
    font-size: 0.65rem;
    font-weight: 650;
    white-space: nowrap;
    transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
  }
  .step:hover {
    color: #f8fafc;
    background: rgb(255 255 255 / 8%);
  }
  .step[aria-current='step'] {
    background: linear-gradient(180deg, rgb(14 116 144 / 85%), rgb(21 94 117 / 90%));
    border-color: #22d3ee;
    color: #ecfeff;
    font-weight: 800;
    box-shadow: 0 0 10px rgb(34 211 238 / 38%);
  }
  .step[data-stop-scope='AllTurns'] {
    border-color: rgb(251 191 36 / 65%);
    color: #fef3c7;
  }
  .step[data-stop-scope='OwnTurn'] {
    border-color: rgb(52 211 153 / 65%);
    color: #d1fae5;
  }
  .step[data-stop-scope='OpponentsTurns'] {
    border-color: rgb(251 113 133 / 65%);
    color: #ffe4e6;
  }

  .stop-dot {
    display: inline-block;
    width: 5px;
    height: 5px;
    margin-left: 3px;
    border-radius: 999px;
    vertical-align: middle;
  }
  .stop-dot[data-scope='AllTurns'] { background: #fbbf24; }
  .stop-dot[data-scope='OwnTurn'] { background: #34d399; }
  .stop-dot[data-scope='OpponentsTurns'] { background: #fb7185; }
</style>
