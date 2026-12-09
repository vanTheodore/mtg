import type { Page } from '@playwright/test';
import { OP } from '../../../src/lib/engine/protocol';

export const ENGINE_ACTION_OP = OP.ACTION;

export interface WorkerTraceRequest {
  kind: 'request';
  workerId: number;
  id: number;
  op: number;
  payload: unknown;
}

export interface WorkerTraceResponse {
  kind: 'response';
  workerId: number;
  id: number;
  reply?: {
    ok?: boolean;
    code?: string;
    error?: string;
    revision?: number;
    viewer?: number;
    actions_applied?: number;
    waiting?: string;
    phase?: string;
    pass_submission?: unknown;
    pass_turn_submission?: unknown;
    pass_turn_response_to?: number;
    pass_turn_cancel_seats?: number[];
    private_pass_turn_shortcuts_present?: boolean;
    visible_auto_pass_seats?: string[];
    auto_pass_refusal?: string | null;
    /** UP-137.1: Phase's own combat attackers (object, defending player, target). */
    attackers?: Array<{
      object_id: number;
      defending_player: number;
      attack_target: { type: string; data: number };
      blocked: boolean;
    }>;
  };
  error?: string;
}

export type WorkerTraceEntry = WorkerTraceRequest | WorkerTraceResponse;

/**
 * Record the actual browser Worker wire, not a UI counter. Requests retain the
 * action payload and expected revision; replies retain the engine's outcome and
 * state identity without copying the full snapshot into the test page.
 */
export async function installEngineWorkerTrace(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type TraceEntry = {
      kind: 'request' | 'response';
      workerId: number;
      id: number;
      op?: number;
      payload?: unknown;
      reply?: {
        ok?: boolean;
        code?: string;
        error?: string;
        revision?: number;
        viewer?: number;
        actions_applied?: number;
        waiting?: string;
        phase?: string;
        pass_submission?: unknown;
        pass_turn_submission?: unknown;
        pass_turn_response_to?: number;
        pass_turn_cancel_seats?: number[];
        private_pass_turn_shortcuts_present?: boolean;
        visible_auto_pass_seats?: string[];
        auto_pass_refusal?: string | null;
        attackers?: Array<{
          object_id: number;
          defending_player: number;
          attack_target: { type: string; data: number };
          blocked: boolean;
        }>;
      };
      error?: string;
    };
    type TracedWindow = Window & { __mesaEngineWorkerTrace?: TraceEntry[] };
    const target = window as TracedWindow;
    target.__mesaEngineWorkerTrace = [];
    const nativeWorker = window.Worker;
    let nextWorkerId = 1;
    const clone = (value: unknown): unknown => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

    window.Worker = class extends nativeWorker {
      private readonly mesaWorkerId: number;

      constructor(scriptURL: string | URL, options?: WorkerOptions) {
        super(scriptURL, options);
        this.mesaWorkerId = nextWorkerId++;
        this.addEventListener('message', (event: MessageEvent) => {
          const message = event.data ?? {};
          const reply = message.reply ?? {};
          target.__mesaEngineWorkerTrace?.push({
            kind: 'response',
            workerId: this.mesaWorkerId,
            id: Number(message.id),
            reply: {
              ok: reply.ok,
              code: reply.code,
              error: reply.error,
              revision: reply.revision,
              viewer: reply.viewer,
              actions_applied: reply.actions_applied,
              waiting: reply.state?.waiting_for?.type,
              phase: reply.state?.phase,
              pass_submission: reply.derived?.pass_submission,
              pass_turn_submission: reply.derived?.pass_turn_submission,
              pass_turn_response_to: reply.viewer_interaction?.passTurnResponseTo,
              pass_turn_cancel_seats: reply.viewer_interaction?.passTurnCancelSeats,
              private_pass_turn_shortcuts_present: reply.state ? Object.hasOwn(reply.state, 'pass_turn_shortcuts') : undefined,
              visible_auto_pass_seats: reply.state?.auto_pass ? Object.keys(reply.state.auto_pass) : undefined,
              auto_pass_refusal: reply.derived?.auto_pass_refusal ?? null,
              attackers: reply.state?.combat?.attackers
            },
            error: message.error
          });
        });
      }

      postMessage(message: unknown, transfer?: unknown): void {
        const request = message as { id?: number; op?: number; payload?: unknown } | null;
        target.__mesaEngineWorkerTrace?.push({
          kind: 'request',
          workerId: this.mesaWorkerId,
          id: Number(request?.id),
          op: Number(request?.op),
          payload: clone(request?.payload)
        });
        if (transfer === undefined) super.postMessage(message);
        else super.postMessage(message, transfer as never);
      }
    };
  });
}

/**
 * What Mesa asked Phase and what Phase answered, paired by Worker message id.
 *
 * Ids and machine codes only — never a card name, a hand or a private zone. The
 * caller emits one `checkpoint` per line because the CI annotator bounds each
 * description, so the pairing has to survive being printed line by line.
 */
export function actionTraceLines(trace: WorkerTraceEntry[], limit = 5): string[] {
  const replies = new Map<number, WorkerTraceResponse>();
  for (const entry of trace) {
    if (entry.kind === 'response') replies.set(entry.id, entry);
  }
  const lines: string[] = [];
  for (const entry of trace) {
    if (entry.kind !== 'request' || entry.op !== ENGINE_ACTION_OP) continue;
    const payload = entry.payload as
      | { action?: { type?: string; data?: Record<string, unknown> }; expected_revision?: number }
      | undefined;
    const type = payload?.action?.type ?? '?';
    const data = payload?.action?.data ?? {};
    const subject = data.object_id ?? data.card_id ?? (data.target ? JSON.stringify(data.target) : '');
    const reply = replies.get(entry.id)?.reply;
    const code = reply ? (reply.ok ? 'ok' : reply.code ?? (reply.error ? 'error' : 'not-ok')) : 'sin respuesta';
    lines.push(
      `${type}(${subject})->${code} a=${reply?.actions_applied ?? '?'} w=${reply?.waiting ?? '?'} v=${reply?.viewer ?? '?'} rev=${reply?.revision ?? '?'}`
    );
  }
  return lines.slice(-limit);
}

export async function readEngineWorkerTrace(page: Page): Promise<WorkerTraceEntry[]> {
  return page.evaluate(() => {
    type TraceEntry = WorkerTraceEntry;
    type TracedWindow = Window & { __mesaEngineWorkerTrace?: TraceEntry[] };
    return (window as TracedWindow).__mesaEngineWorkerTrace?.map((entry) => structuredClone(entry)) ?? [];
  });
}
