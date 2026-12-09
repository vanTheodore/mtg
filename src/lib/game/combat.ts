import type {
  AttackTarget,
  BlockRequirement,
  CombatRequirement,
  EngineSnapshot,
  GameAction,
  GameObject,
  ObjectId,
  PlayerId
} from '#lib/engine/types.ts';
import { dispatchExpectationMatches } from './dispatchOutcome.ts';
import { canDecideFor } from './authority.ts';

/**
 * UX-COMBAT-DECLARATION · contrato de combate, en un solo sitio.
 *
 * Este módulo **no evalúa reglas de Magic**. Responde cuatro preguntas y
 * ninguna más:
 *
 * 1. ¿A qué asiento pertenece la ventana de combate? Sale del campo `player`
 *    que Phase publica en las cuatro ventanas. Si Phase no lo publica, la
 *    ventana queda **inerte** (fail-closed): no se inventa un actor sustituto.
 * 2. ¿Qué criaturas propias pueden declarar y con qué destinos? Se leen de
 *    `valid_attacker_ids` y `valid_attack_targets_by_attacker`, sin añadir ni
 *    quitar nada.
 * 3. ¿Qué relación de bloqueo describe Phase y qué está editando el jugador?
 *    `block_capacities`, `block_requirements`, `must_be_blocked_targets` y los
 *    conjuntos legales se consumen tal cual llegan.
 * 4. ¿Qué es una condición publicada, qué es una advertencia y qué es un
 *    veredicto? Sólo el motor emite veredictos; aquí se separan las dos
 *    primeras para no presentar como incumplimiento algo que no lo es.
 */

/** Las cuatro ventanas de combate del pin. */
export const COMBAT_WINDOWS = [
  'DeclareAttackers',
  'DeclareBlockers',
  'AssignCombatDamage',
  'AssignBlockerDamage'
] as const;
export type CombatWindow = (typeof COMBAT_WINDOWS)[number];

/** Las acciones que sólo puede enviar el asiento al que Phase le asignó la ventana. */
export const COMBAT_DECLARATION_ACTIONS: string[] = [...COMBAT_WINDOWS];

export function isCombatWindow(
  s: EngineSnapshot | null
): s is EngineSnapshot & { state: { waiting_for: { type: CombatWindow } } } {
  const type = s?.state.waiting_for.type;
  return !!type && (COMBAT_WINDOWS as readonly string[]).includes(type);
}

/**
 * El asiento al que pertenece la ventana, tal como lo publica Phase.
 *
 * Las cuatro ventanas llevan `data.player` (medido en `docs/UX-COMBAT-RECON.md`
 * §12: 0 en atacantes y 1 en bloqueos, con el mismo estado en los dos asientos).
 * Si un pin futuro dejara de publicarlo la respuesta es `null`, y `combatAuthority`
 * deja la ventana inerte: el silencio es más seguro que adivinar.
 */
export function combatWindowActor(s: EngineSnapshot | null): PlayerId | null {
  if (!isCombatWindow(s)) return null;
  const player = (s.state.waiting_for.data as { player?: unknown } | undefined)?.player;
  return typeof player === 'number' && Number.isInteger(player) && player >= 0 ? player : null;
}

/**
 * Por qué esta ventana se puede o no usar. Los cinco estados son distintos a
 * propósito: la interfaz debe decir la verdad en cada uno y no reutilizar el
 * mensaje del «otro asiento» cuando en realidad no hay actor conocido.
 */
export type AuthorityReason =
  | 'actor' /* el visor es el asiento que Phase nombró */
  | 'other-seat' /* la ventana es de otro asiento, conocido */
  | 'unknown-actor' /* Phase no publicó `data.player` */
  | 'unknown-viewer' /* el snapshot no trae visor */
  | 'no-window'; /* no es una ventana de combate (u obsoleta) */

export interface CombatAuthority {
  window: CombatWindow | null;
  actor: PlayerId | null;
  viewer: PlayerId | null;
  /** Sólo el actor puede actuar. Todo lo demás es inerte (fail-closed). */
  canAct: boolean;
  reason: AuthorityReason;
}

