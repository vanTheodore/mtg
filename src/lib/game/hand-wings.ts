import type { EngineSnapshot, GameAction, GameObject } from '#lib/engine/types.ts';

/** Phase useCastableZoneObjects: own exile and the engine's graveyard pile,
 * with payment-only mana actions excluded. Do not infer legality from a zone. */
export function handWingObjects(snapshot: EngineSnapshot, handIds: ReadonlySet<number>): GameObject[] {
  const { state, viewer, legal, derived } = snapshot;
  const shared = (derived.shared_piles as { graveyard?: number | null } | undefined)?.graveyard;
  const graveyard = state.players[shared ?? viewer]?.graveyard ?? [];
  const exile = (state.exile ?? []).filter((id) => state.objects[String(id)]?.owner === viewer);
  const result: GameObject[] = [];
  for (const id of [...exile, ...graveyard]) {
    if (handIds.has(id)) continue;
    const object = state.objects[String(id)];
    if (!object) continue;
    const actions = legal.by_object[String(id)] ?? [];
    if (actions.some((action) => !isManaObjectAction(action, object))) result.push(object);
  }
  return result;
}

function isManaObjectAction(action: GameAction, object: GameObject): boolean {
  if (action.type === 'TapLandForMana' || action.type === 'TapForConvoke') return true;
  if (action.type !== 'ActivateAbility') return false;
  const index = action.data?.ability_index;
  if (typeof index !== 'number') return false;
  const ability = object.abilities?.[index] as { is_mana_ability?: boolean } | undefined;
  return ability?.is_mana_ability === true;
}
