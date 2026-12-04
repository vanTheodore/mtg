/**
 * Laboratorio · escenas preparadas.
 *
 * El motor Phase sigue siendo la fuente de verdad del juego. Pero el laboratorio
 * tiene que poder mirar *estas* situaciones concretas —cinco objetos en la pila,
 * dos bloqueadoras sobre una atacante, daño repartido a mano— sin depender de
 * que una partida aleatoria llegue hasta ellas. Una escena es exactamente eso:
 *
 *  - los objetos y las cifras salen del catálogo que la aplicación ya publica
 *    (`static/data/catalog/packs/`): nombre, coste, tipo, texto y P/T reales;
 *  - la forma del snapshot es la del motor (`state` / `legal` / `stack` /
 *    `combat` / `events`), así que la mesa no tiene dos caminos de datos;
 *  - la ventana (`waiting_for`) y las acciones legales son las de la escena:
 *    nunca se ofrece una opción que la escena no contemple.
 *
 * Una escena **no es una partida**: no hay baraja, no hay azar y el avance está
 * guionizado. La mesa lo dice en voz baja («Escena · pila de cinco») para que
 * nadie confunda una composición preparada con una partida del motor.
 */

import type { Action, Snapshot } from './engine.ts';

type Obj = Record<string, unknown>;
type Raw = Record<string, unknown>;

const CATALOG_URLS = ['/data/catalog/packs/10e.json', '/data/catalog/packs/fixture.json'];

export type SceneId =
  | 'stack-five'
  | 'combat-multi'
  | 'damage-assignment'
  | 'board-dense'
  | 'search-and-optional'
  | 'hand-large'
  | 'official-compare';

export type SceneDef = {
  id: SceneId;
  title: string;
  /** Qué se está mirando, en una línea. */
  note: string;
  /** Cuántos pasos tiene el guion. */
  steps: number;
  /** Acciones que avanzan el guion desde un paso (si no, se usa `next`). */
  acts?: { step: number; type: string; to: number }[];
};

export const SCENES: SceneDef[] = [
  {
    id: 'stack-five',
    title: 'Pila de cinco',
    note: 'Respuestas encadenadas: quién resuelve primero y qué queda contrarrestado.',
    steps: 4,
    acts: [
      { step: 0, type: 'CastSpell', to: 1 },
      { step: 1, type: 'PassPriority', to: 2 },
      { step: 2, type: 'PassPriority', to: 3 },
      { step: 3, type: 'PassPriority', to: 0 }
    ]
  },
  {
    id: 'combat-multi',
    title: 'Combate con dos bloqueadoras',
    note: 'Dos bloqueadoras sobre una atacante, arrollar y una que no bloquea.',
    steps: 4,
    acts: [
      { step: 0, type: 'DeclareAttackers', to: 1 },
      { step: 1, type: 'DeclareBlockers', to: 2 },
      { step: 2, type: 'AssignCombatDamage', to: 3 },
      { step: 3, type: 'PassPriority', to: 0 }
    ]
  },
  {
    id: 'damage-assignment',
    title: 'Reparto manual de daño',
    note: 'La bloqueadora reparte 5 entre dos atacantes: todas las distribuciones legales.',
    steps: 3,
    acts: [
      { step: 0, type: 'AssignCombatDamage', to: 1 },
      { step: 1, type: 'PassPriority', to: 2 },
      { step: 2, type: 'PassPriority', to: 0 }
    ]
  },
  {
    id: 'board-dense',
    title: 'Tablero denso',
    note: 'Planeswalker, equipo, auras, contadores, giradas y maná abierto a los dos lados.',
    steps: 3,
    acts: [
      { step: 0, type: 'PassPriority', to: 1 },
      { step: 1, type: 'CastSpell', to: 2 },
      { step: 2, type: 'PassPriority', to: 0 }
    ]
  },
  {
    id: 'search-and-optional',
    title: 'Búsqueda y efecto opcional',
    note: 'La biblioteca se enseña como cartas; el «puedes» se pregunta sobre la mesa.',
    steps: 2,
    acts: [
      { step: 0, type: 'SelectCards', to: 1 },
      { step: 1, type: 'PassPriority', to: 0 }
    ]
  },
  {
    id: 'hand-large',
    title: 'Mano larga',
    note: 'Diez cartas en mano, mesa poblada y el maná por gastar: el abanico tiene que seguir eligiendo.',
    steps: 2,
    acts: [
      { step: 0, type: 'CastSpell', to: 1 },
      { step: 1, type: 'PassPriority', to: 0 }
    ]
  },
  {
    id: 'official-compare',
    title: 'Arte oficial · comparación',
    note: 'La misma mesa con arte oficial, tratamiento propio y relleno sin imagen.',
    steps: 3,
    acts: [
      { step: 0, type: 'PassPriority', to: 1 },
      { step: 1, type: 'PassPriority', to: 2 },
      { step: 2, type: 'PassPriority', to: 0 }
    ]
  }
];

