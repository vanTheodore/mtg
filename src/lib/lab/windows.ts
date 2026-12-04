/**
 * Laboratorio · lectura de una ventana de Phase.
 *
 * Phase publica 152 tipos de `WaitingFor`. La mesa no puede tener 152 formularios:
 * lo que hace este módulo es traducir cada ventana a la misma forma mínima —
 * **qué se está preguntando, sobre qué objetos, con qué opciones legales** — para
 * que la composición sea siempre la misma y la decisión viva sobre las cartas.
 *
 * Reglas de la casa:
 *  - Nunca se inventa una opción: si no está en `legal.actions` / `legal.by_object`,
 *    no aparece. (La regla de «dos acciones» es de presentación, nunca de
 *    disponibilidad.)
 *  - Cada ventana se puede resolver también con su acción por defecto, de modo
 *    que ninguna decisión compleja bloquea la mesa si el jugador sólo quiere mirar.
 */

export type Raw = Record<string, unknown>;

export type Ask =
  /** Nada que decidir. */
  | { kind: 'idle' }
  /** Pregunta con opciones sueltas (nombrada, sí/no, orden, cantidad). */
  | { kind: 'choose'; prompt: string; options: Choice[]; cancel?: Raw | null }
  /** Elegir uno o varios objetos del tablero / de una zona. */
  | { kind: 'objects'; prompt: string; pool: number[]; wide: number[]; take: { min: number; max: number }; chosen: number[]; confirm?: Raw | null; cancel?: Raw | null }
  /** Repartir una cantidad entre objetos. */
  | { kind: 'distribute'; prompt: string; total: number; entries: number[]; assignment: Record<string, number> }
  /** Mirar una zona y elegir de ahí: la zona entera se vuelve una tira de cartas. */
  | { kind: 'gallery'; prompt: string; cards: number[]; chosen: number[]; take: { min: number; max: number }; confirm: Raw | null; cancel: Raw | null; reveal: boolean };

export type Choice = {
  /** Texto que se lee en la mesa, no el nombre interno de la acción. */
  label: string;
  action: Raw;
  tone?: 'primary' | 'quiet' | 'danger';
  /** Si la opción es una carta concreta, se dibuja su cara en lugar de una etiqueta. */
  cardId?: number;
};

/**
 * Cuando la ventana elige entre cartas (buscar, mirar, descartar, revelar) la
 * mesa debe enseñar las cartas, no una lista de frases. Phase publica la carta
 * concreta dentro de la acción; si su objeto está en `state.objects`, hay cara.
 */
function cardOfAction(action: Raw, objects: Record<string, Raw>): number | null {
  const data = asRecord(action.data);
  const candidates = [
    data.card_id,
    data.object_id,
    ...(Array.isArray(data.cards) ? data.cards : []),
    ...(Array.isArray(data.card_ids) ? data.card_ids : [])
  ];
  for (const candidate of candidates) {
    const id = num(candidate);
    if (id !== null && objects[String(id)]) return id;
  }
  return null;
}

const asRecord = (value: unknown): Raw => (typeof value === 'object' && value !== null ? (value as Raw) : {});
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Copia legible de un identificador de objeto de Phase. */
export function objectName(objects: Record<string, Raw>, id: unknown): string {
  const object = objects[String(id)];
  return object ? str(object.name) || 'Carta' : 'Carta';
}

/** Todas las acciones legales, sin duplicar las que ya vienen por objeto. */
export function allActions(actions: Raw[], byObject: Record<string, Raw[]>): Raw[] {
  const seen = new Set<string>();
  const out: Raw[] = [];
  for (const action of [...actions, ...Object.values(byObject ?? {}).flat()]) {
    const key = JSON.stringify(action);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(action);
  }
  return out;
}

export function actionsOfType(actions: Raw[], type: string): Raw[] {
  return actions.filter((action) => action.type === type);
}

/**
 * Una ventana de selección de objetivos: Phase ya publica los objetivos legales
 * de cada ranura (`target_slots[].legal_targets`). La mesa los ilumina; no hace
 * falta construir un formulario.
 */
