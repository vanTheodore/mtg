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
  import HandBadge from './HandBadge.svelte';
  import { session } from '#lib/game/session.svelte.ts';
  import { attackTargets, playerTarget, targetAction } from '#lib/game/interaction.ts';
  import { playerLifeReadout } from '#lib/game/life-readout.ts';
  import type { DerivedViews } from '../../../client/src/adapter/types.ts';
  import type { PlayerView } from '#lib/engine/types.ts';

  let {
    player,
    showHand = false,
    isViewer = false,
    onopenhand
  }: {
    player: PlayerView;
    showHand?: boolean;
    isViewer?: boolean;
    onopenhand?: () => void;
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
    {#if selectable}
      <button
        type="button"
        class="life targetable"
        disabled={session.busy}
        data-player-target-button={String(isTarget)}
        onclick={() => session.selectPlayer(player.id)}
      >
        <span class="sr-only">{label} {life.value} vidas{life.shared ? ' compartidas' : ''}</span>
        <span class="seat-tag" aria-hidden="true"><span class="seat-dot"></span>{isViewer ? 'Tú' : `J${player.id + 1}`}</span>
        <span class="life-value" aria-hidden="true">{life.value}</span>
        <span class="target-mark" aria-hidden="true">◎</span>
      </button>
    {:else}
      <div
        class="life"
        class:low={life.low}
        role="group"
        aria-label={`Jugador ${player.id + 1}, ${life.value} vidas${life.shared ? ' compartidas' : ''}`}
      >
        <span class="seat-tag"><span class="seat-dot" aria-hidden="true"></span>{isViewer ? 'Tú' : `J${player.id + 1}`}</span>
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

  {#if isViewer && onopenhand}<HandBadge count={player.hand.length} onclick={onopenhand} />{/if}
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
  {#if isViewer}
    <div class="hud-side-controls" data-player-hud-side-controls>
      <button type="button" class="manual-toggle" class:enabled={session.manualManaOverride}
        aria-pressed={session.manualManaOverride} title="Maná manual: solo en esta partida. Gira tus propias tierras y elige el maná para pagar."
        onclick={() => { session.manualManaOverride = !session.manualManaOverride; }}>Manual</button>
    </div>
  {/if}
</section>

<style>
  /* HudPlate: when no avatar identity exists, Phase shows a seat-colour dot
     rather than a fabricated portrait. Zone access remains adjacent until the
     original corner piles are ported; it is not part of the life plate. */
  .seat-hud { position: relative; display: inline-flex; width: max-content; max-width: calc(100vw - 16px);
    align-items: center; justify-content: center; gap: 4px; padding: 2px; border: 0;
    background: transparent; box-shadow: none; color: #f1f5f9; }
  /* The expanded zone menu must paint and receive input above neighboring
     battlefield rows; a z-index on the nested details alone cannot escape the
     seat's parent stacking context. */
  .seat-hud:has(.seat-zones[open]) { z-index: var(--z-action-rail, 56); }
  .hud-side-controls { position: absolute; left: calc(100% + 4px); top: 50%; transform: translateY(-50%); z-index: 20; }
  .manual-toggle { position: relative; border: 0; border-radius: 999px; padding: 2px 8px; background: rgb(31 41 55 / 80%); color: #9ca3af; font-size: 10px; cursor: pointer; }
  .manual-toggle::before { content: ''; position: absolute; inset: -8px; }
  .manual-toggle.enabled { background: rgb(6 182 212 / 20%); color: #a5f3fc; box-shadow: 0 0 0 1px rgb(34 211 238 / 40%); }
  .identity { position: relative; display: inline-flex; align-items: center; gap: 4px; padding: 2px 4px;
    border-radius: 8px; background: rgb(2 6 23 / 90%); border: 1px solid rgb(255 255 255 / 12%);
    box-shadow: 0 1px 0 rgb(255 255 255 / 5%); transition: border-color 150ms, background-color 150ms, box-shadow 150ms; }
  .active-turn.is-viewer .identity { background: rgb(2 44 34 / 72%); border-color: rgb(110 231 183 / 60%);
    box-shadow: 0 0 0 1px rgb(110 231 183 / 18%), 0 0 26px rgb(16 185 129 / 34%); }
  .active-turn:not(.is-viewer) .identity { background: rgb(76 5 25 / 72%); border-color: rgb(253 164 175 / 62%);
    box-shadow: 0 0 0 1px rgb(253 164 175 / 18%), 0 0 26px rgb(244 63 94 / 34%); }
  .is-targetable .identity { border-color: rgb(103 232 249 / 62%); background: rgb(8 51 68 / 72%); }
  .life { display: inline-flex; flex-direction: column; align-items: center; gap: 2px; }
  .seat-tag { display: inline-flex; align-items: center; gap: 2px; font-size: 8px; font-weight: 600;
    letter-spacing: .12em; text-transform: uppercase; color: #2dd4bf; }
  .seat-hud:not(.is-viewer) .seat-tag { color: #fb7185; }
  .seat-dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
  .life-value { color: #00e397; font-size: 1.16rem; line-height: 1; font-weight: 900; font-variant-numeric: tabular-nums; }
  .life.low .life-value { color: #f87171; }
  .shared-tag { font-size: .68rem; color: #cbd5e1; }
  button.life.targetable { min-height: 44px; min-width: 44px; padding: 2px 4px; border-radius: 6px;
    border: 1px solid #22d3ee; background: rgb(8 51 68 / 82%); color: #ecfeff; cursor: pointer; }
  .target-mark { color: #22d3ee; font-weight: 900; }
  .life-change { padding: 1px 5px; border-radius: 999px; font-size: .68rem; font-weight: 800;
    background: rgb(127 29 29 / 80%); color: #fecaca; }
  .life-change.gain { background: rgb(6 78 59 / 80%); color: #a7f3d0; }
  .eliminated { color: #f87171; font-size: .7rem; font-weight: 700; }
  .counter { font-size: .68rem; font-weight: 700; padding: 1px 6px; border-radius: 999px;
    background: rgb(15 23 42 / 85%); border: 1px solid rgb(255 255 255 / 20%); }
  .counter.poison { border-color: #34d399; color: #6ee7b7; }
  .counter.energy { border-color: #fbbf24; color: #fde68a; }
  .seat-zones { position: relative; z-index: 40; }
  .seat-zones summary { list-style: none; width: 36px; height: 44px; display: grid; place-items: center;
    color: #cbd5e1; background: rgb(2 6 23 / 90%); border: 1px solid #475569; border-radius: 8px; cursor: pointer; }
  .seat-zones summary::-webkit-details-marker { display: none; }
  .zone-counts { position: absolute; left: 0; top: calc(100% + 4px); width: max-content;
    max-width: min(290px, 70vw); padding: 8px; display: inline-flex; align-items: center; flex-wrap: wrap;
    gap: .25rem; font-size: .72rem; color: #cbd5e1; background: #0b1225; border: 1px solid #475569; border-radius: 8px; }
  .hand-chip { display: inline-flex; align-items: center; gap: .2rem; padding: .05rem .35rem; color: #cbd5e1; }
  .hand-chip b, .seat-hud :global(.zone-chip b) { color: #f8fafc; }
  .seat-hud :global(.zone-chip) { color: #cbd5e1; font-size: .72rem; padding: .05rem .3rem; }
  .seat-hud :global(.mana-pool .label) { display: none; }
  .seat-hud :global(.mana-pool .zero) { font-size: .7rem; color: #64748b; }
</style>
