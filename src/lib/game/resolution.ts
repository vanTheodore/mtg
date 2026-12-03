import type { EngineSnapshot, GameAction, ObjectId } from '#lib/engine/types.ts';
import { publishedDamageTotal } from './combat.ts';
import { dispatchExpectationMatches, type DispatchExpectation } from './dispatchOutcome.ts';

/**
 * UX-COMBAT-RESOLUTION · resolución del daño de combate, en un solo módulo.
 *
 * Igual que `combat.ts` para la declaración, este módulo **no evalúa reglas de
 * Magic**. Todo lo que un reparto necesita saber ya lo publica Phase:
 *
 * 1. **Identidad de la ventana** — `derived.waiting_for_identity` cuando el pin
 *    lo publica; si no, tipo + revisión + actor. Un borrador pertenece a una
 *    identidad y no viaja a otra.
 * 2. **Actor autorizado** — el campo `player` de la ventana. Si falta, la
 *    ventana queda inerte (fail-closed): no se inventa un actor.
 * 3. **Fuente del daño** — `attacker_id` o `blocker_id`, tal cual.
 * 4. **Modos ofrecidos** — `assignment_modes` del prompt. `AsThoughUnblocked`
 *    sólo existe si Phase lo publica.
 * 5. **Destinos publicados** — `blockers[{blocker_id, lethal_minimum}]` o
 *    `attackers[]`. Una bloqueadora que abandonó el combate no aparece y aquí
 *    tampoco se inventa.
 * 6. **Total del modo** — `combat_damage_normal_total` para `Normal` (puede ser
 *    **cero explícito**) y la fuerza publicada (`total_damage`) para
 *    `AsThoughUnblocked`. Ausente no es cero: se distingue.
 *
 * Lo que este módulo sí decide es **forma y aritmética del borrador**: que las
 * filas sean destinos publicados, que los importes sean enteros no negativos,
 * que la suma del modo no exceda el total publicado y que la confirmación
 * declare exactamente lo que el editor muestra. El veredicto final sigue siendo
 * del motor: una condición que aquí se marque como incumplida sólo impide
 * mandar un reparto que la propia ventana declara imposible; nada de lo que aquí
 * se acepte está aprobado hasta que Phase responde.
 */

export type DamageWindowKind = 'AssignCombatDamage' | 'AssignBlockerDamage';
export type DamageMode = 'Normal' | 'AsThoughUnblocked';

export interface DamageDestination {
  id: ObjectId;
  /** Qué papel juega el destino en esta ventana. */
  role: 'blocker' | 'attacker';
  /** `lethal_minimum` publicado para una bloqueadora; `null` si no aplica. */
  lethalMinimum: number | null;
}

export interface DamageSuggestion {
  assignments: [ObjectId, number][];
  trampleDamage: number;
  controllerDamage: number;
}

export interface DamageWindow {
  kind: DamageWindowKind;
  /** Identidad exacta de la ventana; el borrador se liga a ella. */
  identity: string;
  revision: number;
  /** Asiento que Phase autoriza a responder. `null` = ventana inerte. */
  actor: number | null;
  sourceId: ObjectId | null;
  modes: DamageMode[];
  destinations: DamageDestination[];
  /**
   * Total que el modo `Normal` debe sumar. `null` = el pin no lo publicó y la
   * interfaz no lo deduce: el editor queda en modo informativo y no confirma
   * por aritmética propia.
   */
  normalTotal: number | null;
  /** Fuerza publicada del daño; también el total del modo `AsThoughUnblocked`. */
  publishedPower: number | null;
  /** `trample` del prompt: `null` = no hay exceso que asignar. */
  trample: string | null;
  defendingPlayer: number | null;
  attackTarget: { type?: string; data?: number } | null;
  suggestion: DamageSuggestion | null;
}

export interface DamageDraft {
  mode: DamageMode;
  /** Importe por destino publicado, indexado por `String(ObjectId)`. */
  amounts: Record<string, number>;
  trampleDamage: number;
  controllerDamage: number;
}