function targetAsk(waiting: Raw, actions: Raw[], objects: Record<string, Raw>): Ask {
  const data = asRecord(waiting.data);
  const slots = asArray(data.target_slots).map(asRecord);
  const options: Choice[] = [];
  for (const action of actionsOfType(actions, 'ChooseTarget')) {
    const target = asRecord(action.data).target;
    const id = targetId(target);
    const name = id !== null ? objectName(objects, id) : String(asRecord(target).type ?? 'objetivo');
    options.push({ label: name, action, tone: 'primary' });
  }
  const done = actions.find((action) => action.type === 'ConfirmTargets' || action.type === 'ChooseTargetsComplete') ?? null;
  const cancel = actions.find((action) => action.type === 'CancelCast' || action.type === 'CancelTargeting') ?? null;
  const wide = slots.flatMap((slot) => asArray(slot.legal_targets).map(targetId).filter((id): id is number => id !== null));
  return {
    kind: 'objects',
    prompt: slots.length > 1 ? `Elige ${slots.length} objetivos` : 'Elige un objetivo',
    pool: [...new Set(wide)],
    wide: [...new Set(wide)],
    take: { min: 1, max: Math.max(1, slots.length) },
    chosen: [],
    confirm: done,
    cancel
  };
}

export function targetId(target: unknown): number | null {
  const record = asRecord(target);
  if (typeof target === 'number') return target;
  const direct = num(record.data);
  if (direct !== null) return direct;
  const object = num(record.Object) ?? num(asRecord(record.data).Object);
  return object;
}

/**
 * Reconoce las ventanas donde Phase pide «elige de una lista». El texto sale del
 * propio prompt del motor cuando existe; si no, se redacta con el tipo de
 * decisión. Nunca se muestra el identificador interno.
 */
const CHOOSE_COPY: Record<string, string> = {
  SearchChoice: 'Busca en la biblioteca',
  DigChoice: 'Elige de las primeras cartas',
  RevealChoice: 'Elige una carta revelada',
  DiscardChoice: 'Descarta',
  ScryChoice: 'Ordena la mirada',
  SurveilChoice: 'Vigila',
  LibraryTopArrangement: 'Ordena la biblioteca',
  OrderTriggers: 'Ordena las habilidades',
  ModeChoice: 'Elige el modo',
  AbilityModeChoice: 'Elige el modo',
  OptionalEffectChoice: '¿Aplicas el efecto?',
  OptionalCostChoice: '¿Pagas el coste?',
  ResolutionOptionalPaymentChoice: '¿Pagas para resolver?',
  NamedChoice: 'Elige un nombre',
  ChooseManaColor: 'Elige un color',
  ChooseXValue: 'Elige X',
  ChooseFromZoneChoice: 'Elige una carta de la zona',
  OutsideGameChoice: 'Elige fuera de la partida',
  ManifestDreadChoice: 'Manifiesta o teme',
  LearnChoice: 'Aprende',
  UnlessPayment: '¿Pagas o se resuelve?',
  UnlessPaymentChooseCost: 'Elige cómo pagar',
  MulliganDecision: '¿Conservas la mano?',
  DigRestSplitChoice: 'Reparte el resto',
  DiscardToHandSize: 'Descarta hasta la mano',
  CopyTargetChoice: 'Elige un objetivo de la copia',
  RetargetChoice: 'Elige un nuevo objetivo',
  ProliferateChoice: 'Elige qué prolifera',
  ChooseObjectsSelection: 'Elige objetos',
  CultivateChoice: 'Elige una tierra',
  ChooseStartingPlayer: '¿Quién empieza?',
  ChooseDrawStepOrder: 'Ordena el robo',
  PairChoice: 'Empareja',
  VoteChoice: 'Vota',
  SeparatePilesChoice: 'Elige el montón',
  CategoryChoice: 'Elige la categoría',
  AssignCombatDamage: 'Reparte el daño de combate',
  AssignBlockerDamage: 'Reparte el daño de la bloqueadora',
  DistributeAmong: 'Reparte',
  MoveCountersDistribution: 'Reparte contadores',
  RemoveCountersChoice: 'Quita contadores',
  PayAmountChoice: '¿Cuánto pagas?',
  ChooseTokenHost: 'Elige el huésped',
  EquipTarget: 'Equipa',
  CrewVehicle: 'Tripula',
  SaddleMount: 'Ensilla',
  StationTarget: 'Estación',
  ExploreChoice: 'Explora',
  ConniveDiscard: 'Descarta por connive'
};

