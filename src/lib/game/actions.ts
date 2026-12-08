import type { GameAction, GameObject } from '#lib/engine/types.ts';

import { paymentModeOf } from './interaction.ts';

const LABELS: Record<string, string> = {
  PassPriority: 'Pasar prioridad',
  PlayLand: 'Jugar tierra',
  CastSpell: 'Lanzar hechizo',
  DeclareAttackers: 'Declarar atacantes',
  DeclareBlockers: 'Declarar bloqueadoras',
  MulliganDecision: 'Decisión de mulligan',
  ChooseOption: 'Elegir opción',
  ActivateAbility: 'Activar habilidad',
  TapLandForMana: 'Girar tierra para maná',
  ActivateManaSource: 'Activar fuente de maná',
  SelectTargets: 'Elegir objetivos',
  ChooseTarget: 'Elegir objetivo',
  ChooseReplacement: 'Elegir efecto de reemplazo',
  PayManaAbilityMana: 'Pagar maná',
  Equip: 'Equipar',
  Foretell: 'Predecir',
  ChooseModalFace: 'Elegir cara',
  ChooseAlternativeCast: 'Elegir coste alternativo',
  ChooseCastingVariant: 'Elegir variante de lanzamiento',
  ChoosePermanentTypeSlot: 'Elegir ranura de tipo',
  RespondToSpliceOffer: 'Empalmar',
  ChooseMutateMergeSide: 'Elegir lado de la mutación',
  CipherEncode: 'Cifrar',
  OrderCostReductions: 'Elegir orden de reducción',
  ChooseResolutionOptionalPaymentBranch: 'Elegir pago opcional',
  ChooseGiftRecipient: 'Elegir destinatario',
  ChooseTopOrBottom: 'Elegir posición en la biblioteca',
  ChooseClashOpponent: 'Elegir oponente del choque',
  SubmitSideboard: 'Entregar el mazo',
  ChoosePlayDraw: 'Elegir jugar o robar',
  // UP-139 (Phase 0.138.0): las dos superficies nuevas del pin.
  ArrangeLibraryTop: 'Ordenar la biblioteca',
  ChooseDrawStepPlayer: 'Elegir quién roba primero'
};

function actionObjectId(action: GameAction): number | undefined {
  const data = action.data ?? {};
  const selection = data.selection as { source?: { object_id?: number } } | undefined;
  const id = data.object_id ?? data.source_id ?? selection?.source?.object_id;
  return typeof id === 'number' ? id : undefined;
}