export type DamageIssueCode =
  | 'no-total'
  | 'negative'
  | 'not-integer'
  | 'unknown-destination'
  | 'over-total'
  | 'under-total'
  | 'trample-without-keyword'
  | 'trample-over-lethal'
  | 'mode-unavailable'
  | 'controller-without-target'
  | 'controller-exceeds';

export interface DamageIssue {
  code: DamageIssueCode;
  message: string;
  /** Fila del editor a la que se refiere, si la hay. */
  destination?: ObjectId;
}

/* ------------------------------------------------------------------ */
/* Proyección desde la ventana publicada                              */
/* ------------------------------------------------------------------ */

interface RawDamageData {
  player?: number;
  attacker_id?: number;
  blocker_id?: number;
  total_damage?: number;
  blockers?: { blocker_id: number; lethal_minimum: number }[];
  attackers?: number[];
  trample?: string | null;
  defending_player?: number;
  attack_target?: { type?: string; data?: number } | null;
  assignment_modes?: string[];
}

const KNOWN_MODES: DamageMode[] = ['Normal', 'AsThoughUnblocked'];

function toMode(value: unknown): DamageMode | null {
  return KNOWN_MODES.includes(value as DamageMode) ? (value as DamageMode) : null;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function suggestionOf(raw: unknown): DamageSuggestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as { assignments?: unknown; trample_damage?: unknown; controller_damage?: unknown };
  const pairs: [ObjectId, number][] = [];
  if (Array.isArray(value.assignments)) {
    for (const entry of value.assignments) {
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const id = finiteOrNull(entry[0]);
      const amount = finiteOrNull(entry[1]);
      if (id === null || amount === null) continue;
      pairs.push([id, amount]);
    }
  }
  return {
    assignments: pairs,
    trampleDamage: finiteOrNull(value.trample_damage) ?? 0,
    controllerDamage: finiteOrNull(value.controller_damage) ?? 0
  };
}

/**
 * Lee la ventana viva. Devuelve `null` para cualquier `waiting_for` que no sea
 * de daño de combate: ninguna otra ventana se interpreta aquí.
 */
export function projectDamageWindow(s: EngineSnapshot | null | undefined): DamageWindow | null {
  const waiting = s?.state.waiting_for;
  if (!waiting) return null;
  const kind = waiting.type;
  if (kind !== 'AssignCombatDamage' && kind !== 'AssignBlockerDamage') return null;
  const data = (waiting.data ?? {}) as RawDamageData;
  const combat = kind === 'AssignCombatDamage';

  const destinations: DamageDestination[] = combat
    ? (data.blockers ?? [])
        .filter((slot) => Number.isFinite(slot?.blocker_id))
        .map((slot) => ({
          id: slot.blocker_id,
          role: 'blocker' as const,
          lethalMinimum: finiteOrNull(slot.lethal_minimum)
        }))
    : (data.attackers ?? []).map((id) => ({ id, role: 'attacker' as const, lethalMinimum: null }));

  // `assignment_modes` es la lista que Phase ofrece. Sin publicar, el único modo
  // verificable es el normal, salvo que el propio prompt declare `trample`.
  const published = Array.isArray(data.assignment_modes)
    ? data.assignment_modes.map(toMode).filter((mode): mode is DamageMode => mode !== null)
    : [];
  const modes = published.length ? [...new Set(published)] : (['Normal'] as DamageMode[]);

  const derived = (s?.derived ?? {}) as Record<string, unknown>;
  // `Normal` usa el total que el motor va a aceptar. `AssignBlockerDamage` no
  // tiene `combat_damage_normal_total`: su total es la fuerza publicada.
  const normalTotal = combat ? publishedDamageTotal(derived, data) : finiteOrNull(data.total_damage);

  const identity = typeof derived['waiting_for_identity'] === 'string' && derived['waiting_for_identity']
    ? (derived['waiting_for_identity'] as string)
    : `${kind}:${s?.revision ?? 0}:${data.player ?? 'sin-actor'}`;

  return {
    kind,
    identity,
    revision: s?.revision ?? 0,
    actor: finiteOrNull(data.player),
    sourceId: finiteOrNull(combat ? data.attacker_id : data.blocker_id),
    modes,
    destinations,
    normalTotal: modes.includes('Normal') ? normalTotal : null,
    publishedPower: finiteOrNull(data.total_damage),
    trample: combat ? (typeof data.trample === 'string' ? data.trample : null) : null,
    defendingPlayer: finiteOrNull(data.defending_player),
    attackTarget: data.attack_target ?? null,
    suggestion: combat ? suggestionOf(derived['combat_damage_suggestion']) : null
  };
}

