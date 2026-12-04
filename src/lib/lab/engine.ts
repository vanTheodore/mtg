/**
 * Laboratorio · puente directo al WASM de Phase.
 *
 * Habla el mismo protocolo/ABI que `#lib/engine/client.ts` (OP 1/2/4, worker
 * `engine.worker.ts`), pero no trae consigo la capa de interacción de Mesa: el
 * laboratorio decide su propia composición y su propio flujo. El motor, sus
 * reglas y sus DTO son exactamente los del pin.
 */
import { OP } from '#lib/engine/protocol.ts';

export type Snapshot = {
  ok: true;
  viewer: number;
  revision: number;
  seed: number;
  outcome?: { winner: number | null; draw: boolean } | null;
  state: {
    turn_number: number;
    active_player: number;
    priority_player: number;
    phase: string;
    waiting_for: { type: string; data?: Record<string, unknown> };
    players: {
      id: number; life: number; hand: number[]; library_count: number;
      graveyard: number[]; exile: number[]; is_eliminated: boolean;
      mana_pool: { total: number; white: number; blue: number; black: number; red: number; green: number; colorless: number };
      poison_counters: number; energy: number; lands_played_this_turn: number;
    }[];
    battlefield: number[];
    stack: { id: number; source_id: number; controller: number; kind?: { type?: string } }[];
    objects: Record<string, Record<string, unknown>>;
    combat?: {
      attackers: { object_id: number; defending_player: number; attack_target: unknown; blocked: boolean }[];
      blocker_assignments?: Record<string, number[]>;
      blocker_to_attacker?: Record<string, number[]>;
    } | null;
  };
  derived: Record<string, unknown>;
  legal: { actions: Action[]; by_object: Record<string, Action[]>; spell_costs: Record<string, unknown> };
  events?: unknown[];
  auto_pass_recommended?: boolean;
  metrics?: Record<string, number>;
};

export type Action = { type: string; data?: Record<string, unknown> };
export type Loaded = { snapshot: Snapshot | null; error: string | null };

type Pending = { resolve: (snap: Snapshot) => void; reject: (error: Error) => void };

export class LabEngine {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  private boot(): Worker {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('../engine/engine.worker.ts', import.meta.url), { type: 'module' });
    this.worker.addEventListener('message', (event: MessageEvent<{ id: number; reply?: unknown; error?: string }>) => {
      const entry = this.pending.get(event.data.id);
      if (!entry) return;
      this.pending.delete(event.data.id);
      if (event.data.error) entry.reject(new Error(event.data.error));
      else entry.resolve(event.data.reply as Snapshot);
    });
    this.worker.addEventListener('error', (event) => {
      for (const entry of this.pending.values()) entry.reject(new Error(event.message || 'worker'));
      this.pending.clear();
    });
    return this.worker;
  }

  private call(op: number, payload: unknown): Promise<Snapshot> {
    const worker = this.boot();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, op, payload: JSON.parse(JSON.stringify(payload)) });
    });
  }

  init(catalog: unknown, decks: unknown, seed: number) {
    return this.call(OP.INIT, { protocol_version: 2, catalog, decks, seed, first_player: 0 });
  }
  act(actor: number, action: Action) {
    return this.call(OP.ACTION, { actor, action });
  }
  view(viewer: number) {
    return this.call(OP.VIEW, viewer);
  }
  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