const def = (id: SceneId): SceneDef => SCENES.find((scene) => scene.id === id) ?? SCENES[3];

/* ------------------------------------------------------------------ catálogo */

let catalog: Record<string, Raw> | null = null;
let loading: Promise<void> | null = null;

export async function loadCatalog(): Promise<void> {
  if (catalog) return;
  if (!loading) {
    loading = (async () => {
      const merged: Record<string, Raw> = {};
      for (const url of CATALOG_URLS) {
        try {
          const pack = (await (await fetch(url)).json()) as Record<string, Raw>;
          for (const [key, value] of Object.entries(pack)) merged[key.toLowerCase()] = value;
        } catch {
          /* un pack que no está no rompe la escena: se usa el otro */
        }
      }
      catalog = merged;
    })();
  }
  return loading;
}

/** P/T del catálogo llega como `{ type: 'Fixed', value }`; la mesa usa números. */
function num(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (value && typeof value === 'object' && typeof (value as { value?: unknown }).value === 'number') {
    return (value as { value: number }).value;
  }
  return null;
}

export type Place = {
  name: string;
  /** 0 = tú, 1 = rival. */
  controller?: number;
  owner?: number;
  tapped?: boolean;
  damage?: number;
  counters?: Record<string, number>;
  /** Añade palabras clave que la carta no imprime (el aura, el equipo). */
  keywords?: string[];
  /** Id del huésped al que está enganchada (aura / equipo). */
  attachedTo?: number;
  /** Fija P/T a mano sólo cuando la escena lo justifica (aura, +1/+1). */
  power?: number | null;
  toughness?: number | null;
  loyalty?: number | null;
  summoningSick?: boolean;
  /** Id reservado para nombrar el objeto desde la escena. */
  id?: number;
  transformed?: boolean;
  /** Una carta que aún no está en la mesa (la que está en la pila). */
  zone?: string;
};

let nextId = 1;

function makeObject(place: Place, index: number): Obj {
  const key = place.name.toLowerCase();
  const card = catalog?.[key] ?? {};
  const types = (card.card_type as Raw | undefined) ?? {};
  const power = place.power !== undefined ? place.power : num(card.power);
  const toughness = place.toughness !== undefined ? place.toughness : num(card.toughness);
  const loyalty = place.loyalty !== undefined ? place.loyalty : (card.loyalty != null ? Number(card.loyalty) : null);
  const printed = Array.isArray(card.keywords) ? (card.keywords as unknown[]) : [];
  const keywords = [...printed.map((k) => (typeof k === 'string' ? k : String((k as Raw).type ?? ''))), ...(place.keywords ?? [])]
    .filter((k, i, all) => k && all.indexOf(k) === i);
  return {
    id: place.id ?? nextId++,
    name: card.name ?? place.name,
    card_types: {
      supertypes: (types.supertypes as string[]) ?? [],
      core_types: (types.core_types as string[]) ?? [],
      subtypes: (types.subtypes as string[]) ?? []
    },
    mana_cost: card.mana_cost ?? { type: 'NoCost' },
    color: Array.isArray(card.color_identity) ? card.color_identity : (card.color as string[] | undefined) ?? [],
    power,
    toughness,
    loyalty,
    defense: null,
    oracle_text: card.oracle_text ?? '',
    keywords,
    controller: place.controller ?? 0,
    owner: place.owner ?? place.controller ?? 0,
    zone: place.zone ?? 'Battlefield',
    tapped: place.tapped === true,
    damage_marked: place.damage ?? 0,
    counters: place.counters ?? {},
    attachments: [] as number[],
    attached_to: place.attachedTo ?? null,
    summoning_sick: place.summoningSick === true,
    transformed: place.transformed === true,
    is_token: false,
    face_down: false,
    index
  };
}

