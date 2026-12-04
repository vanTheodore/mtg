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
 *    lo publica; si no, tipo + revisión + asiento + actor.
 * 2. **Actor autorizado** — el campo `player` de la ventana. Si falta, la
 *    ventana queda inerte (fail-closed).
 * 3. **Fuente del daño** — `attacker_id` o `blocker_id`, tal cual.
 * 4. **Modos ofrecidos** — `assignment_modes`. `AsThoughUnblocked` sólo existe
 *    si Phase lo publica.
 * 5. **Destinos publicados** — `blockers[{blocker_id, lethal_minimum}]` o
 *    `attackers[]`. Una bloqueadora que abandonó el combate no aparece.
 * 6. **Total del modo** — `combat_damage_normal_total` para `Normal`, que puede
 *    ser **cero publicado** y puede estar **ausente**; la fuerza publicada
 *    (`total_damage`) es otro número y no lo sustituye. `AssignBlockerDamage`
 *    tiene su propio total en `total_damage`.
 * 7. **Arrollar** — `trample` es un tipo (`Standard` / `OverPlaneswalkers`), no
 *    un booleano: sólo el segundo puede derramar al controlador del planeswalker
 *    (CR 702.19c), y con él Phase publica `pw_loyalty` y `pw_controller`.
 * 8. **Destino efectivo** — `derived.attack_targets` dice a qué permanente o
 *    jugador apunta hoy el atacante. Si el atacante ya no apunta a nada, la
 *    relación terminó: el exceso normal no tiene destinatario (CR 506.4c) y sólo
 *    `OverPlaneswalkers` conserva el jugador defensor como excepción
 *    (CR 702.19e). Un Battle nunca se presenta como jugador.
 *
 * Lo que este módulo sí decide es **forma y aritmética del borrador**: destinos
 * publicados, importes enteros no negativos, suma exacta del total publicado,
 * umbral letal cuando hay exceso y condiciones que el propio prompt declara. El
 * veredicto final es del motor.
 */

export type DamageWindowKind = 'AssignCombatDamage' | 'AssignBlockerDamage';
export type DamageMode = 'Normal' | 'AsThoughUnblocked';
/** `TrampleKind` del pin: el exceso normal no es el de «arrollar sobre planeswalkers». */
export type TrampleKind = 'Standard' | 'OverPlaneswalkers';
export type AttackTargetKind = 'Player' | 'Planeswalker' | 'Battle';

export interface DamageDestination {
  id: ObjectId;
  role: 'blocker' | 'attacker';
  lethalMinimum: number | null;
}

export interface DamageSuggestion {
  assignments: [ObjectId, number][];
  trampleDamage: number;
  controllerDamage: number;
}

/** Destino vivo de un atacante (`derived.attack_targets`). */
export interface EffectiveTarget {
  kind: AttackTargetKind;
  /** `null` sólo para `Player` sin id publicado. */
  id: number | null;
}

export interface DamageWindow {
  kind: DamageWindowKind;
  identity: string;
  revision: number;
  actor: number | null;
  sourceId: ObjectId | null;
  modes: DamageMode[];
  destinations: DamageDestination[];
  /** Total del modo `Normal`. `null` = Phase no lo publicó. */
  normalTotal: number | null;
  /** Distinción explícita entre publicado (con 0 incluido) y ausente. */
  totalState: 'published' | 'absent';
  /** Fuerza publicada del atacante (`total_damage`). No es el total normal. */
  publishedPower: number | null;
  /** Total propio de `AssignBlockerDamage`; `null` en `AssignCombatDamage`. */
  blockerTotal: number | null;
  trampleKind: TrampleKind | null;
  /** CR 702.19c: lealtad efectiva del planeswalker atacado. */
  pwLoyalty: number | null;
  /** Controlador del planeswalker atacado (destinatario del derrame). */
  pwController: number | null;
  /** Destino vivo publicado en `derived.attack_targets`. */
  effectiveTarget: EffectiveTarget | null;
  /** Destino declarado en el prompt. */
  declaredTarget: EffectiveTarget | null;
  defendingPlayer: number | null;
  suggestion: DamageSuggestion | null;
}