function genericChooseAsk(waiting: Raw, actions: Raw[], objects: Record<string, Raw>): Ask {
  const type = str(waiting.type);
  const copy = CHOOSE_COPY[type] ?? 'Decisión de Phase';
  const options: Choice[] = [];
  const cancel = actions.find((action) => /^(Cancel|Pass|Decline|No\b)/.test(str(action.type))) ?? null;

  // Las acciones «de la ventana» (no de una carta concreta) son las opciones.
  for (const action of actions) {
    const type2 = str(action.type);
    if (type2 === 'PassPriority') continue;
    const label = describeAction(action, objects);
    const cardId = cardOfAction(action, objects);
    if (!label && cardId === null) continue;
    options.push({
      label: label || objectName(objects, cardId),
      action,
      tone: options.length === 0 ? 'primary' : 'quiet',
      ...(cardId !== null ? { cardId } : {})
    });
  }
  if (!options.length) return { kind: 'idle' };
  return { kind: 'choose', prompt: copy, options: options.slice(0, 12), cancel };
}

/**
 * Ventanas que eligen cartas de una zona (biblioteca, cementerio, reveladas).
 * Phase publica la lista completa de ids en `waiting_for.data.cards`; la mesa
 * las muestra como cartas y el jugador toca las que quiere.
 */
const GALLERY: Record<string, string> = {
  SearchChoice: 'Busca en la biblioteca',
  DigChoice: 'Elige de las primeras cartas',
  RevealChoice: 'Elige una carta revelada',
  DiscardChoice: 'Descarta',
  ChooseFromZoneChoice: 'Elige de la zona',
  OutsideGameChoice: 'Elige fuera de la partida',
  ScryChoice: 'Ordena la mirada',
  SurveilChoice: 'Vigila',
  LibraryTopArrangement: 'Ordena la biblioteca',
  RevealUntilBottomOrder: 'Ordena las reveladas',
  DigBottomOrder: 'Ordena el fondo',
  LearnChoice: 'Aprende',
  ConniveDiscard: 'Descarta por connive',
  DiscardToHandSize: 'Descarta hasta la mano'
};

function galleryAsk(waiting: Raw, actions: Raw[]): Ask | null {
  const type = str(waiting.type);
  const prompt = GALLERY[type];
  if (!prompt) return null;
  const data = asRecord(waiting.data);
  const raw = asArray(data.cards ?? data.revealed ?? data.card_ids ?? data.objects ?? data.pool);
  let cards = raw.map((entry) => num(entry) ?? targetId(entry)).filter((id): id is number => id !== null);
  // Algunas ventanas (descartar hasta la mano, ordenar) no publican la lista:
  // publican una acción por carta. La mesa la reconstruye de ahí.
  if (!cards.length) {
    const perCard = actionsOfType(actions, 'SelectCards');
    const single = perCard
      .map((action) => asArray(asRecord(action.data).cards))
      .filter((list) => list.length === 1)
      .map((list) => num(list[0]))
      .filter((id): id is number => id !== null);
    if (single.length) cards = [...new Set(single)];
  }
  if (!cards.length) return null;
  const count = num(data.count) ?? 1;
  const selects = actionsOfType(actions, 'SelectCards');
  // Con varias cartas ya elegidas, la acción que las envía es la misma con la lista.
  const confirm = selects.find((action) => {
    const value = asArray(asRecord(action.data).cards);
    return value.length === count;
  }) ?? selects.find((action) => asArray(asRecord(action.data).cards).length > 0) ?? null;
  const cancel = actions.find((action) => /Cancel|Decline|Confirm/i.test(str(action.type))) ?? null;
  return {
    kind: 'gallery',
    prompt,
    cards,
    chosen: [],
    take: { min: Math.max(1, Math.min(count, cards.length)), max: Math.max(1, Math.min(count, cards.length)) },
    confirm,
    cancel,
    reveal: data.reveal !== false
  };
}

