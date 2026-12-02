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

/**
 * UX-COMBAT-DECLARATION · contrato de combate, en un solo sitio.
 *
 * Este módulo **no evalúa reglas de Magic**. Responde tres preguntas y ninguna
 * más:
 *
 * 1. ¿A qué asiento pertenece la ventana de combate? Sale del campo `player`
 *    que Phase publica en las cuatro ventanas; no hay tabla paralela ni
 *    suposición de que el actor sea el jugador activo (en `DeclareBlockers` el
 *    actor es el defensor, y en `AssignBlockerDamage` el activo).
 * 2. ¿Qué relación de bloqueo está describiendo Phase y qué está editando el
 *    jugador? `block_capacities`, `block_requirements`, `must_be_blocked_targets`
 *    y los conjuntos legales se consumen tal cual llegan.
 * 3. ¿El borrador que se va a confirmar es el que se ve? Un único borrador,
 *    expresado como lista de pares bloqueadora → atacantes, sin suponer 1:1.
 */

/** Las cuatro ventanas de combate del pin. */
export const COMBAT_WINDOWS = [
  'DeclareAttackers',
  'DeclareBlockers',
  'AssignCombatDamage',
  'AssignBlockerDamage'
] as const;
export type CombatWindow = (typeof COMBAT_WINDOWS)[number];

/** Las dos ventanas que declaran; las de daño sólo reparten. */
export const DECLARATION_WINDOWS: CombatWindow[] = ['DeclareAttackers', 'DeclareBlockers'];

/** Las acciones que sólo puede enviar el asiento al que Phase le asignó la ventana. */
export const COMBAT_DECLARATION_ACTIONS: string[] = [...COMBAT_WINDOWS];

export function isCombatWindow(s: EngineSnapshot | null): s is EngineSnapshot & { state: { waiting_for: { type: CombatWindow } } } {
  const type = s?.state.waiting_for.type;
  return !!type && (COMBAT_WINDOWS as readonly string[]).includes(type);
}

/**
 * El asiento al que pertenece la ventana, tal como lo publica Phase.
 *
 * Las cuatro ventanas llevan `data.player` (medido en `docs/UX-COMBAT-RECON.md`
 * §12: 0 en atacantes y 1 en bloqueos, con el mismo estado en los dos asientos).
 * Si un pin futuro dejara de publicarlo, la respuesta es `null` y ninguna
 * superficie ofrece la declaración: el silencio es más seguro que adivinar.
 */
export function combatWindowActor(s: EngineSnapshot | null): PlayerId | null {
  if (!isCombatWindow(s)) return null;
  const player = (s.state.waiting_for.data as { player?: unknown } | undefined)?.player;
  return typeof player === 'number' ? player : null;
}

export interface CombatAuthority {
  /** La ventana viva, o `null` si no es de combate. */
  window: CombatWindow | null;
  /** El asiento que Phase nombra, o `null` si no lo publica. */
  actor: PlayerId | null;
  /** El asiento que está mirando la mesa. */
  viewer: PlayerId | null;
  /** Sólo cuando el visor es el actor: la única condición para ofrecer controles. */
  canAct: boolean;
  /** Quién decide, para el aviso del otro asiento. */
  reason: 'not-combat' | 'unknown-actor' | 'actor' | 'other-seat';
}

export function combatAuthority(s: EngineSnapshot | null): CombatAuthority {
  const window = isCombatWindow(s) ? (s!.state.waiting_for.type as CombatWindow) : null;
  const actor = combatWindowActor(s);
  const viewer = s?.viewer ?? null;
  if (!window) return { window: null, actor: null, viewer, canAct: false, reason: 'not-combat' };
  // Sin actor publicado no hay nada que comparar: se mantiene el comportamiento
  // anterior (la ventana está disponible) y la autoridad final sigue siendo la
  // del motor, que rechaza una declaración ajena. Cuando Phase publica el actor
  // —lo medido en el pin— la comparación es exacta.
  if (actor === null) return { window, actor, viewer, canAct: true, reason: 'unknown-actor' };
  const canAct = viewer !== null && viewer === actor;
  return { window, actor, viewer, canAct, reason: canAct ? 'actor' : 'other-seat' };
}

/**
 * La frase que explica por qué este asiento no puede enviar la declaración, o
 * `null` si sí puede. Vive aquí —y no en el despacho— para poder probarla: el
 * mensaje es parte del contrato (dice la verdad sobre quién decide).
 */
