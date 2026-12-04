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

type Status = 'idle' | 'loading' | 'ready' | 'error';
type Variant = 'atelier' | 'vitral' | 'nocturno';

export type Toast = { id: number; text: string; tone: 'info' | 'error' | 'good' };

const STORAGE = 'mesa:lab:v1';

class LabStore {
  snapshot = $state.raw<Snapshot | null>(null);
  status = $state<Status>('idle');
  error = $state<string | null>(null);
  variant = $state<Variant>('atelier');
  pilot = $state(true);
  seed = $state(7);
  busy = $state(false);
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

  private engine: LabEngine | null = null;
  private toastId = 0;
  private historyId = 0;
  private pilotRunning = false;

  get me(): number { return this.snapshot?.viewer ?? 0; }
  get opponent(): number { return this.me === 0 ? 1 : 0; }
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
    this.toasts = [...this.toasts, { id, text, tone }].slice(-3);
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
    this.engine?.dispose();
    this.engine = new LabEngine();
    try {
      const [fixture, tenE] = await Promise.all([
        fetch('/data/catalog/packs/fixture.json').then((r) => r.json()),
        fetch('/data/catalog/packs/10e.json').then((r) => r.json())
      ]);
      const reply = await this.engine.init({ ...fixture, ...tenE }, LAB_DECKS, seed);
      this.apply(reply);
      this.status = 'ready';
      this.note(`Semilla ${seed} · manos repartidas`, 'system');
      this.kickPilot();
    } catch (err) {
      this.status = 'error';
      this.error = err instanceof Error ? err.message : String(err);
    }
  }

  private apply(reply: Snapshot | { ok: false; error?: string }) {
    if (!reply || (reply as { ok: boolean }).ok === false) {
      const message = (reply as { error?: string })?.error ?? 'Phase rechazó la acción.';
      this.error = message;
      this.toast(message, 'error');
      return;
    }
    const next = reply as Snapshot;
    const previousViewer = this.snapshot?.viewer;
    this.snapshot = next;
    this.error = null;
    if (previousViewer !== undefined && previousViewer !== next.viewer) {
      this.attacks = {};
      this.blocks = {};
      this.focus = null;
    }
    this.summarize(next);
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

  async send(action: Action, label: string | null = null) {
    if (!this.engine || !this.snapshot || this.busy) return;
    const actor = this.snapshot.viewer;
    this.busy = true;
    try {
      const reply = await this.engine.act(actor, action);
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
    if (!this.engine || !this.snapshot) return;
    this.autoPlaying = true;
    this.pilot = true;
    const stopAt = this.snapshot.state.turn_number + turns;
    for (let guard = 0; guard < 900; guard++) {
      const snap = this.snapshot;
      if (!snap || snap.outcome || snap.state.turn_number > stopAt) break;
      const waiting = snap.state.waiting_for.type;
      const actor = waiting === 'Priority' ? snap.state.priority_player : snap.viewer;
      const decision = chooseAction(snap, actor);
      if (!decision) break;
      try {
        const reply = await this.engine.act(snap.viewer === actor ? actor : snap.viewer, decision.action);
        this.apply(reply);
      } catch { break; }
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    this.autoPlaying = false;
    this.busy = false;
    this.attacks = {};
    this.blocks = {};
    this.note('Autojuego detenido', 'system');
  }

  autoPlaying = $state(false);

  /**
   * Lleva la mesa hasta una ventana de ataque de tu asiento, deja borrador con
   * todas las criaturas que Phase permite atacar y se detiene ahí. Es el único
   * modo en el que el laboratorio "prepara" algo: sigue siendo Phase quien
   * decide qué criaturas pueden atacar y contra qué.
   */
  async stageCombat(turns = 6, minAttackers = 1) {
    if (!this.engine || !this.snapshot) return;
    this.autoPlaying = true;
    const stopAt = this.snapshot.state.turn_number + turns;
    for (let guard = 0; guard < 900; guard++) {
      const snap = this.snapshot;
      if (!snap || snap.outcome || snap.state.turn_number > stopAt) break;
      const waiting = snap.state.waiting_for.type;
      if (waiting === 'DeclareAttackers' && snap.state.active_player === snap.viewer) {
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
      const actor = waiting === 'Priority' ? snap.state.priority_player : snap.viewer;
      const decision = chooseAction(snap, actor);
      if (!decision) break;
      try {
        this.apply(await this.engine.act(snap.viewer === actor ? actor : snap.viewer, decision.action));
      } catch { break; }
      await new Promise((resolve) => setTimeout(resolve, 12));
    }
    this.autoPlaying = false;
    this.busy = false;
  }

  async kickPilot() {
    if (this.autoPlaying) return;
    if (!this.pilot || this.pilotRunning || !this.snapshot || this.snapshot.outcome) return;
    const snap = this.snapshot;
    const opponentSeat = snap.viewer === 0 ? 1 : 0;
    const chooser = snap.state.waiting_for.type === 'Priority' || snap.state.waiting_for.type === 'MulliganDecision'
      ? (snap.state.waiting_for.type === 'MulliganDecision' ? snap.viewer : snap.state.priority_player)
      : snap.viewer;
    const seat = chooser === snap.viewer ? opponentSeat : chooser;
    const decision = chooseAction(snap, seat);
    if (!decision) return;
    this.pilotRunning = true;
    try {
      const actor = snap.viewer === seat ? seat : snap.viewer;
      const reply = await (this.engine as LabEngine).act(actor, decision.action);
      this.apply(reply);
      this.note(`Rival · ${decision.note}`, 'theirs');
    } catch {
      /* una ventana que el motor rechaza detiene al piloto, no lo repite */
    } finally {
      this.pilotRunning = false;
    }
    if (this.snapshot && !this.snapshot.outcome) setTimeout(() => void this.kickPilot(), 320);
  }

  /** Avanza las ventanas triviales de la silla propia (mantener mano, pasar). */
  async settleOwn() {
    const snap = this.snapshot;
    if (!snap || this.busy) return;
    const type = snap.state.waiting_for.type;
    if (type === 'MulliganDecision') {
      const keep = (snap.legal.actions ?? []).find((a) => a.type === 'MulliganDecision' && (a.data?.choice as { type?: string } | undefined)?.type === 'Keep');
      if (keep) await this.send(keep, 'Conserva la mano');
      return;
    }
    if (type === 'Priority' && snap.state.priority_player === snap.viewer) {
      const pass = this.passAction;
      if (pass) await this.send(pass, 'Pasa la prioridad');
    }
  }

  toggleFocus(id: number) { this.focus = this.focus === id ? null : id; }
  inspect(id: number | null) { this.inspected = id; }
}

export const lab = new LabStore();