export interface DamageDraft {
  mode: DamageMode;
  amounts: Record<string, number>;
  trampleDamage: number;
  controllerDamage: number;
  /**
   * RESOLUTION 1.2 §1: el ancla **pertenece al borrador** y es inmutable. Se
   * captura al crearlo —no al enviarlo— y la sesión sólo acepta el ancla que
   * trae el borrador. Un borrador que perdió su ancla no se legitima con la
   * ventana que esté viva en ese momento: se rechaza.
   */
  readonly anchor: DamageWindowAnchor;
}

export type ExcessRoute =
  | { to: 'player'; player: number | null }
  | { to: 'planeswalker'; id: number }
  | { to: 'battle'; id: number };

export type ControllerRoute = { to: 'controller'; player: number; loyalty: number };

export type DamageIssueCode =
  | 'no-total'
  | 'negative'
  | 'not-integer'
  | 'unknown-destination'
  | 'over-total'
  | 'under-total'
  | 'trample-without-keyword'
  | 'trample-over-lethal'
  | 'excess-without-destination'
  | 'controller-not-allowed'
  | 'controller-before-loyalty'
  | 'mode-unavailable';

export interface DamageIssue {
  code: DamageIssueCode;
  message: string;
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
  pw_loyalty?: number | null;
  pw_controller?: number | null;
}

const KNOWN_MODES: DamageMode[] = ['Normal', 'AsThoughUnblocked'];
const KNOWN_TARGETS: AttackTargetKind[] = ['Player', 'Planeswalker', 'Battle'];

function toMode(value: unknown): DamageMode | null {
  return KNOWN_MODES.includes(value as DamageMode) ? (value as DamageMode) : null;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function targetOf(value: unknown): EffectiveTarget | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as { type?: string; data?: unknown };
  const kind = KNOWN_TARGETS.includes(raw.type as AttackTargetKind) ? (raw.type as AttackTargetKind) : null;
  if (!kind) return null;
  return { kind, id: finiteOrNull(raw.data) };
}

/**
 * El destino **vivo** lo publica `derived.attack_targets` por atacante. Un
 * atacante ausente del mapa ya no apunta a nada: su destino abandonó el combate.
 * No se rellena con el destino declarado.
 */
function effectiveTargetOf(
  derived: Record<string, unknown>,
  attackerId: number | null
): EffectiveTarget | null {
  if (attackerId === null) return null;
  const map = derived['attack_targets'];
  if (!map || typeof map !== 'object') return null;
  const entry = (map as Record<string, unknown>)[String(attackerId)];
  return targetOf(entry);
}

function trampleKindOf(value: unknown): TrampleKind | null {
  if (value === 'OverPlaneswalkers') return 'OverPlaneswalkers';
  // Cualquier otra forma no nula de `trample` es arrollar normal: el pin sólo
  // publica las dos variantes, y un valor desconocido no habilita derrame al
  // controlador.
  return typeof value === 'string' && value.length > 0 ? 'Standard' : null;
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

  const published = Array.isArray(data.assignment_modes)
    ? data.assignment_modes.map(toMode).filter((mode): mode is DamageMode => mode !== null)
    : [];
  const modes = published.length ? [...new Set(published)] : (['Normal'] as DamageMode[]);

  const derived = (s?.derived ?? {}) as Record<string, unknown>;
  const publishedNormal = combat ? publishedDamageTotal(derived) : null;
  const attackerId = finiteOrNull(data.attacker_id);
  const identity =
    typeof derived['waiting_for_identity'] === 'string' && derived['waiting_for_identity']
      ? (derived['waiting_for_identity'] as string)
      : `${kind}:${s?.revision ?? 0}:${s?.viewer ?? 'sin-visor'}:${data.player ?? 'sin-actor'}`;

  return {
    kind,
    identity,
    revision: s?.revision ?? 0,
    actor: finiteOrNull(data.player),
    sourceId: finiteOrNull(combat ? data.attacker_id : data.blocker_id),
    modes,
    destinations,
    normalTotal: modes.includes('Normal') ? publishedNormal : null,
    totalState: publishedNormal === null ? 'absent' : 'published',
    publishedPower: finiteOrNull(data.total_damage),
    blockerTotal: combat ? null : finiteOrNull(data.total_damage),
    trampleKind: combat ? trampleKindOf(data.trample) : null,
    pwLoyalty: combat ? finiteOrNull(data.pw_loyalty) : null,
    pwController: combat ? finiteOrNull(data.pw_controller) : null,
    effectiveTarget: combat ? effectiveTargetOf(derived, attackerId) : null,
    declaredTarget: combat ? targetOf(data.attack_target) : null,
    defendingPlayer: finiteOrNull(data.defending_player),
    suggestion: combat ? suggestionOf(derived['combat_damage_suggestion']) : null
  };
}