/** Nombre humano de una acción suelta (no de una carta). */
export function describeAction(action: Raw, objects: Record<string, Raw>): string {
  const type = str(action.type);
  const data = asRecord(action.data);
  const named = str(data.name) || str(data.choice_label) || str(data.label);
  if (named) return named;
  switch (type) {
    case 'ConfirmChoice':
    case 'ConfirmTargets':
    case 'ConfirmSelection':
      return 'Confirmar';
    case 'SelectCards': {
      const cards = asArray(data.cards).map((id) => objectName(objects, id));
      return cards.length ? cards.join(', ') : 'Estas cartas';
    }
    case 'DecideOptionalEffect':
      return data.accept === true ? 'Sí, aplica' : 'No';
    case 'MulliganDecision':
      return asRecord(data.choice).type === 'Keep' ? 'Conservar la mano' : 'Mulligan';
    case 'ChooseXValue':
      return `X = ${String(data.value ?? data.x ?? '?')}`;
    case 'SearchChoice':
    case 'DigChoice':
    case 'RevealChoice':
    case 'DiscardChoice':
      return objectName(objects, cardOfAction(action, objects) ?? -1) === 'Carta'
        ? 'Elegir'
        : objectName(objects, cardOfAction(action, objects) ?? -1);
    case 'ChooseTarget':
      return 'Este objetivo';
    case 'ChooseObjects':
    case 'ChooseObjectsSelection':
      return 'Estos objetos';
    case 'CancelCast':
    case 'Cancel':
      return 'Cancelar';
    default:
      break;
  }
  return '';
}

/**
 * Reparto de daño / contadores. Phase ya publica el total y los destinatarios;
 * la mesa los reparte con dos gestos (subir/bajar) y aquí se mantiene el estado.
 */
function distributeAsk(waiting: Raw, objects: Record<string, Raw>, live: Record<string, number>): Ask | null {
  const data = asRecord(waiting.data);
  const type = str(waiting.type);
  if (type === 'AssignCombatDamage') {
    const total = num(data.total_damage) ?? num(data.total) ?? 0;
    const entries = asArray(data.blockers ?? data.assignments ?? data.attackers).map((entry) => {
      const record = asRecord(entry);
      return num(record.id) ?? num(record.object_id) ?? num(entry);
    }).filter((id): id is number => id !== null);
    if (!entries.length) return null;
    return { kind: 'distribute', prompt: 'Reparte el daño de combate', total, entries, assignment: live };
  }
  if (type === 'AssignBlockerDamage') {
    const total = num(data.total_damage) ?? 0;
    const entries = asArray(data.attackers).map((entry) => num(pageNumber(entry))).filter((id): id is number => id !== null);
    if (!entries.length) return null;
    return { kind: 'distribute', prompt: 'Reparte el daño de la bloqueadora', total, entries, assignment: live };
  }
  return null;
}

function pageNumber(value: unknown): number | null {
  return num(value) ?? targetId(value);
}

/**
 * ¿A qué silla pertenece la ventana? Phase publica `player` en casi todas; la
 * prioridad, en cambio, es de `priority_player`. Si no se sabe, es nuestra.
 */
export function windowOwner(waiting: Raw, fallback: number): number {
  const type = str(waiting.type);
  const data = asRecord(waiting.data);
  if (type === 'Priority') return num(data.priority_player) ?? fallback;
  return num(data.player) ?? fallback;
}

/**
 * Lectura canónica de la ventana actual.
 * `selected` es el estado local (objetos marcados) para las ventanas que piden
 * una selección de varios pasos antes de enviar.
 */
export function readAsk(
  waiting: Raw,
  actions: Raw[],
  objects: Record<string, Raw>,
  live: Record<string, number> = {}
): Ask {
  const type = str(waiting.type);
  if (type === 'Priority' || type === 'GameOver' || !type) return { kind: 'idle' };
  // La mano inicial ya tiene sus dos gestos en la barra de acciones.
  if (type === 'MulliganDecision') return { kind: 'idle' };
  if (type === 'TargetSelection' || type === 'TriggerTargetSelection' || type === 'MultiTargetSelection') {
    return targetAsk(waiting, actions, objects);
  }
  if (type === 'AssignCombatDamage' || type === 'AssignBlockerDamage') {
    const ask = distributeAsk(waiting, objects, live);
    if (ask) return ask;
  }
  const gallery = galleryAsk(waiting, actions);
  if (gallery) return gallery;
  return genericChooseAsk(waiting, actions, objects);
}

/** ¿La ventana necesita que el jugador haga algo, o es sólo anuncio? */
export function needsPlayer(ask: Ask): boolean {
  return ask.kind !== 'idle';
}