export function combatRefusal(authority: CombatAuthority): string | null {
  if (!authority.window || authority.canAct) return null;
  if (authority.actor === null) {
    return 'Phase no ha publicado de quién es esta ventana de combate; no se envía la declaración.';
  }
  const mine = authority.viewer === null ? 'tu asiento' : `tu asiento (${authority.viewer + 1})`;
  return `Esta ventana de combate es del jugador ${authority.actor + 1}: ${mine} no puede declarar aquí.`;
}

/** ¿Esta acción es una declaración de combate que sólo el actor puede enviar? */
export function isCombatDeclarationAction(action: GameAction): boolean {
  return COMBAT_DECLARATION_ACTIONS.includes(action.type);
}

/* ------------------------------------------------------------------ */
/* Borrador de bloqueo: bloqueadora → atacantes (sin suponer 1:1)     */
/* ------------------------------------------------------------------ */

/**
 * El borrador de bloqueos.
 *
 * `Record<blocker, attacker>` no puede representar a una bloqueadora que bloquea
 * a varios atacantes (CR 509.1a con `ExtraBlockers`, o una declaración de banda
 * defendiendo). El motor sí lo acepta —`DeclareBlockers.assignments` es una lista
 * de pares— y el pin publica `block_capacities` para decir cuántos permite, así
 * que el borrador es también una lista: **atacantes por bloqueadora**.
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

/** ¿La bloqueadora ya está asignada a ese atacante? */
export function isAssigned(draft: BlockDraft, blocker: ObjectId, attacker: ObjectId): boolean {
  return (draft[String(blocker)] ?? []).includes(attacker);
}

/** Cuántos atacantes bloquea ya esa bloqueadora. */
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

/** CR 702.111b: cuántas bloqueadoras exige ese atacante (1 si no publica nada). */
export function requiredBlockers(s: EngineSnapshot | null, attacker: ObjectId): BlockRequirement | null {
  const data = s?.state.waiting_for.data as { block_requirements?: Record<string, BlockRequirement> } | undefined;
  const requirement = data?.block_requirements?.[String(attacker)];
  return requirement && typeof requirement.count === 'number' ? requirement : null;
}

/**
 * ¿Se puede añadir este par al borrador? Es el único punto donde el borrador
 * mezcla lo publicado por Phase (`valid_block_targets`, `block_capacities`) con
 * lo elegido por el jugador. Devuelve el motivo cuando no, para que la
 * superficie lo diga en vez de fallar en silencio.
 */
export function blockAssignmentCheck(
  s: EngineSnapshot | null,
  draft: BlockDraft,
  blocker: ObjectId,
  attacker: ObjectId
): { ok: boolean; reason?: 'not-a-blocker' } {
  if (!legalBlockTargets(s, blocker).includes(attacker)) return { ok: false, reason: 'not-a-blocker' };
  if (isAssigned(draft, blocker, attacker)) return { ok: true };
  if (capacityUsed(draft, blocker) >= blockCapacity(s, blocker)) return { ok: false, reason: 'not-a-blocker' };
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
  /** Cuántas exige Phase (`block_requirements`), 0 si no exige ninguna. */
  required: number;
  /** Objetos que imponen esa exigencia. */
  sources: ObjectId[];
  /** CR 509.1c: este atacante debe ser bloqueado por esta bloqueadora si puede. */
  mustBeBlockedBy: ObjectId[];
  constraint?: CombatRequirement;
}

export interface BlockerRow {
  id: ObjectId;
  /** Atacantes que ya bloquea en el borrador. */
  attackers: ObjectId[];
  /** Cuántos puede bloquear (Infinity = cualquiera). */
  capacity: number;
  constraint?: CombatRequirement;
  /** Atacantes que Phase acepta para esta bloqueadora. */
  legal: ObjectId[];
}

export interface DeclarationModel {
  window: 'DeclareAttackers' | 'DeclareBlockers' | null;
  attackers: AttackerRow[];
  blockers: BlockerRow[];
  /** Atacantes sin ninguna bloqueadora asignada. */
  unblocked: ObjectId[];
  /** Bloqueadoras sin ninguna asignación. */
  idle: ObjectId[];
  /** Atacantes cuyo mínimo de bloqueadoras no se cumple. */
  unmet: AttackerRow[];
  /** Pares del borrador que Phase no acepta (no debería ocurrir: el borrador sólo crece por conjuntos legales). */
  illegalPairs: [ObjectId, ObjectId][];
  /** Bloqueadoras por encima de su capacidad. */
  overCapacity: ObjectId[];
  /** ¿Se puede confirmar sin que Phase rechace por una razón ya publicada? */
  ready: boolean;
  /** Frases listas para el panel, en el idioma de la mesa. */
  notes: string[];
}