type Board = { objects: Obj[]; byName: Map<string, Obj> };

function board(places: Place[]): Board {
  const objects = places.map(makeObject);
  const byName = new Map<string, Obj>();
  // Las cartas fuera de la mesa (pila, mano) no roban el nombre a las que sí están.
  for (const object of objects) {
    if (!byName.has(String(object.name)) || object.zone === 'Battlefield') byName.set(String(object.name), object);
  }
  for (const object of objects) {
    const host = object.attached_to;
    if (typeof host === 'number') {
      const parent = objects.find((o) => o.id === host);
      if (parent) (parent.attachments as number[]).push(Number(object.id));
    }
  }
  return { objects, byName };
}

const oid = (b: Board, name: string): number => Number(b.byName.get(name)?.id ?? 0);

/* --------------------------------------------------------------- snapshot */

type StackEntry = { id: number; source_id: number; controller: number; kind?: { type?: string } };

export type SceneStep = {
  waiting: string;
  data?: Raw;
  actions?: Action[];
  byObject?: Record<string, Action[]>;
  stack?: StackEntry[];
  events?: unknown[];
  /** Texto propio de la escena para la crónica. */
  note?: string;
};

function player(seat: number, life: number, over: Raw = {}): Raw {
  return {
    id: seat,
    life,
    hand: [] as number[],
    library_count: 24,
    graveyard: [] as number[],
    exile: [] as number[],
    is_eliminated: false,
    mana_pool: { total: 0, white: 0, blue: 0, black: 0, red: 0, green: 0, colorless: 0 },
    poison_counters: 0,
    energy: 0,
    lands_played_this_turn: seat === 0 ? 1 : 1,
    ...over
  };
}

function snapshot(b: Board, step: SceneStep, seat = 0): Snapshot {
  const objects: Record<string, Obj> = {};
  for (const object of b.objects) objects[String(object.id)] = object;
  const battlefield = b.objects.filter((o) => o.zone === 'Battlefield').map((o) => Number(o.id));
  return {
    ok: true,
    viewer: seat,
    revision: 1,
    seed: 0,
    outcome: null,
    state: {
      turn_number: 7,
      active_player: 0,
      priority_player: 0,
      phase: 'PreCombatMain',
      waiting_for: { type: step.waiting, data: step.data ?? {} },
      players: [player(0, 12), player(1, 9)],
      battlefield,
      stack: step.stack ?? [],
      objects,
      combat: null
    },
    derived: {},
    legal: {
      actions: step.actions ?? [],
      by_object: step.byObject ?? {},
      spell_costs: {}
    },
    events: step.events ?? [],
    auto_pass_recommended: false
  } as unknown as Snapshot;
}

const tap = (name: string): Action => ({ type: 'TapLandForMana', data: { object_id: name } });

/* ------------------------------------------------------------ escenas */

/**
 * Una mesa común: tierras agrupadas, criaturas con estados reales y arte que
 * existe en el catálogo de imágenes del laboratorio.
 */
function denseBoard(): Board {
  const b = board([
    // tu campo
    { name: 'Plains', controller: 0 }, { name: 'Plains', controller: 0 },
    { name: 'Forest', controller: 0 }, { name: 'Forest', controller: 0, tapped: true },
    { name: 'Serra Angel', controller: 0 },
    { name: 'Savannah Lions', controller: 0, damage: 1 },
    { name: 'Grizzly Bears', controller: 0, counters: { P1P1: 2 }, power: 4, toughness: 4 },
    { name: 'Blade Splicer', controller: 0, summoningSick: true },
    { name: 'Kalonian Tusker', controller: 0, keywords: ['Trample'] },
    { name: 'Rancor', controller: 0, attachedTo: 5, keywords: ['Trample'], power: 4, toughness: 2 },
    { name: 'Jace, the Mind Sculptor', controller: 0, loyalty: 4 },
    { name: 'Bonesplitter', controller: 0, attachedTo: 6 },
    // rival
    { name: 'Mountain', controller: 1 }, { name: 'Mountain', controller: 1 }, { name: 'Mountain', controller: 1, tapped: true },
    { name: 'Goblin Guide', controller: 1 },
    { name: 'Monastery Swiftspear', controller: 1, damage: 2 },
    { name: 'Goblin Chainwhirler', controller: 1, counters: { P1P1: 1 }, power: 4, toughness: 4 },
    { name: 'Fervent Champion', controller: 1 },
    { name: 'Leatherback Baloth', controller: 1, tapped: true }
  ]);
  return b;
}

