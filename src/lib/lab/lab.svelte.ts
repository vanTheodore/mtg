/**
 * Laboratorio · estado de juego.
 *
 * Una sola partida real de Phase, un solo camino de datos. Lo que cambia entre
 * variantes es únicamente la composición visual: este módulo no sabe nada de
 * píxeles.
 */
import { LabEngine, type Action, type Snapshot } from './engine.ts';
import { chooseAction } from './policy.ts';
import { LAB_DECKS } from './decks.ts';
import { digest, resetFlash } from './feedback.svelte.ts';
import { actionsOfType, readAsk, targetId, windowOwner, type Ask } from './windows.ts';
import { SCENES, loadCatalog, nextStep, sceneSnapshot, type SceneId } from './scenes.ts';
import type { ArtTreatment } from './art.ts';

type Status = 'idle' | 'loading' | 'ready' | 'error';
type Variant = 'atelier' | 'vitral' | 'nocturno';
/**
 * De dónde viene la mesa. `phase` es la partida real del motor WASM; `scene`
 * es una posición preparada sobre el mismo catálogo de cartas, para mirar
 * situaciones que una partida al azar no trae. La mesa nunca las confunde: el
 * origen se lee en el pie («Escena · pila de cinco»).
 */
type Source = 'phase' | 'scene';

export type Toast = { id: number; text: string; tone: 'info' | 'error' | 'good' };

const STORAGE = 'mesa:lab:v1';

class LabStore {
  snapshot = $state.raw<Snapshot | null>(null);
  status = $state<Status>('idle');
  error = $state<string | null>(null);
  variant = $state<Variant>('atelier');
  /** Relleno cuando una carta no tiene pintura propia: se comparan tres. */
  fallback = $state<'veil' | 'sigil' | 'plate'>('sigil');
  pilot = $state(true);
  seed = $state(7);
  busy = $state(false);
  /** Origen de la mesa y, si es escena, cuál y en qué paso. */
  source = $state<Source>('phase');
  scene = $state<SceneId>('stack-five');
  sceneStep = $state(0);
  /** El motor no está disponible (WASM ausente): se dice, no se disimula. */
  engineMissing = $state(false);
  /** Tratamiento de carta: cromo tradicional o sólo arte (tema opcional). */
  treatment = $state<ArtTreatment>('traditional');
  /** De dónde sale la ilustración cuando hay más de una fuente. */
  artPreference = $state<'official' | 'study'>('official');
  /** Comparación lado a lado en la mesa (tradicional vs. propio). */
  compare = $state(false);
  /** Carta enfocada: se eleva y muestra su texto. */
  focus = $state<number | null>(null);
  /** Carta abierta a tamaño lectura. */
  inspected = $state<number | null>(null);
  /** Borrador de ataque: id → destino. */
  attacks = $state<Record<string, unknown>>({});
  /** Borrador de bloqueo: bloqueadora → atacantes. */
  blocks = $state<Record<string, number[]>>({});
  toasts = $state<Toast[]>([]);
  history = $state<{ id: number; text: string; tone: 'mine' | 'theirs' | 'system' }[]>([]);
  lastEvent = $state<string | null>(null);
  /** Objetos marcados en una ventana de selección múltiple. */
  chosen = $state<number[]>([]);
  /** Reparto local de daño: id → cantidad, antes de enviar. */
  assignment = $state<Record<string, number>>({});
  /** Zona abierta sobre la mesa (cementerio / exilio). */
  peek = $state<'grave' | 'exile' | 'rival-grave' | 'rival-exile' | null>(null);

  private engine: LabEngine | null = null;
  private toastId = 0;
  private historyId = 0;
  private pilotRunning = false;
  /** Asiento que mira la mesa. Se fija al empezar y no cambia de lado. */
  seat = $state(0);
  /** El jugador ya conservó la mano: la decisión que quede es la del rival. */
  private handKept = false;
  /** El jugador ya firmó su mano; el piloto firma la del rival una sola vez. */
  private playerKept = false;
  private rivalKept = false;

