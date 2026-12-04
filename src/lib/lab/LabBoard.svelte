<script lang="ts">
  /**
   * Laboratorio · tablero.
   *
   * Composición propia: la mesa es el fondo, las cartas están encima y los
   * controles son tres cosas (pasar, confirmar, elegir). Todo lo que se ve
   * viene de un snapshot real de Phase; nada se inventa.
   */
  import { onMount, tick } from 'svelte';
  import { lab } from './lab.svelte.ts';
  import { SCENES } from './scenes.ts';
  import { artFor, isCreature, isLand, pipsOf, typeLine } from './cards.ts';
  import CardFace from './CardFace.svelte';
  import type { Action } from './engine.ts';
  import { flash, rememberRect } from './feedback.svelte.ts';
  import { voices } from './sound.ts';
  import { describeAction, objectName, targetId } from './windows.ts';

  const PHASES = [
    ['Untap', 'Enderezar'], ['Upkeep', 'Mantenimiento'], ['Draw', 'Robo'],
    ['PreCombatMain', 'Principal'], ['BeginCombat', 'Combate'], ['DeclareAttackers', 'Atacantes'],
    ['DeclareBlockers', 'Bloqueo'], ['CombatDamage', 'Daño'], ['EndCombat', 'Fin combate'],
    ['PostCombatMain', 'Principal'], ['End', 'Final'], ['Cleanup', 'Limpieza']
  ] as const;

  const PHASE_COPY: Record<string, string> = {
    Untap: 'Enderezar', Upkeep: 'Mantenimiento', Draw: 'Robo',
    PreCombatMain: 'Fase principal', BeginCombat: 'Inicio del combate',
    DeclareAttackers: 'Declarar atacantes', DeclareBlockers: 'Declarar bloqueadoras',
    CombatDamage: 'Daño de combate', EndCombat: 'Fin del combate',
    PostCombatMain: 'Fase principal posterior', End: 'Paso final', Cleanup: 'Limpieza'
  };

  const snap = $derived(lab.snapshot);
  const waiting = $derived(lab.waiting);
  // La ventana pertenece a una silla concreta: la prioridad no siempre coincide
  // con quién tiene que elegir (mano inicial, objetivos, bloqueo).
  const mine = $derived(waiting === 'Priority' ? lab.priority : lab.owner === lab.me);
  const attackers = $derived(new Set((lab.combat?.attackers ?? []).map((a) => a.object_id)));
  /** Cuántas criaturas marchan ahora mismo (declaradas o en borrador). */
  const marching = $derived(
    new Set([...(lab.combat?.attackers ?? []).map((a) => a.object_id), ...Object.keys(lab.attacks).map(Number)])
  );
  const blockers = $derived(new Set(Object.keys(lab.combat?.blocker_to_attacker ?? {}).map(Number)));

  /** Un objeto es accionable si Phase publica alguna acción para él. */
  const actable = $derived.by(() => {
    const byObject = snap?.legal.by_object ?? {};
    const set = new Set<number>();
    for (const id of Object.keys(byObject)) if (byObject[id].length) set.add(Number(id));
    return set;
  });

  /**
   * Candidatas de la ventana de combate. Phase no publica estas cartas en
   * `legal.by_object`: las publica como claves de `valid_attack_targets_by_attacker`
   * / `valid_block_targets`. La mesa tiene que encenderlas igual que un objetivo.
   */
  const candidates = $derived.by(() => {
    const set = new Set<number>();
    const type = snap?.state.waiting_for.type;
    const data = (snap?.state.waiting_for.data ?? {}) as Record<string, unknown>;
    const source = type === 'DeclareAttackers' ? data.valid_attack_targets_by_attacker
      : type === 'DeclareBlockers' ? data.valid_block_targets : null;
    if (!source) return set;
    for (const [id, targets] of Object.entries(source as Record<string, unknown[]>)) {
      if (!Array.isArray(targets) || targets.length === 0) continue;
      const object = lab.objects[id];
      if (!object || object.controller !== lab.me) continue;
      if (type === 'DeclareAttackers' && object.tapped === true) continue;
      set.add(Number(id));
    }
    return set;
  });

  /** ¿Esta carta puede entrar en el combate que se está declarando? */
  function isCandidate(id: number): boolean {
    return candidates.has(id);
  }

  /** Objetivos que Phase acepta ahora mismo, para resaltar la mesa. */
  const targetable = $derived.by(() => {
    const set = new Set<number>();
    for (const action of snap?.legal.actions ?? []) {
      if (action.type !== 'ChooseTarget') continue;
      const target = action.data?.target as { Object?: number } | null | undefined;
      if (target && typeof target === 'object' && typeof target.Object === 'number') set.add(target.Object);
    }
    return set;
  });

  /**
   * Posibilidades abiertas ahora mismo, sin esconder nada tras un botón. Las
   * fuentes de maná del mismo tipo se leen como una sola fila: seis tierras
   * iguales no son seis decisiones.
   */
  let openLedger = $state<string[]>([]);
  const openActions = $derived.by(() => {
    const byObject = snap?.legal.by_object ?? {};
    const groups = new Map<string, { id: string; name: string; cards: string[]; actions: Action[] }>();
    for (const [id, list] of Object.entries(byObject)) {
      for (const action of list) {
        const kind = action.type;
        if (kind === 'PassPriority') continue;
        const plant = kind === 'TapLandForMana' || kind === 'ActivateManaAbility';
        const key = plant ? 'maná' : `${kind}-${action.data?.target ? 'x' : ''}${action.data?.object_id ?? id}`;
        const entry = groups.get(key) ?? {
          id: key,
          name: plant ? 'Fuentes de maná' : objectName(lab.objects, Number(id)),
          cards: [],
          actions: []
        };
        entry.actions.push(action);
        const card = objectName(lab.objects, Number(id));
        if (plant && !entry.cards.includes(card)) entry.cards.push(card);
        groups.set(key, entry);
      }
    }
    return [...groups.values()].sort((a, b) => b.actions.length - a.actions.length).slice(0, 5);
  });
  function toggleLedger(id: string) {
    openLedger = openLedger.includes(id) ? openLedger.filter((x) => x !== id) : [...openLedger, id];
  }

  /** Traducción de la ventana actual: qué se decide y con qué opciones legales. */
  const ask = $derived(lab.ask);
  const asking = $derived(ask.kind !== 'idle');
  /** Ids que la mesa ofrece como objetivo ahora mismo. */
  const targetIds = $derived(lab.targetPool);
  /** Quién tiene la mesa ahora: no es lo mismo «puedo actuar» que «me toca». */
  const priorityState = $derived(
    waiting === 'Priority'
      ? (snap?.state.priority_player === lab.me ? 'mine' : 'theirs')
      : (lab.owner === lab.me ? 'mine' : 'theirs')
  );

  /** Efectos de retroalimentación que Phase acaba de producir. */
  const fx = $derived(flash);
  // Un reloj que late: las marcas caducan de verdad y las salidas desaparecen.
  let now = $state(Date.now());
  onMount(() => {
    const timer = setInterval(() => { now = Date.now(); }, 180);
    return () => clearInterval(timer);
  });

  const myField = $derived(lab.battlefield.filter((o) => o.controller === lab.me));
  const rivalField = $derived(lab.battlefield.filter((o) => o.controller !== lab.me));
  const myLands = $derived(myField.filter(isLand));
  /** Un aura no ocupa sitio propio: se muestra enganchada a su huésped. */
  const attached = $derived(new Set(myField.filter((o) => o.attached_to != null).map((o) => Number(o.id))));
  const myCreatures = $derived(myField.filter((o) => isCreature(o) && !isLand(o) && o.attached_to == null));
  const myOther = $derived(myField.filter((o) => !isLand(o) && !isCreature(o) && o.attached_to == null));
  const rivalLands = $derived(rivalField.filter(isLand));
  const rivalCreatures = $derived(rivalField.filter((o) => isCreature(o) && o.attached_to == null));
  const rivalOther = $derived(rivalField.filter((o) => !isCreature(o) && !isLand(o) && o.attached_to == null));

  /** Tierras idénticas y sin estado propio se apilan con contador. */
  /** Una tierra es un montón, no una lista: nombre + cuántas, y cuántas siguen libres. */
  function groupLands(list: Record<string, unknown>[]): { key: string; name: string; items: Record<string, unknown>[] }[] {
    const map = new Map<string, { key: string; name: string; items: Record<string, unknown>[] }>();
    for (const object of list) {
      const key = String(object.name);
      const entry = map.get(key) ?? { key, name: String(object.name), items: [] };
      entry.items.push(object);
      map.set(key, entry);
    }
    return [...map.values()];
  }
  const myLandGroups = $derived(groupLands(myLands));
  const rivalLandGroups = $derived(groupLands(rivalLands));

  /** Ancho de carta derivado del número de criaturas: la fila nunca se sale del tapete. */
  let viewportWidth = $state(1920);
  onMount(() => {
    const sync = () => (viewportWidth = window.innerWidth);
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  });
  function cardWidth(count: number, max: number, budget: number): number {
    if (count <= 1) return max;
    const usable = Math.min(budget, viewportWidth - 560);
    return Math.max(96, Math.min(max, Math.floor((usable - (count - 1) * 14) / count)));
  }
  /**
   * El ancho de carta se deriva de la fila más poblada *y* de la altura que la
   * mesa concede a cada mitad: una carta nunca se recorta, se estrecha. Con dos
   * filas por mitad (criaturas + apoyo) la altura manda antes que el ancho.
   */
  /**
   * El tamaño de carta sale de la mesa real: la fila más poblada reparte el
   * ancho disponible y la altura de la mitad pone el techo. Se mide, no se
   * adivina; una carta se estrecha antes que recortarse.
   */
  const fit = (count: number, lane: number, gap: number, cap: number) => {
    if (count <= 0) return cap;
    const width = (lane - (count - 1) * gap) / count;
    return Math.max(60, Math.min(cap, Math.floor(width)));
  };
  /** Se mide la fila real de cada mitad: ancho y alto disponibles, no una cuenta. */
  let selfLane = $state(0);
  let selfLaneH = $state(0);
  let rivalLane = $state(0);
  let rivalLaneH = $state(0);
  $effect(() => {
    void lab.battlefield.length;
    void viewportWidth;
    const measure = () => {
      const myLaneEl = document.querySelector('.half[data-side="self"] .lane[data-kind="creatures"]');
      const theirLaneEl = document.querySelector('.half[data-side="rival"] .lane[data-kind="creatures"]');
      const mine = myLaneEl?.getBoundingClientRect();
      const theirs = theirLaneEl?.getBoundingClientRect();
      if (mine?.width) { selfLane = mine.width; selfLaneH = mine.height; }
      if (theirs?.width) { rivalLane = theirs.width; rivalLaneH = theirs.height; }
    };
    const raf = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(raf);
  });
  const myWidth = $derived(Math.min(fit(myCreatures.length, selfLane - 10, 12, 214), Math.round(selfLaneH * 0.94 * (488 / 680))));
  const rivalWidth = $derived(Math.min(fit(rivalCreatures.length, rivalLane - 10, 12, 198), Math.round(rivalLaneH * 0.94 * (488 / 680))));
  const myScale = $derived(Math.max(0.42, myWidth / 214));
  /** Comparación en la misma mesa: una mitad en cromo, la otra en tratamiento propio. */
  const myTreatment = $derived(lab.treatment);
  const rivalTreatment = $derived(lab.compare ? (lab.treatment === 'traditional' ? 'reimagined' : 'traditional') : lab.treatment);
  const rivalScale = $derived(Math.max(0.42, rivalWidth / 198));

  /** Marcas efímeras de retroalimentación (se reinician con cada evento). */
  function fxAttrs(object: Record<string, unknown>) {
    const id = String(object.id);
    return {
      'data-hit': fx.hit[id] ? 'true' : undefined,
      'data-enter': fx.enter[id] && now - fx.enter[id] < 900 ? 'true' : undefined,
      'data-chosen': lab.chosen.includes(Number(object.id)) ? 'true' : undefined
    };
  }

  /** Contadores tal como los publica Phase: sin interpretarlos. */
  function counterList(object: Record<string, unknown>): [string, number][] {
    const raw = object.counters;
    if (!raw) return [];
    const entries = Array.isArray(raw) ? raw : Object.entries(raw as Record<string, number>);
    return (entries as [string, number][]).filter(([, value]) => Number(value) > 0);
  }

  const LAND_COLOR: Record<string, string> = {
    Plains: 'w', Island: 'u', Swamp: 'b', Mountain: 'r', Forest: 'g'
  };
  function landColor(name: string): string {
    return LAND_COLOR[name.trim().split(' ')[0]] ?? 'c';
  }

  /** Arcos de combate medidos sobre el DOM real, no sobre coordenadas inventadas. */
  let arcList = $state<Arc[]>([]);
  const combatArcs = $derived(arcList);

  /** Nombres que acaban de abandonar el campo, para dibujar su salida. */
  const leaving = $derived(Object.entries(fx.leave).filter(([, entry]) => entry.until > now));

  const opponentSeat = $derived(lab.opponent);

  let root = $state<HTMLElement | null>(null);

  /*
   * La mesa recuerda dónde está cada permanente. Cuando una carta muere, su
   * salida se dibuja en ese punto exacto; si nunca se midió, va al centro.
   */
  $effect(() => {
    const ids = lab.battlefield.map((o) => Number(o.id));
    void ids.length;
    requestAnimationFrame(() => {
      const base = root?.getBoundingClientRect();
      if (!base) return;
      for (const id of ids) {
        const box = document.querySelector(`[data-perm-id="${id}"]`)?.getBoundingClientRect();
        if (!box || !box.width) continue;
        rememberRect(id, { x: box.left - base.left, y: box.top - base.top, w: box.width });
      }
    });
  });

  /**
   * Relaciones de combate medidas sobre el DOM real.
   *
   * La regla de la ronda: la geometría *es* la información. Bloqueadora y
   * atacante comparten un arco corto que no cruza ninguna otra carta; lo que va
   * al jugador sale por el margen izquierdo de la mesa como un solo trazo, no
   * como una madeja. Nada se dibuja si no hay una relación declarada.
   */
  type Arc = { key: string; d: string; kind: 'attack' | 'block' | 'assign'; count?: number; x: number; y: number };
  const pairsFor = () => {
    const declared = snap?.state?.combat;
    const pairs: [number, number][] = [];
    if (declared?.blocker_to_attacker) {
      for (const [blocker, list] of Object.entries(declared.blocker_to_attacker)) {
        for (const attacker of list ?? []) pairs.push([Number(blocker), Number(attacker)]);
      }
    }
    for (const [blocker, list] of Object.entries(lab.blocks)) {
      for (const attacker of list) if (!pairs.some(([b, a]) => b === Number(blocker) && a === attacker)) pairs.push([Number(blocker), attacker]);
    }
    return pairs;
  };

  $effect(() => {
    const marchingIds = [
      ...(snap?.state?.combat?.attackers ?? []).map((a) => Number(a.object_id)),
      ...Object.keys(lab.attacks).map(Number)
    ];
    const pairs = pairsFor();
    void lab.blocks;
    if (!marchingIds.length && !pairs.length) { arcList = []; return; }
    let cancelled = false;
    const plan = async () => {
      await tick();
      await new Promise((resolve) => setTimeout(resolve, 40));
      if (cancelled) return;
      const layer = document.querySelector('.lab');
      if (!layer) return;
      const base = layer.getBoundingClientRect();
      const boxOf = (id: number) => {
        const el = document.querySelector(`[data-perm-id="${id}"]`);
        const box = el?.getBoundingClientRect();
        if (!box || !box.width) return null;
        return {
          left: box.left - base.left, right: box.right - base.left,
          top: box.top - base.top, bottom: box.bottom - base.top,
          cx: box.left - base.left + box.width / 2, cy: box.top - base.top + box.height / 2
        };
      };
      const arcs: Arc[] = [];
      for (const [blockerId, attackerId] of pairs) {
        const from = boxOf(blockerId);
        const to = boxOf(attackerId);
        if (!from || !to) continue;
        // Sale del borde más cercano: el arco es corto y no tapa ilustraciones.
        const fromIsAbove = from.cy < to.cy;
        const start = { x: from.cx, y: fromIsAbove ? from.bottom : from.top };
        const end = { x: to.cx, y: fromIsAbove ? to.top : to.bottom };
        const bend = Math.min(70, Math.abs(end.x - start.x) * .3 + 22);
        arcs.push({
          key: `block-${blockerId}-${attackerId}`,
          kind: 'block',
          x: end.x, y: end.y,
          d: `M ${start.x} ${start.y} C ${start.x} ${start.y + (fromIsAbove ? bend : -bend)}, ${end.x} ${end.y + (fromIsAbove ? -bend : bend)}, ${end.x} ${end.y}`
        });
      }
      arcList = arcs;
    };
    void plan();
    return () => { cancelled = true; };
  });

  let hovered = $state<number | null>(null);
  let handHover = $state<number | null>(null);

  function actionsFor(id: number): Action[] {
    return snap?.legal.by_object?.[String(id)] ?? [];
  }

  /** Acción "de carta" que merece un gesto directo: jugar tierra o lanzar. */
  function primaryCardAction(id: number): Action | null {
    const list = actionsFor(id);
    return list.find((a) => a.type === 'PlayLand') ?? list.find((a) => a.type === 'CastSpell') ?? null;
  }

  const chosenId = $derived(lab.focus);
  const chosenActions = $derived(chosenId !== null ? actionsFor(chosenId) : []);
  const chosenOther = $derived(chosenActions.filter((a) => !['PlayLand', 'CastSpell'].includes(a.type)));

  /**
   * Un toque sobre una carta que Phase ofrece como objetivo es *la* respuesta:
   * se envía la acción legal de esa carta, no un clic genérico.
   */
  function choose(id: number) {
    if (lab.rivalDeciding) return false;
    const target = (snap?.legal.actions ?? []).find((action) => {
      if (action.type !== 'ChooseTarget') return false;
      return targetId(action.data?.target) === id;
    });
    if (target) {
      voices.play('priority', 0);
      void lab.send(target, `Objetivo: ${objectName(lab.objects, id)}`);
      return true;
    }
    return false;
  }

  /** Opciones de la tira de decisión (cualquier ventana de Phase). */
  function takeChoice(action: Action | Record<string, unknown>, label: string) {
    voices.play('priority', 0);
    void lab.send(action as Action, label);
  }

  /**
   * Reparto de daño: todas las distribuciones legales, no una «recomendada».
   *
   * El total es fijo; cada receptor lleva su cantidad. La mesa deja recorrer
   * todas las combinaciones completas con un solo gesto (repartir el resto),
   * y también repartir a mano con + / − sobre la propia carta.
   */
  const distributeEntries = $derived(ask.kind === 'distribute' ? ask.entries : []);
  const distributeTotal = $derived(ask.kind === 'distribute' ? ask.total : 0);
  const distributeLeft = $derived(
    ask.kind === 'distribute' ? ask.total - Object.values(ask.assignment).reduce((sum, value) => sum + value, 0) : 0
  );
  /** Todas las combinaciones de reparto completas (en orden determinista). */
  const distributions = $derived.by(() => {
    if (ask.kind !== 'distribute' || !distributeEntries.length) return [] as number[][];
    const total = distributeTotal;
    const n = distributeEntries.length;
    const out: number[][] = [];
    const walk = (index: number, left: number, acc: number[]) => {
      if (out.length > 40) return;
      if (index === n - 1) { out.push([...acc, left]); return; }
      for (let value = 0; value <= left; value++) walk(index + 1, left - value, [...acc, value]);
      if (index === 0) out.push([total]);
    };
    walk(0, total, []);
    return out;
  });
  const distributionIndex = $derived(
    distributions.findIndex((combo) => distributeEntries.every((entry, i) => (ask.kind === 'distribute' ? ask.assignment[String(entry)] ?? 0 : 0) === combo[i]))
  );
  function cycleDistribution(delta: number) {
    if (!distributions.length) return;
    const next = (Math.max(0, distributionIndex) + delta + distributions.length) % distributions.length;
    const combo = distributions[next];
    const mapping: Record<string, number> = {};
    distributeEntries.forEach((entry, i) => { if (combo[i]) mapping[String(entry)] = combo[i]; });
    lab.assignment = mapping;
  }

  /** Reparto: suma exacta del total publicado por Phase. */
  function bumpDistribute(id: number, delta: number) {
    if (ask.kind !== 'distribute') return;
    const cap = ask.total - Object.entries(ask.assignment).reduce((sum, [key, value]) => sum + (key === String(id) ? 0 : value), 0);
    const current = ask.assignment[String(id)] ?? 0;
    const next = Math.max(0, Math.min(current + delta, Math.max(0, current + cap)));
    lab.assignment = { ...ask.assignment, [String(id)]: next };
  }

  /**
   * Galería: la zona (biblioteca, reveladas, descarte) se enseña como cartas.
   * Con una sola elección, el toque responde; con varias, se marcan y se confirma.
   */
  function galleryTap(id: number) {
    if (ask.kind !== 'gallery') return;
    voices.play('draw', 0.1);
    if (ask.take.max === 1) {
      const single = (snap?.legal.actions ?? []).find((action) => {
        if (action.type !== 'SelectCards') return false;
        const cards = (action.data?.cards ?? []) as unknown[];
        return Array.isArray(cards) && cards.length === 1 && Number(cards[0]) === id;
      });
      if (single) { void lab.send(single, objectName(lab.objects, id)); return; }
    }
    const next = lab.chosen.includes(id) ? lab.chosen.filter((x) => x !== id) : [...lab.chosen, id].slice(0, ask.take.max);
    lab.chosen = next;
    if (next.length === ask.take.max && ask.take.min === ask.take.max) {
      void lab.send({ type: 'SelectCards', data: { cards: next } } as Action, next.map((cid) => objectName(lab.objects, cid)).join(', '));
    }
  }

  function commitDistribute() {
    if (ask.kind !== 'distribute') return;
    const waiting = lab.waiting;
    const assignments = Object.entries(ask.assignment).filter(([, value]) => value > 0).map(([key, value]) => [Number(key), value]);
    const action: Action = waiting === 'AssignBlockerDamage'
      ? { type: 'AssignBlockerDamage', data: { assignments } }
      : { type: 'AssignCombatDamage', data: { mode: { type: 'Normal' }, assignments, trample_damage: 0, controller_damage: 0 } };
    takeChoice(action, 'Reparte daño');
  }

  function clickPermanent(object: Record<string, unknown>) {
    const id = Number(object.id);
    if (choose(id)) return;
    if (waiting === 'DeclareAttackers' && snap?.state.active_player === lab.me && object.controller === lab.me) {
      toggleAttack(object);
      return;
    }
    if (waiting === 'DeclareBlockers' && object.controller === lab.me && attackers.size) {
      toggleBlock(object);
      return;
    }
    const play = primaryCardAction(id);
    if (play) { void lab.send(waitAndDispatch(id), null); return; }
    lab.toggleFocus(id);
  }

  function waitAndDispatch(id: number): Action {
    return primaryCardAction(id) as Action;
  }

  function playCard(id: number) {
    const list = actionsFor(id);
    const land = list.find((a) => a.type === 'PlayLand');
    if (land) { void lab.send(land, `Juega ${lab.objects[String(id)]?.name}`); return; }
    const cast = list.find((a) => a.type === 'CastSpell');
    if (cast) { void lab.send(cast, `Lanza ${lab.objects[String(id)]?.name}`); return; }
    lab.toggleFocus(id);
  }

  function clickHand(object: Record<string, unknown>) {
    const id = Number(object.id);
    if (choose(id)) return;
    if (actionsFor(id).some((a) => a.type === 'PlayLand' || a.type === 'CastSpell')) {
      playCard(id);
      return;
    }
    lab.toggleFocus(id);
  }

  function toggleAttack(object: Record<string, unknown>) {
    const id = String(object.id);
    const next = { ...lab.attacks };
    if (id in next) delete next[id];
    else {
      const byAttacker = (snap?.state.waiting_for.data?.valid_attack_targets_by_attacker ?? {}) as Record<string, unknown[]>;
      const options = byAttacker[id] ?? [];
      if (options.length) next[id] = options.find((t) => (t as { type?: string }).type === 'Player') ?? options[0];
    }
    lab.attacks = next;
    lab.focus = Number(object.id);
  }

  function toggleBlock(object: Record<string, unknown>) {
    const blocker = Number(object.id);
    const valid = (snap?.state.waiting_for.data?.valid_block_targets ?? {}) as Record<string, number[]>;
    const options = valid[String(blocker)] ?? [];
    if (!options.length) return;
    const selected = lab.focus;
    const target = selected !== null && options.includes(selected) ? selected
      : options.find((id) => !Object.values(lab.blocks).some((list) => list.includes(id))) ?? options[0];
    lab.blocks = { ...lab.blocks, [String(blocker)]: [target] };
    lab.focus = blocker;
  }

  function confirmAttack() {
    // Phase exige ids numéricos: el estado local los guarda como claves de objeto.
    const attacks = Object.entries(lab.attacks).map(([id, target]) => [Number(id), target]);
    void lab.send({ type: 'DeclareAttackers', data: { attacks, bands: [] } }, `Ataca con ${attacks.length}`);
  }
  function noAttack() { void lab.send({ type: 'DeclareAttackers', data: { attacks: [], bands: [] } }, 'No ataca'); }
  function confirmBlock() {
    void lab.send({ type: 'DeclareBlockers', data: { assignments: Object.entries(lab.blocks).flatMap(([b, list]) => list.map((a) => [Number(b), a])) } }, `Bloquea ${Object.values(lab.blocks).flat().length}`);
  }
  function noBlock() { void lab.send({ type: 'DeclareBlockers', data: { assignments: [] } }, 'No bloquea'); }

  function pass() { const action = lab.passAction; if (action) void lab.send(action, 'Pasa'); }

  /**
   * Texto de la ventana en curso.
   *
   * Con la pila cargada nunca se dice «Resolver»: el gesto legal es *pasar la
   * prioridad* —y si algo queda por debajo, eso significa que el rival todavía
   * puede responder—. La mesa nombra lo que de verdad ocurre al pulsar.
   */
  const prompt = $derived.by(() => {
    if (!snap) return 'Preparando la mesa…';
    if (snap.outcome) return snap.outcome.draw ? 'Tablas.' : (snap.outcome.winner === lab.me ? 'Victoria.' : 'Derrota.');
    if (waiting === 'MulliganDecision') return '¿Conservas la mano?';
    if (waiting === 'DeclareAttackers') return snap.state.active_player === lab.me ? 'Declara tus atacantes.' : 'El rival declara atacantes.';
    if (waiting === 'DeclareBlockers') return snap.state.active_player === lab.me ? 'El rival declara bloqueadoras.' : 'Elige bloqueadoras.';
    if (waiting === 'TargetSelection' || waiting === 'TriggerTargetSelection' || waiting === 'MultiTargetSelection') return 'Elige un objetivo en la mesa.';
    if (waiting === 'ManaPayment' || waiting === 'ManaAbilityManaPayment' || waiting === 'ManaSourceSelection') return 'Paga el coste.';
    if (waiting === 'AssignCombatDamage' || waiting === 'AssignBlockerDamage') return 'Reparte el daño.';
    if (waiting === 'Priority') {
      const under = lab.stack.length;
      if (under > 1) return lab.priority
        ? `Quedan ${under} objetos. Si pasas, el rival aún puede responder antes de que se resuelva el de arriba.`
        : 'El rival tiene la prioridad.';
      if (under === 1) return lab.priority
        ? 'Un objeto en la pila. Pasas ahora: si nadie responde, se resuelve.'
        : 'El rival decide si responde al objeto en la pila.';
      return lab.priority ? (lab.myTurn ? 'Tu turno.' : 'Puedes responder.') : 'El rival decide.';
    }
    return PHASE_COPY[snap.state.phase] ?? 'Decisión de Phase.';
  });

  /**
   * El verbo del único botón grande. Pasar prioridad no es resolver: es dar la
   * oportunidad de responder. Cuando la pila baja a un objeto y no hay nada
   * nuestro que pueda entrar, se dice «dejar resolver».
   */
  const passLabel = $derived.by(() => {
    if (lab.stack.length > 1) return 'Pasar prioridad';
    if (lab.stack.length === 1) return 'Dejar resolver';
    return lab.myTurn ? 'Pasar' : 'Pasar prioridad';
  });

  /**
   * Abanico medido sobre el ancho real. El solape crece con la mano para que
   * ninguna carta quede fuera de la mesa, y se mantiene el arco: el borde
   * superior dibuja una curva, no una fila.
   */
  const handGeometry = $derived.by(() => {
    const cards = lab.hand;
    const count = cards.length;
    const viewport = root?.clientWidth ?? 1920;
    const narrow = viewport < 760;
    const cardWidth = narrow ? 80 : viewport < 1100 ? 116 : 150;
    const room = viewport - (narrow ? 28 : viewport < 1280 ? 620 : 520);
    const step = count <= 1 ? cardWidth : Math.min(narrow ? 58 : 126, Math.max(24, (room - cardWidth) / (count - 1)));
    return cards.map((_, index) => {
      const center = (count - 1) / 2;
      const offset = (index - center) * step;
      const rot = (index - center) * Math.min(narrow ? 1.5 : 2.6, 16 / Math.max(1, count));
      const lift = Math.abs(index - center) ** 2 * (count > 6 ? 1.35 : narrow ? 1.4 : 4);
      return { offset, rot, lift };
    });
  });

  /**
   * Zonas navegables. Phase sólo publica los ids; los objetos llegan en `state.objects`,
   * así que la zona puede mostrar cada carta y no un contador.
   */
  const peekZone = $derived.by(() => {
    const zone = lab.peek;
    if (!zone) return null;
    const player = zone.startsWith('rival') ? lab.rival : lab.myPlayer;
    const ids = zone.endsWith('grave') ? (player?.graveyard ?? []) : (player?.exile ?? []);
    const cards = ids.map((id) => lab.objects[String(id)]).filter(Boolean);
    return {
      title: zone.endsWith('grave') ? 'Cementerio' : 'Exilio',
      who: zone.startsWith('rival') ? 'del rival' : 'tuyo',
      cards
    };
  });


  onMount(() => { void lab.start(); });

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') lab.inspected = null;
    if (event.key === ' ' && mine && waiting === 'Priority') { event.preventDefault(); pass(); }
  }

  /**
   * Un aura o un equipo no ocupa sitio de carta: se cuelga del borde de su
   * huésped como una lengüeta con su ilustración y su nombre corto. Si hay
   * varias, se apilan hacia arriba y el huésped no crece.
   */
  const hostExtras = (object: Record<string, unknown>): Record<string, unknown>[] =>
    (Array.isArray(object.attachments) ? (object.attachments as unknown[]) : [])
      .map((attachedId) => lab.objects[String(attachedId)])
      .filter((entry): entry is Record<string, unknown> => Boolean(entry));
