/**
 * Laboratorio · piloto automático.
 *
 * No es IA ni asesor: es una política *mínima* que sólo elige entre las
 * acciones que Phase publica como legales en cada ventana. Sirve para dejar la
 * mesa en un estado interesante (tierras, criaturas, combate) y para que la
 * silla contraria juegue sola mientras se mira una composición. El jugador
 * puede tomar el control en cualquier momento: esta política nunca se ejecuta
 * por encima de una acción humana.
 */
import type { Action, Snapshot } from './engine.ts';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export type PolicyResult = { action: Action; note: string } | null;

function firstByObject(snap: Snapshot, type: string): Action | null {
  for (const list of Object.values(snap.legal.by_object ?? {})) {
    const found = list.find((action) => action.type === type);
    if (found) return found;
  }
  return null;
}

function legal(snap: Snapshot, type: string): Action | null {
  return (snap.legal.actions ?? []).find((action) => action.type === type) ?? null;
}

const PHASE_MAIN = new Set(['PreCombatMain', 'PostCombatMain']);

/**
 * Elige la declaración de ataque completa: todas las criaturas que Phase deja
 * atacar, cada una contra su primer destino legal. Si no hay destinos, no se
 * ataca (y la acción «no atacar» sigue siendo la declaración vacía).
 */
function attackAll(snap: Snapshot): PolicyResult {
  const objects = snap.state.objects;
  const creatures = snap.state.battlefield
    .map((id) => objects[String(id)])
    .filter((o) => o && (o.card_types as { core_types?: string[] } | undefined)?.core_types?.includes('Creature') && o.controller === snap.state.active_player);
  // La política prefiere construir tablero antes que cargar: con menos de tres
  // criaturas propias no declara ataque. Así la mesa se ve densa, que es lo que
  // el laboratorio quiere fotografiar.
  if (creatures.length < 3 && !creatures.some((o) => Number(o.power ?? 0) >= 5)) return null;
  // Con la silla contraria por debajo de 8 vidas la mesa sigue siendo el sujeto
  // de la composición: no se remata para no terminar la partida que se observa.
  const defender = snap.state.players.find((p) => p.id !== snap.state.active_player);
  if (defender && defender.life <= 8) return null;
  const data = snap.state.waiting_for.data ?? {};
  const byAttacker = (data.valid_attack_targets_by_attacker ?? {}) as Record<string, unknown[]>;
  const attacks: [number, unknown][] = [];
  for (const [id, targets] of Object.entries(byAttacker)) {
    if (!Array.isArray(targets) || targets.length === 0) continue;
    const object = snap.state.objects[id];
    if (!object || object.tapped === true) continue;
    const target = targets.find((entry) => isObject(entry) && entry.type === 'Player') ?? targets[0];
    attacks.push([Number(id), target]);
  }
  if (!attacks.length) return null;
  return { action: { type: 'DeclareAttackers', data: { attacks, bands: [] } }, note: `ataca con ${attacks.length}` };
}

/**
 * Bloquea sólo cuando el cambio es claramente favorable: la bloqueadora mata a
 * la atacante y sobrevive. Nunca inventa asignaciones que Phase no publique.
 */
function blockProfitable(snap: Snapshot): PolicyResult {
  const data = snap.state.waiting_for.data ?? {};
  const valid = (data.valid_block_targets ?? {}) as Record<string, number[]>;
  const attackers = snap.state.combat?.attackers ?? [];
  const objects = snap.state.objects;
  const assignments: [number, number][] = [];
  const used = new Set<number>();
  for (const [blockerId, targets] of Object.entries(valid)) {
    const blocker = objects[blockerId];
    if (!blocker || used.has(Number(blockerId))) continue;
    const bp = Number(blocker.power ?? 0);
    const bt = Number(blocker.toughness ?? 0);
    for (const attackerId of targets) {
      const attacker = objects[String(attackerId)];
      if (!attacker) continue;
      const ap = Number(attacker.power ?? 0);
      const at = Number(attacker.toughness ?? 0);
      const kills = bp >= at;
      const survives = bt > ap;
      if (kills && survives) {
        assignments.push([Number(blockerId), attackerId]);
        used.add(Number(blockerId));
        break;
      }
    }
  }
  const blocked = new Set(assignments.map(([, attackerId]) => attackerId));
  const lethal = attackers.some((attacker) => !blocked.has(attacker.object_id) && Number(objects[String(attacker.object_id)]?.power ?? 0) >= snap.state.players[snap.viewer]?.life);
  if (!assignments.length && !lethal) return null;
  return { action: { type: 'DeclareBlockers', data: { assignments } }, note: assignments.length ? `bloquea ${assignments.length}` : 'no bloquea' };
}

