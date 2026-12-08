<script lang="ts">
  /** Phase hud/TurnStatusLine: decision seat and authorized submitter are
   * different concepts. Never substitute the active turn for either one. */
  import { session } from '#lib/game/session.svelte.ts';
  import { phaseCanActForStatus, phaseWaitingSeat } from '#lib/ui/phase-turn-status.ts';
  import type { DerivedViews } from '../../../client/src/adapter/types.ts';
  const snapshot = $derived(session.snapshot);
  const projected = $derived(snapshot?.derived as Pick<DerivedViews, 'unique_authorized_submitter' | 'priority_decision_bindings'> | undefined);
  const extendedState = $derived(snapshot?.state as {turn_decision_controller?: number | null} | undefined);
  const seat = $derived(phaseWaitingSeat(snapshot?.state.waiting_for));
  const canAct = $derived(!!snapshot && !session.needsHandoff && phaseCanActForStatus({
    waiting: snapshot.state.waiting_for, viewer: snapshot.viewer,
    activePlayer: snapshot.state.active_player, priorityPlayer: snapshot.state.priority_player,
    turnController: extendedState?.turn_decision_controller,
    uniqueSubmitter: projected?.unique_authorized_submitter,
    priorityBindings: projected?.priority_decision_bindings
  }));
  const text = $derived(canAct ? 'Tu prioridad' : `Esperando a Jugador ${(seat ?? 0) + 1}`);
</script>
{#if seat !== null}
  <div role="status" aria-live="polite" class="turn-status" class:mine={canAct} data-turn-status-seat={seat}>
    <span class="reason" aria-hidden="true">{snapshot?.state.waiting_for.type === 'DeclareAttackers' ? '⚔' : snapshot?.state.waiting_for.type === 'DeclareBlockers' ? '◆' : '⌛'}</span>
    <span>{text}</span>
  </div>
{/if}
<style>
  .turn-status { position: relative; display: flex; align-items: center; min-width: 0; max-width: min(22rem,calc(100vw - 1.25rem)); padding: 4px 10px; border: 1px solid rgb(255 255 255 / 12%); border-radius: 8px; background: rgb(2 6 23 / 75%); color: #e2e8f0; font-size: 11px; font-weight: 500; letter-spacing: .025em; box-shadow: 0 8px 20px rgb(15 23 42 / 38%); }
  .turn-status.mine { border-color: rgb(52 211 153 / 60%); background: rgb(2 44 34 / 70%); color: #ecfdf5; box-shadow: 0 0 0 1px rgb(52 211 153 / 38%), 0 8px 20px rgb(15 23 42 / 38%); }
  .reason { position: absolute; left: -4px; top: -4px; display: grid; place-items: center; width: 16px; height: 16px; border: 1px solid rgb(255 255 255 / 20%); border-radius: 5px; background: #0f172a; color: #fb7185; font-size: 10px; }
  .mine .reason { border-color: rgb(110 231 183 / 50%); background: #34d399; color: #022c22; }
  @media (max-height: 500px) { .turn-status { padding: 2px 8px; font-size: 10px; } }
</style>
