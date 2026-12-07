import type { EngineSnapshot, GameObject, ObjectId, PlayerView } from '#lib/engine/types.ts';

/**
 * Zones a player can look into from the table.
 *
 * Phase sends a viewer-filtered library whose hidden slots are canonicalized.
 * Only objects explicitly marked visible can be shown, and only index zero can
 * be the shown top; hidden positions must never be inferred from the list.
 */
export type TableZone = 'graveyard' | 'exile' | 'library';

export const ZONE_LABELS: Record<TableZone, string> = {
  graveyard: 'Cementerio',
  exile: 'Exilio',
  library: 'Biblioteca'
};

export function playerOf(snapshot: EngineSnapshot | null, playerId: number): PlayerView | undefined {
  return snapshot?.state.players.find((player) => player.id === playerId) ?? snapshot?.state.players[playerId];
}

/** Phase's engine-projected shared pile holder, otherwise the requested seat. */
export function pileSeat(snapshot: EngineSnapshot | null, playerId: number, zone: TableZone): number {
  if (zone === 'exile') return playerId;
  const shared = snapshot?.derived.shared_piles as { library?: unknown; graveyard?: unknown } | null | undefined;
  const holder = shared?.[zone];
  return typeof holder === 'number' ? holder : playerId;
}

/** How many cards the engine reports in that zone for that seat. */
export function zoneCount(snapshot: EngineSnapshot | null, playerId: number, zone: TableZone): number {
  const player = playerOf(snapshot, pileSeat(snapshot, playerId, zone));
  if (!player) return 0;
  if (zone === 'library') return player.library_count ?? 0;
  return (player[zone] ?? []).length;
}

function resolve(snapshot: EngineSnapshot | null, ids: readonly ObjectId[]): GameObject[] {
  const objects = snapshot?.state.objects ?? {};
  return ids.map((id) => objects[String(id)]).filter((object): object is GameObject => !!object);
}

/**
 * The cards a viewer may see in a zone, in the order the pile is stacked.
 *
 * Graveyard and exile arrive as id lists from the engine (append order), so the
 * **last** element is the visible top of the pile. The library is deliberately
 * separate: callers must use the visibility-filtered helper below.
 */
export function zoneCards(snapshot: EngineSnapshot | null, playerId: number, zone: TableZone): GameObject[] {
  const player = playerOf(snapshot, pileSeat(snapshot, playerId, zone));
  if (!player || zone === 'library') return [];
  return resolve(snapshot, player[zone] ?? []);
}

/** The card at the top of a pile, or `undefined` for an empty/hidden zone. */
export function zoneTop(snapshot: EngineSnapshot | null, playerId: number, zone: TableZone): GameObject | undefined {
  const cards = zoneCards(snapshot, playerId, zone);
  return cards.length ? cards[cards.length - 1] : undefined;
}

/**
 * Library cards the engine explicitly projected for this viewer.
 *
 * Phase marks such cards with `display_visible_to_viewer`; anything else stays
 * out of the list even if its object id appears in a derived artifact.
 */
export function revealedLibraryCards(snapshot: EngineSnapshot | null, playerId: number): GameObject[] {
  const player = playerOf(snapshot, pileSeat(snapshot, playerId, 'library'));
  if (!player) return [];
  const ids = player.library;
  if (!Array.isArray(ids)) return [];
  return resolve(snapshot, ids).filter((object) => object.display_visible_to_viewer === true);
}

/** Phase's library surface looks at slot zero, not the first visible member. */
export function libraryTop(snapshot: EngineSnapshot | null, playerId: number): GameObject | undefined {
  const id = playerOf(snapshot, pileSeat(snapshot, playerId, 'library'))?.library?.[0];
  return id === undefined ? undefined : snapshot?.state.objects[String(id)];
}

/**
 * Shared Phase zone-surface authority. Only engine offers count; mana abilities
 * are excluded here because payment prompts own them. `unique_authorized_submitter`
 * takes precedence over priority when Phase projects a controlled turn.
 */
export function zoneSurfaceActions(snapshot: EngineSnapshot | null, objectId: ObjectId) {
  if (!snapshot || snapshot.state.waiting_for.type !== 'Priority') return [];
  const submitter = snapshot.derived.unique_authorized_submitter;
  if ((typeof submitter === 'number' ? submitter : snapshot.state.priority_player) !== snapshot.viewer) return [];
  const object = snapshot.state.objects[String(objectId)];
  return (snapshot.legal.by_object[String(objectId)] ?? []).filter(action => {
    if (action.type === 'TapLandForMana' || action.type === 'TapForConvoke') return false;
    if (action.type !== 'ActivateAbility') return true;
    const index = action.data?.ability_index;
    const ability = typeof index === 'number' ? object?.abilities?.[index] as { is_mana_ability?: boolean } | undefined : undefined;
    return ability?.is_mana_ability !== true;
  });
}

/** Phase confirms source-consuming activations and prepared copies even alone. */
export function directZoneAction(snapshot: EngineSnapshot | null, objectId: ObjectId) {
  const actions = zoneSurfaceActions(snapshot, objectId);
  if (actions.length !== 1) return undefined;
  const action = actions[0];
  if (action.type === 'CastPreparedCopy') return undefined;
  if (action.type === 'ActivateAbility') {
    const index = action.data?.ability_index;
    const ability = typeof index === 'number' ? snapshot?.state.objects[String(objectId)]?.abilities?.[index] as { consumes_source?: boolean } | undefined : undefined;
    if (ability?.consumes_source === true) return undefined;
  }
  return action;
}
