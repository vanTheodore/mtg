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
    // not treated as semantic identity; capability validity is NOT checked here.
    .filter(key => key !== 'interactionActionId' && key !== 'interaction_action_id')
    .map(key => [key, normalizeAction(value[key])]));
};
const canonical = value => JSON.stringify(normalizeAction(value));
const actionList = (actions, where, sorted = true) => {
  if (!Array.isArray(actions)) fail(`missing ${where}`);
  const normalized = actions.map(action => {
    if (!action || typeof action.type !== 'string') fail(`invalid ${where} action`);
    return canonical(action);
  });
  return sorted ? normalized.sort() : normalized;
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
  const graves = [ids(playerAt(players, 0)?.graveyard, 'graveyard 0'), ids(playerAt(players, 1)?.graveyard, 'graveyard 1')];
  const exile = ids(state.exile, 'exile');
  const visible = [...new Set([...hand, ...battlefield, ...graves.flat(), ...exile])].map(id => {
    const obj = required(objects[String(id)], `visible object ${id}`);
    const hidden = obj.display_visible_to_viewer === false || (obj.face_down === true && obj.display_visible_to_viewer !== true);
    return { id, name: hidden ? '<hidden>' : required(obj.name, `name ${id}`), zone: required(obj.zone, `zone ${id}`),
      controller: obj.controller, tapped: Boolean(obj.tapped), faceDown: Boolean(obj.face_down),
      power: hidden ? null : obj.power ?? null, toughness: hidden ? null : obj.toughness ?? null, damage: obj.damage_marked ?? 0, counters: obj.counters ?? null,
      cardTypes: hidden ? null : obj.card_types ?? null, keywords: hidden ? null : obj.keywords ?? null,
      abilities: hidden ? null : obj.abilities ?? null, oracleText: hidden ? null : obj.oracle_text ?? null };
  }).sort((a, b) => Number(a.id) - Number(b.id));
  const grouped = required(byObject, 'per-object offers');
  const offerIds = Object.keys(grouped).sort((a, b) => Number(a) - Number(b));
  const offers = Object.fromEntries(offerIds.map(id => [id, actionList(grouped[id], `offers ${id}`)]));
  const orderedOffers = Object.fromEntries(offerIds.map(id => [id, actionList(grouped[id], `offers ${id}`, false)]));
  const stack = required(state.stack, 'stack');
  if (!Array.isArray(stack)) fail('invalid stack');
  const waiting = required(state.waiting_for, 'waiting_for');
  return {
    viewer, turn: required(state.turn_number, 'turn number'), active: required(state.active_player, 'active player'),
    priority: required(state.priority_player, 'priority player'),
    phase: required(state.phase, 'phase'), waiting: normalizeAction(waiting),
    life: [required(playerAt(players, 0)?.life, 'life 0'), required(playerAt(players, 1)?.life, 'life 1')],
    libraryCounts: [0, 1].map(id => {
      const p = playerAt(players, id);
      return Array.isArray(p?.library) ? p.library.length : required(p?.library_count, `library count ${id}`);
    }),
    ownHand: hand, opponentHandCount: Array.isArray(other.hand) ? other.hand.length : required(other.hand_count, 'opponent hand count'),
    battlefield, graveyards: graves, exile, visible, stack: normalizeAction(stack), combat: normalizeAction(state.combat ?? null),
    legal: actionList(legalActions, 'legal actions'), byObject: offers,
    // Keep the multiset checks above AND retain exact published order. A pair
    // can have identical actions but a different sequence of presented offers.
    legalOrder: actionList(legalActions, 'legal actions', false), byObjectOrder: orderedOffers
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

/** Relational geometry, not a pixel-equality score. A pair of zones must have
 * the same ordering along each axis; overlap is distinct from either order. */
export function zoneRelations(zones) {
  if (!zones || typeof zones !== 'object') fail('missing zone geometry');
  const names = Object.keys(zones).sort();
  if (names.length < 2) fail('at least two zones required');
  const result = {};
  for (const name of names) {
    const r = zones[name];
    if (!r || !['x', 'y', 'width', 'height'].every(k => Number.isFinite(r[k])) || r.width <= 0 || r.height <= 0) fail(`invalid zone ${name}`);
  }
  const axis = (a, b, start, size) => a[start] + a[size] <= b[start] ? 'before' : b[start] + b[size] <= a[start] ? 'after' : 'overlap';
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = names[i], b = names[j];
    result[`${a}/${b}`] = { x: axis(zones[a], zones[b], 'x', 'width'), y: axis(zones[a], zones[b], 'y', 'height') };
  }
  return result;
}

/** True only for an actual change in the captured pixels (byte-identical PNGs
 * necessarily have identical pixels). Different PNGs are feedback candidates,
 * not proof of a meaningful animation: a human still has to inspect them. */
export function compareFeedback(phaseBefore, phaseAfter, mesaBefore, mesaAfter) {
  for (const bytes of [phaseBefore, phaseAfter, mesaBefore, mesaAfter]) {
    if (!bytes || !bytes.length) fail('missing visual frame');
  }
  const changed = (before, after) => !Buffer.from(before).equals(Buffer.from(after));
  return { phaseChanged: changed(phaseBefore, phaseAfter), mesaChanged: changed(mesaBefore, mesaAfter) };
}

/** Never publish the identity in diagnostics. Only terms absent from all
 * public and own zones should be supplied by the fixture owner. */
export function detectSecretExposure(rendered, secrets) {
  if (typeof rendered !== 'string' || !Array.isArray(secrets)) fail('invalid privacy observation');
  const text = rendered.normalize('NFKC').toLocaleLowerCase('en-US');
  return secrets.filter(s => typeof s === 'string' && s.length > 0 && text.includes(s.normalize('NFKC').toLocaleLowerCase('en-US'))).length;
}

/** The selected identities and the captured engine position are independent
 * assertions; a screenshot taken before the action cannot pass the latter. */
export function compareInteraction(phase, mesa) {
  for (const side of [phase, mesa]) {
    if (!side || !Array.isArray(side.selected) || !side.position || typeof side.position !== 'object') fail('missing interaction observation');
  }
  return differences({ selected: [...phase.selected].sort((a, b) => a - b), position: phase.position },
    { selected: [...mesa.selected].sort((a, b) => a - b), position: mesa.position });
}
