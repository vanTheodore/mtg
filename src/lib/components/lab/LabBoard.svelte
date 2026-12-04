<script lang="ts">
  /**
   * UX-BOARD 2.0 · banco de composiciones.
   *
   * No es una maqueta: monta las superficies reales de decisión y de pila
   * (`DecisionPanel`, `StackPanel`) sobre el snapshot real de la sesión y usa
   * fichas de mesa propias (`LabField`, `LabHand`) para el tablero. Se abre en
   * `/lab?variant=…&state=…`; ninguna ruta de la aplicación importa esto.
   *
   * Las cuatro composiciones comparten estado, componentes y contratos: sólo
   * cambia la geometría y qué se muestra siempre, qué se pliega y dónde.
   */
  import DecisionPanel from '../DecisionPanel.svelte';
  import StackPanel from '../StackPanel.svelte';
  import LabField from './LabField.svelte';
  import LabHand from './LabHand.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import type { CardMeta, GameObject } from '#lib/engine/types.ts';

  let {
    variant = 'd1',
    objects = [] as GameObject[],
    metas = {} as Record<string, CardMeta>,
    viewer = 0
  }: {
    variant?: 'd1' | 'd3' | 'm1' | 'm2';
    objects?: GameObject[];
    metas?: Record<string, CardMeta>;
    viewer?: number;
  } = $props();

  const snapshot = $derived(session.snapshot);
  const opponent = $derived(viewer === 0 ? 1 : 0);
  const players = $derived((snapshot?.state.players ?? []) as { id: number; life?: number; hand?: number[] }[]);
  const life = (seat: number) => players.find((p) => p.id === seat)?.life ?? 20;
  const handObjects = $derived(
    ((snapshot?.state.players?.[viewer]?.hand ?? []) as number[])
      .map((id) => (snapshot?.state.objects as Record<string, GameObject> | undefined)?.[String(id)])
      .filter((object): object is GameObject => !!object)
  );
  const phase = $derived(snapshot?.state.phase ?? '—');
  const turn = $derived(snapshot?.state.turn_number ?? 0);
  const priority = $derived(snapshot?.state.priority_player ?? 0);
  const waiting = $derived(snapshot?.state.waiting_for.type ?? 'none');
  const hiddenHand = $derived(players.find((p) => p.id === opponent)?.hand?.length ?? 0);
  const stackCount = $derived((snapshot?.state.stack ?? []).length);

  const PHASES = ['Untap', 'Upkeep', 'Draw', 'Main1', 'Combat', 'Main2', 'End'];
  const phaseIndex = $derived(Math.max(0, PHASES.findIndex((p) => phase.toLowerCase().startsWith(p.toLowerCase()))));

  /** Densidad de fila según la composición: no es una constante global. */
  const rowLimit = $derived(variant === 'm1' ? 3 : variant === 'm2' ? 6 : 9);
  const cardWidth = $derived(variant === 'd3' ? 112 : variant === 'm1' ? 74 : variant === 'm2' ? 58 : 96);
  const handWidth = $derived(variant === 'd3' ? 92 : variant === 'm1' ? 72 : variant === 'm2' ? 46 : 84);
  const decisionKind = $derived(waiting === 'Priority' ? 'priority' : waiting);
</script>