export function describeAction(action: GameAction, objects: Record<string, GameObject> = {}): string {
  const base = LABELS[action.type] ?? 'Elegir opción disponible';
  const data = action.data ?? {};
  if (action.type === 'PrecastCopyShortcut') {
    const response = data.response as { type?: string; data?: { breakpoint_id?: number } } | undefined;
    if (response?.type === 'Propose') return 'Proponer el atajo';
    if (response?.type === 'Decline') return 'Rechazar el atajo';
    if (response?.type === 'Accept') return 'Aceptar el atajo';
    if (response?.type === 'Shorten' && typeof response.data?.breakpoint_id === 'number') return `Acortar en el punto ${response.data.breakpoint_id}`;
  }
  if (action.type === 'MulliganDecision') {
    const choice = mulliganChoice(action);
    if (choice === 'Keep') return 'Conservar mano';
    if (choice === 'Mulligan') return 'Hacer mulligan';
    if (choice === 'FreeReveal') return 'Revelar y robar de nuevo';
    return 'Usar Serum Powder';
  }
  const id = actionObjectId(action);
  const obj = id !== undefined ? objects[String(id)] : undefined;
  if (action.type === 'TapLandForMana' || action.type === 'ActivateManaSource') {
    return obj ? `Activar ${obj.name} para producir maná` : base;
  }
  if (obj && (action.type === 'PlayLand' || action.type === 'CastSpell' || action.type === 'ActivateAbility' || action.type === 'Equip' || action.type === 'Foretell')) {
    if (action.type === 'CastSpell') {
      const mode = paymentModeOf(data.payment_mode);
      const targets = Array.isArray(data.targets) && data.targets.length ? ` · ${data.targets.length} objetivo(s)` : '';
      return `Lanzar ${obj.name}${targets} · ${mode === 'Manual' ? 'pago manual' : 'pago automático'}`;
    }
    if (action.type === 'ActivateAbility' && paymentModeOf(data.payment_mode) === 'Manual') return `${base}: ${obj.name} · pago manual`;
    return `${base}: ${obj.name}`;
  }
  if (action.type === 'DeclareAttackers' && Array.isArray(data.attacks)) {
    const names = data.attacks.map((a) => {
      const oid = Array.isArray(a) ? a[0] : (a as { object_id?: number }).object_id;
      return objects[String(oid)]?.name;
    }).filter(Boolean);
    if (names.length === data.attacks.length && names.length) return `Atacar con ${names.join(', ')}`;
    return data.attacks.length ? `Atacar con ${data.attacks.length} criatura${data.attacks.length === 1 ? '' : 's'}` : 'No atacar';
  }
  if (action.type === 'DeclareBlockers' && Array.isArray(data.assignments)) {
    if (!data.assignments.length) return 'No bloquear';
    const pairs = data.assignments.map((pair) => {
      const [blocker, attacker] = Array.isArray(pair) ? pair : [undefined, undefined];
      const b = objects[String(blocker)]?.name; const a = objects[String(attacker)]?.name;
      return b && a ? `${b} bloquea a ${a}` : null;
    }).filter(Boolean);
    return pairs.length === data.assignments.length ? pairs.join(' · ') : `Bloquear (${data.assignments.length} asignación${data.assignments.length === 1 ? '' : 'es'})`;
  }
  if (action.type === 'SelectTargets' && Array.isArray(data.targets)) return `Elegir ${data.targets.length} objetivo(s)`;
  if (action.type === 'ChooseTarget') return data.target ? 'Confirmar objetivo' : 'Sin objetivo';
  if (action.type === 'CancelCast') return 'Cancelar lanzamiento';
  if (action.type === 'DecideOptionalCost') {
    const index = action.data?.index;
    return typeof index === 'number' ? `Elegir la opción ${index + 1} del coste` : 'Elegir opción de coste';
  }
  if (action.type === 'UntapLandForMana') return `Deshacer maná de ${obj?.name ?? 'la fuente'}`;
  if (action.type === 'BackToManaPayment') return 'Volver al pago';
  if (action.type === 'PayManaAbilityMana' || action.type === 'ChooseManaColor') {
    const colors: Record<string, string> = { White: 'blanco', Blue: 'azul', Black: 'negro', Red: 'rojo', Green: 'verde', Colorless: 'incoloro' };
    const value = data.payment ?? data.choice;
    const values = Array.isArray(value) ? value : [value];
    const names = values.map((v) => typeof v === 'string' ? colors[v] ?? v : v && typeof v === 'object' && 'type' in v ? colors[String(v.type)] ?? String(v.type) : '').filter(Boolean);
    return names.length ? `Pagar con ${names.join(' + ')}` : 'Elegir producción de maná';
  }
  if (action.type === 'ChooseReplacement') return `Elegir efecto ${Number(data.index ?? 0) + 1}`;
  if (action.type === 'ChooseMutateMergeSide') {
    if (data.side === 'Top') return 'Poner encima';
    if (data.side === 'Bottom') return 'Poner debajo';
    return base;
  }
  if (action.type === 'CipherEncode') {
    if (data.creature === null || data.creature === undefined) return 'No cifrar';
    const host = typeof data.creature === 'number' ? objects[String(data.creature)] : undefined;
    return host?.name ? `Cifrar en ${host.name}` : base;
  }
  if (action.type === 'ChooseResolutionOptionalPaymentBranch') {
    const choice = data.choice as { type?: string; data?: { index?: number } } | undefined;
    if (choice?.type === 'Decline') return 'No pagar';
    if (choice?.type === 'Pay' && typeof choice.data?.index === 'number') return `Pagar índice ${choice.data.index}`;
    return base;
  }
  if (action.type === 'ChooseGiftRecipient') {
    const opponent = data.opponent;
    return typeof opponent === 'number' ? `Elegir al Jugador ${opponent + 1}` : base;
  }
  if (action.type === 'ChooseDrawStepPlayer') {
    // UP-139: el motor publica una acción por candidato; la etiqueta nombra al
    // candidato para que la lista legal genérica siga siendo distinguible.
    const player = data.player;
    return typeof player === 'number' ? `Elegir al Jugador ${player + 1}` : base;
  }
  if (action.type === 'ChoosePlayDraw') {
    if (data.play_first === true) return 'Jugar primero';
    if (data.play_first === false) return 'Robar primero';
    return base;
  }
  if (action.type === 'SubmitSideboard') {
    const main = Array.isArray(data.main) ? data.main.length : 0;
    const side = Array.isArray(data.sideboard) ? data.sideboard.length : 0;
    return main === 0 && side === 0 ? base : `Entregar ${main + side} entradas de mazo`;
  }
  if (action.type === 'ChooseClashOpponent') {
    const opponent = data.opponent;
    return typeof opponent === 'number' ? `Chocar con el Jugador ${opponent + 1}` : base;
  }
  if (action.type === 'ChooseTopOrBottom') {
    if (data.top === true) return 'Arriba de la biblioteca';
    if (data.top === false) return 'Abajo de la biblioteca';
    return base;
  }
  return base;
}

