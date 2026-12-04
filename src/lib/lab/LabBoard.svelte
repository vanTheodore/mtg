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
  const myWidth = $derived(cardWidth(myCreatures.length, 178, 1180));
  const rivalWidth = $derived(cardWidth(rivalCreatures.length, 164, 1080));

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
  let combatArcs = $state<{ key: string; d: string; kind: string }[]>([]);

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

  $effect(() => {
    const attackers = snap?.state.combat?.attackers ?? [];
    void lab.blocks;
    void lab.attacks;
    if (!attackers.length && !Object.keys(lab.blocks).length && !Object.keys(lab.attacks).length) { combatArcs = []; return; }
    let cancelled = false;
    const plan = async () => {
      await tick();
      await new Promise((resolve) => setTimeout(resolve, 40));
      if (cancelled) return;
      const layer = document.querySelector('.lab');
      if (!layer) return;
      const base = layer.getBoundingClientRect();
      const center = (el: Element | null) => {
        if (!el) return null;
        const box = el.getBoundingClientRect();
        if (!box.width) return null;
        return { x: box.left - base.left + box.width / 2, y: box.top - base.top + box.height / 2 };
      };
      const seats = document.querySelectorAll('.portrait');
      const arcs: { key: string; d: string; kind: string }[] = [];
      const arc = (fromId: number, to: { x: number; y: number } | null, kind: string) => {
        if (!to) return;
        const el = document.querySelector(`[data-perm-id="${fromId}"]`);
        const from = center(el);
        if (!from) return;
        // El arco sale del borde de la carta, no de su centro: la ilustración no
        // se tacha.
        const box = el?.getBoundingClientRect();
        if (box) from.y = box.top - base.top + 6;
        // El arco rodea la mesa por el margen: nunca cruza las cartas del rival.
        const side = Math.sign(from.x - to.x) || 1;
        const control = { x: to.x + side * 330, y: from.y };
        arcs.push({
          key: `${kind}-${fromId}`,
          kind,
          d: `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`
        });
      };
      // Un solo trazo: la línea de ataque es una, no una madeja. Las cartas
      // que avanzan son las que dicen cuántos van.
      const marching = [
        ...attackers.map((a) => Number(a.object_id)),
        ...Object.keys(lab.attacks).map(Number)
      ];
      if (marching.length) {
        let leftX = Infinity;
        let sumY = 0;
        let counted = 0;
        for (const id of marching) {
          const box = document.querySelector(`[data-perm-id="${id}"]`)?.getBoundingClientRect();
          if (!box) continue;
          leftX = Math.min(leftX, box.left - base.left);
          sumY += box.top - base.top + box.height / 2;
          counted += 1;
        }
        const seat = center(seats[0] ?? null);
        if (counted && seat && Number.isFinite(leftX)) {
          const fromX = leftX - 6;
          const fromY = sumY / counted;
          // Rodea la mesa por el margen: el trazo no tapa ninguna ilustración.
          arcs.push({
            key: 'assault',
            kind: 'attack',
            d: `M ${fromX} ${fromY} C ${fromX - 200} ${fromY - 10}, ${seat.x + 210} ${fromY - 90}, ${seat.x + 22} ${seat.y + 34}`
          });
        }
      }
      for (const [blockerId, list] of Object.entries(lab.blocks)) {
        for (const attackerId of list) arc(Number(blockerId), center(document.querySelector(`[data-perm-id="${attackerId}"]`)), 'block');
      }
      combatArcs = arcs;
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

  /** Texto de la ventana en curso, en el idioma de la mesa. */
  const prompt = $derived.by(() => {
    if (!snap) return 'Preparando la mesa…';
    if (snap.outcome) return snap.outcome.draw ? 'Tablas.' : (snap.outcome.winner === lab.me ? 'Victoria.' : 'Derrota.');
    if (waiting === 'MulliganDecision') return '¿Conservas la mano?';
    if (waiting === 'DeclareAttackers') return snap.state.active_player === lab.me ? 'Declara tus atacantes.' : 'El rival declara atacantes.';
    if (waiting === 'DeclareBlockers') return snap.state.active_player === lab.me ? 'El rival declara bloqueadoras.' : 'Elige bloqueadoras.';
    if (waiting === 'TargetSelection' || waiting === 'TriggerTargetSelection' || waiting === 'MultiTargetSelection') return 'Elige un objetivo en la mesa.';
    if (waiting === 'ManaPayment' || waiting === 'ManaAbilityManaPayment' || waiting === 'ManaSourceSelection') return 'Paga el coste.';
    if (waiting === 'Priority') {
      if (lab.stack.length) return `La pila se resuelve. ${lab.priority ? 'Puedes responder.' : 'Espera.'}`;
      return lab.priority ? (lab.myTurn ? 'Tu turno.' : 'Puedes responder.') : 'El rival decide.';
    }
    return PHASE_COPY[snap.state.phase] ?? 'Decisión de Phase.';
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
    const cardWidth = narrow ? 80 : viewport < 1100 ? 116 : 158;
    const room = viewport - (narrow ? 28 : 520);
    const step = count <= 1 ? cardWidth : Math.min(narrow ? 58 : 126, Math.max(24, (room - cardWidth) / (count - 1)));
    return cards.map((_, index) => {
      const center = (count - 1) / 2;
      const offset = (index - center) * step;
      const rot = (index - center) * Math.min(narrow ? 1.5 : 2.6, 16 / Math.max(1, count));
      const lift = Math.abs(index - center) ** 2 * (count > 6 ? 2.2 : narrow ? 1.4 : 4);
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
</script>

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

    <!-- campo -->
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
                data-candidate={targetIds.has(Number(object.id)) ? 'true' : undefined}
                data-perm-id={object.id}
                data-dim={targetIds.size > 0 && !targetIds.has(Number(object.id))}
                data-target={targetIds.has(Number(object.id)) ? 'true' : undefined}
                {...fxAttrs(object)}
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
                <div class="perm-frame"><CardFace {object} /></div>
                {#if counterList(object).length}
                  <span class="perm-counters">
                    {#each counterList(object) as [kind, value] (kind)}<span class="counter" title={kind}>{value > 1 ? `${value}` : ''}{kind === '+1/+1' ? '+' : kind === '-1/-1' ? '−' : kind.slice(0, 2)}</span>{/each}
                  </span>
                {/if}
                {#if object.summoning_sick === true}<span class="perm-mark" data-tone="sick">Indisp.</span>{/if}
                {#if Number(object.damage_marked ?? 0) > 0}<span class="perm-badge" style="background:linear-gradient(180deg,#ffc2b4,#d97b62)">{object.damage_marked}</span>{/if}
              </div>
            {/each}
          </div>
          <div class="lane" data-kind="lands">
            {#each rivalLandGroups as group (group.key)}
              <span class="land-pill" data-color={landColor(group.name)} data-tapped={group.items.every((o) => o.tapped === true)}>
                <span class="gem"></span><span class="pl">{group.name}</span><span class="pn">{group.items.length}</span>
              </span>
            {/each}
            {#each rivalOther as object (object.id)}
              <div class="perm" style="--w:72px" data-tapped={object.tapped === true} role="button" tabindex="0" aria-label={String(object.name)} onclick={() => clickPermanent(object)}>
                <div class="perm-frame"><CardFace {object} /></div>
              </div>
            {/each}
          </div>
        </div>
      </div>

      {#if lab.battlefield.length === 0}
      <div class="medallion" data-busy={lab.priority && waiting === 'Priority'}>
        <span class="who">{lab.priority ? 'Tu prioridad' : 'Prioridad rival'}</span>
        <span class="num">{snap.state.turn_number}</span>
        <span class="sub">{snap.state.active_player === lab.me ? 'tu turno' : 'turno rival'}</span>
      </div>
      {/if}

      <div class="half" data-side="self">
        <div class="mat-line" aria-hidden="true"></div>
        <div class="rows">
          <div class="lane" data-kind="lands">
            {#each myLandGroups as group (group.key)}
              <button
                class="land-pill"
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
                class="perm"
                style="--w:84px"
                data-hover={hovered === object.id}
                data-actable={actable.has(Number(object.id))}
                role="button"
                tabindex="0"
                aria-label={String(object.name)}
                onmouseenter={() => (hovered = Number(object.id))}
                onmouseleave={() => (hovered = null)}
                onclick={() => clickPermanent(object)}
              >
                <div class="perm-frame"><CardFace {object} /></div>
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
              >
                <div class="perm-frame"><CardFace {object} /></div>
                {#if Array.isArray(object.attachments) && object.attachments.length}
                  <div class="attachments">
                    {#each object.attachments as attachedId (String(attachedId))}
                      {@const aura = lab.objects[String(attachedId)]}
                      <span class="aura" title={String(aura?.name ?? '')}>
                        {#if aura && artFor(String(aura.name))}<img src={artFor(String(aura.name))} alt="" />{/if}
                      </span>
                    {/each}
                  </div>
                {/if}
                {#if counterList(object).length}
                  <span class="perm-counters">
                    {#each counterList(object) as [kind, value] (kind)}<span class="counter" title={kind}>{value > 1 ? `${value}` : ''}{kind === '+1/+1' ? '+' : kind === '-1/-1' ? '−' : kind.slice(0, 2)}</span>{/each}
                  </span>
                {/if}
                {#if lab.attacks[String(object.id)]}<span class="perm-edge" data-tone="attack" aria-hidden="true"></span>{/if}
                {#if lab.blocks[String(object.id)]}<span class="perm-edge" data-tone="block" aria-hidden="true"></span>{/if}
                {#if Number(object.damage_marked ?? 0) > 0}<span class="perm-badge" style="background:linear-gradient(180deg,#ffc2b4,#d97b62)">{object.damage_marked}</span>{/if}
              </div>
            {/each}
          </div>
        </div>
      </div>
    </div>

    <!-- arcos de combate -->
    <svg class="combat-lines" aria-hidden="true">
      {#each combatArcs as arc (arc.key)}
        <path d={arc.d} data-kind={arc.kind}></path>
      {/each}
      {#if combatArcs.length}
        <circle class="tip" r="4.5" cx={String(combatArcs[0].d).split(' ').slice(-2)[0]} cy={String(combatArcs[0].d).split(' ').slice(-1)[0]}></circle>
      {/if}
    </svg>

    <!-- pila: la carta que está por resolver, no una lista de trámites -->
    {#if lab.stack.length}
      {@const top = lab.stack[lab.stack.length - 1]}
      {@const topCard = lab.objects[String(top.source_id)]}
      <div class="stack-zone" aria-label="Pila">
        {#each lab.stack as entry, index (entry.id)}
          {@const source = lab.objects[String(entry.source_id)]}
          <div
            class="stack-entry"
            data-top={index === lab.stack.length - 1}
            data-new={index === lab.stack.length - 1 && fx.stack.push !== null ? 'true' : undefined}
            data-resolving={fx.stack.resolve === Number(entry.id) ? 'true' : undefined}
          >
            <span class="stack-thumb">
              {#if source && artFor(String(source.name))}<img src={artFor(String(source.name))} alt="" />{/if}
            </span>
            <span class="stack-copy">
              <span class="stack-name">{source?.name ?? 'Objeto'}</span>
              <span class="stack-kind">{index === lab.stack.length - 1 ? 'Se resuelve ahora' : `${lab.stack.length - index}º en resolverse`}</span>
            </span>
            {#if index === lab.stack.length - 1 && lab.priority && lab.passAction}
              <button class="stack-go" type="button" onclick={pass}>Resolver</button>
            {/if}
          </div>
        {/each}
        {#if fx.stack.countered !== null && topCard}
          <span class="stack-countered">Contrarrestado</span>
        {/if}
      </div>
    {/if}

    <!-- registro -->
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

    <!-- reparto de daño: fichas con el número que se puede tocar -->
    {#if ask.kind === 'distribute'}
      {@const left = ask.total - Object.values(ask.assignment).reduce((a, b) => a + b, 0)}
      <div class="distribute" role="group" aria-label={ask.prompt}>
        <span class="heap"><span class="dice"></span>{left > 0 ? `${left} por repartir` : 'repartido'}</span>
        {#each ask.entries as entry (entry)}
          {@const value = ask.assignment[String(entry)] ?? 0}
          <span class="slot">
            <span class="nm">{objectName(lab.objects, entry)}</span>
            <button class="step" type="button" aria-label="Quitar uno" onclick={() => bumpDistribute(entry, -1)}>−</button>
            <span class="n">{value}</span>
            <button class="step" type="button" aria-label="Añadir uno" onclick={() => bumpDistribute(entry, 1)}>+</button>
          </span>
        {/each}
        <button class="ask-choice" type="button" disabled={left !== 0} onclick={commitDistribute}>Repartir</button>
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
            {lab.stack.length ? 'Resolver' : 'Pasar'}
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
      <button class="bench-btn" type="button" onclick={() => void lab.autoplay(8)} title="Deja que las dos sillas jueguen">Avanzar mesa</button>
      <button class="bench-btn" type="button" onclick={() => { lab.attacks = {}; lab.blocks = {}; void lab.settleOwn(); }} title="Juega tu ventana">Mi turno</button>
      <button class="bench-btn" type="button" onclick={() => void lab.stageCombat(14, 3)} title="Avanza hasta una declaración de ataque">Preparar combate</button>
      <button class="bench-btn" type="button" onclick={() => lab.inspect(lab.inspected === null ? Number(snap.state.battlefield[0] ?? snap.state.players[lab.me].hand[0]) : null)} title="Abrir una carta">Inspeccionar</button>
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