  /**
   * La silla propia es la que se eligió al empezar. Phase devuelve la vista del
   * actor y, al jugar por el rival, `viewer` cambia: `seat` no.
   */
  get me(): number { return this.seat; }
  get opponent(): number { return this.seat === 0 ? 1 : 0; }
  get myPlayer() { return this.snapshot?.state.players[this.me] ?? null; }
  get rival() { return this.snapshot?.state.players[this.opponent] ?? null; }
  get objects(): Record<string, Record<string, unknown>> { return this.snapshot?.state.objects ?? {}; }
  get battlefield(): Record<string, unknown>[] {
    return (this.snapshot?.state.battlefield ?? [])
      .map((id) => this.objects[String(id)])
      .filter(Boolean);
  }
  get hand(): Record<string, unknown>[] {
    return (this.myPlayer?.hand ?? []).map((id) => this.objects[String(id)]).filter(Boolean);
  }
  get rivalHandCount(): number { return this.rival?.hand.length ?? 0; }
  get stack() { return this.snapshot?.state.stack ?? []; }
  get waiting(): string { return this.snapshot?.state.waiting_for.type ?? 'Idle'; }
  get phase(): string { return this.snapshot?.state.phase ?? ''; }
  get turn(): number { return this.snapshot?.state.turn_number ?? 0; }
  get myTurn(): boolean { return this.snapshot?.state.active_player === this.me; }
  get priority(): boolean { return this.snapshot?.state.priority_player === this.me; }
  get combat() { return this.snapshot?.state.combat ?? null; }
  /** Rótulo del origen, en voz baja: «Escena · pila de cinco». */
  get provenance(): string {
    if (this.source === 'scene') {
      const found = SCENES.find((s) => s.id === this.scene);
      return `Escena · ${found?.title.toLowerCase() ?? 'preparada'}`;
    }
    return `Phase · semilla ${this.seed}`;
  }

  get actionsFor(): (id: number) => Action[] {
    const byObject = this.snapshot?.legal.by_object ?? {};
    return (id: number) => byObject[String(id)] ?? [];
  }

  get passAction(): Action | null {
    return (this.snapshot?.legal.actions ?? []).find((a) => a.type === 'PassPriority') ?? null;
  }

  get decisions(): Action[] {
    return (this.snapshot?.legal.actions ?? []).filter((a) => a.type !== 'PassPriority');
  }

