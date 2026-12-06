<script lang="ts">
  /**
   * Phase-Svelte 1.0 Floating Seat HUD (`PlayerHud.tsx` / `OpponentHud.tsx`).
   *
   * Centered dark glass HUD plate showing seat monogram, tabular life badge
   * (with recent delta, unbounded loop ∞, and Two-Headed Giant/Horde shared life),
   * poison/energy/speed counters, compact ZonePiles, ManaPool summary, and
   * direct click-to-target / click-to-attack ring.
   */
  import ManaPool from './ManaPool.svelte';
  import ZonePile from './ZonePile.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import { attackTargets, playerTarget, targetAction } from '#lib/game/interaction.ts';
  import { playerLifeReadout } from '#lib/game/life-readout.ts';
  import type { DerivedViews } from '../../../client/src/adapter/types.ts';
  import type { PlayerView } from '#lib/engine/types.ts';

  let {
    player,
    showHand = false,
    isViewer = false
  }: {
    player: PlayerView;
    showHand?: boolean;
    isViewer?: boolean;
  } = $props();

  const s = $derived(session.snapshot);
  const isActiveTurn = $derived(s?.state.active_player === player.id);
  const hasPriority = $derived(s?.state.priority_player === player.id);
  const isTarget = $derived(!!targetAction(s, playerTarget(player.id)));
  const attackDestination = $derived(
    session.selected !== null && attackTargets(s, session.selected).length > 1 &&
      attackTargets(s, session.selected).find((t) => t.type === 'Player' && t.data === player.id)
  );
  const selectable = $derived(isTarget || !!attackDestination);
  const label = $derived(
    isTarget ? `Elegir Jugador ${player.id + 1} como objetivo` : `Atacar a Jugador ${player.id + 1}`
  );
  const change = $derived(session.lifeChanges[String(player.id)]);
  const recent = $derived(
    change && s && s.revision - change.revision <= 2 && change.amount !== 0 ? change.amount : null
  );
  const life = $derived(playerLifeReadout(player, s?.derived as Pick<DerivedViews, 'shared_life' | 'life_magnitude'> | undefined));
</script>

<section
  class="player-bar seat-hud phase-glass-plate"
  class:is-viewer={isViewer}
  class:active-turn={isActiveTurn}
  class:has-priority={hasPriority}
  class:is-targetable={selectable}
  aria-label={`Jugador ${player.id + 1}`}
  data-player-id={player.id}
  data-life={life.value}
  data-player-target={String(isTarget)}