/* ------------------------------------------------------------------ */
/* Borrador                                                            */
/* ------------------------------------------------------------------ */

/** Borrador vacío: todas las filas a cero, ningún exceso asignado. */
export function createDraft(window: DamageWindow): DamageDraft {
  const amounts: Record<string, number> = {};
  for (const destination of window.destinations) amounts[String(destination.id)] = 0;
  return {
    mode: window.modes.includes('Normal') ? 'Normal' : (window.modes[0] ?? 'Normal'),
    amounts,
    trampleDamage: 0,
    controllerDamage: 0
  };
}

/** Total que el modo del borrador debe sumar, o `null` si no está publicado. */
export function draftTotal(window: DamageWindow, draft: DamageDraft): number | null {
  if (draft.mode === 'AsThoughUnblocked') return window.publishedPower;
  return window.normalTotal;
}

export function assignedAmount(draft: DamageDraft, id: ObjectId): number {
  const value = draft.amounts[String(id)];
  return Number.isFinite(value) ? value : 0;
}

/** Lo que falta por repartir (nunca negativo: el exceso se informa aparte). */
export function remainingTotal(window: DamageWindow, draft: DamageDraft): number {
  if (draft.mode === 'AsThoughUnblocked') return 0;
  const total = draftTotal(window, draft);
  if (total === null) return 0;
  return Math.max(0, total - assignedOnDestinations(window, draft) - draft.trampleDamage - draft.controllerDamage);
}

export function assignedOnDestinations(window: DamageWindow, draft: DamageDraft): number {
  return window.destinations.reduce((sum, destination) => sum + assignedAmount(draft, destination.id), 0);
}

/** Sobrante declarado por el borrador (total publicado menos repartido). */
export function overAssigned(window: DamageWindow, draft: DamageDraft): number {
  if (draft.mode === 'AsThoughUnblocked') return 0;
  const total = draftTotal(window, draft);
  if (total === null) return 0;
  const used = assignedOnDestinations(window, draft) + draft.trampleDamage + draft.controllerDamage;
  return Math.max(0, used - total);
}

function clampAmount(value: number, total: number | null): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.max(0, Math.trunc(value));
  return total === null ? rounded : Math.min(rounded, total);
}

/** Fija la cantidad de una fila, recortada al total del modo. */
export function setAmount(window: DamageWindow, draft: DamageDraft, id: ObjectId, value: number): DamageDraft {
  if (!window.destinations.some((destination) => destination.id === id)) return draft;
  return { ...draft, amounts: { ...draft.amounts, [String(id)]: clampAmount(value, draftTotal(window, draft)) } };
}

/** ± según la cantidad de un paso; nunca baja de 0 ni pasa del total. */
export function bumpAmount(window: DamageWindow, draft: DamageDraft, id: ObjectId, delta: number): DamageDraft {
  return setAmount(window, draft, id, assignedAmount(draft, id) + delta);
}

export function clearRow(window: DamageWindow, draft: DamageDraft, id: ObjectId): DamageDraft {
  return setAmount(window, draft, id, 0);
}

/** Limpia el reparto completo: filas, arrollar y controlador. */
export function clearAll(window: DamageWindow, draft: DamageDraft): DamageDraft {
  return { ...createDraft(window), mode: draft.mode };
}

/** Cambia de modo sin enviar nada: el motor no ve el cambio. */
export function setMode(window: DamageWindow, draft: DamageDraft, mode: DamageMode): DamageDraft {
  if (!window.modes.includes(mode)) return draft;
  if (mode === 'AsThoughUnblocked') {
    // CR 702.?? + contrato del pin: el modo «como si no estuviera bloqueada» se
    // responde con `assignments: []` y ambos excesos a 0. No hay filas activas.
    return { mode, amounts: {}, trampleDamage: 0, controllerDamage: 0 };
  }
  return { ...draft, mode, amounts: { ...draft.amounts } };
}