export function combatAuthority(s: EngineSnapshot | null): CombatAuthority {
  const type = s?.state.waiting_for.type;
  const window = isCombatWindow(s) ? (type as CombatWindow) : null;
  const viewer = typeof s?.viewer === 'number' && Number.isInteger(s.viewer) ? s.viewer : null;
  const actor = combatWindowActor(s);
  if (!window) return { window: null, actor: null, viewer, canAct: false, reason: 'no-window' };
  if (viewer === null) return { window, actor, viewer, canAct: false, reason: 'unknown-viewer' };
  // Fail-closed: sin actor publicado no hay ninguna base para decidir de quién
  // es la ventana, así que se queda inerte hasta recibir un contrato válido.
  if (actor === null) return { window, actor, viewer, canAct: false, reason: 'unknown-actor' };
  if (!canDecideFor(s, actor)) return { window, actor, viewer, canAct: false, reason: 'other-seat' };
  return { window, actor, viewer, canAct: true, reason: 'actor' };
}

/**
 * La frase que explica por qué este asiento no puede enviar la declaración, o
 * `null` si sí puede. No inventa un asiento cuando Phase no lo publicó.
 */
export function combatRefusal(authority: CombatAuthority): string | null {
  if (!authority.window || authority.canAct) return null;
  switch (authority.reason) {
    case 'unknown-actor':
      return 'Phase no publicó de quién es esta ventana de combate. La declaración permanece inerte hasta recibir el contrato.';
    case 'unknown-viewer':
      return 'No se puede determinar qué asiento está mirando la mesa; la declaración permanece inerte.';
    case 'other-seat':
      return `Esta ventana de combate es del jugador ${(authority.actor ?? 0) + 1}: tu asiento (${(authority.viewer ?? 0) + 1}) no puede declarar aquí.`;
    case 'no-window':
      return 'La ventana de combate ya no está viva: la declaración es obsoleta.';
    default:
      return null;
  }
}

/** La razón, en palabras, para el aviso de espera (sin inventar asientos). */
export function authorityLabel(authority: CombatAuthority): string {
  switch (authority.reason) {
    case 'actor':
      return 'Tu asiento declara';
    case 'other-seat':
      return `Declara el jugador ${(authority.actor ?? 0) + 1}`;
    case 'unknown-actor':
      return 'Ventana sin actor publicado';
    case 'unknown-viewer':
      return 'Asiento desconocido';
    case 'no-window':
      return 'Sin ventana de combate';
  }
}

/** ¿Esta acción es una declaración de combate que sólo el actor puede enviar? */
export function isCombatDeclarationAction(action: GameAction): boolean {
  return COMBAT_DECLARATION_ACTIONS.includes(action.type);
}

/**
 * ¿La acción corresponde a la ventana viva? Un borrador de `DeclareBlockers`
 * enviado cuando la mesa ya está en `DeclareAttackers` —o cuando la ventana
 * desapareció— es obsoleto aunque lo envíe el asiento correcto.
 */
export function staleDeclaration(
  s: EngineSnapshot | null,
  action: GameAction
): 'ok' | 'no-window' | 'window-changed' {
  if (!isCombatDeclarationAction(action)) return 'ok';
  if (!isCombatWindow(s)) return 'no-window';
  return s.state.waiting_for.type === action.type ? 'ok' : 'window-changed';
}

/* ------------------------------------------------------------------ */
/* Identidad de la ventana de combate (1.2)                           */
/* ------------------------------------------------------------------ */

/**
 * Lo que identifica **una** ventana de combate concreta: la partida, el asiento
 * que la ve, la revisión de Phase en la que se abrió, su tipo y su actor.
 *
 * El tipo solo no basta: dos `DeclareBlockers` de dos combates distintos —o del
 * mismo combate en dos revisiones— son ventanas diferentes, y una declaración
 * construida en la primera no puede viajar a la segunda.
 */
export interface CombatWindowAnchor {
  game: number;
  viewer: number;
  revision: number;
  window: string;
  actor: number | null;
}

export type CombatWindowStatus =
  | 'ok'
  | 'no-window'
  | 'game-changed'
  | 'seat-changed'
  | 'window-changed'
  | 'revision-changed';

/** Ancla de la ventana viva, o `null` si no hay estado. */
export function combatWindowAnchor(s: EngineSnapshot | null, game: number): CombatWindowAnchor | null {
  if (!s) return null;
  return {
    game,
    viewer: s.viewer,
    revision: s.revision,
    window: s.state.waiting_for.type,
    actor: combatWindowActor(s)
  };
}