/* ------------------------------------------------------------------ */
/* Destinos efectivos del exceso y del derrame                         */
/* ------------------------------------------------------------------ */

/**
 * A quién va el exceso de un atacante con arrollar, tal como Phase lo resuelve
 * (`AttackerInfo::resolve_damage_target`):
 *
 *  - destino vivo del ataque (jugador, planeswalker o **battle**);
 *  - si la relación terminó y el arrollar es `OverPlaneswalkers` sobre un
 *    planeswalker, el jugador defensor (CR 702.19e);
 *  - en cualquier otro caso, **nadie**: el motor rechaza asignar exceso.
 */
export function excessRoute(window: DamageWindow): ExcessRoute | null {
  if (window.kind !== 'AssignCombatDamage' || window.trampleKind === null) return null;
  const live = window.effectiveTarget;
  if (live) {
    if (live.kind === 'Player') return { to: 'player', player: live.id };
    if (live.kind === 'Planeswalker' && live.id !== null) return { to: 'planeswalker', id: live.id };
    if (live.kind === 'Battle' && live.id !== null) return { to: 'battle', id: live.id };
    return null;
  }
  if (window.trampleKind === 'OverPlaneswalkers'
    && window.declaredTarget?.kind === 'Planeswalker'
    && window.defendingPlayer !== null) {
    return { to: 'player', player: window.defendingPlayer };
  }
  return null;
}

/**
 * CR 702.19c: el derrame al controlador exige `OverPlaneswalkers`, un
 * planeswalker atacado (declarado) y un controlador publicado. La lealtad
 * efectiva que Phase publica es el umbral que el daño al planeswalker debe
 * cubrir antes del controlador.
 */
export function controllerRoute(window: DamageWindow): ControllerRoute | null {
  if (window.kind !== 'AssignCombatDamage') return null;
  if (window.trampleKind !== 'OverPlaneswalkers') return null;
  if (window.declaredTarget?.kind !== 'Planeswalker') return null;
  if (window.pwController === null || window.pwLoyalty === null) return null;
  return { to: 'controller', player: window.pwController, loyalty: window.pwLoyalty };
}

/** ¿Hay exceso que asignar en esta ventana? (arrollar + destinatario). */
export function excessAvailable(window: DamageWindow): boolean {
  return excessRoute(window) !== null;
}

/* ------------------------------------------------------------------ */
/* Borrador                                                            */
/* ------------------------------------------------------------------ */

export function createDraft(window: DamageWindow, anchor: DamageWindowAnchor): DamageDraft {
  const amounts: Record<string, number> = {};
  for (const destination of window.destinations) amounts[String(destination.id)] = 0;
  return {
    mode: window.modes.includes('Normal') ? 'Normal' : (window.modes[0] ?? 'Normal'),
    amounts,
    trampleDamage: 0,
    controllerDamage: 0,
    anchor
  };
}

/** Total que el modo del borrador debe sumar, o `null` si no está publicado. */
export function draftTotal(window: DamageWindow, draft: DamageDraft): number | null {
  if (draft.mode === 'AsThoughUnblocked') return window.publishedPower;
  if (window.kind === 'AssignBlockerDamage') return window.blockerTotal;
  return window.normalTotal;
}

export function assignedAmount(draft: DamageDraft, id: ObjectId): number {
  const value = draft.amounts[String(id)];
  return Number.isFinite(value) ? value : 0;
}

export function assignedOnDestinations(window: DamageWindow, draft: DamageDraft): number {
  return window.destinations.reduce((sum, destination) => sum + assignedAmount(draft, destination.id), 0);
}

export function remainingTotal(window: DamageWindow, draft: DamageDraft): number {
  if (draft.mode === 'AsThoughUnblocked') return 0;
  const total = draftTotal(window, draft);
  if (total === null) return 0;
  return Math.max(0, total - assignedOnDestinations(window, draft) - draft.trampleDamage - draft.controllerDamage);
}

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

