import { OP, type WorkerRequest, type WorkerResponse } from './protocol';
import type { EngineReply, EngineSnapshot, GameAction } from './types';

export class EngineClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: EngineReply) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout>; sentAt: number }>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    if (import.meta.env.DEV) {
      // Development scenarios select a separate WASM and pass the fixture ID
      // to the worker. This branch is removed from the production bundle.
      const workerUrl = new URL('./engine.worker.ts', import.meta.url);
      const scenario = new URLSearchParams(location.search).get('e2e-scenario');
      if (scenario) workerUrl.searchParams.set('e2e-scenario', scenario);
      this.worker = new Worker(workerUrl, { type: 'module' });
    } else {
      // Vite recognizes only this direct Worker(new URL(...)) form as a worker
      // entry point. A URL constructed separately copies raw TS as an asset and
      // makes the production game fail before the first decision.
      this.worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
    }
    const worker = this.worker;
    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      if (this.worker !== worker) return;
      const { id, reply, error, metrics } = event.data;
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      clearTimeout(entry.timer);
      if (error) entry.reject(new Error(error));
      else {
        const r = reply as EngineReply;
        if (r.ok && metrics) {
          const transport_ms = Math.max(0, performance.now() - entry.sentAt - (metrics.worker_ms ?? 0));
          r.metrics = { ...r.metrics, ...metrics, transport_ms };
        }
        entry.resolve(r);
      }
    });
    worker.addEventListener('error', (event) => {
      if (this.worker !== worker) return;
      // A failed Worker cannot reliably service later requests. Reject all
      // current work, release its timers and allow an explicit new start to
      // create a fresh Worker; do not replay any action or fabricate a state.
      this.worker = null;
      worker.terminate();
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(event.message || 'Error del worker del motor'));
      }
      this.pending.clear();
    });
    return worker;
  }

  private send(op: number, payload: unknown, timeoutMs = 30_000): Promise<EngineReply> {
    // Serialize before reserving a timeout: invalid payloads must not leave a
    // pending request that no Worker could ever answer.
    const clonedPayload = JSON.parse(JSON.stringify(payload));
    const worker = this.ensure();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('El motor no respondió a tiempo.'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, sentAt: performance.now() });
      // Svelte runes proxies are not structured-cloneable; cross the worker
      // boundary with plain JSON only.
      const msg: WorkerRequest = { id, op, payload: clonedPayload };
      try {
        worker.postMessage(msg);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  async init(payload: unknown): Promise<EngineReply> {
    return this.send(OP.INIT, payload, 120_000);
  }

  /** Development-only bridge for browser E2E states built by Phase GameScenario. */
  async e2eScenario(payload: unknown): Promise<EngineReply> {
    if (!import.meta.env.DEV) throw new Error('Phase GameScenario is available only in the E2E development build.');
    return this.send(OP.E2E_SCENARIO, payload, 120_000);
  }

  async action(actor: number, action: GameAction, expectedRevision?: number, passSubmission?: unknown, passTurnSubmission?: unknown): Promise<EngineReply> {
    return this.send(OP.ACTION, { actor, action, expected_revision: expectedRevision,
      pass_submission: passSubmission, pass_turn_submission: passTurnSubmission });
  }

  /** Re-read Phase's current actor after an uncertain transport outcome. */
  async snapshot(): Promise<EngineReply> {
    return this.send(OP.SNAPSHOT, null);
  }

  async view(viewer: number): Promise<EngineReply> {
    return this.send(OP.VIEW, viewer);
  }

  terminate() {
    this.worker?.terminate();
    this.worker = null;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Motor terminado'));
    }
    this.pending.clear();
  }
}

export function isSnapshot(reply: EngineReply): reply is EngineSnapshot {
  return reply.ok === true;
}
