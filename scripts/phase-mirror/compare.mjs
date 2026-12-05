// @ts-nocheck
/** A deliberately narrow, fail-closed observable contract. Neither client DOM is
 * treated as a reference model. No opponent hand identities enter the report. */
const fail = message => { throw new Error(message); };
const playerAt = (players, id) => Array.isArray(players) ? players.find(p => p?.id === id) ?? players[id] : players?.[String(id)];
const required = (value, name) => value === undefined || value === null ? fail(`missing ${name}`) : value;
const normalizeAction = value => {
  if (Array.isArray(value)) return value.map(normalizeAction);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort()
    // These opaque join keys are regenerated for each installation; they are
    // checked separately as capabilities, not treated as semantic identity.
    .filter(key => key !== 'interactionActionId' && key !== 'interaction_action_id')
    .map(key => [key, normalizeAction(value[key])]));
};
const canonical = value => JSON.stringify(normalizeAction(value));
const actionList = (actions, where) => {
  if (!Array.isArray(actions)) fail(`missing ${where}`);
  return actions.map(action => {
    if (!action || typeof action.type !== 'string') fail(`invalid ${where} action`);
    return canonical(action);
  }).sort();
};

/** Project only information visible to the specified seat. */
export function observe({ state, viewer, legalActions, byObject }) {
  required(state, 'state');
  if (!Number.isInteger(viewer)) fail('missing viewer');
  const players = required(state.players, 'players');
  const own = required(playerAt(players, viewer), 'own player');
  const otherId = viewer === 0 ? 1 : 0;
  const other = required(playerAt(players, otherId), 'opponent');
  const objects = required(state.objects, 'objects');
  const ids = (list, name) => {
    if (!Array.isArray(list)) fail(`missing ${name}`);
    return list.map(id => typeof id === 'object' && id !== null ? id.id : id);
  };
  const hand = ids(own.hand, 'own hand');
  const battlefield = ids(state.battlefield, 'battlefield');
  const visible = [...new Set([...hand, ...battlefield])].map(id => {
    const obj = required(objects[String(id)], `visible object ${id}`);
    return { id, name: required(obj.name, `name ${id}`), zone: required(obj.zone, `zone ${id}`),
      controller: obj.controller, tapped: Boolean(obj.tapped), power: obj.power ?? null, toughness: obj.toughness ?? null };
  }).sort((a, b) => Number(a.id) - Number(b.id));
  const grouped = required(byObject, 'per-object offers');
  const offers = Object.fromEntries(Object.keys(grouped).sort((a, b) => Number(a) - Number(b))
    .map(id => [id, actionList(grouped[id], `offers ${id}`)]));
  const stack = required(state.stack, 'stack');
  if (!Array.isArray(stack)) fail('invalid stack');
  const waiting = required(state.waiting_for, 'waiting_for');
  return {
    viewer, active: required(state.active_player, 'active player'),
    priority: required(state.priority_player, 'priority player'),
    phase: required(state.phase, 'phase'), waiting: normalizeAction(waiting),
    life: [required(playerAt(players, 0)?.life, 'life 0'), required(playerAt(players, 1)?.life, 'life 1')],
    ownHand: hand, opponentHandCount: Array.isArray(other.hand) ? other.hand.length : required(other.hand_count, 'opponent hand count'),
    battlefield, visible, stack: normalizeAction(stack),
    legal: actionList(legalActions, 'legal actions'), byObject: offers
  };
}

/** Explicit paths make regressions actionable; arrays and multiplicity matter. */
export function differences(left, right, path = '$') {
  if (canonical(left) === canonical(right)) return [];
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return [{ path, phase: left, mesa: right }];
    return left.flatMap((v, i) => differences(v, right[i], `${path}[${i}]`));
  }
  if (left && right && typeof left === 'object' && typeof right === 'object' && !Array.isArray(left) && !Array.isArray(right)) {
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].sort().flatMap(key =>
      differences(left[key], right[key], `${path}.${key}`));
  }
  return [{ path, phase: left ?? null, mesa: right ?? null }];
}