  constructor() {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STORAGE);
      if (saved === 'vitral' || saved === 'nocturno' || saved === 'atelier') this.variant = saved;
    }
  }

  setVariant(next: Variant) {
    this.variant = next;
    try { localStorage.setItem(STORAGE, next); } catch { /* private mode */ }
  }

  toast(text: string, tone: Toast['tone'] = 'info') {
    const id = ++this.toastId;
    // Un mismo aviso repetido no se apila: se refresca.
    const others = this.toasts.filter((toast) => toast.text !== text);
    this.toasts = [...others, { id, text, tone }].slice(-3);
    setTimeout(() => { this.toasts = this.toasts.filter((t) => t.id !== id); }, 4200);
  }

  private note(text: string, tone: 'mine' | 'theirs' | 'system' = 'system') {
    this.history = [...this.history.slice(-40), { id: ++this.historyId, text, tone }];
  }

  async start(seed = this.seed) {
    this.seed = seed;
    this.status = 'loading';
    this.error = null;
    this.snapshot = null;
    this.attacks = {};
    this.blocks = {};
    this.focus = null;
    this.inspected = null;
    this.history = [];
    this.handKept = false;
    this.chosen = [];
    this.assignment = {};
    resetFlash();
    this.engine?.dispose();
    this.engine = new LabEngine();
    try {
      const [fixture, tenE] = await Promise.all([
        fetch('/data/catalog/packs/fixture.json').then((r) => r.json()),
        fetch('/data/catalog/packs/10e.json').then((r) => r.json())
      ]);
      const reply = await this.engine.init({ ...fixture, ...tenE }, LAB_DECKS, seed);
      this.seat = reply.viewer;
      this.source = 'phase';
      this.engineMissing = false;
      this.apply(reply);
      this.status = 'ready';
      this.note(`Semilla ${seed} · manos repartidas`, 'system');
      this.kickPilot();
    } catch (err) {
      // Sin WASM no hay partida. La mesa no se queda en blanco: abre la escena
      // preparada y lo dice, para que nadie crea que está jugando contra Phase.
      this.engineMissing = true;
      await this.openScene('stack-five', 0);
      this.note('Motor no disponible · mesa preparada sobre el catálogo', 'system');
      void err;
    }
  }

  /**
   * Abre una posición preparada. Los objetos salen del catálogo que la app ya
   * publica; la forma del snapshot es la del motor, así que la mesa no cambia
   * de camino de datos entre una partida y una escena.
   */
  async openScene(id: SceneId, step = 0) {
    await loadCatalog();
    this.source = 'scene';
    this.scene = id;
    this.sceneStep = step;
    this.status = 'ready';
    this.error = null;
    this.attacks = {};
    this.blocks = {};
    this.chosen = [];
    this.assignment = {};
    this.history = [];
    resetFlash();
    const snap = sceneSnapshot(id, step);
    this.seat = 0;
    this.snapshot = snap;
    this.error = null;
    digest(snap, this.seat);
    const found = SCENES.find((s) => s.id === id);
    if (found) this.note(found.title, 'system');
  }

  /** Avanza el guion de la escena con la acción elegida. */
  private async advanceScene(action: Action) {
    const result = nextStep(this.scene, this.sceneStep, action);
    if (!result.ok) {
      this.lastEvent = result.note ?? 'La escena no admite esa acción.';
      this.toast(this.lastEvent, 'error');
      return;
    }
    await this.openScene(this.scene, result.step);
  }

  /**
   * Integra la respuesta del motor. `quiet` se usa para las jugadas del piloto:
   * un rechazo del rival no es un aviso para el jugador ni un error de la mesa.
   */
  private apply(reply: Snapshot | { ok: false; error?: string }, quiet = false) {
    if (!reply || (reply as { ok: boolean }).ok === false) {
      const message = (reply as { error?: string })?.error ?? 'Phase rechazó la acción.';
      if (quiet) { this.lastEvent = message; return; }
      // Una acción rechazada no es un fallo de la mesa: el motor sigue en pie.
      this.lastEvent = message;
      this.note(message, 'system');
      this.toast(message, 'error');
      return;
    }
    const next = reply as Snapshot;
    this.snapshot = next;
    this.error = null;
    this.chosen = [];
    this.assignment = {};
    digest(next, this.seat);
    this.summarize(next);
  }

  /** La ventana de Phase traducida a una sola forma: qué se decide y con qué. */
  get ask(): Ask {
    const snap = this.snapshot;
    if (!snap) return { kind: 'idle' };
    // La mesa sólo pide lo que la silla propia puede decidir. Mientras decide
    // el rival, la ventana se anuncia pero no se toca.
    if (this.owner !== this.me) return { kind: 'idle' };
    return readAsk(
      snap.state.waiting_for as unknown as Record<string, unknown>,
      (snap.legal.actions ?? []) as unknown as Record<string, unknown>[],
      snap.state.objects as unknown as Record<string, Record<string, unknown>>,
      this.assignment
    );
  }

  /** Silla a la que pertenece la decisión abierta. */
  get owner(): number {
    const snap = this.snapshot;
    if (!snap) return -1;
    return windowOwner(snap.state.waiting_for as unknown as Record<string, unknown>, snap.state.priority_player);
  }

  /** ¿La decisión abierta es del rival? Entonces la mesa sólo mira. */
  get rivalDeciding(): boolean {
    const snap = this.snapshot;
    if (!snap) return false;
    return this.owner !== this.seat && snap.state.waiting_for.type !== 'Priority';
  }

  /** Objetivos legales de la ventana actual, para encender la mesa. */
  get targetPool(): Set<number> {
    const snap = this.snapshot;
    const set = new Set<number>();
    if (!snap) return set;
    if (this.owner !== this.seat) return set;
    for (const action of snap.legal.actions ?? []) {
      if (action.type !== 'ChooseTarget') continue;
      const id = targetId(action.data?.target);
      if (id !== null) set.add(id);
    }
    return set;
  }

  /** ¿La mesa espera que el jugador toque una carta? */
  get awaitingTable(): boolean {
    return this.targetPool.size > 0;
  }

  toggleChosen(id: number) {
    this.chosen = this.chosen.includes(id) ? this.chosen.filter((x) => x !== id) : [...this.chosen, id];
  }

  /** Una línea de registro por lo que el motor acaba de contar. */
  private summarize(snap: Snapshot) {
    const events = (snap.events ?? []) as { type?: string; data?: Record<string, unknown> }[];
    for (const event of events.slice(-6)) {
      const type = event.type ?? '';
      const data = event.data ?? {};
      const name = (id: unknown) => typeof id === 'number' ? String(snap.state.objects[String(id)]?.name ?? '') : '';
      let text: string | null = null;
      if (type === 'LandPlayed') text = `${name(data.object_id ?? data.card_id)} entra girada`; 
      if (type === 'SpellCast' || type === 'SpellCastEvent') text = `Lanza ${name(data.object_id ?? data.source_id)}`;
      if (type === 'AttackersDeclared') text = 'Declara atacantes';
      if (type === 'BlockersDeclared') text = 'Declara bloqueadoras';
      if (type === 'DamageDealt') text = 'Se asigna daño';
      if (type === 'LifeChanged' && typeof data.delta === 'number') text = `${data.delta > 0 ? '+' : ''}${data.delta} vidas`;
      if (text) { this.lastEvent = text; this.note(text, 'system'); }
    }
  }


  /**
   * Envía una acción y se queda con la vista del asiento propio. Phase devuelve
   * la vista del actor, así que cuando juega el rival hay que volver a mirar
   * desde nuestra silla: la mesa nunca cambia de lado sola.
   */
  private async actAs(actor: number, action: Action): Promise<Snapshot | { ok: false; error?: string }> {
    const engine = this.engine;
    const seat = this.seat;
    if (!engine) return { ok: false, error: 'motor no listo' };
    const reply = await engine.act(actor, action);
    if ((reply as { ok?: boolean })?.ok === false) return reply;
    const next = reply as Snapshot;
    if (next.viewer === seat) return next;
    return engine.view(seat);
  }

  async send(action: Action, label: string | null = null) {
    if (!this.snapshot || this.busy) return;
    // Una escena tiene guion propio: no se le pide al motor lo que no hay.
    if (this.source === 'scene') {
      this.busy = true;
      try {
        if (label) this.note(label, 'mine');
        await this.advanceScene(action);
      } finally {
        this.busy = false;
      }
      return;
    }
    if (!this.engine) return;
    const actor = this.seat;
    this.busy = true;
    try {
      const reply = await this.actAs(actor, action);
      if (action.type === 'MulliganDecision') { this.handKept = true; this.playerKept = true; }
      this.apply(reply);
      if (label) this.note(label, actor === this.me ? 'mine' : 'theirs');
      this.attacks = {};
      this.blocks = {};
    } catch (err) {
      this.toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      this.busy = false;
      this.kickPilot();
    }
  }

  /**
   * El piloto juega el turno de la silla que no mira, y también completa las
   * ventanas de la silla propia cuando el jugador no quiere hacerlas a mano.
   * Se detiene en cuanto hay una decisión que sólo el jugador puede tomar.
   */
  /** Juega sola las dos sillas hasta dejar la mesa en un estado interesante. */
  async autoplay(turns = 7) {
    if (this.source === 'scene') {
      const found = SCENES.find((s) => s.id === this.scene);
      await this.openScene(this.scene, (this.sceneStep + 1) % (found?.steps ?? 1));
      return;
    }
    if (!this.engine || !this.snapshot) return;
    this.autoPlaying = true;
    this.pilot = true;
    const stopAt = this.snapshot.state.turn_number + turns;
    for (let guard = 0; guard < 900; guard++) {
      const snap = this.snapshot;
      if (!snap || snap.outcome || snap.state.turn_number > stopAt) break;
      const waiting = snap.state.waiting_for.type;
      const actor = waiting === 'Priority' ? snap.state.priority_player : this.owner;
      // El autojuego no responde por el jugador: en cuanto la mesa tiene una
      // decisión real de su silla (elegir carta, objetivo, bloqueo, reparto) se
      // detiene y la deja servida sobre la mesa.
      if (this.ask.kind !== 'idle' && !this.pilotAnswers(actor)) break;
      // Las acciones legales vienen para el asiento que mira: si juega el otro,
      // hay que leer su perspectiva antes de elegir.
      const view = actor === this.seat ? snap : await this.perspective(actor);
      const decision = view ? chooseAction(view, actor) : null;
      if (!decision) break;
      try {
        // Quien firma es la silla que decide; `viewer` sólo es la perspectiva.
        const reply = await this.actAs(actor, decision.action);
        this.apply(reply, true);
      } catch { break; }
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    this.autoPlaying = false;
    this.busy = false;
    this.attacks = {};
    this.blocks = {};
    this.note('Mesa avanzada', 'system');
  }

  autoPlaying = $state(false);

  /**
   * Desarrolla la silla propia sin decidir nada: juega tierras y despliega
   * criaturas de la mano. Sirve para juzgar la mesa con las dos mitades
   * pobladas; cualquier ventana real (objetivos, bloqueo, reparto) se detiene.
   */
  async develop(turns = 4) {
    if (this.source === 'scene') return;
    if (!this.engine || !this.snapshot) return;
    this.autoPlaying = true;
    const stopAt = this.snapshot.state.turn_number + turns;
    for (let guard = 0; guard < 500; guard++) {
      const snap = this.snapshot;
      if (!snap || snap.outcome || snap.state.turn_number > stopAt) break;
      const type = snap.state.waiting_for.type;
      if (type !== 'Priority' || snap.state.priority_player !== this.seat) break;
      if (this.ask.kind !== 'idle') break;
      const actions = snap.legal.actions ?? [];
      const pass = actions.find((a) => a.type === 'PassPriority') ?? null;
      if (!pass) break;
      const own = snap.state.active_player === this.seat;
      if (!own) { this.autoPlaying = false; await this.send(pass, 'Pasa'); return; }
      let chosen: Action | null = null;
      let label = '';
      if (snap.state.phase === 'PreCombatMain' || snap.state.phase === 'PostCombatMain') {
        for (const list of Object.values(snap.legal.by_object ?? {})) {
          const land = list.find((a) => a.type === 'PlayLand');
          if (land) { chosen = land; label = 'Juega una tierra'; break; }
        }
        if (!chosen) {
          for (const list of Object.values(snap.legal.by_object ?? {})) {
            const cast = list.find((a) => a.type === 'CastSpell');
            if (cast) { chosen = cast; label = 'Lanza un hechizo'; break; }
          }
        }
      }
      try {
        this.apply(await this.actAs(this.seat, chosen ?? pass), true);
      } catch { break; }
      if (label) this.note(label, 'mine');
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    this.autoPlaying = false;
    this.busy = false;
    this.attacks = {};
    this.blocks = {};
    this.note('Mesa desarrollada', 'system');
  }

  /**
   * Lleva la mesa hasta una ventana de ataque de tu asiento, deja borrador con
   * todas las criaturas que Phase permite atacar y se detiene ahí. Es el único
   * modo en el que el laboratorio "prepara" algo: sigue siendo Phase quien
   * decide qué criaturas pueden atacar y contra qué.
   */
  async stageCombat(turns = 6, minAttackers = 1) {
    if (this.source === 'scene') { await this.openScene('combat-multi', 0); return; }
    if (!this.engine || !this.snapshot) return;
    this.autoPlaying = true;
    const stopAt = this.snapshot.state.turn_number + turns;
    for (let guard = 0; guard < 900; guard++) {
      const snap = this.snapshot;
      if (!snap || snap.outcome || snap.state.turn_number > stopAt) break;
      const waiting = snap.state.waiting_for.type;
      if (waiting === 'DeclareAttackers' && snap.state.active_player === this.seat) {
        const data = snap.state.waiting_for.data ?? {};
        const byAttacker = (data.valid_attack_targets_by_attacker ?? {}) as Record<string, unknown[]>;
        const draft: Record<string, unknown> = {};
        for (const [id, targets] of Object.entries(byAttacker)) {
          if (!Array.isArray(targets) || !targets.length) continue;
          if (snap.state.objects[id]?.tapped === true) continue;
          draft[id] = targets.find((t) => (t as { type?: string }).type === 'Player') ?? targets[0];
        }
        if (Object.keys(draft).length >= minAttackers) {
          this.attacks = draft;
          break;
        }
        // Todavía no hay una mesa que valga la pena mirar: se sigue jugando.
        this.attacks = {};
      }
      const actor = waiting === 'Priority' ? snap.state.priority_player : this.owner;
      const decision = chooseAction(snap, actor);
      if (!decision) break;
      try {
        this.apply(await this.actAs(actor, decision.action), true);
      } catch { break; }
      await new Promise((resolve) => setTimeout(resolve, 12));
    }
    this.autoPlaying = false;
    this.busy = false;
  }

  async kickPilot() {
    if (this.source === 'scene') return;
    if (this.autoPlaying) return;
    if (!this.pilot || this.pilotRunning || !this.snapshot || this.snapshot.outcome) return;
    const snap = this.snapshot;
    const type = snap.state.waiting_for.type;
    const opponentSeat = this.opponent;
    // El piloto sólo firma lo que no es del jugador. La prioridad la publica
    // `priority_player`; el resto de ventanas, la silla que decide.
    const owner = type === 'Priority' ? snap.state.priority_player : this.owner;
    if (type === 'MulliganDecision') {
      if (!this.handKept) return;
    } else if (owner === this.seat) return;
    const seat = type === 'MulliganDecision' || owner === this.seat ? opponentSeat : owner;
    // Las acciones legales se publican para el asiento que mira: para decidir
    // por el rival hay que mirar desde su silla, no desde la nuestra.
    const view = type === 'MulliganDecision' ? snap : await this.perspective(seat);
    if (!view) return;
    const decision = chooseAction(view, seat) ?? (type === 'MulliganDecision'
      ? { action: { type: 'MulliganDecision', data: { choice: { type: 'Keep' } } } as Action, note: 'conserva la mano' }
      : null);
    if (!decision) return;
    this.pilotRunning = true;
    try {
      const actor = type === 'MulliganDecision' && !this.playerKept ? this.seat : opponentSeat;
      this.apply(await this.actAs(actor, decision.action), true);
      this.note(`Rival · ${decision.note}`, 'theirs');
    } catch {
      /* una ventana que el motor rechaza detiene al piloto, no lo repite */
    } finally {
      this.pilotRunning = false;
    }
    if (this.snapshot && !this.snapshot.outcome) setTimeout(() => void this.kickPilot(), 320);
  }

  /** Vista desde un asiento concreto, para leer sus acciones legales. */
  private async perspective(seat: number): Promise<Snapshot | null> {
    if (!this.engine) return null;
    if (this.snapshot?.viewer === seat) return this.snapshot;
    try { return await this.engine.view(seat); } catch { return null; }
  }

  /**
   * ¿El piloto puede resolver esta ventana por el rival sin pisar la decisión
   * del jugador? Sólo cuando la ventana pertenece a la otra silla.
   */
  private pilotAnswers(actor: number): boolean {
    return actor !== this.seat;
  }

  /** Avanza las ventanas triviales de la silla propia (mantener mano, pasar). */
  async settleOwn() {
    if (this.source === 'scene') { await this.send(this.passAction ?? { type: 'PassPriority' }, 'Pasa la prioridad'); return; }
    const snap = this.snapshot;
    if (!snap || this.busy) return;
    const type = snap.state.waiting_for.type;
    if (type === 'MulliganDecision') {
      const keep = (snap.legal.actions ?? []).find((a) => a.type === 'MulliganDecision' && (a.data?.choice as { type?: string } | undefined)?.type === 'Keep');
      if (keep) await this.send(keep, 'Conserva la mano');
      return;
    }
    if (type === 'Priority' && snap.state.priority_player === this.seat) {
      const pass = this.passAction;
      if (pass) await this.send(pass, 'Pasa la prioridad');
    }
  }

  toggleFocus(id: number) { this.focus = this.focus === id ? null : id; }
  inspect(id: number | null) { this.inspected = id; }
}

export const lab = new LabStore();

// Sonda de desarrollo: permite mirar el estado real desde la consola sin
// añadir paneles a la mesa.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __lab: LabStore }).__lab = lab;
  void import('./feedback.svelte.ts').then((mod) => ((window as unknown as { __flash: unknown }).__flash = mod.flash));
}