/** ¿Sigue viva la ventana en la que se originó el borrador? */
export function combatWindowStatus(
  anchor: CombatWindowAnchor,
  s: EngineSnapshot | null,
  game: number
): CombatWindowStatus {
  if (anchor.game !== game) return 'game-changed';
  if (!s || !isCombatWindow(s)) return 'no-window';
  if (s.state.waiting_for.type !== anchor.window) return 'window-changed';
  if (s.viewer !== anchor.viewer) return 'seat-changed';
  if (s.revision !== anchor.revision) return 'revision-changed';
  return 'ok';
}

const WINDOW_MESSAGES: Record<Exclude<CombatWindowStatus, 'ok'>, string> = {
  'no-window': 'La ventana de combate ya no está viva: la declaración es obsoleta y el borrador se descartó.',
  'game-changed': 'La partida cambió: la declaración pertenecía a otra sesión del motor y no se envía.',
  'seat-changed': 'El asiento de la mesa cambió: la declaración pertenecía a otro asiento y no se envía.',
  'window-changed': 'La ventana de combate cambió: ese borrador ya no corresponde. La declaración no se envía.',
  'revision-changed': 'Phase avanzó desde que empezaste el borrador: esa ventana ya no es la misma y la declaración no se envía.'
};

/** Lo que se rechaza en el límite de envío, y si el borrador debe descartarse. */
export interface DeclarationRefusal {
  kind: 'rejected' | 'stale';
  code: 'not_your_window' | 'stale_window' | 'window_changed' | 'seat_changed' | 'game_changed' | 'obsolete_window';
  message: string;
  /** `true` cuando el borrador pertenece a una ventana que ya no existe. */
  clearDraft: boolean;
}

/**
 * Guardia completa de una declaración: autoridad **y** vigencia de la ventana
 * desde la que se construyó el borrador. Se evalúa dos veces —al encolar y en el
 * límite efectivo de envío— porque entre ambas cosas puede cambiar el asiento, la
 * revisión o la partida.
 *
 * Un rechazo del motor por ilegalidad **no** pasa por aquí: eso conserva el
 * borrador para corregirlo. Sólo se descarta lo que ya no puede enviarse.
 */
export function combatDeclarationGuard(input: {
  snapshot: EngineSnapshot | null;
  game: number;
  action: GameAction;
  anchor: CombatWindowAnchor | null;
}): DeclarationRefusal | null {
  const { snapshot, game, action, anchor } = input;
  if (!isCombatDeclarationAction(action)) return null;
  const refusal = combatRefusal(combatAuthority(snapshot));
  if (refusal) return { kind: 'rejected', code: 'not_your_window', message: refusal, clearDraft: false };
  if (!anchor) {
    // Sin ancla no hay identidad que comparar: se conserva la comprobación
    // histórica por tipo de ventana, que sigue siendo fail-closed.
    const staleness = staleDeclaration(snapshot, action);
    if (staleness === 'ok') return null;
    const status: Exclude<CombatWindowStatus, 'ok'> = staleness === 'no-window' ? 'no-window' : 'window-changed';
    return {
      kind: 'stale',
      code: status === 'no-window' ? 'obsolete_window' : 'window_changed',
      message: WINDOW_MESSAGES[status],
      clearDraft: true
    };
  }
  const status = combatWindowStatus(anchor, snapshot, game);
  if (status === 'ok') return null;
  const code = {
    'no-window': 'obsolete_window',
    'window-changed': 'window_changed',
    'seat-changed': 'seat_changed',
    'game-changed': 'game_changed',
    'revision-changed': 'stale_window'
  }[status] as DeclarationRefusal['code'];
  return { kind: 'stale', code, message: WINDOW_MESSAGES[status], clearDraft: true };
}

/**
 * Última comprobación, en el mismo instante en que la acción sale hacia Phase:
 * la expectativa con la que se encoló (asiento, revisión, ventana y partida) y la
 * autoridad vigente. Nada de esto se puede saltar por haber cambiado de asiento
 * mientras la acción esperaba en la cola.
 */