function build(id: SceneId, step: number): Snapshot {
  nextId = 1;

  if (id === 'stack-five') {
    const b = board([
      { name: 'Island', controller: 0 }, { name: 'Island', controller: 0, tapped: true },
      { name: 'Island', controller: 0, tapped: true }, { name: 'Island', controller: 0 },
      { name: 'Jace, the Mind Sculptor', controller: 0, loyalty: 4 },
      { name: 'Serra Angel', controller: 0 },
      { name: 'Mountain', controller: 1 }, { name: 'Mountain', controller: 1, tapped: true },
      { name: 'Grizzly Bears', controller: 1 },
      // El aura que está en la pila existe como objeto, pero no en la mesa.
      { name: 'Rancor', controller: 0, zone: 'Stack' }
    ]);
    // La pila crece del fondo al tope: la última en entrar es la primera en resolverse.
    const bottom: StackEntry[] = [
      { id: 90, source_id: oid(b, 'Grizzly Bears'), controller: 1, kind: { type: 'Spell' } },
      { id: 91, source_id: oid(b, 'Serra Angel'), controller: 0, kind: { type: 'Spell' } },
      { id: 92, source_id: oid(b, 'Jace, the Mind Sculptor'), controller: 0, kind: { type: 'Spell' } },
      { id: 93, source_id: oid(b, 'Rancor'), controller: 0, kind: { type: 'Spell' } }
    ];
    const steps: SceneStep[] = [
      {
        waiting: 'Priority',
        data: { player: 0, priority_player: 0 },
        stack: bottom,
        actions: [
          { type: 'PassPriority', data: { player: 0 } },
          { type: 'CastSpell', data: { card_id: 999, object_id: 999 } }
        ],
        note: 'Cuatro objetos en la pila. Tienes una respuesta en la mano.'
      },
      {
        waiting: 'Priority',
        data: { player: 1, priority_player: 1 },
        // El rival responde: entra un quinto objeto por encima del tuyo.
        stack: [...bottom, { id: 94, source_id: oid(b, 'Grizzly Bears'), controller: 1, kind: { type: 'Spell' } }],
        note: 'El rival responde: su objeto resuelve antes que todo lo tuyo.'
      },
      {
        waiting: 'Priority',
        data: { player: 0, priority_player: 0 },
        stack: bottom.slice(0, 1),
        actions: [{ type: 'PassPriority', data: { player: 0 } }],
        events: [
          { type: 'StackResolved', data: { object_id: 92 } },
          { type: 'StackResolved', data: { object_id: 91 } }
        ],
        note: 'Se resolvieron las dos de arriba; queda la de abajo.'
      },
      {
        waiting: 'Priority',
        data: { player: 0, priority_player: 0 },
        stack: [],
        events: [{ type: 'ZoneChanged', data: { object_id: 90, from: 'Stack', to: 'Graveyard' } }],
        actions: [{ type: 'PassPriority', data: { player: 0 } }],
        note: 'Nadie más respondió: la criatura entró y la pila quedó vacía.'
      }
    ];
    return snapshot(b, steps[Math.min(step, steps.length - 1)]);
  }

  if (id === 'combat-multi') {
    const b = board([
      { name: 'Plains', controller: 0, tapped: true }, { name: 'Plains', controller: 0, tapped: true },
      { name: 'Forest', controller: 0, tapped: true },
      { name: 'Kalonian Tusker', controller: 0, keywords: ['Trample'] },
      { name: 'Serra Angel', controller: 0, keywords: ['Vigilance'], tapped: true },
      { name: 'Savannah Lions', controller: 0, summoningSick: true },
      { name: 'Forest', controller: 1, tapped: true }, { name: 'Mountain', controller: 1, tapped: true },
      { name: 'Grizzly Bears', controller: 1 },
      { name: 'Grizzly Bears', controller: 1 },
      { name: 'Goblin Guide', controller: 1, damage: 1 },
      { name: 'Mountain', controller: 1, tapped: true }
    ]);
    const tusker = oid(b, 'Kalonian Tusker');
    const angel = oid(b, 'Serra Angel');
    const bearsA = Number(b.byName.get('Grizzly Bears')?.id);
    const bear2 = b.objects.filter((o) => o.name === 'Grizzly Bears')[1];
    const goblin = oid(b, 'Goblin Guide');
    const validAttack = {
      [String(tusker)]: [{ type: 'Player', Player: 1 }],
      [String(angel)]: [{ type: 'Player', Player: 1 }]
    };
    const validBlock = {
      [String(bearsA)]: [tusker, angel],
      [String(bear2.id)]: [tusker, angel],
      [String(goblin)]: [tusker]
    };
    const combatAt = (blocked: boolean) => ({
      attackers: [
        { object_id: tusker, defending_player: 1, attack_target: { type: 'Player', Player: 1 }, blocked },
        { object_id: angel, defending_player: 1, attack_target: { type: 'Player', Player: 1 }, blocked: false }
      ],
      blocker_assignments: blocked ? { [String(tusker)]: [bearsA, bear2.id] } : {},
      blocker_to_attacker: blocked ? { [String(bearsA)]: [tusker], [String(bear2.id)]: [tusker] } : {}
    });
    const steps: SceneStep[] = [
      {
        waiting: 'DeclareAttackers',
        data: { player: 0, valid_attack_targets_by_attacker: validAttack },
        actions: [{ type: 'DeclareAttackers', data: { attacks: [], bands: [] } }],
        note: 'Vigilancia no gira; la criatura con prisa puede entrar ahora.'
      },
      {
        waiting: 'DeclareBlockers',
        data: { player: 1, valid_block_targets: validBlock },
        actions: [{ type: 'DeclareBlockers', data: { assignments: [] } }],
        note: 'Dos bloqueadoras eligen a la misma atacante: el reparto deja de ser obvio.'
      },
      {
        waiting: 'AssignCombatDamage',
        data: {
          player: 0,
          total_damage: 3,
          trample: true,
          blockers: [{ id: bearsA, object_id: bearsA }, { id: bear2.id, object_id: bear2.id }],
          trample_damage: 0
        },
        actions: [{ type: 'AssignCombatDamage', data: { assignments: [] } }],
        note: '3 de daño y arrollar: lo que sobrepase la resistencia pasa al jugador.'
      },
      {
        waiting: 'Priority',
        data: { player: 0, priority_player: 0 },
        actions: [{ type: 'PassPriority', data: { player: 0 } }],
        events: [
          { type: 'DamageDealt', data: { target: { Object: bearsA }, amount: 3 } },
          { type: 'DamageDealt', data: { target: { Object: bear2.id }, amount: 0 } },
          { type: 'LifeChanged', data: { player_id: 1, amount: -4 } }
        ],
        note: 'Daño simultáneo: la atacante y su bloqueadora se marcan a la vez.'
      }
    ];
    const stepDef = steps[Math.min(step, steps.length - 1)];
    const snap = snapshot(b, stepDef);
    const state = snap.state as unknown as Raw;
    if (stepDef.waiting !== 'Priority') state.combat = combatAt(step >= 2);
    if (step === 3) {
      // Marcas reales: la bloqueadora muere, la atacante queda tocada.
      const objects = state.objects as Record<string, Obj>;
      objects[String(bearsA)].zone = 'Graveyard';
      objects[String(angel)].damage_marked = 2;
    }
    return snap;
  }

  if (id === 'damage-assignment') {
    const b = board([
      { name: 'Forest', controller: 0, tapped: true }, { name: 'Plains', controller: 0, tapped: true },
      { name: 'Kalonian Tusker', controller: 0, counters: { P1P1: 2 }, power: 5, toughness: 5, keywords: ['Trample', 'Deathtouch'] },
      { name: 'Leatherback Baloth', controller: 0 },
      { name: 'Mountain', controller: 1 }, { name: 'Mountain', controller: 1, tapped: true },
      { name: 'Grizzly Bears', controller: 1, counters: { P1P1: 3 }, power: 5, toughness: 5 },
      { name: 'Goblin Guide', controller: 1, damage: 1 }
    ]);
    const brute = oid(b, 'Kalonian Tusker');
    const baloth = oid(b, 'Leatherback Baloth');
    const steps: SceneStep[] = [
      {
        waiting: 'AssignCombatDamage',
        data: {
          player: 0,
          total_damage: 5,
          trample: true,
          blockers: [{ id: oid(b, 'Grizzly Bears'), object_id: oid(b, 'Grizzly Bears') }, { id: oid(b, 'Goblin Guide'), object_id: oid(b, 'Goblin Guide') }]
        },
        actions: [{ type: 'AssignCombatDamage', data: { assignments: [] } }],
        note: '9 de daño entre dos bloqueadoras; toque mortal cambia lo que hace falta.'
      },
      {
        waiting: 'AssignBlockerDamage',
        data: { player: 0, total_damage: 5, attackers: [brute, baloth] },
        actions: [{ type: 'AssignBlockerDamage', data: { assignments: [] } }],
        note: 'La bloqueadora reparte su daño entre las dos atacantes.'
      },
      {
        waiting: 'Priority',
        data: { player: 0, priority_player: 0 },
        actions: [{ type: 'PassPriority', data: { player: 0 } }],
        events: [{ type: 'DamageDealt', data: { target: { Object: baloth }, amount: 5 } }],
        note: 'Repartido a mano, el daño se marca tal como se asignó.'
      }
    ];
    const snap = snapshot(b, steps[Math.min(step, steps.length - 1)]);
    const state = snap.state as unknown as Raw;
    const bears = oid(b, 'Grizzly Bears');
    const guide = oid(b, 'Goblin Guide');
    if (step < 2) {
      // La atacante es mía y la bloquean dos: el reparto empieza por el orden
      // de asignación, no por un número ya decidido.
      state.combat = {
        attackers: [{ object_id: brute, defending_player: 1, attack_target: { type: 'Player', Player: 1 }, blocked: true }],
        blocker_assignments: { [String(brute)]: [bears, guide] },
        blocker_to_attacker: { [String(bears)]: [brute], [String(guide)]: [brute] }
      };
    }
    return snap;
  }

  if (id === 'search-and-optional') {
    const b = board([
      { name: 'Plains', controller: 0 }, { name: 'Plains', controller: 0, tapped: true },
      { name: 'Forest', controller: 0 }, { name: 'Grizzly Bears', controller: 0 },
      { name: 'Serra Angel', controller: 0 },
      { name: 'Mountain', controller: 1 }, { name: 'Goblin Guide', controller: 1 }
    ]);
    const library = ['Kalonian Tusker', 'Leatherback Baloth', 'Charging Paladin', 'Blade Splicer', 'Glorious Anthem'];
    const steps: SceneStep[] = [
      {
        waiting: 'SearchChoice',
        data: { player: 0, cards: library.map((_, i) => 500 + i), count: 1 },
        actions: library.map((name, i) => ({ type: 'SelectCards', data: { cards: [500 + i], name } }) as Action),
        note: 'Buscar no es una lista: es la biblioteca puesta sobre la mesa.'
      },
      {
        waiting: 'OptionalEffectChoice',
        data: { player: 0, source_id: oid(b, 'Serra Angel') },
        actions: [
          { type: 'DecideOptionalEffect', data: { accept: true, name: 'Sí, aplica' } },
          { type: 'DecideOptionalEffect', data: { accept: false, name: 'No' } }
        ] as Action[],
        byObject: { [String(oid(b, 'Serra Angel'))]: [{ type: 'DecideOptionalEffect', data: { accept: true } }] },
        note: '«Puedes» es una pregunta: se responde sobre la carta que la hace.'
      }
    ];
    const stepDef = steps[Math.min(step, steps.length - 1)];
    const snap = snapshot(b, stepDef);
    const state = snap.state as unknown as Raw;
    // La biblioteca se publica como objetos reales: la galería dibuja cartas.
    const objects = state.objects as Record<string, Obj>;
    const players = state.players as Raw[];
    library.forEach((name, i) => {
      const card = catalog?.[name.toLowerCase()] ?? { name };
      objects[String(500 + i)] = {
        ...makeObject({ name, id: 500 + i }, 100 + i),
        zone: 'Library',
        controller: 0,
        name: (card.name as string) ?? name
      };
      (players[0].library_count as number);
    });
    players[0].library_count = library.length;
    return snap;
  }

  if (id === 'hand-large') {
    const b = denseBoard();
    const hand = ['Serra Angel', 'Giant Growth', 'Rancor', 'Swords to Plowshares', 'Charging Paladin', 'Blade Splicer', 'Glorious Anthem', 'Kalonian Tusker', 'Plains', 'Savannah Lions'];
    const steps: SceneStep[] = [
      {
        waiting: 'Priority',
        data: { player: 0, priority_player: 0 },
        actions: [{ type: 'PassPriority', data: { player: 0 } }],
        note: 'Mano de diez con la mesa ya poblada.'
      },
      {
        waiting: 'Priority',
        data: { player: 0, priority_player: 0 },
        actions: [{ type: 'PassPriority', data: { player: 0 } }],
        note: 'Mano completa y prioridad abierta.'
      }
    ];
    const snap = snapshot(b, steps[Math.min(step, steps.length - 1)]);
    const state = snap.state as unknown as Raw;
    const objects = state.objects as Record<string, Obj>;
    const players = state.players as Raw[];
    const ids: number[] = [];
    hand.forEach((name, i) => {
      const card = makeObject({ name, id: 800 + i }, 200 + i);
      objects[String(800 + i)] = { ...card, zone: 'Hand', controller: 0 };
      ids.push(800 + i);
    });
    players[0].hand = ids;
    return snap;
  }

  if (id === 'official-compare') {
    const b = denseBoard();
    const steps: SceneStep[] = [
      { waiting: 'Priority', data: { player: 0, priority_player: 0 }, actions: [{ type: 'PassPriority', data: { player: 0 } }], note: 'Arte de estudio: sólo cuando no hay oficial.' },
      { waiting: 'Priority', data: { player: 0, priority_player: 0 }, actions: [{ type: 'PassPriority', data: { player: 0 } }], note: 'Tratamiento propio sobre la misma ilustración.' },
      { waiting: 'Priority', data: { player: 0, priority_player: 0 }, actions: [{ type: 'PassPriority', data: { player: 0 } }], note: 'Sin imagen: la carta sigue siendo legible.' }
    ];
    return snapshot(b, steps[Math.min(step, steps.length - 1)]);
  }

  // board-dense
  const b = denseBoard();
  const steps: SceneStep[] = [
    {
      waiting: 'Priority',
      data: { player: 0, priority_player: 0 },
      actions: [{ type: 'PassPriority', data: { player: 0 } }, tap('Plains')],
      byObject: {
        [String(b.byName.get('Plains')?.id)]: [{ type: 'TapLandForMana', data: { mana: 'White' } }],
        [String(oid(b, 'Jace, the Mind Sculptor'))]: [{ type: 'ActivateAbility', data: { ability_index: 1 } }]
      },
      note: 'Tablero denso con el maná todavía abierto.'
    },
    {
      waiting: 'Priority',
      data: { player: 0, priority_player: 0 },
      stack: [{ id: 70, source_id: oid(b, 'Rancor'), controller: 0, kind: { type: 'Spell' } }],
      actions: [{ type: 'PassPriority', data: { player: 0 } }],
      note: 'Un aura en la pila: su objetivo ya está enganchado en la mesa.'
    },
    {
      waiting: 'Priority',
      data: { player: 0, priority_player: 0 },
      events: [{ type: 'ZoneChanged', data: { object_id: 70, from: 'Stack', to: 'Battlefield' } }],
      actions: [{ type: 'PassPriority', data: { player: 0 } }],
      note: 'Resuelta: el aura se cuelga de su huésped, no ocupa sitio propio.'
    }
  ];
  const snap = snapshot(b, steps[Math.min(step, steps.length - 1)]);
  return snap;
}

/** Snapshot de una escena en un paso concreto. */
export function sceneSnapshot(scene: SceneId, step: number): Snapshot {
  return build(scene, step);
}

/** Paso siguiente al enviar una acción, según el guion de la escena. */
export function nextStep(scene: SceneId, step: number, action: Action): { step: number; ok: boolean; note?: string } {
  const definition = def(scene);
  if (step >= definition.steps - 1) return { step: 0, ok: true };
  const rule = definition.acts?.find((entry) => entry.step === step);
  if (rule) {
    if (rule.type !== action.type) {
      return { step, ok: false, note: 'La escena no contempla esa acción en este paso.' };
    }
    return { step: rule.to, ok: true };
  }
  return { step: step + 1, ok: true };
}