</script>

{#snippet Assignee(object: Record<string, unknown>)}
  {#if ask.kind === 'distribute' && distributeEntries.includes(Number(object.id))}
    {@const value = ask.assignment[String(object.id)] ?? 0}
    <span class="assign" data-empty={value === 0} data-perm-assign={object.id}>
      <button class="assign-step" type="button" aria-label="Quitar uno" onclick={(event) => { event.stopPropagation(); bumpDistribute(Number(object.id), -1); }}>−</button>
      <span class="assign-n">{value}</span>
      <button class="assign-step" type="button" aria-label="Añadir uno" onclick={(event) => { event.stopPropagation(); bumpDistribute(Number(object.id), 1); }}>+</button>
    </span>
  {/if}
{/snippet}

{#snippet Attachments(object: Record<string, unknown>)}
  {#if hostExtras(object).length}
    <span class="attach-stack">
      {#each hostExtras(object) as extra (String(extra.id))}
        <span class="attach" title={String(extra.name)}>
          <CardFace object={extra} variant="thumb" cost={false} treatment={lab.treatment} />
        </span>
      {/each}
    </span>
  {/if}
{/snippet}

<svelte:window onkeydown={keydown} />

<main
  class="lab"
  data-variant={lab.variant}
  data-combat={waiting === 'DeclareAttackers' || waiting === 'DeclareBlockers'}
  data-waiting={waiting}
  data-owner={lab.owner}
  data-ask={ask.kind}
  data-asking={asking}
  data-priority={lab.priority && waiting === 'Priority'}
  data-resolving={fx.stack.resolve !== null}
  data-stack={lab.stack.length > 0}
  data-gallery={ask.kind === 'gallery'}
  bind:this={root}
  onpointerdown={() => voices.unlock()}
>
  <div class="lab-canvas" aria-hidden="true">
    <img src="/lab/art/arena-table.jpg" alt="" />
  </div>
  <div class="lab-shaft" style="left:6%;top:-12%;width:26%;height:96%;"></div>
  <div class="lab-shaft" style="left:64%;top:-18%;width:18%;height:86%;"></div>

  {#if snap}
    <!-- brújula de turno -->
    <div class="compass">
      <span class="turn">Turno {snap.state.turn_number}</span>
      <span class="dot" style="width:4px;height:4px;border-radius:50%;background:var(--gold)"></span>
      <div class="track">
        {#each PHASES as [id, label], index (id)}
          <span
            class="tick"
            data-now={snap.state.phase === id}
            data-done={PHASES.findIndex(([p]) => p === snap.state.phase) > index}
            title={label}
          ></span>
        {/each}
      </div>
      <span class="phase-name">{PHASE_COPY[snap.state.phase] ?? snap.state.phase}</span>
    </div>

    <!-- asiento rival -->
    <div class="seat" data-side="rival">
      <div
        class="portrait"
        role="button"
        tabindex="0"
        data-active={snap.state.active_player === opponentSeat}
        data-under={marching.size > 0 ? 'true' : undefined}
        data-pulse={fx.life[String(opponentSeat)] ? (fx.life[String(opponentSeat)].delta > 0 ? 'heal' : 'hurt') : undefined}
        aria-label={`Jugador rival, ${lab.rival?.life ?? 0} vidas`}
        onclick={() => {
          const target = (snap?.legal.actions ?? []).find((action) => {
            if (action.type !== 'ChooseTarget') return false;
            const t = action.data?.target as { Player?: number } | null | undefined;
            return !!t && typeof t === 'object' && t.Player === opponentSeat;
          });
          if (target) void lab.send(target, 'Elige al rival');
        }}
      >
        <span class="life" data-low={(lab.rival?.life ?? 0) <= 5}>{lab.rival?.life ?? '—'}</span>
        <span class="seatname">Rival</span>
        {#if marching.size}
          <span class="incoming" aria-label={`${marching.size} criaturas atacan`}>
            <span class="incoming-n">{marching.size}</span>
            <span class="incoming-k">en marcha</span>
          </span>
        {/if}
        {#if fx.life[String(opponentSeat)]}
          <span class="life-delta" data-up={fx.life[String(opponentSeat)].delta > 0}>{fx.life[String(opponentSeat)].delta > 0 ? '+' : ''}{fx.life[String(opponentSeat)].delta}</span>
        {/if}
      </div>
      <div class="seat-strip">
        <div class="seat-meta">
          <span>{lab.rivalHandCount} en mano</span>
          <span class="dot"></span>
          <span>{lab.rival?.library_count ?? 0} en biblioteca</span>
        </div>
        <div style="display:flex;gap:6px">
          <button class="pile" data-tone="grave" type="button" onclick={() => (lab.peek = lab.peek === 'rival-grave' ? null : 'rival-grave')}>
            <span class="swatch"></span><span class="label">Cementerio</span><span>{lab.rival?.graveyard.length ?? 0}</span>
          </button>
          <button class="pile" data-tone="lib" type="button" onclick={() => (lab.peek = lab.peek === 'rival-exile' ? null : 'rival-exile')}>
            <span class="swatch"></span><span class="label">Exilio</span><span>{lab.rival?.exile.length ?? 0}</span>
          </button>
        </div>
      </div>
      <div class="rival-hand" aria-label="Cartas en mano del rival">
        {#each Array(Math.min(lab.rivalHandCount, 9)) as _, i (i)}
          <span style="width:22px;height:32px;border-radius:3px;background:linear-gradient(155deg,#2a2118,#100c09);box-shadow:inset 0 0 0 1px rgb(255 255 255 / 12%);transform:rotate({(i - 4) * 2}deg)"></span>
        {/each}
      </div>
    </div>

    <!--
      campo: dos mitades que respiran. Las criaturas son el sujeto y conservan
      su proporción real de carta; las tierras no ocupan sitio de carta porque
      una tierra girada y otra libre son *una* fuente con estado. Los objetos de
      apoyo (aura, equipo, planeswalker, artefacto) van en la fila de apoyo, que
      sólo aparece si hay algo que poner en ella.
    -->
    <div class="field">
      <div class="half" data-side="rival">
        <div class="mat-line" aria-hidden="true"></div>
        <div class="rows">
          <div class="lane" data-kind="creatures">
            {#each rivalCreatures as object (object.id)}
              <div
                class="perm"
                data-tapped={object.tapped === true}
                data-hover={hovered === object.id}
                data-attacking={attackers.has(Number(object.id))}
                data-blocking={blockers.has(Number(object.id))}
                data-candidate={targetIds.has(Number(object.id)) ? 'true' : undefined}
                data-perm-id={object.id}
                data-dim={targetIds.size > 0 && !targetIds.has(Number(object.id))}
                data-target={targetIds.has(Number(object.id)) ? 'true' : undefined}
                data-assign={ask.kind === 'distribute' && distributeEntries.includes(Number(object.id)) ? 'true' : undefined}
                {...fxAttrs(object)}
                style="--w:{rivalWidth}px"
                role="button"
                tabindex="0"
                aria-label={String(object.name)}
                onmouseenter={() => (hovered = Number(object.id))}
                onmouseleave={() => (hovered = null)}
                onfocus={() => (hovered = Number(object.id))}
                onblur={() => (hovered = null)}
                onclick={() => clickPermanent(object)}
                oncontextmenu={(event) => { event.preventDefault(); lab.inspect(Number(object.id)); }}
              >
                <div class="perm-frame"><CardFace object={object} scale={rivalScale} treatment={rivalTreatment} /></div>
                {@render Attachments(object)}
                {@render Assignee(object)}
              </div>
            {/each}
          </div>
          <div class="support" data-empty={rivalOther.length + rivalLandGroups.length === 0}>
            {#each rivalOther as object (object.id)}
              <div class="chip-perm" role="button" tabindex="0" aria-label={String(object.name)} onclick={() => clickPermanent(object)}>
                <CardFace object={object} variant="thumb" treatment={lab.treatment} />
                <span class="chip-name">{String(object.name)}</span>
              </div>
            {/each}
            {#each rivalLandGroups as group (group.key)}
              <span class="land-chip" data-color={landColor(group.name)} data-tapped={group.items.every((o) => o.tapped === true)}>
                <span class="gem"></span><span class="pl">{group.name}</span>
                <span class="pn">{group.items.filter((o) => o.tapped !== true).length}<span class="pof">/{group.items.length}</span></span>
              </span>
            {/each}
          </div>
        </div>
      </div>

      <!--
        El centro no es un hueco: es la prioridad. Qué se está decidiendo, quién
        decide y cuánto queda por resolver se lee en la misma franja que une las
        dos mitades. Cuando la mesa está vacía, la franja ocupa el sitio entero.
      -->

      <div class="axis" data-state={priorityState} data-empty={lab.battlefield.length === 0}>
        <span class="axis-rule" aria-hidden="true"></span>
        <div class="axis-core">
          <span class="axis-who">{priorityState === 'mine' ? 'Tu prioridad' : priorityState === 'theirs' ? 'Prioridad rival' : 'Sin prioridad'}</span>
          {#if ask.kind !== 'idle' || (priorityState === 'mine' && !lab.myTurn)}
            <span class="axis-what">{ask.kind !== 'idle' ? ask.prompt : 'puedes responder'}</span>
          {/if}
          {#if lab.stack.length}
            <span class="axis-stack">{lab.stack.length} en la pila</span>
          {/if}
        </div>
      </div>

      <div class="half" data-side="self">
        <div class="mat-line" aria-hidden="true"></div>
        <div class="rows">
          <div class="support" data-empty={myOther.length + myLandGroups.length === 0}>
            {#each myLandGroups as group (group.key)}
              <button
                class="land-chip"
                type="button"
                data-color={landColor(group.name)}
                data-tapped={group.items.every((o) => o.tapped === true)}
                data-actable={group.items.some((o) => actable.has(Number(o.id)))}
                aria-label={`${group.name} × ${group.items.length}`}
                onclick={() => clickPermanent(group.items.find((o) => o.tapped !== true) ?? group.items[0])}
              >
                <span class="gem"></span><span class="pl">{group.name}</span>
                <span class="pn">{group.items.filter((o) => o.tapped !== true).length}<span class="pof">/{group.items.length}</span></span>
              </button>
            {/each}
            {#each myOther as object (object.id)}
              <div
                class="chip-perm"
                data-hover={hovered === object.id}
                data-actable={actable.has(Number(object.id))}
                role="button"
                tabindex="0"
                aria-label={String(object.name)}
                onmouseenter={() => (hovered = Number(object.id))}
                onmouseleave={() => (hovered = null)}
                onclick={() => clickPermanent(object)}
              >
                <CardFace object={object} variant="thumb" treatment={lab.treatment} />
                <span class="chip-name">{String(object.name)}</span>
              </div>
            {/each}
          </div>
          <div class="lane" data-kind="creatures">
            {#each myCreatures as object (object.id)}
              <div
                class="perm"
                data-tapped={object.tapped === true}
                data-hover={hovered === object.id}
                data-selected={lab.focus === Number(object.id)}
                data-actable={actable.has(Number(object.id))}
                data-candidate={isCandidate(Number(object.id)) ? 'true' : undefined}
                data-attacking={attackers.has(Number(object.id)) || !!lab.attacks[String(object.id)]}
                data-blocked={blockers.has(Number(object.id)) || !!lab.blocks[String(object.id)]}
                data-target={targetIds.has(Number(object.id)) ? 'true' : undefined}
                data-assign={ask.kind === 'distribute' && distributeEntries.includes(Number(object.id)) ? 'true' : undefined}
                {...fxAttrs(object)}
                data-perm-id={object.id}
                style="--w:{myWidth}px"
                role="button"
                tabindex="0"
                aria-label={String(object.name)}
                onmouseenter={() => (hovered = Number(object.id))}
                onmouseleave={() => (hovered = null)}
                onfocus={() => (hovered = Number(object.id))}
                onblur={() => (hovered = null)}
                onclick={() => clickPermanent(object)}
                oncontextmenu={(event) => { event.preventDefault(); lab.inspect(Number(object.id)); }}
              >
                <div class="perm-frame"><CardFace object={object} scale={myScale} treatment={lab.treatment} /></div>
                {@render Attachments(object)}
                {@render Assignee(object)}
                {#if lab.attacks[String(object.id)]}<span class="perm-edge" data-tone="attack" aria-hidden="true"></span>{/if}
                {#if lab.blocks[String(object.id)]}<span class="perm-edge" data-tone="block" aria-hidden="true"></span>{/if}
              </div>
            {/each}
          </div>
        </div>
      </div>
    </div>

    <!-- arcos de combate -->
    <svg class="combat-lines" aria-hidden="true">
      {#each arcList as arc (arc.key)}
        <path d={arc.d} data-kind={arc.kind}></path>
        {#if arc.kind === 'attack' && arc.count}
          <g class="march">
            <circle cx={arc.x} cy={arc.y} r="13"></circle>
            <text x={arc.x} y={arc.y + 4}>{arc.count}</text>
          </g>
        {:else}
          <circle class="tip" data-kind={arc.kind} cx={arc.x} cy={arc.y} r="4"></circle>
        {/if}
      {/each}
    </svg>

    <!--
      pila: no es una tabla de trámites, es un *acontecimiento*. Cada objeto se
      dibuja como carta, escalonado en profundidad: lo primero que resuelve está
      delante y abajo; lo último que entró, detrás y arriba. El número dice
      cuántos objetos quedan por resolver, no un índice administrativo.
    -->
    {#if lab.stack.length}
      {@const top = lab.stack[lab.stack.length - 1]}
      {@const topCard = lab.objects[String(top.source_id)]}
      <section class="stack" aria-label="Pila" data-count={lab.stack.length}>
        <header class="stack-head">
          <span class="stack-count">{lab.stack.length}</span>
          <span class="stack-copy">
            <span class="stack-title">{lab.stack.length === 1 ? 'Un objeto esperando' : `${lab.stack.length} objetos en la pila`}</span>
            <span class="stack-sub">{topCard?.name ? `Arriba: ${String(topCard.name)}` : 'Resuelve el último en entrar'}</span>
          </span>
        </header>
        <div class="stack-tower">
          {#each [...lab.stack].reverse() as entry, index (entry.id)}
            {@const source = lab.objects[String(entry.source_id)]}
            {@const depth = index}
            {@const isTop = index === 0}
            <div
              class="stack-card"
              style="--depth:{depth}"
              data-top={isTop}
              data-controller={entry.controller === lab.me ? 'mine' : 'theirs'}
              data-new={isTop && fx.stack.push !== null ? 'true' : undefined}
              data-resolving={fx.stack.resolve === Number(entry.id) ? 'true' : undefined}
            >
              <div class="stack-frame">
                {#if source}
                  <CardFace object={source} variant="thumb" cost={false} />
                {:else}
                  <span class="stack-blank"></span>
                {/if}
              </div>
              <span class="stack-badge" data-side={entry.controller === lab.me ? 'mine' : 'theirs'}>
                {entry.controller === lab.me ? 'tú' : 'rival'}
              </span>
              {#if isTop}<span class="stack-next">resuelve ahora</span>{/if}
            </div>
          {/each}
          {#if fx.stack.countered !== null && topCard}
            <span class="stack-countered">Contrarrestado</span>
          {/if}
        </div>
      </section>
    {/if}

    <div class="log" aria-live="polite">
      {#each lab.history.slice(-7) as line (line.id)}
        <span class="log-line" data-tone={line.tone}>{line.text}</span>
      {/each}
    </div>

    <!-- pool de maná -->
    <div class="mana-pool" aria-label="Maná disponible">
      {#each [['white', 'w'], ['blue', 'u'], ['black', 'b'], ['red', 'r'], ['green', 'g'], ['colorless', 'c']] as [key, letter] (key)}
        {#if (lab.myPlayer?.mana_pool as Record<string, number> | undefined)?.[key]}
          <span class="pip" data-c={letter}>{(lab.myPlayer?.mana_pool as Record<string, number>)[key]}</span>
        {/if}
      {/each}
    </div>

    <!-- galería: una zona que se elige, con las cartas a la vista -->
    {#if ask.kind === 'gallery'}
      <div class="gallery" role="group" aria-label={ask.prompt}>
        <div class="gal-head">
          <span class="gal-title">{ask.prompt}</span>
          <span class="gal-hint">
            {ask.take.max > 1 ? `${lab.chosen.length}/${ask.take.max} elegidas` : 'Toca la carta'}
          </span>
          {#if ask.cancel}
            <button class="ask-choice" data-tone="quiet" type="button" onclick={() => takeChoice(ask.cancel as Action, 'Cancelar')}>Cancelar</button>
          {/if}
        </div>
        <div class="gal-rail">
          {#each ask.cards as id (id)}
            {@const card = lab.objects[String(id)]}
            {#if card}
              <button
                class="gal-card"
                type="button"
                data-chosen={lab.chosen.includes(id)}
                aria-label={String(card.name)}
                onclick={() => galleryTap(id)}
              >
                <CardFace object={card} />
              </button>
            {/if}
          {/each}
        </div>
      </div>
    {/if}

    <!-- tira de decisión: cualquier ventana de Phase se resuelve aquí, sobre la mesa -->
    {#if ask.kind === 'choose' && ask.options.length}
      <div class="ask-tray" role="group" aria-label={ask.prompt}>
        <span class="ask-copy">{ask.prompt}</span>
        <div class="ask-options">
          {#each ask.options as option, index (index)}
            {#if option.cardId !== undefined && lab.objects[String(option.cardId)]}
              <button class="ask-card" type="button" onclick={() => takeChoice(option.action, option.label)} aria-label={option.label}>
                <CardFace object={lab.objects[String(option.cardId)]} />
              </button>
            {:else}
              <button class="ask-choice" type="button" data-tone={option.tone} onclick={() => takeChoice(option.action, option.label)}>
                {option.label}
              </button>
            {/if}
          {/each}
          {#if ask.cancel}
            <button class="ask-choice" type="button" data-tone="quiet" onclick={() => takeChoice(ask.cancel as Action, 'Cancelar')}>Cancelar</button>
          {/if}
        </div>
      </div>
    {/if}

    {#if ask.kind === 'objects' && !ask.pool.length}
      <div class="ask-tray" role="group" aria-label={ask.prompt}>
        <span class="ask-copy">{ask.prompt}</span>
        <div class="ask-options">
          {#if ask.confirm}<button class="ask-choice" type="button" onclick={() => takeChoice(ask.confirm as Action, 'Confirma')}>Confirmar</button>{/if}
          {#if ask.cancel}<button class="ask-choice" type="button" data-tone="quiet" onclick={() => takeChoice(ask.cancel as Action, 'Cancelar')}>Cancelar</button>{/if}
        </div>
      </div>
    {/if}

    <!--
      El reparto vive en las cartas: aquí sólo quedan el total y los gestos
      que recorren todas las distribuciones legales.
    -->
    {#if ask.kind === 'distribute'}
      <div class="distribute" role="group" aria-label={ask.prompt}>
        <span class="heap" data-done={distributeLeft === 0}>
          {distributeLeft > 0 ? `${distributeLeft} por repartir` : 'reparto completo'}
        </span>
        <button class="ask-choice" data-tone="quiet" type="button" aria-label="Distribución anterior" onclick={() => cycleDistribution(-1)}>‹</button>
        <span class="dist-index">{distributions.length ? Math.max(0, distributionIndex) + 1 : 0}/{distributions.length}</span>
        <button class="ask-choice" data-tone="quiet" type="button" aria-label="Distribución siguiente" onclick={() => cycleDistribution(1)}>›</button>
        <button class="ask-choice" type="button" disabled={distributeLeft !== 0} onclick={commitDistribute}>Repartir</button>
      </div>
    {/if}

    <!--
      Lo que Phase permite ahora mismo, sin esconder nada tras un botón: cada
      carta que puede actuar abre su fila de posibilidades al tocarla. El gesto
      grande de la derecha sigue siendo el único «paso» de la mesa.
    -->
    {#if openActions.length}
      <div class="ledger" aria-label="Posibilidades legales">
        {#each openActions as entry (entry.id)}
          <div class="led-book">
            <button
              class="led-head"
              type="button"
              aria-expanded={openLedger.includes(entry.id)}
              onclick={() => toggleLedger(entry.id)}
            >
              <span class="led-name">{entry.name}</span>
              {#if entry.cards.length > 1}<span class="led-sub">{entry.cards.length} tierras</span>{/if}
              <span class="led-count">{entry.actions.length}</span>
            </button>
            {#if openLedger.includes(entry.id)}
              <div class="led-body">
                {#each entry.actions.slice(0, 6) as action, index (index)}
                  <button class="led-act" type="button" onclick={() => takeChoice(action, describeAction(action, lab.objects) || entry.name)}>
                    {describeAction(action, lab.objects) || entry.name}
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    <!-- acciones -->
    <div class="command">
      <p class="prompt">{prompt}</p>

      <div class="actions">
        {#if waiting === 'MulliganDecision'}
          <button class="btn" type="button" disabled={!mine} onclick={() => {
            const keep = (snap.legal.actions ?? []).find((a) => a.type === 'MulliganDecision' && (a.data?.choice as { type?: string } | undefined)?.type === 'Keep');
            if (keep) void lab.send(keep, 'Conserva la mano');
          }}>Conservar</button>
          <button class="btn" data-tone="ghost" type="button" disabled={!mine} onclick={() => {
            const mull = (snap.legal.actions ?? []).find((a) => a.type === 'MulliganDecision' && (a.data?.choice as { type?: string } | undefined)?.type === 'Mulligan');
            if (mull) void lab.send(mull, 'Mulligan');
          }}>Mulligan</button>
        {:else if waiting === 'DeclareAttackers'}
          {#if snap.state.active_player === lab.me}
            <button class="btn" data-tone="ghost" type="button" onclick={noAttack}>No atacar</button>
            <button class="btn" data-tone="danger" data-size="hero" type="button" disabled={Object.keys(lab.attacks).length === 0} onclick={confirmAttack}>
              Atacar {Object.keys(lab.attacks).length ? `(${Object.keys(lab.attacks).length})` : ''}
            </button>
          {/if}
        {:else if waiting === 'DeclareBlockers'}
          {#if snap.state.active_player !== lab.me}
            <button class="btn" data-tone="ghost" type="button" onclick={noBlock}>No bloquear</button>
            <button class="btn" data-tone="danger" type="button" disabled={Object.keys(lab.blocks).length === 0} onclick={confirmBlock}>
              Bloquear {Object.values(lab.blocks).flat().length ? `(${Object.values(lab.blocks).flat().length})` : ''}
            </button>
          {/if}
        {:else if chosenOther.length}
          <button class="btn" data-tone="danger" type="button" onclick={() => { const issue = chosenOther.find((a) => a.type === 'DeclareBlockers'); if (issue) void lab.send(issue, 'Confirma'); }}>
            Confirmar
          </button>
        {/if}
        {#if waiting === 'Priority' && lab.passAction}
          <button class="btn" data-tone={mine ? 'default' : 'ghost'} data-size={mine ? 'hero' : 'default'} type="button" disabled={!mine || lab.busy} onclick={pass}>
            {passLabel}
          </button>
        {/if}
        {#if snap.outcome}
          <button class="btn" data-tone="ghost" type="button" onclick={() => lab.start(lab.seed + 1)}>Otra partida</button>
        {/if}
      </div>

      {#if chosenId !== null && chosenOther.length}
        <div class="alt-list">
          {#each chosenOther as action, index (index)}
            <button class="alt" type="button" onclick={() => void lab.send(action, action.type)}>
              {action.type === 'TapLandForMana' ? `Producir maná con ${lab.objects[String(chosenId)]?.name}` : action.type === 'ActivateAbility' ? `Activar ${lab.objects[String(chosenId)]?.name}` : action.type}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <!-- mano -->
    <div class="hand-zone">
      <div class="hand-fan" data-collapsed={lab.hand.length > 9}>
        {#if lab.hand.length === 0}
          <span class="hand-empty">Sin cartas en mano.</span>
        {:else}
          {#each lab.hand as object, index (object.id)}
            {@const geo = handGeometry[index]}
            {@const playable = actionsFor(Number(object.id)).some((a) => a.type === 'PlayLand' || a.type === 'CastSpell')}
            <div
              class="hand-card"
              style="--x:{geo.offset}px;--y:{geo.lift}px;--rot:{geo.rot}deg;z-index:{hovered === object.id || lab.focus === object.id ? 40 : index}"
              data-hover={handHover === Number(object.id)}
              data-selected={lab.focus === Number(object.id)}
              data-playable={playable}
              role="button"
              tabindex="0"
              aria-label={`${object.name}. ${playable ? 'Jugable.' : ''}`}
              onmouseenter={() => (handHover = Number(object.id))}
              onmouseleave={() => (handHover = null)}
              onfocus={() => (handHover = Number(object.id))}
              onblur={() => (handHover = null)}
              onclick={() => clickHand(object)}
              oncontextmenu={(event) => { event.preventDefault(); lab.inspect(Number(object.id)); }}
            >
              <div class="hand-frame"><CardFace {object} showText={false} /></div>
            </div>
          {/each}
        {/if}
      </div>
    </div>

    <!-- asiento propio -->
    <div class="seat" data-side="self">
      <div
        class="portrait"
        data-active={snap.state.active_player === lab.me}
        data-pulse={fx.life[String(lab.me)] ? (fx.life[String(lab.me)].delta > 0 ? 'heal' : 'hurt') : undefined}
        aria-label={`Tú, ${lab.myPlayer?.life ?? 0} vidas`}
      >
        <span class="life" data-low={(lab.myPlayer?.life ?? 0) <= 5}>{lab.myPlayer?.life ?? '—'}</span>
        <span class="seatname">Tú</span>
        {#if fx.life[String(lab.me)]}
          <span class="life-delta" data-up={fx.life[String(lab.me)].delta > 0}>{fx.life[String(lab.me)].delta > 0 ? '+' : ''}{fx.life[String(lab.me)].delta}</span>
        {/if}
      </div>
      <div class="seat-strip">
        <div class="seat-meta">
          <span>{lab.hand.length} en mano</span>
          <span class="dot"></span>
          <span>{lab.myPlayer?.library_count ?? 0} en biblioteca</span>
          {#if (lab.myPlayer?.poison_counters ?? 0) > 0}<span class="dot"></span><span>{lab.myPlayer?.poison_counters} veneno</span>{/if}
        </div>
        <div style="display:flex;gap:6px">
          <button class="pile" data-tone="grave" type="button" onclick={() => (lab.peek = lab.peek === 'grave' ? null : 'grave')}>
            <span class="swatch"></span><span class="label">Cementerio</span><span>{lab.myPlayer?.graveyard.length ?? 0}</span>
          </button>
          <button class="pile" data-tone="exile" type="button" onclick={() => (lab.peek = lab.peek === 'exile' ? null : 'exile')}>
            <span class="swatch"></span><span class="label">Exilio</span><span>{lab.myPlayer?.exile.length ?? 0}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- zonas: cada carta del cementerio o del exilio, no un número -->
    {#if peekZone}
      <div class="zone-drawer" role="dialog" aria-label={`${peekZone.title} ${peekZone.who}`}>
        <div class="zd-head">
          <span class="zd-title">{peekZone.title} <span style="opacity:.55">{peekZone.who}</span></span>
          <span class="zd-hint">{peekZone.cards.length ? 'Cada carta sigue siendo un objeto: tócala para leerla.' : 'Vacío.'}</span>
          <button class="ask-choice" data-tone="quiet" type="button" onclick={() => (lab.peek = null)}>Cerrar</button>
        </div>
        <div class="zd-rail">
          {#if !peekZone.cards.length}
            <span class="zd-empty">Nada aquí todavía.</span>
          {:else}
            {#each peekZone.cards as card (card.id)}
              {@const playable = (snap.legal.by_object?.[String(card.id)] ?? []).length > 0}
              <button class="zd-card" type="button" data-playable={playable} onclick={() => { lab.peek = null; lab.inspect(Number(card.id)); }}>
                <span class="zd-frame"><CardFace object={card} /></span>
              </button>
            {/each}
          {/if}
        </div>
      </div>
    {/if}

    <!-- salidas: el nombre de lo que abandona la mesa, en su sitio -->
    {#each leaving as [id, entry] (id)}
      <span
        class="leave-ghost"
        style={entry.at
          ? `left:${entry.at.x + entry.at.w / 2}px;top:${entry.at.y}px;--ghost-w:${entry.at.w}px`
          : 'left:50%;top:48%'}
      >{entry.name}</span>
    {/each}

    <!-- inspector -->
    {#if lab.inspected !== null && lab.objects[String(lab.inspected)]}
      {@const object = lab.objects[String(lab.inspected)]}
      <div class="inspect-scrim" role="dialog" aria-label={String(object.name)} onclick={(event) => { if (event.target === event.currentTarget) lab.inspected = null; }}>
        <div class="inspect-card">
          <button class="inspect-close" type="button" aria-label="Cerrar" onclick={() => (lab.inspected = null)}>✕</button>
          <CardFace {object} variant="inspect" band={false} />
          <div class="inspect-body">
            <div class="inspect-head">
              <div>
                <div class="inspect-name">{object.name}</div>
                <div class="inspect-type">{typeLine(object)}</div>
              </div>
              {#if object.power != null}
                <span class="inspect-pt">{object.power}/{object.toughness}</span>
              {/if}
            </div>
            <div class="inspect-pips">
              {#each pipsOf(object.mana_cost) as pip}<span class="pip" data-c={pip.color}>{pip.symbol}</span>{/each}
            </div>
            {#if object.oracle_text}
              <p class="inspect-text">{object.oracle_text}</p>
            {/if}
            <div class="inspect-foot">
              <span class="inspect-zone">
                {String(object.zone ?? '')} · {Number(object.controller) === lab.me ? 'tu control' : 'control rival'}
              </span>
              {#if Number(object.controller) === lab.me && actionsFor(Number(object.id)).length}
                <button class="btn" type="button" onclick={() => { playCard(Number(object.id)); lab.inspected = null; }}>Jugar</button>
              {/if}
            </div>
          </div>
        </div>
      </div>
    {/if}
  {:else}
    <div class="veil">
      <div class="veil-inner">
        {#if lab.status === 'error'}
          <div class="veil-title">La mesa no cargó</div>
          <p class="veil-sub">Phase no pudo preparar la partida.</p>
          <p class="veil-err">{lab.error}</p>
          <button class="btn" type="button" onclick={() => lab.start(lab.seed)}>Reintentar</button>
        {:else}
          <div class="sigil" aria-hidden="true"></div>
          <div class="veil-title">Mesa</div>
          <p class="veil-sub">Barajando. La mesa de Phase se está preparando.</p>
        {/if}
      </div>
    </div>
  {/if}

  {#if snap}
    <div class="bench" aria-label="Controles del laboratorio">
      <span class="bench-tag" data-engine={lab.engineMissing ? 'missing' : 'ready'}>{lab.provenance}</span>
      <div class="bench-row">
        {#each SCENES as scene (scene.id)}
          <button
            class="bench-btn"
            type="button"
            data-on={lab.source === 'scene' && lab.scene === scene.id}
            title={scene.note}
            onclick={() => void lab.openScene(scene.id, 0)}
          >{scene.title}</button>
        {/each}
      </div>
      {#if lab.compare}
        <span class="compare-legend">
          <span data-side="self">tu mitad · {myTreatment === 'traditional' ? 'cromo' : 'propio'}</span>
          <span data-side="rival">rival · {rivalTreatment === 'traditional' ? 'cromo' : 'propio'}</span>
        </span>
      {/if}
      <div class="bench-row">
        <button class="bench-btn" type="button" onclick={() => void lab.openScene(lab.scene, (lab.sceneStep + 1) % (SCENES.find((s2) => s2.id === lab.scene)?.steps ?? 1))}>Siguiente paso</button>
        <button class="bench-btn" type="button" data-on={lab.treatment === 'reimagined'} onclick={() => (lab.treatment = lab.treatment === 'traditional' ? 'reimagined' : 'traditional')}>Tratamiento</button>
        <button class="bench-btn" type="button" data-on={lab.compare} onclick={() => (lab.compare = !lab.compare)}>Comparar</button>
        <button
          class="bench-btn"
          type="button"
          data-on={lab.artPreference === 'study'}
          title={lab.artPreference === 'official' ? 'Usar el estudio del laboratorio en vez del arte oficial' : 'Volver al arte oficial'}
          onclick={() => (lab.artPreference = lab.artPreference === 'official' ? 'study' : 'official')}
        >{lab.artPreference === 'official' ? 'Arte oficial' : 'Estudio'}</button>
        <button class="bench-btn" type="button" onclick={() => lab.inspect(lab.inspected === null ? Number(snap.state.battlefield[0] ?? 0) : null)}>Inspeccionar</button>
      </div>
    </div>
  {/if}

  <div class="fallback-rail" aria-label="Relleno sin ilustración">
    <button class="variant-btn" data-on={lab.fallback === 'veil'} type="button" title="Velo" onclick={() => (lab.fallback = 'veil')}>Velo</button>
    <button class="variant-btn" data-on={lab.fallback === 'sigil'} type="button" title="Sello" onclick={() => (lab.fallback = 'sigil')}>Sello</button>
    <button class="variant-btn" data-on={lab.fallback === 'plate'} type="button" title="Lámina" onclick={() => (lab.fallback = 'plate')}>Lámina</button>
  </div>

  <div class="variant-rail" aria-label="Variantes visuales">
    <button class="variant-btn" data-on={lab.variant === 'atelier'} type="button" title="Atelier" onclick={() => lab.setVariant('atelier')}>A</button>
    <button class="variant-btn" data-on={lab.variant === 'vitral'} type="button" title="Vitral" onclick={() => lab.setVariant('vitral')}>V</button>
    <button class="variant-btn" data-on={lab.variant === 'nocturno'} type="button" title="Nocturno" onclick={() => lab.setVariant('nocturno')}>N</button>
  </div>

  <div class="toasts">
    {#each lab.toasts as toast (toast.id)}<div class="toast" data-tone={toast.tone}>{toast.text}</div>{/each}
  </div>
</main>