>
  <div class="identity">
    <span class="avatar" class:turn-glow={isActiveTurn} aria-hidden="true">
      J{player.id + 1}
    </span>

    {#if selectable}
      <button
        type="button"
        class="life targetable"
        disabled={session.busy}
        data-player-target-button={String(isTarget)}
        onclick={() => session.selectPlayer(player.id)}
      >
        <span class="sr-only">{label}</span>
        <span class="life-value">{life.value}</span>
        <span class="target-mark" aria-hidden="true">◎</span>
      </button>
    {:else}
      <div
        class="life"
        class:low={life.low}
        role="group"
        aria-label={`Jugador ${player.id + 1}, ${life.value} vidas${life.shared ? ' compartidas' : ''}`}
      >
        <span class="seat-tag">{isViewer ? 'Tú' : `J${player.id + 1}`}</span>
        <span class="life-value">{life.value}</span>
        {#if life.shared}<span class="shared-tag" title="Vida compartida de equipo" aria-hidden="true">♟</span>{/if}
        <span class="sr-only">vidas{life.shared ? ' compartidas' : ''}</span>
      </div>
    {/if}

    {#if recent !== null}
      <span class="life-change" class:gain={recent > 0} role="status">
        {recent > 0 ? `+${recent}` : recent}
      </span>
    {/if}
    {#if player.is_eliminated}<span class="eliminated">Eliminado</span>{/if}
    {#if player.poison_counters > 0}
      <span class="counter poison" title="Contadores de veneno">☠ {player.poison_counters}</span>
    {/if}
    {#if player.energy > 0}
      <span class="counter energy" title="Contadores de energía">⚡ {player.energy}</span>
    {/if}
  </div>

  <details class="seat-zones">
    <summary aria-label={`Zonas de Jugador ${player.id + 1}`} title="Zonas">☷</summary>
  <div class="zone-counts">
    {#if showHand}
      <span class="hand-chip" title="Cartas en mano">✋ <b>{player.hand.length}</b></span>
    {/if}
    <ZonePile zone="library" playerId={player.id} />
    <ZonePile zone="graveyard" playerId={player.id} />
    <ZonePile zone="exile" playerId={player.id} />
    <ManaPool pool={player.mana_pool} />
  </div>
  </details>
</section>

<style>
  .seat-hud {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 0.45rem 0.7rem;
    padding: 0.28rem 0.65rem;
    border-radius: 999px;
    background: var(--phase-glass, rgb(10 15 24 / 88%));
    border: 1px solid var(--phase-rim, rgb(255 255 255 / 15%));
    color: var(--phase-ink, #f1f5f9);
    max-width: calc(100vw - 16px);
    transition: border-color 140ms ease, box-shadow 140ms ease;
  }
  .seat-hud.active-turn {
    border-color: rgb(251 191 36 / 48%);
  }
  .seat-hud.has-priority {
    box-shadow: 0 0 0 1px rgb(34 211 238 / 45%), 0 8px 24px rgb(0 0 0 / 52%);
  }
  .seat-hud.is-targetable {
    border-color: #22d3ee;
    box-shadow: 0 0 0 2px #22d3ee, 0 0 18px rgb(34 211 238 / 55%);
  }

  .identity {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
  }
  .avatar {
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: linear-gradient(145deg, #1e293b, #0f172a);
    border: 1.5px solid rgb(255 255 255 / 24%);
    color: #e2e8f0;
    font-size: 0.68rem;
    font-weight: 800;
    display: grid;
    place-items: center;
  }
  .avatar.turn-glow {
    border-color: #fbbf24;
    color: #fef3c7;
    box-shadow: 0 0 8px rgb(251 191 36 / 45%);
  }

  .life {
    display: inline-flex;
    align-items: baseline;
    gap: 0.3rem;
  }
  .seat-tag {
    font-size: 0.7rem;
    font-weight: 600;
    color: #94a3b8;
  }
  .life-value {
    font-size: 1.12rem;
    font-weight: 850;
    font-variant-numeric: tabular-nums;
    color: #f8fafc;
    line-height: 1;
  }
  .life.low .life-value {
    color: #f87171;
  }
  .shared-tag {
    font-size: 0.68rem;
    color: #cbd5e1;
  }

  button.life.targetable {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 44px;
    padding: 0.18rem 0.55rem;
    border-radius: 999px;
    border: 1.5px solid #22d3ee;
    background: rgb(8 51 68 / 82%);
    color: #ecfeff;
    font-size: 0.74rem;
    font-weight: 700;
  }
  button.life.targetable .life-value {
    font-size: 0.88rem;
    color: #67e8f9;
  }
  .target-mark {
    color: #22d3ee;
    font-weight: 900;
  }

  .life-change {
    padding: 1px 5px;
    border-radius: 999px;
    font-size: 0.68rem;
    font-weight: 800;
    background: rgb(127 29 29 / 80%);
    color: #fecaca;
  }
  .life-change.gain {
    background: rgb(6 78 59 / 80%);
    color: #a7f3d0;
  }
  .eliminated {
    color: #f87171;
    font-size: 0.7rem;
    font-weight: 700;
  }
  .counter {
    font-size: 0.68rem;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgb(15 23 42 / 85%);
    border: 1px solid rgb(255 255 255 / 20%);
  }
  .counter.poison { border-color: #34d399; color: #6ee7b7; }
  .counter.energy { border-color: #fbbf24; color: #fde68a; }

  .zone-counts {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.25rem;
    font-size: 0.72rem;
    color: #cbd5e1;
  }
  .hand-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.05rem 0.35rem;
    color: #cbd5e1;
  }
  .hand-chip b {
    color: #f8fafc;
  }

  /* Keep embedded ZonePile & ManaPool legible on the dark glass plate */
  .seat-hud :global(.zone-chip) {
    color: #cbd5e1;
    font-size: 0.72rem;
    padding: 0.05rem 0.3rem;
  }
  .seat-hud :global(.zone-chip b) {
    color: #f8fafc;
  }
  .seat-hud :global(.mana-pool .label) {
    display: none;
  }
  .seat-hud :global(.mana-pool .zero) {
    font-size: 0.7rem;
    color: #64748b;
  }

  /* Phase's seat is a small portrait-and-life plate, not a dashboard row.
     The complete zone controls remain available from the adjacent disclosure. */
  .seat-hud { position: relative; width: max-content; flex-wrap: nowrap; padding: 5px 8px; border-radius: 10px;
    background: #0b1225; border-color: #354155; min-height: 48px; }
  .seat-hud.active-turn { border-color: #165e59; }
  .seat-hud.has-priority { box-shadow: 0 0 10px rgb(45 212 191 / 36%); }
  .identity { gap: 8px; }
  .avatar, .avatar.turn-glow { width: 34px; height: 38px; border-radius: 6px; font-size: .8rem;
    color: #ccfbf1; background: #07535a; border: 1px solid #14b8a6; box-shadow: none; }
  .seat-hud:not(.is-viewer) .avatar { color: #ffe4e6; background: #58152a; border-color: #9f1239; }
  .life { flex-direction: column; align-items: center; gap: 2px; }
  .seat-tag { font-size: .55rem; letter-spacing: .12em; text-transform: uppercase; color: #22d3ee; }
  .seat-hud:not(.is-viewer) .seat-tag { color: #fb7185; }
  .life-value { color: #00e397; font-size: 1.16rem; font-weight: 900; }
  button.life.targetable { min-height: 44px; min-width: 44px; border-radius: 6px; }
  /* The disclosure participates in the HUD's measured width. An absolutely
     positioned button escaped the middle-row track and could cover support. */
  .seat-zones { position: relative; z-index: 40; }
  .seat-zones summary { list-style: none; width: 36px; height: 44px; display: grid; place-items: center;
    color: #cbd5e1; background: rgb(2 6 23 / 90%); border: 1px solid #475569; border-radius: 8px; cursor: pointer; }
  .seat-zones summary::-webkit-details-marker { display: none; }
  .seat-zones .zone-counts { position: absolute; left: 0; top: calc(100% + 4px); width: max-content;
    max-width: min(290px, 70vw); padding: 8px; background: #0b1225; border: 1px solid #475569; border-radius: 8px; }

  @media (max-width: 560px) {
    .seat-hud { padding: 4px 6px; }
    .avatar { width: 30px; height: 34px; }
    .life-value { font-size: 1rem; }
  }
</style>