export function combatBoundaryRefusal(input: {
  snapshot: EngineSnapshot | null;
  game: number;
  action: GameAction;
  expected?: { viewer: number; revision: number; window?: string; game?: number };
}): DeclarationRefusal | null {
  const { snapshot, action, expected, game } = input;
  if (!isCombatDeclarationAction(action)) return null;
  const refusal = combatRefusal(combatAuthority(snapshot));
  if (refusal) return { kind: 'rejected', code: 'not_your_window', message: refusal, clearDraft: false };
  if (!expected) return null;
  const current = snapshot
    ? { viewer: snapshot.viewer, revision: snapshot.revision, window: snapshot.state.waiting_for.type, game }
    : null;
  if (dispatchExpectationMatches(expected, current)) return null;
  const status: Exclude<CombatWindowStatus, 'ok'> = !snapshot || !isCombatWindow(snapshot)
    ? 'no-window'
    : snapshot.state.waiting_for.type !== expected.window
      ? 'window-changed'
      : snapshot.viewer !== expected.viewer
        ? 'seat-changed'
        : 'revision-changed';
  const code = {
    'no-window': 'obsolete_window',
    'window-changed': 'window_changed',
    'seat-changed': 'seat_changed',
    'game-changed': 'game_changed',
    'revision-changed': 'stale_window'
  }[status] as DeclarationRefusal['code'];
  return { kind: 'stale', code, message: WINDOW_MESSAGES[status], clearDraft: true };
}

/**
 * La decisión completa de despacho para una declaración de combate: qué se
 * rechaza antes de molestar al motor y con qué frase. Devuelve `null` cuando la
 * acción debe enviarse.
 */
export function combatDispatchRefusal(
  s: EngineSnapshot | null,
  action: GameAction
): { kind: 'rejected' | 'stale'; code: 'not_your_window' | 'stale_window'; message: string } | null {
  if (!isCombatDeclarationAction(action)) return null;
  const refusal = combatRefusal(combatAuthority(s));
  if (refusal) return { kind: 'rejected', code: 'not_your_window', message: refusal };
  const staleness = staleDeclaration(s, action);
  if (staleness === 'ok') return null;
  return {
    kind: 'stale',
    code: 'stale_window',
    message:
      staleness === 'window-changed'
        ? 'La ventana de combate cambió: ese borrador ya no corresponde. La declaración no se envía.'
        : 'La ventana de combate ya no está viva: la declaración es obsoleta.'
  };
}

/* ------------------------------------------------------------------ */
/* Atacantes: quién puede declarar y a qué                            */
/* ------------------------------------------------------------------ */

export interface EligibleAttacker {
  id: ObjectId;
  /** Destinos que Phase publica para esta criatura, en su orden. */
  targets: AttackTarget[];
  /** Destino ya elegido en el borrador, si lo hay. */
  target: AttackTarget | null;
  selected: boolean;
  constraint: CombatRequirement | null;
  mustAttack: boolean;
  cantAttack: boolean;
}

/**
 * La lista de atacantes elegibles, derivada **sólo** de los contratos de Phase.
 *
 * Incluye a las criaturas que Phase publica como atacables y, además, a
 * cualquier criatura que ya esté en el borrador (para poder deseleccionarla
 * aunque el prompt haya cambiado). No añade criaturas por su cuenta.
 */
export function eligibleAttackers(
  s: EngineSnapshot | null,
  draft: Record<string, AttackTarget>,
  objects: Record<string, GameObject> = s?.state.objects ?? {}
): EligibleAttacker[] {
  const waiting = s?.state.waiting_for;
  if (!waiting || waiting.type !== 'DeclareAttackers') return [];
  const data = waiting.data as {
    valid_attacker_ids?: ObjectId[];
    valid_attack_targets_by_attacker?: Record<string, AttackTarget[]>;
    attacker_constraints?: Record<string, CombatRequirement>;
  };
  const order: ObjectId[] = [...(data.valid_attacker_ids ?? [])];
  for (const key of Object.keys(draft)) {
    const id = Number(key);
    if (!order.includes(id)) order.push(id);
  }
  return order
    .filter((id) => {
      const object = objects[String(id)];
      // Una criatura que ya no está en el campo no se ofrece, pero tampoco se
      // oculta: si estaba en el borrador, `apply()` la habrá quitado.
      return !object || object.zone === 'Battlefield';
    })
    .map((id) => {
      const constraint = data.attacker_constraints?.[String(id)] ?? null;
      return {
        id,
        targets: data.valid_attack_targets_by_attacker?.[String(id)] ?? [],
        target: draft[String(id)] ?? null,
        selected: Object.prototype.hasOwnProperty.call(draft, String(id)),
        constraint,
        mustAttack: constraint?.kind === 'MustAttack',
        cantAttack: constraint?.kind === 'CantAttack'
      };
    });
}

