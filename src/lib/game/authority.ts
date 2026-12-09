import type { EngineSnapshot, PlayerId } from '#lib/engine/types.ts';

/**
 * A prompt's owner and the human who may answer it are different under turn
 * control. Phase's viewer interaction and unique submitter are authoritative;
 * do not infer control merely from revealed cards or the active player.
 * Older snapshots without the projection retain the owner-only rule.
 */
export function canDecideFor(snapshot: EngineSnapshot | null | undefined, owner: PlayerId | null | undefined): boolean {
  if (!snapshot || typeof owner !== 'number') return false;
  const interaction = snapshot.viewer_interaction;
  if (interaction && (!interaction.canSubmit || !interaction.authorizedSubmitters.includes(snapshot.viewer))) return false;
  if (owner === snapshot.viewer) return true;
  return !!interaction && snapshot.derived?.unique_authorized_submitter === snapshot.viewer;
}

/** The hand belonging to the current priority/discard owner, only when Phase
 * explicitly authorizes this viewer and has revealed every card in that hand. */
export function decisionHandSeat(snapshot: EngineSnapshot | null | undefined): PlayerId | null {
  if (!snapshot) return null;
  const waiting = snapshot.state.waiting_for;
  if (waiting.type !== 'Priority' && waiting.type !== 'DiscardToHandSize') return snapshot.viewer;
  const owner = waiting.data?.player;
  if (typeof owner !== 'number' || owner === snapshot.viewer || !canDecideFor(snapshot, owner)) return snapshot.viewer;
  const hand = snapshot.state.players.find(p => p.id === owner)?.hand;
  if (!hand || !hand.every(id => snapshot.state.objects[String(id)]?.display_visible_to_viewer === true)) return snapshot.viewer;
  return owner;
}