export function setAmount(window: DamageWindow, draft: DamageDraft, id: ObjectId, value: number): DamageDraft {
  if (!window.destinations.some((destination) => destination.id === id)) return draft;
  return { ...draft, amounts: { ...draft.amounts, [String(id)]: clampAmount(value, draftTotal(window, draft)) } };
}

export function bumpAmount(window: DamageWindow, draft: DamageDraft, id: ObjectId, delta: number): DamageDraft {
  return setAmount(window, draft, id, assignedAmount(draft, id) + delta);
}

export function clearRow(window: DamageWindow, draft: DamageDraft, id: ObjectId): DamageDraft {
  return setAmount(window, draft, id, 0);
}

export function clearAll(window: DamageWindow, draft: DamageDraft): DamageDraft {
  return { ...createDraft(window, draft.anchor), mode: draft.mode };
}

export function setMode(window: DamageWindow, draft: DamageDraft, mode: DamageMode): DamageDraft {
  if (!window.modes.includes(mode)) return draft;
  if (mode === 'AsThoughUnblocked') {
    return { mode, amounts: {}, trampleDamage: 0, controllerDamage: 0, anchor: draft.anchor };
  }
  return { ...draft, mode, amounts: { ...draft.amounts } };
}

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

/**
 * Convierte la sugerencia del motor en un borrador **validado**: misma forma que
 * un borrador manual (destinos publicados, importes enteros no negativos, sin
 * destinos duplicados). Devuelve `null` si no encaja: destinos desconocidos,
 * duplicados, importes inválidos, otra ventana.
 */
export function draftFromSuggestion(
  window: DamageWindow,
  anchor: DamageWindowAnchor,
  suggestion: DamageSuggestion | null = window.suggestion
): DamageDraft | null {
  if (!suggestion) return null;
  if (window.kind !== 'AssignCombatDamage') return null;
  if (!window.modes.includes('Normal')) return null;
  const published = new Set(window.destinations.map((destination) => destination.id));
  const seen = new Set<number>();
  const amounts: Record<string, number> = {};
  for (const destination of window.destinations) amounts[String(destination.id)] = 0;
  for (const [id, amount] of suggestion.assignments) {
    if (!published.has(id) || seen.has(id)) return null;
    if (!Number.isInteger(amount) || amount < 0) return null;
    seen.add(id);
    amounts[String(id)] = amount;
  }
  if (!Number.isInteger(suggestion.trampleDamage) || suggestion.trampleDamage < 0) return null;
  if (!Number.isInteger(suggestion.controllerDamage) || suggestion.controllerDamage < 0) return null;
  return {
    mode: 'Normal',
    amounts,
    trampleDamage: suggestion.trampleDamage,
    controllerDamage: suggestion.controllerDamage,
    anchor
  };
}

/**
 * ¿La sugerencia del motor es aplicable? Se construye su borrador y se pasa por
 * **el mismo** `draftIssues` que el reparto manual: total, umbral letal del
 * exceso, destino del exceso y derrame al controlador. No hay un segundo
 * criterio.
 */
export function suggestionFits(window: DamageWindow, anchor: DamageWindowAnchor): boolean {
  const draft = draftFromSuggestion(window, anchor);
  return draft !== null && canConfirm(window, draft);
}

/**
 * Aplica la sugerencia como atajo de edición; nunca confirma y nunca se aplica
 * sola. El borrador resultante conserva **el ancla del borrador original**: la
 * sugerencia cambia importes, no la identidad de la ventana.
 */
export function applySuggestion(window: DamageWindow, anchor: DamageWindowAnchor): DamageDraft | null {
  return suggestionFits(window, anchor) ? draftFromSuggestion(window, anchor) : null;
}

/* ------------------------------------------------------------------ */
/* Condiciones del contrato (forma y aritmética)                       */
/* ------------------------------------------------------------------ */