/**
 * Mínimo letal en cada bloqueadora, sin pasarse del total y sin tocar el
 * sobrante. Es un atajo de edición: rellena filas, no confirma.
 */
export function applyLethalMinimums(window: DamageWindow, draft: DamageDraft): DamageDraft {
  const total = draftTotal(window, draft);
  if (total === null) return draft;
  let budget = total;
  const amounts: Record<string, number> = { ...draft.amounts };
  for (const destination of window.destinations) {
    const minimum = destination.lethalMinimum ?? 0;
    const amount = Math.max(0, Math.min(minimum, budget));
    amounts[String(destination.id)] = amount;
    budget -= amount;
  }
  return { ...draft, amounts, trampleDamage: 0, controllerDamage: 0 };
}

/**
 * Manda todo lo que queda en la primera fila publicada (o al exceso, si el
 * arrollar está disponible y se pide explícitamente). Igual que el mínimo
 * letal, sólo escribe el borrador.
 */
export function assignRemainder(
  window: DamageWindow,
  draft: DamageDraft,
  target: ObjectId | 'trample' | 'controller'
): DamageDraft {
  const leftover = remainingTotal(window, draft);
  if (leftover <= 0) return draft;
  if (target === 'trample') return { ...draft, trampleDamage: draft.trampleDamage + leftover };
  if (target === 'controller') return { ...draft, controllerDamage: draft.controllerDamage + leftover };
  return setAmount(window, draft, target, assignedAmount(draft, target) + leftover);
}

/** ¿La sugerencia del motor encaja con esta ventana y con el modo elegido? */
export function suggestionFits(window: DamageWindow, draft: DamageDraft): boolean {
  const suggestion = window.suggestion;
  if (!suggestion) return false;
  if (draft.mode === 'AsThoughUnblocked') return false;
  if (window.normalTotal === null) return false;
  const published = new Set(window.destinations.map((destination) => destination.id));
  if (suggestion.assignments.some(([id]) => !published.has(id))) return false;
  for (const [, amount] of suggestion.assignments) if (!Number.isInteger(amount) || amount < 0) return false;
  if (!Number.isInteger(suggestion.trampleDamage) || suggestion.trampleDamage < 0) return false;
  if (!Number.isInteger(suggestion.controllerDamage) || suggestion.controllerDamage < 0) return false;
  const sum = suggestion.assignments.reduce((total, [, amount]) => total + amount, 0)
    + suggestion.trampleDamage + suggestion.controllerDamage;
  if (sum !== window.normalTotal) return false;
  if (suggestion.trampleDamage > 0 && window.trample === null) return false;
  return true;
}

/** Aplica la sugerencia **como atajo de edición**: nunca confirma nada. */
export function applySuggestion(window: DamageWindow, draft: DamageDraft): DamageDraft {
  if (!suggestionFits(window, draft)) return draft;
  const suggestion = window.suggestion!;
  const amounts: Record<string, number> = {};
  for (const destination of window.destinations) amounts[String(destination.id)] = 0;
  for (const [id, amount] of suggestion.assignments) amounts[String(id)] = amount;
  return {
    mode: 'Normal',
    amounts,
    trampleDamage: suggestion.trampleDamage,
    controllerDamage: suggestion.controllerDamage
  };
}

/* ------------------------------------------------------------------ */
/* Condiciones del contrato (forma y aritmética)                       */
/* ------------------------------------------------------------------ */

function blockerBelowLethal(window: DamageWindow, draft: DamageDraft): DamageDestination[] {
  return window.destinations.filter((destination) => {
    const minimum = destination.lethalMinimum;
    return minimum !== null && assignedAmount(draft, destination.id) < minimum;
  });
}

/**
 * Condiciones que impiden confirmar. Sólo forma, aritmética y condiciones que
 * el propio prompt declara (`trample`, destinos publicados, modos ofrecidos).
 * Ninguna regla general se recalcula aquí.
 */