/* ------------------------------------------------------------------ */
/* Borrador de bloqueo: bloqueadora → atacantes (sin suponer 1:1)     */
/* ------------------------------------------------------------------ */

/**
 * El borrador de bloqueos.
 *
 * `Record<blocker, attacker>` no puede representar a una bloqueadora que bloquea
 * a varios atacantes (CR 509.1a con `ExtraBlockers`). El motor sí lo acepta
 * —`DeclareBlockers.assignments` es una lista de pares— y el pin publica
 * `block_capacities` para decir cuántos permite, así que el borrador es también
 * una lista: **atacantes por bloqueadora**.
 */
export type BlockDraft = Record<string, ObjectId[]>;

/** Todos los pares `[bloqueadora, atacante]` del borrador, en orden estable. */
export function blockPairsOf(draft: BlockDraft): [ObjectId, ObjectId][] {
  const pairs: [ObjectId, ObjectId][] = [];
  for (const blocker of Object.keys(draft).sort((a, b) => Number(a) - Number(b))) {
    for (const attacker of draft[blocker] ?? []) pairs.push([Number(blocker), attacker]);
  }
  return pairs;
}

/** Las bloqueadoras asignadas a un atacante concreto. */
export function blockersOf(draft: BlockDraft, attacker: ObjectId): ObjectId[] {
  const out: ObjectId[] = [];
  for (const blocker of Object.keys(draft)) {
    if ((draft[blocker] ?? []).includes(attacker)) out.push(Number(blocker));
  }
  return out.sort((a, b) => a - b);
}

export function isAssigned(draft: BlockDraft, blocker: ObjectId, attacker: ObjectId): boolean {
  return (draft[String(blocker)] ?? []).includes(attacker);
}

export function capacityUsed(draft: BlockDraft, blocker: ObjectId): number {
  return (draft[String(blocker)] ?? []).length;
}

/**
 * CR 509.1a + CR 702.26b: cuántos atacantes puede bloquear.
 *
 * Phase publica `HashMap<ObjectId, Option<u32>>` (`combat.rs::block_capacities`):
 * `null` significa «cualquier número» y una clave ausente es el valor por
 * defecto de la regla, uno. Aquí `null` se normaliza a `Infinity` para que la
 * aritmética del borrador no tenga dos casos; no se reinterpreta nada más.
 */
export function blockCapacity(s: EngineSnapshot | null, blocker: ObjectId): number {
  const capacities = (s?.state.waiting_for.data as { block_capacities?: Record<string, number | null> } | undefined)
    ?.block_capacities;
  if (!capacities || !Object.prototype.hasOwnProperty.call(capacities, String(blocker))) return 1;
  const raw = capacities[String(blocker)];
  if (raw === null) return Infinity;
  return Number.isFinite(raw) ? Number(raw) : Infinity;
}

/** El conjunto legal exacto que publica Phase para esa bloqueadora. */
export function legalBlockTargets(s: EngineSnapshot | null, blocker: ObjectId): ObjectId[] {
  const data = s?.state.waiting_for.data as { valid_block_targets?: Record<string, ObjectId[]> } | undefined;
  return data?.valid_block_targets?.[String(blocker)] ?? [];
}

/** CR 508.1d/509.1b: la restricción publicada para una criatura, si la hay. */
export function requirementOf(
  constraints: Record<string, CombatRequirement> | undefined,
  id: ObjectId
): CombatRequirement | undefined {
  return constraints?.[String(id)];
}

/** Todas las bloqueadoras que Phase ofrece en esta ventana, en su orden. */
export function eligibleBlockers(s: EngineSnapshot | null): ObjectId[] {
  const data = s?.state.waiting_for.data as { valid_blocker_ids?: ObjectId[] } | undefined;
  return data?.valid_blocker_ids ?? [];
}