function blockersBelowLethal(window: DamageWindow, draft: DamageDraft): DamageDestination[] {
  return window.destinations.filter((destination) => {
    const minimum = destination.lethalMinimum;
    return minimum !== null && assignedAmount(draft, destination.id) < minimum;
  });
}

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
      message:
        'Phase no publicó el total de este reparto; la fuerza del atacante no lo sustituye y el editor no confirma por aritmética propia.'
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

  const wantsExcess = draft.trampleDamage > 0 || draft.controllerDamage > 0;
  if (wantsExcess && window.trampleKind === null) {
    issues.push({
      code: 'trample-without-keyword',
      message: 'Esta ventana no publica arrollar: no hay exceso que asignar.'
    });
  } else if (wantsExcess && excessRoute(window) === null) {
    // CR 506.4c: la relación con el destino terminó y no hay excepción aplicable.
    issues.push({
      code: 'excess-without-destination',
      message: 'El atacante ya no apunta a un destino vivo: Phase no acepta exceso de arrollar.'
    });
  }

  const controller = controllerRoute(window);
  if (draft.controllerDamage > 0) {
    if (!controller) {
      issues.push({
        code: 'controller-not-allowed',
        message: 'Sólo «arrollar sobre planeswalkers» sobre un planeswalker atacado publica daño a su controlador.'
      });
    } else if (draft.trampleDamage < controller.loyalty) {
      issues.push({
        code: 'controller-before-loyalty',
        message: `Debes cubrir la lealtad publicada (${controller.loyalty}) en el planeswalker antes de asignar daño a su controlador.`
      });
    }
  }

  if (total !== null) {
    const over = overAssigned(window, draft);
    if (over > 0) {
      issues.push({ code: 'over-total', message: `El reparto se pasa del total publicado en ${over}.` });
    }
    const sum = assignedOnDestinations(window, draft);
    const used = sum + draft.trampleDamage + draft.controllerDamage;
    if (used !== total) {
      issues.push({
        code: 'under-total',
        message: used < total
          ? `Faltan ${total - used} de daño por repartir.`
          : `El reparto suma ${used} sobre un total publicado de ${total}.`
      });
    }
    // CR 702.19b: el exceso sólo existe después de cubrir el mínimo letal de
    // cada bloqueadora. No se exige ningún ORDEN (Foundations 2024).
    if (wantsExcess) {
      const short = blockersBelowLethal(window, draft);
      if (short.length) {
        issues.push({
          code: 'trample-over-lethal',
          message: 'Con exceso, cada bloqueadora debe recibir al menos su mínimo letal.',
          destination: short[0].id
        });
      }
    }
  }
  return issues;
}

export function canConfirm(window: DamageWindow, draft: DamageDraft): boolean {
  if (draft.mode === 'AsThoughUnblocked') return window.modes.includes('AsThoughUnblocked');
  return draftIssues(window, draft).length === 0;
}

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
      trample_damage: draft.trampleDamage,
      controller_damage: draft.controllerDamage
    }
  } as unknown as GameAction;
}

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

/**
 * Lo que identifica **una** ventana de reparto, capturado **cuando el borrador
 * nace** —no cuando se confirma—: partida, asiento, actor publicado, revisión,
 * tipo de ventana e identidad publicada por Phase. Un borrador que viaja con el
 * ancla de otra ventana no puede legitimarse con el snapshot del momento.
 */
export interface DamageWindowAnchor {
  game: number;
  viewer: number;
  actor: number | null;
  /**
   * Sólo diagnóstico. La revisión global del snapshot **no** identifica la
   * ventana: Phase la incrementa con cualquier acción (incluida la
   * sincronización de preferencias de asiento, que no toca `waiting_for`), así
   * que usarla como ancla invalidaba borradores válidos —RESOLUTION 1.3,
   * `stale_window` con la misma identidad—. Lo que identifica la ventana es
   * `identity`, que Phase publica en `derived.waiting_for_identity`.
   */
  revision: number;
  window: DamageWindowKind;
  identity: string;
}

export function damageWindowAnchor(
  s: EngineSnapshot | null | undefined,
  game: number
): DamageWindowAnchor | null {
  const window = projectDamageWindow(s);
  if (!window) return null;
  // Inmutable por construcción: ningún editor puede reescribir el ancla de un
  // borrador vivo (ni la ventana, ni la revisión, ni el asiento).
  return Object.freeze({
    game,
    viewer: s!.viewer,
    actor: window.actor,
    revision: window.revision,
    window: window.kind,
    identity: window.identity
  });
}

export type DamageWindowStatus =
  | 'ok'
  | 'no-window'
  | 'game-changed'
  | 'seat-changed'
  | 'window-changed'
  | 'identity-changed';