export function actionsForObject(byObject: Record<string, GameAction[]>, id: number): GameAction[] {
  return byObject[String(id)] ?? [];
}

/** Keep the safest, most common decision visible without scrolling. */
export function mulliganChoice(action: GameAction): string | undefined {
  const choice = action.data?.choice;
  if (typeof choice === 'string') return choice;
  if (choice && typeof choice === 'object' && 'type' in choice) return String((choice as { type: unknown }).type);
  return undefined;
}

export function isKeepHand(action: GameAction): boolean {
  return action.type === 'MulliganDecision' && mulliganChoice(action) === 'Keep';
}

export function actionPriority(action: GameAction): number {
  if (action.type === 'PassPriority') return 0;
  if (isKeepHand(action)) return 0;
  if (action.type === 'PlayLand') return 1;
  if (action.type === 'CastSpell') return 2;
  if (action.type === 'DeclareAttackers' || action.type === 'DeclareBlockers') return 2;
  if (action.type === 'TapLandForMana' || action.type === 'ActivateManaSource') return 1;
  return 3;
}

export function isPassPriority(action: GameAction): boolean {
  return action.type === 'PassPriority';
}

const PHASE_GUIDE: Record<string, string> = {
  Untap: 'Se enderezan tus permanentes.',
  Upkeep: 'Mantenimiento: resuelve habilidades o pasa prioridad.',
  Draw: 'Robas carta. Después podrás jugar tierras y hechizos.',
  PreCombatMain: 'Fase principal: juega una tierra, gira tierras para maná y lanza hechizos.',
  BeginCombat: 'Inicio de combate: puedes responder antes de declarar atacantes.',
  DeclareAttackers: 'Declara qué criaturas atacan, o pasa para no atacar.',
  DeclareBlockers: 'Declara bloqueadoras para las criaturas atacantes, o pasa.',
  CombatDamage: 'Se asigna y resuelve el daño de combate.',
  EndCombat: 'Fin de combate: últimas respuestas antes de la fase principal.',
  PostCombatMain: 'Fase principal posterior: puedes lanzar hechizos si te queda maná.',
  End: 'Final del turno: responde o pasa.',
  Cleanup: 'Limpieza: se descartan cartas y termina el turno.'
};