export function draftIssues(window: DamageWindow, draft: DamageDraft): DamageIssue[] {
  const issues: DamageIssue[] = [];
  if (!window.modes.includes(draft.mode)) {
    issues.push({ code: 'mode-unavailable', message: 'Phase no ofrece ese modo en esta ventana.' });
    return issues;
  }
  if (draft.mode === 'AsThoughUnblocked') return issues;

  const total = draftTotal(window, draft);
  if (total === null) {
    issues.push({
      code: 'no-total',
      message: 'Phase no publicó el total de este reparto; el editor no puede confirmar por aritmética propia.'
    });
  }

  const published = new Set(window.destinations.map((destination) => destination.id));
  for (const [key, amount] of Object.entries(draft.amounts)) {
    const id = Number(key);
    if (!published.has(id)) {
      issues.push({ code: 'unknown-destination', message: 'Hay una fila que Phase no publicó como destino.', destination: id });
      continue;
    }
    if (!Number.isFinite(amount) || amount < 0) {
      issues.push({ code: 'negative', message: 'Un importe no puede ser negativo.', destination: id });
    } else if (!Number.isInteger(amount)) {
      issues.push({ code: 'not-integer', message: 'El daño se reparte en números enteros.', destination: id });
    }
  }
  if (!Number.isInteger(draft.trampleDamage) || draft.trampleDamage < 0) {
    issues.push({ code: 'not-integer', message: 'El exceso de arrollar debe ser un entero no negativo.' });
  }
  if (!Number.isInteger(draft.controllerDamage) || draft.controllerDamage < 0) {
    issues.push({ code: 'not-integer', message: 'El daño al controlador debe ser un entero no negativo.' });
  }
  if (draft.trampleDamage > 0 && window.trample === null) {
    issues.push({ code: 'trample-without-keyword', message: 'Esta ventana no publica arrollar: no hay exceso que asignar.' });
  }
  if (draft.controllerDamage > 0 && window.attackTarget?.type !== 'Planeswalker') {
    issues.push({ code: 'controller-without-target', message: 'Sólo un planeswalker atacado publica daño a su controlador.' });
  }
  if (total !== null) {
    const over = overAssigned(window, draft);
    if (over > 0) {
      issues.push({ code: 'over-total', message: `El reparto se pasa del total publicado en ${over}.` });
    }
    // CR 510.1c: todo el daño se asigna. Un reparto que deja puntos sin
    // repartir no es un reparto: se dice antes de enviarlo (y el motor sigue
    // siendo quien decide si un total concreto es el correcto).
    const sum = assignedOnDestinations(window, draft);
    if (sum + draft.trampleDamage + draft.controllerDamage !== total) {
      issues.push({ code: 'under-total', message: `Faltan ${total - sum - draft.trampleDamage - draft.controllerDamage} de daño por repartir.` });
    }
    // CR 702.19b: el exceso sólo existe después de cubrir el mínimo letal de
    // cada bloqueadora. No se exige ningún ORDEN (Foundations 2024): se exige
    // que ninguna bloqueadora quede por debajo de su mínimo.
    if (draft.trampleDamage > 0) {
      const short = blockerBelowLethal(window, draft);
      if (short.length) {
        issues.push({
          code: 'trample-over-lethal',
          message: 'Con arrollar, cada bloqueadora debe recibir al menos su mínimo letal antes del exceso.',
          destination: short[0].id
        });
      }
    }
  }
  return issues;
}

/** ¿Se puede mandar? Cero total se confirma con un reparto vacío. */
export function canConfirm(window: DamageWindow, draft: DamageDraft): boolean {
  if (draft.mode === 'AsThoughUnblocked') return window.modes.includes('AsThoughUnblocked');
  return draftIssues(window, draft).length === 0;
}

/**
 * Traduce el borrador a la acción exacta que el pin acepta. Devuelve `null`
 * cuando el borrador no puede confirmarse: no se inventa una acción a medias.
 */