/** Respuesta genérica a ventanas especializadas: la primera opción legal real. */
function genericWindow(snap: Snapshot, seat: number): PolicyResult {
  const waiting = snap.state.waiting_for.type;
  const actions = snap.legal.actions ?? [];
  // `legal` siempre se publica desde la perspectiva de `viewer`, así que el
  // piloto puede resolver la ventana aunque la decisión sea de la otra silla:
  // quien la firma es `actor`, no la perspectiva.

  if (waiting === 'ManaPayment' || waiting === 'ManaAbilityManaPayment' || waiting === 'ManaSourceSelection' || waiting === 'UnlessPayment') {
    const pass = legal(snap, 'PassPriority');
    if (pass) return { action: pass, note: 'confirma el pago' };
  }
  if (waiting === 'OptionalEffectChoice' || waiting === 'OptionalCostChoice' || waiting === 'ResolutionOptionalPaymentChoice') {
    const accept = actions.find((action) => action.type === 'DecideOptionalEffect' && (action.data?.accept === true));
    if (accept) return { action: accept, note: 'acepta el efecto' };
    const decline = actions.find((action) => action.type === 'DecideOptionalEffect' && (action.data?.accept === false));
    if (decline) return { action: decline, note: 'declina' };
  }
  if (waiting === 'TargetSelection' || waiting === 'TriggerTargetSelection' || waiting === 'MultiTargetSelection') {
    const choose = actions.find((action) => action.type === 'ChooseTarget' && action.data?.target);
    if (choose) return { action: choose, note: 'elige objetivo' };
    const skip = actions.find((action) => action.type === 'ChooseTarget' && action.data?.target === null);
    if (skip) return { action: skip, note: 'sin objetivo' };
  }
  const candidates = actions.filter((action) => !['CancelCast', 'Concede', 'PassPriority'].includes(action.type));
  if (candidates.length) return { action: candidates[0], note: `resuelve ${waiting}` };
  const pass = legal(snap, 'PassPriority');
  return pass ? { action: pass, note: 'pasa' } : null;
}

export function chooseAction(snap: Snapshot, seat: number): PolicyResult {
  if (!snap.ok || snap.outcome) return null;
  const waiting = snap.state.waiting_for.type;
  const data = snap.state.waiting_for.data ?? {};
  // A quién pertenece la ventana: Phase lo publica en `player`; la prioridad,
  // en `priority_player`.
  const owner = waiting === 'Priority' ? snap.state.priority_player : (typeof data.player === 'number' ? data.player : snap.viewer);
  const mine = owner === seat;

  if (waiting === 'MulliganDecision') {
    // Las dos sillas se reparten a la vez: cualquier «conservar» de la lista
    // sirve para que el piloto avance la mano que no estamos mirando.
    const keep = (snap.legal.actions ?? []).find((action) => action.type === 'MulliganDecision' && isObject(action.data?.choice) && action.data.choice.type === 'Keep');
    return keep ? { action: keep, note: 'conserva la mano' } : null;
  }
  if (waiting === 'GameOver') return null;

  if (waiting === 'DeclareAttackers') {
    if (!mine) return null;
    return attackAll(snap) ?? { action: { type: 'DeclareAttackers', data: { attacks: [], bands: [] } }, note: 'no ataca' };
  }
  if (waiting === 'DeclareBlockers') {
    if (!mine) return null;
    return blockProfitable(snap) ?? { action: { type: 'DeclareBlockers', data: { assignments: [] } }, note: 'no bloquea' };
  }
  if (waiting !== 'Priority') return genericWindow(snap, seat);

  if (!mine) return null;
  if ((snap.state.stack ?? []).length > 0) {
    const pass = legal(snap, 'PassPriority');
    return pass ? { action: pass, note: 'deja resolver' } : null;
  }

  const ownTurn = snap.state.active_player === seat;
  if (ownTurn && PHASE_MAIN.has(snap.state.phase)) {
    const land = firstByObject(snap, 'PlayLand');
    if (land) return { action: land, note: 'juega una tierra' };
    const cast = firstByObject(snap, 'CastSpell');
    if (cast) return { action: cast, note: 'lanza un hechizo' };
  }
  const pass = legal(snap, 'PassPriority');
  return pass ? { action: pass, note: 'pasa la prioridad' } : null;
}