export function decisionGuide(waitingType: string | undefined, phase: string | undefined, priorityPlayer: number | undefined): string {
  switch (waitingType) {
    case 'MulliganDecision': return '¿Conservas esta mano o haces mulligan?';
    case 'TargetSelection': case 'TriggerTargetSelection': return 'Elige los objetivos resaltados del hechizo o habilidad.';
    case 'SelectTargets': return 'Elige los objetivos del hechizo o habilidad.';
    case 'ChooseTarget': return 'Elige un objetivo válido.';
    case 'ManaPayment': case 'ManaAbilityManaPayment': case 'ManaSourceSelection': return 'Produce maná con las fuentes resaltadas y confirma el pago.';
    case 'PayManaAbilityMana': case 'ChooseManaColor': return 'Elige qué maná producir o gastar.';
    case 'ChooseReplacement': return 'Varios efectos de reemplazo aplican; elige el orden.';
    case 'StationTarget': return 'Gira una criatura tuya: la nave carga con su fuerza.';
    case 'MultiTargetSelection': return 'Elige los objetivos del hechizo o habilidad.';
    case 'DistributeAmong': return 'Reparte la cantidad entre los objetivos: no puede sobrar ni faltar.';
    case 'MoveCountersDistribution': return 'Elige cuántos contadores se mueven y a qué permanentes.';
    case 'RetargetChoice': return 'Cambia los objetivos de un hechizo que ya está en la pila.';
    case 'ChooseObjectsSelection': return 'Elige los permanentes que el efecto tratará como «esos»; no son objetivos.';
    case 'ProliferateChoice': return 'Elige quién ya lleva contadores: cada uno recibe otro de cada clase.';
    case 'TimeTravelChoice': return 'Quita o pon contadores de tiempo: primero una mitad, después la otra.';
    case 'CategoryChoice': return 'Conserva un permanente de cada tipo: el resto se sacrifica.';
    case 'EachPlayerCopyChosenSelection': return 'Elige en orden: la primera criatura se copia, la segunda escala la copia.';
    case 'KeepWithinTotalPowerChoice': return 'Conserva criaturas hasta un tope de fuerza: el resto se sacrifica.';
    case 'KeepExactPermanentsChoice': return 'Conserva los permanentes que pide el motor: el resto se sacrifica.';
    case 'RemoveCountersChoice': return 'Quita contadores de un permanente hasta el tope que publique el motor.';
    case 'CopyRetarget': return 'Elige los objetivos de una copia: cada ranura, una respuesta; las demás pueden quedarse.';
    case 'VoteChoice': return 'Emite tu voto: el recuento se aplica cuando hayan votado todos.';
    case 'ExploreChoice': return 'Elige qué permanente explora ahora: el orden lo decides tú.';
    case 'SeparatePilesChooseOpponent': return 'Elige qué oponente separa los objetos en dos montones.';
    case 'SeparatePilesPartition': return 'Separa en dos montones: el otro se queda con lo que dejes fuera.';
    case 'SeparatePilesChoice': return 'Elige un montón: el elegido recibe el efecto.';
    case 'MiracleReveal': return 'Revela la primera carta que robaste y lánzala por su coste de milagro, o déjala en la mano.';
    case 'CastOffer': return 'Puedes lanzar esta carta durante la resolución: elige si la lanzas o qué haces con ella.';
    case 'MeldPairChoice': return 'Elige qué mitad se fusiona: Phase nombra las dos cartas y el resultado.';
    case 'MeldAttackTargetChoice': return 'La carta fusionada entra atacando: elige a quién.';
    case 'EntryAttackTargetChoice': return 'El permanente entra atacando: elige a quién.';
    case 'ReplacementChoice': return 'Un reemplazo cambia el suceso antes de que ocurra: elige cuál se aplica.';
    case 'CopyTargetChoice': return 'Una copia entra en el campo: elige el permanente que copia.';
    case 'ResolveAllConsent': return 'La mesa propone resolver todo: tu asiento decide si autoriza o sigue paso a paso.';
    case 'UntapChoice': return 'Puedes no enderezar este permanente: elige si se endereza o se queda girado.';
    case 'ChooseUntapSubset': return 'Un tope limita cuántos permanentes se enderezan: elige cuáles.';
    case 'ExertChoice': return 'Puedes exertar esta criatura al atacar: no se endereza en tu próximo paso de enderezar.';
    case 'EnlistChoice': return 'Puedes girar una criatura para alistar al atacante, o rechazarlo.';
    case 'PayCost': return 'Un coste se paga eligiendo objetos de los que publica el motor.';
    case 'PhyrexianPayment': return 'El maná frigio se paga con maná de su color o con 2 vidas por símbolo.';
    case 'CombatTaxPayment': return 'Un impuesto de combate ya fijado por el motor: pagas el total o la declaración se descarta entera.';
    case 'OptionalCostChoice': return 'Un coste adicional del lanzamiento: pagas lo que publica el motor, o eliges una alternativa si hay que pagar exactamente una.';
    case 'DefilerPayment': return 'Puedes pagar vidas para reducir el coste de maná. El motor ya fijó las vidas y el descuento.';
    case 'ChooseFromZoneChoice': return 'Elige cartas del conjunto que publica el motor: ni una más, ni un tipo que no quepa.';
    case 'ModalFaceChoice': return 'Elige qué cara jugar o lanzar. Sólo aparecen las caras que el motor todavía ofrece.';
    case 'AlternativeCastChoice': return 'Paga el coste impreso o el alternativo que publicó el motor. La palabra clave no cambia el sobre.';
    case 'CastingVariantChoice': return 'Más de un permiso vale para este hechizo: elige el índice que publicó el motor.';
    case 'ChoosePermanentTypeSlot': return 'Esta carta consume un espacio de tipo de los que publicó el motor.';
    case 'SpliceOffer': return 'Puedes empalmar una carta de las que publicó el motor, o no empalmar.';
    case 'MutateMergeChoice': return 'El hechizo que muta se fusiona con el objetivo: elige el lado que publicó el motor.';
    case 'CipherEncodeChoice': return 'Puedes cifrar esta carta en una criatura de las que publicó el motor.';
    case 'OrderCostReductions': return 'Varias reducciones fijan totales distintos: elige el que publicó el motor. Esta mesa no reordena.';
    case 'ResolutionOptionalPaymentChoice': return 'Puedes pagar una rama de las que publicó el motor, o no pagar si el cable lo ofrece.';
    case 'ChooseGiftRecipient': return 'Eliges un oponente de los que publicó el motor: el destinatario del regalo, o a quién afecta el coste.';
    case 'TopOrBottomChoice': return 'Eliges arriba o abajo de la biblioteca. Arriba es la posición que ya fijó el efecto; abajo es el fondo.';
    case 'ClashChooseOpponent': return 'Eliges con qué oponente chocar. Los candidatos son los que publicó el motor; no se reordenan.';
    case 'ClashCardPlacement': return 'Colocas la carta revelada del choque arriba o abajo. Las colocaciones se aplican juntas al final.';
    case 'BetweenGamesSideboard': return 'Entregas el mazo principal y el banquillo. Los límites son los del formato que publicó el motor.';
    case 'BetweenGamesChoosePlayDraw': return 'El jugador designado decide si empieza la próxima partida o la empieza el otro.';
    case 'DeclareAttackers': return 'Elige qué criaturas atacan y a quién.';
    case 'DeclareBlockers': return 'Asigna cada bloqueadora a una atacante.';
    case 'GameOver': return 'La partida terminó.';
    case 'Priority': return PHASE_GUIDE[phase ?? ''] ?? `Prioridad del Jugador ${(priorityPlayer ?? 0) + 1}: juega cartas, activa habilidades o pasa.`;
    default: return waitingType ? 'Hay una decisión pendiente. Elige una de las opciones disponibles.' : 'Selecciona una carta para ver sus opciones.';
  }
}