export function toGameAction(window: DamageWindow, draft: DamageDraft): GameAction | null {
  if (!canConfirm(window, draft)) return null;
  if (draft.mode === 'AsThoughUnblocked') {
    return {
      type: 'AssignCombatDamage',
      data: { mode: 'AsThoughUnblocked', assignments: [], trample_damage: 0, controller_damage: 0 }
    } as GameAction;
  }
  const assignments = window.destinations
    .map((destination) => [destination.id, assignedAmount(draft, destination.id)] as [ObjectId, number])
    .filter(([, amount]) => amount > 0);
  if (window.kind === 'AssignBlockerDamage') {
    return { type: 'AssignBlockerDamage', data: { assignments } } as unknown as GameAction;
  }
  return {
    type: 'AssignCombatDamage',
    data: {
      mode: 'Normal',
      assignments,
      trample_damage: draft.mode === 'Normal' ? draft.trampleDamage : 0,
      controller_damage: draft.mode === 'Normal' ? draft.controllerDamage : 0
    }
  } as unknown as GameAction;
}

/** Texto breve del reparto, para el resumen y para las pruebas. */
export function describeDraft(window: DamageWindow, draft: DamageDraft): string {
  if (draft.mode === 'AsThoughUnblocked') return 'Como si no estuviera bloqueada: todo el daño al defensor';
  const parts = window.destinations
    .map((destination) => [destination.id, assignedAmount(draft, destination.id)] as const)
    .filter(([, amount]) => amount > 0)
    .map(([id, amount]) => `${amount} a ${id}`);
  if (draft.trampleDamage > 0) parts.push(`${draft.trampleDamage} de exceso`);
  if (draft.controllerDamage > 0) parts.push(`${draft.controllerDamage} al controlador`);
  return parts.length ? parts.join(' · ') : 'Reparto vacío';
}

/* ------------------------------------------------------------------ */
/* Identidad y rechazos (misma doctrina que DECLARATION 1.2)          */
/* ------------------------------------------------------------------ */

export interface DamageWindowAnchor {
  game: number;
  viewer: number;
  revision: number;
  identity: string;
  kind: DamageWindowKind;
  actor: number | null;
}

export function damageWindowAnchor(
  s: EngineSnapshot | null | undefined,
  game: number
): DamageWindowAnchor | null {
  const window = projectDamageWindow(s);
  if (!window) return null;
  return {
    game,
    viewer: s!.viewer,
    revision: window.revision,
    identity: window.identity,
    kind: window.kind,
    actor: window.actor
  };
}

export type DamageWindowStatus =
  | 'ok'
  | 'no-window'
  | 'game-changed'
  | 'seat-changed'
  | 'window-changed'
  | 'revision-changed'
  | 'identity-changed';

export function damageWindowStatus(
  anchor: DamageWindowAnchor,
  s: EngineSnapshot | null | undefined,
  game: number
): DamageWindowStatus {
  if (anchor.game !== game) return 'game-changed';
  const window = projectDamageWindow(s);
  if (!window) return 'no-window';
  if (window.kind !== anchor.kind) return 'window-changed';
  if (s!.viewer !== anchor.viewer) return 'seat-changed';
  if (window.identity !== anchor.identity) return 'identity-changed';
  if (window.revision !== anchor.revision) return 'revision-changed';
  return 'ok';
}

const MESSAGES: Record<Exclude<DamageWindowStatus, 'ok'>, string> = {
  'no-window': 'La ventana de daño ya no está viva: el reparto es obsoleto y no se envía.',
  'game-changed': 'La partida cambió: ese reparto pertenecía a otra sesión del motor y no se envía.',
  'seat-changed': 'El asiento de la mesa cambió: ese reparto pertenecía a otro asiento y no se envía.',
  'window-changed': 'La ventana de daño cambió de tipo: ese reparto ya no corresponde y no se envía.',
  'revision-changed': 'Phase avanzó desde que empezaste el reparto: la ventana ya no es la misma y no se envía.',
  'identity-changed': 'La ventana de daño cambió de identidad: el reparto se descartó y no se envía.'
};

export interface DamageRefusal {
  kind: 'rejected' | 'stale' | 'duplicate';
  code: string;
  message: string;
  clearDraft: boolean;
}

