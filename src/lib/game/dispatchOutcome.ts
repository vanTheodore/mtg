import type { EngineReply } from '#lib/engine/types.ts';

/**
 * What one dispatch actually achieved.
 *
 * The sheet used to infer success from "the revision went up". That is not a
 * proof: `dispatch` re-views after `stale_action`, and a re-view can move the
 * revision by itself, so a rejected action could look accepted. Worse, it made
 * the UI's behaviour depend on a number it did not own.
 *
 * These are the only outcomes a caller may branch on:
 *
 *  - `accepted`    the engine applied the action and returned the new state
 *  - `stale`       the state had moved; the view was refreshed, nothing applied
 *  - `rejected`    the engine refused this action and said why
 *  - `failed`      transport/worker error; nothing is known about the action
 *  - `unavailable` there was no state to act on (or a dispatch is in flight)
 */
export type DispatchOutcomeKind = 'accepted' | 'stale' | 'rejected' | 'failed' | 'unavailable';

export interface DispatchOutcome {
  kind: DispatchOutcomeKind;
  /** Revision the engine reported after the reply, when it reported one. */
  revision?: number;
  /** Revision actually sent to Phase, when a dispatch reached the engine. */
  actionRevision?: number;
  /** Engine code (`stale_action`, `invalid_action`…) when there was one. */
  code?: string;
  /** Human sentence in es-419, ready to show. */
  message?: string;
}

/**
 * Snapshot identity required by callers that must not send a stale action.
 *
 * `viewer` + `revision` are the historical pair. `window` y `game` se añadieron
 * en UX-COMBAT-DECLARATION 1.2: dos ventanas del **mismo tipo** en revisiones
 * distintas son instancias distintas, y una acción no puede cruzar a otra
 * partida. Son opcionales para no cambiar el contrato de quien ya las omite.
 */
export interface DispatchExpectation {
  viewer: number;
  revision: number;
  /** Tipo de `waiting_for` desde el que se originó la acción. */
  window?: string;
  /** Generación de partida (sesión del motor) desde la que se originó. */
  game?: number;
}

/** Snapshot actual contra el que se comparan las expectativas. */
export interface DispatchSnapshot {
  viewer: number;
  revision: number;
  window?: string;
  game?: number;
}

/** Exact identity check used at the serial queue's send boundary. */
export function dispatchExpectationMatches(
  expected: DispatchExpectation,
  current: DispatchSnapshot | null
): boolean {
  if (!current) return false;
  if (current.viewer !== expected.viewer || current.revision !== expected.revision) return false;
  if (expected.window !== undefined && current.window !== expected.window) return false;
  if (expected.game !== undefined && current.game !== expected.game) return false;
  return true;
}

const STALE_MESSAGE = 'La partida cambió mientras elegías. La vista se actualizó; vuelve a intentarlo.';
const REJECTED_MESSAGE = 'Phase no acepta esa elección todavía. Revisa objetivos, fuentes de maná o criaturas seleccionadas y vuelve a intentarlo.';

export function classifyDispatch(input: {
  /** Revision the action was built against. */
  actionRevision: number;
  /** Revision the UI had when the dispatch started. */
  snapshotBefore: number;
  reply: EngineReply | null;
  reViewed: boolean;
  error?: unknown;
  skipped?: boolean;
}): DispatchOutcome {
  if (input.skipped) {
    return { kind: 'unavailable', message: 'No hay una partida activa que pueda aceptar esa acción.' };
  }
  if (input.error !== undefined) {
    const detail = input.error instanceof Error ? input.error.message : String(input.error);
    return { kind: 'failed', message: `No se pudo enviar la acción: ${detail}` };
  }
  const reply = input.reply;
  if (!reply) return { kind: 'failed', message: 'No se pudo enviar la acción.' };
  if (reply.ok === true) {
    return { kind: 'accepted', revision: reply.revision };
  }
  const code = reply.code;
  if (code === 'stale_action') {
    return { kind: 'stale', code, revision: reply.revision, message: STALE_MESSAGE };
  }
  const rejected = code === 'invalid_action' || reply.rejected === true;
  return {
    kind: 'rejected',
    code,
    revision: reply.revision,
    message: rejected ? REJECTED_MESSAGE : (reply.error || REJECTED_MESSAGE)
  };
}