/** CR 702.111b: cuántas bloqueadoras exige ese atacante **si es bloqueado**. */
export function requiredBlockers(s: EngineSnapshot | null, attacker: ObjectId): BlockRequirement | null {
  const data = s?.state.waiting_for.data as { block_requirements?: Record<string, BlockRequirement> } | undefined;
  const requirement = data?.block_requirements?.[String(attacker)];
  return requirement && typeof requirement.count === 'number' ? requirement : null;
}

/**
 * ¿Se puede añadir este par al borrador? Es el único punto donde el borrador
 * mezcla lo publicado por Phase (`valid_block_targets`, `block_capacities`) con
 * lo elegido por el jugador.
 */
export function blockAssignmentCheck(
  s: EngineSnapshot | null,
  draft: BlockDraft,
  blocker: ObjectId,
  attacker: ObjectId
): { ok: boolean; reason?: 'illegal-pair' | 'over-capacity' } {
  if (!legalBlockTargets(s, blocker).includes(attacker)) return { ok: false, reason: 'illegal-pair' };
  if (isAssigned(draft, blocker, attacker)) return { ok: true };
  if (capacityUsed(draft, blocker) >= blockCapacity(s, blocker)) return { ok: false, reason: 'over-capacity' };
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* El modelo relacional que pinta la superficie                        */
/* ------------------------------------------------------------------ */

export interface AttackerRow {
  id: ObjectId;
  target?: AttackTarget;
  /** Bloqueadoras asignadas en el borrador. */
  blockers: ObjectId[];
  /** Mínimo publicado por Phase (`block_requirements`), 0 si no publica ninguno. */
  required: number;
  /** Objetos que imponen ese mínimo (normalmente el propio atacante). */
  sources: ObjectId[];
  /** CR 509.1c: bloqueadoras que **deben** bloquearlo si pueden. */
  mustBeBlockedBy: ObjectId[];
  constraint?: CombatRequirement;
}

export interface BlockerRow {
  id: ObjectId;
  attackers: ObjectId[];
  capacity: number;
  constraint?: CombatRequirement;
  legal: ObjectId[];
}

/**
 * Una condición publicada por Phase que se evalúa sobre la declaración completa.
 *
 * `applies` distingue lo que la interfaz no puede decidir sola: el mínimo de
 * bloqueadoras de `menace` sólo existe **si el atacante es bloqueado**. Mientras
 * el atacante permanezca sin bloquear y no haya una obligación independiente,
 * no hay nada incumplido: es una condición latente, no un error.
 */
export interface DeclarationCondition {
  attacker: ObjectId;
  minimum: number;
  assigned: number;
  /** `false` = condición latente (el atacante no se está bloqueando). */
  applies: boolean;
  /** `false` con `applies: true` = la declaración no cumpliría el mínimo. */
  satisfied: boolean;
  /** Obligación independiente publicada por Phase (`must_be_blocked_targets`). */
  obligatory: boolean;
  sources: ObjectId[];
}

export interface DeclarationModel {
  window: 'DeclareAttackers' | 'DeclareBlockers' | null;
  attackMode: boolean;
  attackers: AttackerRow[];
  blockers: BlockerRow[];
  conditions: DeclarationCondition[];
  unblocked: ObjectId[];
  idle: ObjectId[];
  /** Pares que Phase no acepta: sólo puede venir de un estado corrupto. */
  illegalPairs: [ObjectId, ObjectId][];
  overCapacity: ObjectId[];
  /** Avisos (no errores): obligaciones de atacar/bloquear sin cumplir todavía. */
  warnings: string[];
  /** Condiciones latentes o incumplidas, en palabras. */
  conditionsText: string[];
  /** Errores locales derivados de los conjuntos publicados (nunca de reglas). */
  errors: string[];
  /** ¿La hoja puede confirmarse ya? Nunca decide por Phase: informa. */
  ready: boolean;
}

const nameOf = (objects: Record<string, GameObject>, id: ObjectId) => objects[String(id)]?.name ?? `Objeto ${id}`;

function sameTarget(a: AttackTarget | null | undefined, b: AttackTarget | null | undefined): boolean {
  if (!a || !b) return false;
  return a.type === b.type && a.data === b.data;
}

/**
 * Construye el modelo relacional del borrador sobre el estado de Phase.
 *
 * Todo lo que decide «puede» viene de Phase; lo único que calcula este módulo es
 * la **aritmética del borrador** (cuántos van asignados) y qué condiciones están
 * latentes, que son hechos sobre lo que el jugador ha elegido, no sobre las
 * reglas.
 */
export function declarationModel(
  s: EngineSnapshot | null,
  draft: BlockDraft,
  objects: Record<string, GameObject> = s?.state.objects ?? {},
  attackDraft: Record<string, AttackTarget> = {}
): DeclarationModel {
  const kind = s?.state.waiting_for.type;
  const window =
    kind === 'DeclareBlockers' ? 'DeclareBlockers' : kind === 'DeclareAttackers' ? 'DeclareAttackers' : null;
  const data = s?.state.waiting_for.data as
    | {
        valid_blocker_ids?: ObjectId[];
        valid_block_targets?: Record<string, ObjectId[]>;
        block_capacities?: Record<string, number | null>;
        block_requirements?: Record<string, BlockRequirement>;
        must_be_blocked_targets?: Record<string, ObjectId[]>;
        blocker_constraints?: Record<string, CombatRequirement>;
        attacker_constraints?: Record<string, CombatRequirement>;
      }
    | undefined;

  const combatAttackers = s?.state.combat?.attackers ?? [];
  const attackerIds = combatAttackers.map((a) => a.object_id);
  const attackerTarget = new Map(combatAttackers.map((a) => [a.object_id, a.attack_target] as const));
  const blockableIds =
    data?.valid_blocker_ids && data.valid_blocker_ids.length
      ? data.valid_blocker_ids
      : data?.valid_block_targets
        ? Object.keys(data.valid_block_targets).map(Number)
        : [];

  const attackers: AttackerRow[] = attackerIds.map((id) => {
    const requirement = data?.block_requirements?.[String(id)];
    return {
      id,
      target: attackerTarget.get(id),
      blockers: blockersOf(draft, id),
      required: typeof requirement?.count === 'number' ? requirement.count : 0,
      sources: requirement?.sources ?? [],
      mustBeBlockedBy: data?.must_be_blocked_targets?.[String(id)] ?? [],
      constraint: data?.attacker_constraints?.[String(id)]
    };
  });

  const blockers: BlockerRow[] = blockableIds.map((id) => ({
    id,
    attackers: [...(draft[String(id)] ?? [])],
    capacity: blockCapacity(s, id),
    constraint: data?.blocker_constraints?.[String(id)],
    legal: data?.valid_block_targets?.[String(id)] ?? []
  }));

  const illegalPairs: [ObjectId, ObjectId][] = [];
  for (const [blocker, attacker] of blockPairsOf(draft)) {
    const legal = data?.valid_block_targets?.[String(blocker)] ?? [];
    if (!legal.includes(attacker)) illegalPairs.push([blocker, attacker]);
  }
  const overCapacity = blockers.filter((b) => b.attackers.length > b.capacity).map((b) => b.id);

  const conditions: DeclarationCondition[] = [];
  const warnings: string[] = [];
  const conditionsText: string[] = [];
  const errors: string[] = [];

  for (const row of attackers) {
    const obligatory = row.mustBeBlockedBy.length > 0;
    if (row.required > 1) {
      const assigned = row.blockers.length;
      const applies = assigned > 0 || obligatory;
      conditions.push({
        attacker: row.id,
        minimum: row.required,
        assigned,
        applies,
        satisfied: assigned >= row.required,
        obligatory,
        sources: row.sources.length ? row.sources : [row.id]
      });
      const who = nameOf(objects, row.id);
      const imposing = row.sources.filter((id) => id !== row.id).map((id) => nameOf(objects, id));
      const because = imposing.length ? ` (${imposing.join(', ')})` : '';
      conditionsText.push(
        applies
          ? `${who} necesita ${row.required} bloqueadoras si se bloquea; hay ${assigned}${because}.`
          : `${who} no puede ser bloqueado por menos de ${row.required} criaturas${because}; mientras no se bloquee, la condición no se aplica.`
      );
    }
    if (row.mustBeBlockedBy.length) {
      conditionsText.push(
        `${row.mustBeBlockedBy.map((id) => nameOf(objects, id)).join(', ')} debe${row.mustBeBlockedBy.length === 1 ? '' : 'n'} bloquear a ${nameOf(objects, row.id)} si puede.`
      );
    }
    if (row.constraint?.kind === 'MustAttack') {
      warnings.push(`${nameOf(objects, row.id)} debe atacar si puede.`);
    }
    if (row.constraint?.kind === 'CantAttack') {
      warnings.push(`${nameOf(objects, row.id)} no puede atacar.`);
    }
  }

  for (const row of blockers) {
    // Una bloqueadora con obligación de bloquear y capacidad libre es un aviso,
    // no un error: Phase decide si la obligación es exigible en este combate.
    if (row.constraint?.kind === 'MustBlock' && row.attackers.length === 0 && row.legal.length > 0) {
      warnings.push(`${nameOf(objects, row.id)} debe bloquear si puede.`);
    }
    if (row.constraint?.kind === 'CantBlock') {
      warnings.push(`${nameOf(objects, row.id)} no puede bloquear.`);
    }
  }

  for (const [blocker, attacker] of illegalPairs) {
    errors.push(`${nameOf(objects, blocker)} no puede bloquear a ${nameOf(objects, attacker)}.`);
  }
  for (const id of overCapacity) {
    const row = blockers.find((b) => b.id === id)!;
    errors.push(`${nameOf(objects, id)} no puede bloquear a ${row.attackers.length} criaturas.`);
  }

  const unblocked = attackers.filter((a) => a.blockers.length === 0).map((a) => a.id);
  const idle = blockers.filter((b) => b.attackers.length === 0).map((b) => b.id);

  // «Listo» describe lo que Phase ya publicó (pares legales, cupos y mínimos
  // exigibles). No es un veredicto: el motor sigue validando la declaración.
  const ready =
    illegalPairs.length === 0 &&
    overCapacity.length === 0 &&
    conditions.every((condition) => !condition.applies || condition.satisfied);

  return {
    window,
    attackMode: window === 'DeclareAttackers',
    attackers,
    blockers,
    conditions,
    unblocked,
    idle,
    illegalPairs,
    overCapacity,
    warnings,
    conditionsText,
    errors,
    ready
  };
}

/** Etiqueta de un destino de ataque, sin inventar nombres que Phase no publica. */
export function attackTargetLabel(target: AttackTarget | undefined | null, objects: Record<string, GameObject>): string {
  if (!target) return 'sin destino';
  if (target.type === 'Player') return `jugador ${target.data + 1}`;
  return nameOf(objects, target.data);
}

/** ¿El borrador de ataque apunta ya a ese destino? */
export function sameAttackTarget(a: AttackTarget | null | undefined, b: AttackTarget | null | undefined): boolean {
  return sameTarget(a, b);
}

/**
 * UP-140 + RESOLUTION 1.1 · El total que el modo **normal** debe sumar en un
 * `WaitingFor::AssignCombatDamage` abierto, tal como lo publica Phase en
 * `derived_views.combat_damage_normal_total`.
 *
 * Tres estados, y ninguno se disfraza de otro:
 *
 *  - **publicado positivo** — el número que Phase acepta;
 *  - **publicado cero** — el atacante bloqueado que no reparte daño normal
 *    (`normal_assignment_total` = 0 cuando no tiene bloqueadoras publicadas y no
 *    tiene arrollar); se confirma con un reparto vacío;
 *  - **ausente** (`null`) — el pin no publicó el total para esta ventana (o la
 *    ventana es `AssignBlockerDamage`, que tiene su propio total en
 *    `total_damage`). La interfaz **no** sustituye el total por la fuerza del
 *    atacante: `total_damage` es la fuerza publicada, y con un atacante
 *    bloqueado cuyas bloqueadoras abandonaron el combate la fuerza (6) no es el
 *    total normal (0). Sin total no hay confirmación por aritmética propia.
 */
export function publishedDamageTotal(
  derived: Record<string, unknown> | null | undefined
): number | null {
  const published = derived?.['combat_damage_normal_total'];
  return typeof published === 'number' && Number.isFinite(published) ? published : null;
}

export function combatRoles(s: EngineSnapshot | null): { attackers: ObjectId[]; blockers: ObjectId[] } {
  const data = s?.state.waiting_for.data as
    | { valid_attacker_ids?: ObjectId[]; valid_block_targets?: Record<string, ObjectId[]> }
    | undefined;
  return {
    attackers: data?.valid_attacker_ids ?? [],
    blockers: data?.valid_block_targets ? Object.keys(data.valid_block_targets).map(Number) : []
  };
}