const nameOf = (objects: Record<string, GameObject>, id: ObjectId) => objects[String(id)]?.name ?? `Objeto ${id}`;

/**
 * Construye el modelo relacional del borrador sobre el estado de Phase.
 *
 * Todo lo que decide «puede» viene de Phase: `valid_block_targets` define los
 * pares aceptables, `block_capacities` cuántos por bloqueadora y
 * `block_requirements` el mínimo por atacante. Lo único que calcula este módulo
 * es la **aritmética del borrador** (cuántos van asignados), que es un hecho
 * sobre lo que el jugador ha elegido, no sobre las reglas.
 */
export function declarationModel(
  s: EngineSnapshot | null,
  draft: BlockDraft,
  objects: Record<string, GameObject> = s?.state.objects ?? {}
): DeclarationModel {
  const window = s?.state.waiting_for.type === 'DeclareBlockers' ? 'DeclareBlockers' : s?.state.waiting_for.type === 'DeclareAttackers' ? 'DeclareAttackers' : null;
  const data = s?.state.waiting_for.data as
    | {
        valid_block_targets?: Record<string, ObjectId[]>;
        block_capacities?: Record<string, number | null>;
        block_requirements?: Record<string, BlockRequirement>;
        must_be_blocked_targets?: Record<string, ObjectId[]>;
        blocker_constraints?: Record<string, CombatRequirement>;
        attacker_constraints?: Record<string, CombatRequirement>;
      }
    | undefined;

  const attackerIds = (s?.state.combat?.attackers ?? []).map((a) => a.object_id);
  const attackerTarget = new Map((s?.state.combat?.attackers ?? []).map((a) => [a.object_id, a.attack_target] as const));
  const blockerIds = data?.valid_block_targets ? Object.keys(data.valid_block_targets).map(Number) : [];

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

  const blockers: BlockerRow[] = blockerIds.map((id) => ({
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
  const unmet = attackers.filter((a) => a.required > 0 && a.blockers.length < a.required);
  const unblocked = attackers.filter((a) => a.blockers.length === 0).map((a) => a.id);
  const idle = blockers.filter((b) => b.attackers.length === 0).map((b) => b.id);

  const notes: string[] = [];
  for (const row of unmet) {
    notes.push(`${nameOf(objects, row.id)} necesita ${row.required} bloqueadora${row.required === 1 ? '' : 's'} y tiene ${row.blockers.length}.`);
  }
  for (const id of overCapacity) {
    const row = blockers.find((b) => b.id === id)!;
    notes.push(`${nameOf(objects, id)} no puede bloquear a ${row.attackers.length} criaturas.`);
  }
  for (const [blocker, attacker] of illegalPairs) {
    notes.push(`${nameOf(objects, blocker)} no puede bloquear a ${nameOf(objects, attacker)}.`);
  }

  const ready = illegalPairs.length === 0 && overCapacity.length === 0 && unmet.length === 0;
  return { window, attackers, blockers, unblocked, idle, unmet, illegalPairs, overCapacity, ready, notes };
}

/** Etiqueta de un destino de ataque, sin inventar nombres que Phase no publica. */
export function attackTargetLabel(target: AttackTarget | undefined, objects: Record<string, GameObject>): string {
  if (!target) return 'sin destino';
  if (target.type === 'Player') return `jugador ${target.data + 1}`;
  return nameOf(objects, target.data) ?? `objeto ${target.data}`;
}

/** ¿Participa esta criatura en la ventana como atacante o bloqueadora? */
export function combatRoles(s: EngineSnapshot | null): { attackers: ObjectId[]; blockers: ObjectId[] } {
  const data = s?.state.waiting_for.data as
    | { valid_attacker_ids?: ObjectId[]; valid_block_targets?: Record<string, ObjectId[]> }
    | undefined;
  return {
    attackers: data?.valid_attacker_ids ?? [],
    blockers: data?.valid_block_targets ? Object.keys(data.valid_block_targets).map(Number) : []
  };
}