<div class="lab" data-variant={variant} data-waiting={waiting} data-phase={phase}>
  {#if variant === 'd1'}
    <!-- ================= D1 · mesa ancha con raíl contextual ================= -->
    <header class="bar">
      <div class="seat">
        <span class="dot" style="--seat-color: #f0abfc"></span>
        <strong>J{opponent + 1}</strong><span class="life">{life(opponent)}</span>
        <span class="muted">mano {hiddenHand}</span>
      </div>
      <div class="phases" aria-label="Fases">
        {#each PHASES as name, i}<span class="phase" class:now={i === phaseIndex}>{name}</span>{/each}
        <span class="turn">Turno {turn} · prioridad J{priority + 1} · {phase}</span>
      </div>
      <div class="seat">
        <span class="dot" style="--seat-color: #5eead4"></span>
        <strong>J{viewer + 1}</strong><span class="life">{life(viewer)}</span>
      </div>
    </header>
    <div class="main">
      <div class="fields">
        <LabField {objects} owner={opponent} label={`Campo de J${opponent + 1}`} width={cardWidth} limit={rowLimit} />
        <LabField {objects} owner={viewer} label={`Campo de J${viewer + 1}`} width={cardWidth} limit={rowLimit} />
      </div>
      <aside class="rail" aria-label="Estado">
        <section class="rail-block" data-lab-decision data-decision={decisionKind}>
          <h2>Decisión</h2>
          <DecisionPanel />
        </section>
        <section class="rail-block">
          <h2>Pila {stackCount ? `· ${stackCount}` : ''}</h2>
          {#if stackCount}<StackPanel />{:else}<p class="muted">Vacía</p>{/if}
        </section>
      </aside>
    </div>
    <div class="tray">
      <LabHand objects={handObjects} title={`Mano · J${viewer + 1}`} mode="tray" width={handWidth} />
    </div>
  {:else if variant === 'd3'}
    <!-- ================= D3 · mesa a sangre (2560 / 4K) ================= -->
    <div class="hud hud-left">
      <span class="dot" style="--seat-color: #f0abfc"></span>
      <strong>J{opponent + 1}</strong><span class="life">{life(opponent)}</span>
      <span class="muted">mano {hiddenHand}</span>
    </div>
    <div class="hud hud-right">
      <span class="dot" style="--seat-color: #5eead4"></span>
      <strong>J{viewer + 1}</strong><span class="life">{life(viewer)}</span>
    </div>
    <div class="slim-phase">
      <span class="phase now">{phase}</span>
      <span class="muted">Turno {turn} · prioridad J{priority + 1}</span>
      <span class="spacer"></span>
      {#each PHASES as name, i}<span class="tick" class:now={i === phaseIndex} title={name}></span>{/each}
    </div>
    <div class="stage">
      <div class="fields clean">
        <LabField {objects} owner={opponent} label={`Campo de J${opponent + 1}`} width={cardWidth} limit={14} />
        <LabField {objects} owner={viewer} label={`Campo de J${viewer + 1}`} width={cardWidth} limit={14} />
      </div>
      {#if stackCount}
        <div class="floating-stack" data-lab-stack><StackPanel /></div>
      {/if}
    </div>
    <div class="band" data-lab-decision data-decision={decisionKind}>
      <DecisionPanel />
    </div>
    <div class="tray fan">
      <LabHand objects={handObjects} title={`Mano · J${viewer + 1}`} mode="fan" width={handWidth} />
    </div>
  {:else if variant === 'm1'}
    <!-- ================= M1 · vertical (390×844) ================= -->
    <header class="m-head">
      <span class="dot" style="--seat-color: #f0abfc"></span>
      <strong>J{opponent + 1}</strong><span class="life">{life(opponent)}</span>
      <span class="muted">mano {hiddenHand}</span>
      <span class="spacer"></span>
      <span class="chip">T{turn}</span>
      <span class="chip now">{phase}</span>
    </header>
    <div class="m-field">
      <div class="mslot"><LabField {objects} owner={opponent} label="Rival" width={cardWidth} limit={rowLimit} /></div>
      <div class="mslot"><LabField {objects} owner={viewer} label="Tu campo" width={cardWidth} limit={rowLimit} /></div>
    </div>
    <section class="m-decision" data-lab-decision data-decision={decisionKind} aria-label="Decisión">
      <DecisionPanel />
    </section>
    <footer class="m-hand">
      <LabHand objects={handObjects} title={`Mano · ${handObjects.length}`} mode="pager" width={handWidth} />
    </footer>
  {:else}
    <!-- ================= M2 · horizontal (844×390) ================= -->
    <header class="m2-bar">
      <span class="dot" style="--seat-color: #f0abfc"></span>
      <strong>J{opponent + 1}</strong><span class="life">{life(opponent)}</span>
      <span class="spacer"></span>
      <span class="chip">T{turn} · {phase}</span>
      <span class="chip">Pila {stackCount}</span>
      <span class="chip muted">mano {hiddenHand}</span>
    </header>
    <div class="m2-bands">
      <div class="mslot"><LabField {objects} owner={opponent} label="Rival" width={cardWidth} limit={rowLimit} /></div>
      <div class="mslot"><LabField {objects} owner={viewer} label="Tu campo" width={cardWidth} limit={rowLimit} /></div>
    </div>
    <div class="m2-bottom">
      <div class="m2-hand"><LabHand objects={handObjects} title="Mano" mode="tray" width={handWidth} /></div>
      <section class="m2-decision" data-lab-decision data-decision={decisionKind} aria-label="Decisión">
        <DecisionPanel />
      </section>
    </div>
  {/if}
</div>

<style>
  .lab {
    position: absolute; inset: 0; min-height: 0;
    --seat-a: #5eead4;
    --seat-b: #f0abfc;
    --card-w: 96px;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    display: grid;
    background: radial-gradient(120% 90% at 50% 0%, #101c30 0%, #070d18 60%);
    color: #e6edf7;
    font-size: 13px;
  }
  .dot { width: 9px; height: 9px; border-radius: 999px; background: var(--seat-color); display: inline-block; }
  .muted { color: #93a4bd; }
  .spacer { flex: 1; }
  .chip {
    border: 1px solid #22304a; border-radius: 999px; padding: 2px 8px;
    font-size: 10.5px; color: #b8c6dc; background: #121c2e;
  }
  .chip.now { border-color: #2dd4bf; color: #99f6e4; }
  .life { font-variant-numeric: tabular-nums; font-weight: 800; }

  /* D1 */
  .lab[data-variant='d1'] { grid-template-rows: auto minmax(0, 1fr) 168px; }
  .bar {
    display: flex; align-items: center; gap: 1rem; padding: .4rem .8rem;
    background: #0a1322; border-bottom: 1px solid #1b2740;
  }
  .seat { display: flex; align-items: center; gap: .4rem; font-size: 12px; }
  .phases { display: flex; align-items: center; gap: .25rem; flex: 1; justify-content: center; }
  .phase { padding: 2px 7px; border-radius: 6px; font-size: 10.5px; color: #8fa2bd; border: 1px solid transparent; }
  .phase.now { background: #14343a; border-color: #2dd4bf; color: #a7f3d0; font-weight: 650; }
  .turn { margin-left: .5rem; font-size: 10.5px; color: #93a4bd; }
  .main { display: grid; grid-template-columns: minmax(0, 1fr) 384px; min-height: 0; overflow: hidden; }
  .fields {
    display: grid; grid-template-rows: auto auto;
    align-content: space-between;
    min-height: 0; gap: .6rem; padding: .55rem .7rem; overflow: auto;
  }
  .rail {
    border-left: 1px solid #1b2740; padding: .5rem; display: grid;
    grid-template-rows: minmax(0, 2.1fr) minmax(0, 1fr); gap: .5rem;
    background: #0a1322; min-height: 0;
  }
  .rail-block {
    min-height: 0; overflow: auto; border: 1px solid #1b2740; border-radius: 12px;
    padding: .5rem .6rem; background: #0e1728;
  }
  .rail-block h2 {
    margin: 0 0 .35rem; font-size: 9.5px; letter-spacing: .1em;
    text-transform: uppercase; color: #7f93b0;
  }
  .tray {
    border-top: 1px solid #1b2740; padding: .3rem .6rem .35rem;
    background: #0a1322; min-height: 0; overflow: hidden; display: flex; align-items: flex-end;
  }
  .tray > :global(section) { width: 100%; }

  /* D3 */
  .lab[data-variant='d3'] { grid-template-rows: minmax(0, 1fr) auto 148px; position: relative; }
  .hud {
    position: absolute; top: .9rem; display: flex; align-items: center; gap: .45rem;
    padding: .45rem .8rem; border: 1px solid #22304a; border-radius: 12px;
    background: rgb(9 16 28 / 84%); z-index: 2; font-size: 12.5px;
  }
  .hud-left { left: .9rem; }
  .hud-right { right: .9rem; }
  .slim-phase {
    display: flex; align-items: center; gap: .55rem;
    padding: 3.1rem 1rem .35rem; font-size: 11.5px; color: #b8c6dc;
  }
  .slim-phase .phase {
    border: 1px solid #2dd4bf; background: #123230; color: #a7f3d0;
    border-radius: 6px; padding: 1px 8px; font-weight: 650; font-size: 11px;
  }
  .tick { width: 26px; height: 4px; border-radius: 2px; background: #22304a; }
  .tick.now { background: #2dd4bf; }
  .stage { position: relative; min-height: 0; overflow: hidden; display: grid; }
  .fields.clean {
    grid-template-rows: auto auto; align-content: space-between; gap: 2vh;
    padding: 3.4rem 1.4rem .3rem; overflow: auto;
position: relative;
  }
  .floating-stack {
    position: absolute; right: 1.4rem; top: 0; width: 300px; max-height: 62%;
    overflow: auto; border: 1px solid #22304a; border-radius: 14px;
    padding: .55rem; background: rgb(10 18 32 / 95%); z-index: 3;
  }
  .band {
    padding: .35rem 1.4rem .45rem; border-top: 1px solid #16223a;
    background: linear-gradient(180deg, rgb(10 18 32 / 60%), rgb(10 18 32 / 95%));
    max-height: 27vh; overflow: auto;
  }
  .tray.fan { padding: .25rem .6rem .4rem; border-top: 1px solid #16223a; height: 148px; overflow: hidden; }

  /* M1 */
  .lab[data-variant='m1'][data-waiting='AssignCombatDamage'],
  .lab[data-variant='m1'][data-waiting='DeclareAttackers'],
  .lab[data-variant='m1'][data-waiting='DeclareBlockers'] { grid-template-rows: auto minmax(0, 30fr) minmax(0, 52fr) 162px; }
  .lab[data-variant='m1'] { grid-template-rows: auto minmax(0, 52fr) minmax(0, 30fr) 162px; }
  .m-head { display: flex; align-items: center; gap: .4rem; padding: .5rem .55rem; background: #0a1322; border-bottom: 1px solid #1b2740; font-size: 12px; }
  .lab > * { min-height: 0; }
  .m-field { min-height: 0; overflow: hidden; padding: .35rem .45rem; display: grid; grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); gap: .3rem; }
  .mslot { min-height: 0; overflow: auto; }
  .m-decision { min-height: 0; overflow: auto; border-top: 1px solid #1b2740; background: #0b1526; padding: .5rem .55rem; }
  .m-hand { border-top: 1px solid #1b2740; background: #0a1322; padding: .3rem .4rem .4rem; }

  /* M2 */
  .lab[data-variant='m2'] { grid-template-rows: auto minmax(0, 1fr) auto; }
  .m2-bar { display: flex; align-items: center; gap: .4rem; padding: .3rem .55rem; background: #0a1322; border-bottom: 1px solid #1b2740; font-size: 11.5px; }
  .m2-bands { display: grid; grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); min-height: 0; gap: .2rem; padding: .25rem .35rem; overflow: hidden; }
  .m2-bottom { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); border-top: 1px solid #1b2740; min-height: 0; }
  .m2-hand { padding: .25rem .35rem; background: #0a1322; overflow: hidden; }
  .m2-decision { padding: .3rem .45rem; border-left: 1px solid #1b2740; background: #0b1526; overflow: auto; max-height: 40vh; }
</style>