export function damageWindowStatus(
  anchor: DamageWindowAnchor,
  s: EngineSnapshot | null | undefined,
  game: number
): DamageWindowStatus {
  if (anchor.game !== game) return 'game-changed';
  const window = projectDamageWindow(s);
  if (!window) return 'no-window';
  if (window.kind !== anchor.window) return 'window-changed';
  if (s!.viewer !== anchor.viewer) return 'seat-changed';
  if (window.identity !== anchor.identity) return 'identity-changed';
  if (window.actor !== anchor.actor) return 'identity-changed';
  return 'ok';
}

const MESSAGES: Record<Exclude<DamageWindowStatus, 'ok'>, string> = {
  'no-window': 'La ventana de daño ya no está viva: el reparto es obsoleto y no se envía.',
  'game-changed': 'La partida cambió: ese reparto pertenecía a otra sesión del motor y no se envía.',
  'seat-changed': 'El asiento de la mesa cambió: ese reparto pertenecía a otro asiento y no se envía.',
  'window-changed': 'La ventana de daño cambió de tipo: ese reparto ya no corresponde y no se envía.',
  'identity-changed': 'La ventana de daño no es la misma en la que empezaste el reparto: no se envía.'
};

export interface DamageRefusal {
  kind: 'rejected' | 'stale' | 'duplicate';
  code: string;
  message: string;
  clearDraft: boolean;
}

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
 * Rechazo local antes de encolar. **El ancla la aporta el borrador**, no se
 * recalcula: si el borrador nació en otra ventana —o en otra partida, asiento o
 * revisión, aunque `waiting_for_identity` coincida— no se envía.
 */
export function damageAssignmentGuard(input: {
  snapshot: EngineSnapshot | null | undefined;
  game: number;
  anchor: DamageWindowAnchor | null;
  confirmedIdentity?: string | null;
  /** Ya hay un reparto de esta misma ventana camino de Phase. */
  inFlight?: boolean;
}): DamageRefusal | null {
  const { snapshot, game, anchor, confirmedIdentity, inFlight } = input;
  const window = projectDamageWindow(snapshot);
  const authority = damageAuthority(window, snapshot?.viewer);
  if (authority) return authority;
  if (inFlight) {
    // Doble clic, doble toque o repetición de tecla: el segundo envío no sale.
    return {
      kind: 'duplicate',
      code: 'assignment_in_flight',
      message: 'Ya hay un reparto de esta ventana en camino a Phase: espera su respuesta.',
      clearDraft: false
    };
  }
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
    'identity-changed': 'window_identity_changed'
  }[status];
  return { kind: 'stale', code, message: MESSAGES[status], clearDraft: true };
}

/**
 * Última comprobación en el límite de envío: la expectativa con la que se
 * encoló (asiento, revisión, ventana y partida) contra el snapshot vivo, y la
 * identidad confirmada. Un rechazo aquí no llegó a Phase.
 */
export function damageBoundaryRefusal(input: {
  snapshot: EngineSnapshot | null | undefined;
  game: number;
  expected?: DispatchExpectation;
  confirmedIdentity?: string | null;
  anchor?: DamageWindowAnchor | null;
}): DamageRefusal | null {
  const { snapshot, game, expected, confirmedIdentity, anchor } = input;
  const window = projectDamageWindow(snapshot);
  const authority = damageAuthority(window, snapshot?.viewer);
  if (authority) return authority;
  if (confirmedIdentity && window && confirmedIdentity === window.identity) {
    return { kind: 'duplicate', code: 'duplicate_confirmation', message: 'Ese reparto ya se confirmó en esta ventana.', clearDraft: false };
  }
  if (anchor) {
    const status = damageWindowStatus(anchor, snapshot, game);
    if (status !== 'ok') {
      return {
        kind: 'stale',
        code: 'snapshot_changed_before_dispatch',
        message: MESSAGES[status],
        clearDraft: true
      };
    }
  }
  if (!expected) return null;
  const current = snapshot
    ? { viewer: snapshot.viewer, revision: snapshot.revision, window: snapshot.state.waiting_for.type, game }
    : null;
  if (dispatchExpectationMatches(expected, current)) return null;
  return {
    kind: 'stale',
    code: 'snapshot_changed_before_dispatch',
    message: 'La mesa cambió entre la confirmación y el envío: el reparto no se manda y la ventana sigue abierta.',
    clearDraft: true
  };
}