/**
 * ¿Puede este asiento responder en esta ventana? Fail-closed: sin `player`
 * publicado no hay autoridad que valga.
 */
export function damageAuthority(window: DamageWindow | null, viewer: number | null | undefined): DamageRefusal | null {
  if (!window) return { kind: 'rejected', code: 'not_your_window', message: MESSAGES['no-window'], clearDraft: true };
  if (window.actor === null) {
    return { kind: 'rejected', code: 'not_your_window', message: 'Phase no publicó el asiento que decide este reparto.', clearDraft: false };
  }
  if (viewer === null || viewer === undefined || window.actor !== viewer) {
    return { kind: 'rejected', code: 'not_your_window', message: 'Ese reparto pertenece a otro asiento de la mesa.', clearDraft: false };
  }
  return null;
}

/**
 * Rechazo local antes de encolar: asiento ajeno, ventana muerta, identidad
 * distinta o confirmación duplicada. Un rechazo legítimo **no** borra el
 * borrador salvo que la ventana haya dejado de existir.
 */
export function damageAssignmentGuard(input: {
  snapshot: EngineSnapshot | null | undefined;
  game: number;
  anchor: DamageWindowAnchor | null;
  /** Identidad ya confirmada en esta sesión, si la hay. */
  confirmedIdentity?: string | null;
}): DamageRefusal | null {
  const { snapshot, game, anchor, confirmedIdentity } = input;
  const window = projectDamageWindow(snapshot);
  const authority = damageAuthority(window, snapshot?.viewer);
  if (authority) return authority;
  if (!anchor) {
    if (confirmedIdentity && window && confirmedIdentity === window.identity) {
      return { kind: 'duplicate', code: 'duplicate_confirmation', message: 'Ese reparto ya se confirmó en esta ventana.', clearDraft: false };
    }
    return null;
  }
  const status = damageWindowStatus(anchor, snapshot, game);
  if (status === 'ok') {
    if (confirmedIdentity && confirmedIdentity === anchor.identity) {
      return { kind: 'duplicate', code: 'duplicate_confirmation', message: 'Ese reparto ya se confirmó en esta ventana.', clearDraft: false };
    }
    return null;
  }
  const code = {
    'no-window': 'obsolete_window',
    'window-changed': 'window_changed',
    'seat-changed': 'seat_changed',
    'game-changed': 'game_changed',
    'revision-changed': 'stale_window',
    'identity-changed': 'window_identity_changed'
  }[status];
  return {
    kind: 'stale',
    code,
    message: MESSAGES[status],
    // Un borrador ligado a otra identidad/asiento/revisión no se puede
    // reutilizar; el rechazo por reglas del motor, en cambio, sí lo conserva
    // (por eso `damageAuthority` marca `clearDraft: false`).
    clearDraft: true
  };
}

/**
 * Última comprobación en el límite de envío: la expectativa con la que se
 * encoló (asiento, revisión, ventana y partida) contra el snapshot vivo.
 */
export function damageBoundaryRefusal(input: {
  snapshot: EngineSnapshot | null | undefined;
  game: number;
  expected?: DispatchExpectation;
  confirmedIdentity?: string | null;
}): DamageRefusal | null {
  const { snapshot, game, expected, confirmedIdentity } = input;
  const window = projectDamageWindow(snapshot);
  const authority = damageAuthority(window, snapshot?.viewer);
  if (authority) return authority;
  if (confirmedIdentity && window && confirmedIdentity === window.identity) {
    return { kind: 'duplicate', code: 'duplicate_confirmation', message: 'Ese reparto ya se confirmó en esta ventana.', clearDraft: false };
  }
  if (!expected) return null;
  const current = snapshot
    ? { viewer: snapshot.viewer, revision: snapshot.revision, window: snapshot.state.waiting_for.type, game }
    : null;
  if (dispatchExpectationMatches(expected, current)) return null;
  return {
    kind: 'stale',
    code: 'snapshot_changed_before_dispatch',
    message: MESSAGES['revision-changed'],
    clearDraft: true
  };
}
