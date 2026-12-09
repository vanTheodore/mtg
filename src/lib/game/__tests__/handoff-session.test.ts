import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { EngineSnapshot } from '../../engine/types.ts';

/**
 * RESOLUTION 1.2 §6 · el relevo de asiento no se repite dentro del mismo turno.
 *
 * Traza del defecto (informe §5.1): en `priority-long-stack` cada confirmación
 * del aviso «Pasa el dispositivo» volvía a levantar la barrera en la siguiente
 * ventana automática —revision 3→6→7→8 y auto-pasos 1→4—, así que una pila de
 * diez objetos exigía una decena de confirmaciones para progresar.
 *
 * La regla nueva: la barrera de privacidad se levanta la **primera** vez que un
 * asiento aparece en el turno; después, mientras el turno no cambie, el relevo
 * automático sigue sin volver a pedir el dispositivo. Un turno nuevo (robo) sí
 * vuelve a pedirlo.
 */

type RuneShim = Record<string, unknown>;
const g = globalThis as unknown as RuneShim;
let session: any;

function snap(revision: number, viewer: number, turn: number): EngineSnapshot {
  return {
    ok: true,
    viewer,
    seed: 3,
    revision,
    actions_applied: revision,
    metrics: {},
    state: {
      turn_number: turn,
      active_player: turn % 2 === 0 ? 1 : 0,
      priority_player: viewer,
      phase: 'PrecombatMain',
      players: [
        { id: 0, name: 'P0', life: 20, poison: 0, mana_pool: {}, lands_played: 0, hand: [], graveyard: [], library: [] },
        { id: 1, name: 'P1', life: 20, poison: 0, mana_pool: {}, lands_played: 0, hand: [], graveyard: [], library: [] }
      ],
      battlefield: [],
      stack: [],
      exile: [],
      objects: {},
      waiting_for: { type: 'Priority', data: {} },
      combat: { attackers: [], blocker_assignments: {}, blocker_to_attacker: {} }
    },
    derived: {},
    legal: { actions: [{ type: 'PassPriority' }], spell_costs: {}, by_object: {} },
    auto_pass_recommended: true
  } as unknown as EngineSnapshot;
}

beforeAll(async () => {
  g.$state = Object.assign((v: unknown) => v, { raw: (v: unknown) => v, snapshot: (v: unknown) => v });
  g.$derived = Object.assign((v: unknown) => v, { by: (fn: () => unknown) => fn() });
  g.$effect = () => {};
  g.$effect_root = () => {};
  g.$props = () => ({});
  g.$bindable = (v: unknown) => v;
  g.$inspect = () => {};
  g.requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 0);
  g.cancelAnimationFrame = (id: ReturnType<typeof setTimeout>) => clearTimeout(id);
  const mod = await import('../session.svelte.ts');
  session = (mod as any).session;
});

function begin(turn = 3) {
  session.snapshot = snap(1, 0, turn);
  session.revealedViewer = 0;
  session.revealedTurn = turn;
  session.gameGeneration = 1;
  session.viewer = 0;
  session.automaticHandoffViewer = null;
  session.handoffMode = 'turn';
  session.revealedSeats.clear();
  // Lo que hace `start()`/`e2eScenario()` al publicar la primera vista.
  session.revealedSeats.set(0, turn);
}

describe('§6 · relevo automático y progreso de la partida', () => {
  test('UP-144: un pase manual no se reinterpreta en una ventana posterior', async () => {
    begin(3);
    session.busy = false;
    session.queue = Promise.resolve();
    const original = session.client;
    let sends = 0;
    session.client = { action: async () => { sends += 1; throw new Error('no debe enviar'); } };
    try {
      const pending = session.dispatch({ type: 'PassPriority' });
      session.snapshot = snap(2, 1, 3);
      const outcome = await pending;
      expect(outcome.kind).toBe('stale');
      expect(sends).toBe(0);
    } finally { session.client = original; }
  });

  test('UP-144: un destino retirado por Phase no se envía', async () => {
    begin(3);
    session.busy = false;
    session.queue = Promise.resolve();
    session.snapshot.derived.pass_destination = null;
    const original = session.client;
    let sends = 0;
    session.client = { action: async () => { sends += 1; throw new Error('no debe enviar'); } };
    try {
      const outcome = await session.dispatch({ type: 'PassPriority' });
      expect(outcome.kind).toBe('unavailable');
      expect(sends).toBe(0);
    } finally { session.client = original; }
  });

  test('7799: la negativa de auto-pase es independiente del pase manual y protege la cola', async () => {
    begin(3);
    session.busy = false;
    session.queue = Promise.resolve();
    session.snapshot.derived.auto_pass_refusal = 'ShortenedShortcut';
    const original = session.client;
    let sends = 0;
    session.client = { action: async () => { sends += 1; throw new Error('no debe enviar'); } };
    try {
      // Simulates a published candidate DTO; it is not a real 7799 game.
      const outcome = await session.dispatch({ type:'SetAutoPass', data:{mode:{type:'UntilTurnBoundary',until:'EndOfCurrentTurn'}} });
      expect(outcome.kind).toBe('unavailable');
      expect(sends).toBe(0);
      const dispatch = session.dispatch;
      const setFullControl = session.setFullControl;
      let calls = 0;
      session.dispatch = () => { calls += 1; };
      session.setFullControl = () => { calls += 1; };
      try {
        session.passUntilBoundary('EndOfCurrentTurn');
        expect(calls).toBe(0);
        delete session.snapshot.derived.auto_pass_refusal;
        session.passUntilBoundary('EndOfCurrentTurn');
        // The current engine requires an explicit filtered authority projection;
        // this deliberately legacy snapshot has none and must fail closed.
        expect(calls).toBe(0);
      } finally { session.dispatch = dispatch; session.setFullControl = setFullControl; }
    } finally { session.client = original; }
  });

  test('el pase de turno adoptado falla cerrado sin oferta o sin autoridad filtrada', () => {
    begin(3);
    session.fullControlSeats = [];
    const previousPreferences = session.priorityPreferences;
    const dispatch = session.dispatch;
    const playerAction = session.dispatchPlayerAction;
    const calls: unknown[] = [];
    session.dispatch = (...args: unknown[]) => { calls.push(args); };
    session.dispatchPlayerAction = (...args: unknown[]) => { calls.push(args); };
    try {
      session.priorityPreferences = {'0': {mode:'SkipLowUseWindows', stops:{}}};
      expect(session.canRequestPassTurn).toBe(false);
      session.passUntilBoundary('EndOfCurrentTurn');
      session.priorityPreferences = {'0': {mode:'Standard', stops:{}}};
      expect(session.canRequestPassTurn).toBe(false);
      session.passUntilBoundary('EndOfCurrentTurn');
      expect(calls).toEqual([]);
    } finally {
      session.dispatch = dispatch;
      session.dispatchPlayerAction = playerAction;
      session.priorityPreferences = previousPreferences;
    }
  });

  test('una decisión manual adelantada a un autopase en cola conserva la ventana hasta su resultado', async () => {
    begin(3);
    session.busy = false;
    session.status = 'ready';
    session.fullControlSeats = [];
    session.autoPassGate.reset();
    session.syncedPreferences.clear();
    session.syncedPreferences.set(session.preferenceSyncKey(0), session.preferenceFingerprint(0));
    let unblock!: () => void;
    session.queue = new Promise<void>(resolve => { unblock = resolve; });
    const original = session.client;
    const sent: string[] = [];
    session.client = {
      action: async (_actor: number, action: {type: string}) => {
        sent.push(action.type);
        if (action.type === 'PlayLand') return {ok:false, rejected:true, code:'invalid_action', error:'rejected'};
        return {...snap(2, 0, 3), auto_pass_recommended:false};
      }
    };
    try {
      session.maybeAutoPass();
      await Promise.resolve(); // automatic pass is now behind the blocked queue
      const decision = session.dispatch({type:'PlayLand', data:{object_id:40, card_id:40}});
      session.maybeAutoPass(); // a publication while the decision is pending
      expect(session.autoPassGate.held).toBe(true);
      unblock();
      const result = await decision;
      expect(result.kind).toBe('rejected');
      // Once the press has settled, Phase's current recommendation may be
      // reconsidered. No automatic action may have taken the decision first.
      await new Promise(resolve => setTimeout(resolve, 10));
      expect(sent).toEqual(['PlayLand', 'PassPriority']);
    } finally {
      unblock();
      session.autoPassGate.reset();
      session.status = 'idle';
      session.client = original;
    }
  });

  test('una acción manual de resultado incierto no dispara un autopase desde la vista antigua', async () => {
    begin(3);
    session.busy = false;
    session.status = 'ready';
    session.tutorialAutomationActive = false;
    session.fullControlSeats = [];
    session.autoPassGate.reset();
    session.syncedPreferences.clear();
    session.syncedPreferences.set(session.preferenceSyncKey(0), session.preferenceFingerprint(0));
    session.queue = Promise.resolve();
    const original = session.client;
    const sent: string[] = [];
    session.client = {action: async (_actor: number, action: {type: string}) => {
      sent.push(action.type);
      if (action.type === 'PlayLand') throw new Error('timeout');
      return {...snap(2, 0, 3), auto_pass_recommended:false};
    }};
    try {
      const result = await session.dispatch({type:'PlayLand', data:{object_id:40, card_id:40}});
      expect(result.kind).toBe('failed');
      await new Promise(resolve => setTimeout(resolve, 10));
      expect(sent).toEqual(['PlayLand']);
      expect(session.autoPassGate.paused).toBe(true);
    } finally { session.transportUncertain = false; session.autoPassGate.reset(); session.status = 'idle'; session.client = original; }
  });

  test('el pase de turno ligado conserva identidad y actor al salir de la cola, sin reenviar rechazos', async () => {
    const offer = {interactionId:'window-1', response:{type:'choose', data:{choiceId:'turn-1'}}};
    const action = {type:'SetAutoPass', data:{mode:{type:'UntilTurnBoundary', until:'EndOfCurrentTurn'}}};
    const original = session.client;
    try {
      for (const change of ['same', 'choice', 'interaction', 'actor', 'refusal'] as const) {
        begin(3);
        session.status = 'idle';
        session.busy = false;
        session.autoPassGate.reset();
        let unblock!: () => void;
        session.queue = new Promise<void>(resolve => { unblock = resolve; });
        session.snapshot.derived.pass_turn_submission = structuredClone(offer);
        const calls: unknown[][] = [];
        session.client = {action: async (...args: unknown[]) => {
          calls.push(args);
          return {ok:false, rejected:true, code:'invalid_action', error:'refused'};
        }};
        const pending = session.dispatchPlayerAction(action, {passTurn:{actor:0, offer:structuredClone(offer)}});
        const next = snap(2, change === 'actor' ? 1 : 0, 3);
        next.derived.pass_turn_submission = structuredClone(offer);
        if (change === 'choice') (next.derived.pass_turn_submission as any).response.data.choiceId = 'turn-2';
        if (change === 'interaction') (next.derived.pass_turn_submission as any).interactionId = 'window-2';
        if (change === 'refusal') next.derived.auto_pass_refusal = 'ShortenedShortcut';
        session.snapshot = next;
        unblock();
        const result = await pending;
        if (change === 'same') {
          expect(result.kind).toBe('rejected');
          expect(calls).toEqual([[0, action, 2, undefined, offer]]);
        } else {
          expect(['stale','unavailable']).toContain(result.kind);
          expect(calls).toHaveLength(0);
        }
        expect(session.autoPassGate.held).toBe(false);
      }
    } finally { session.autoPassGate.reset(); session.status = 'idle'; session.client = original; }
  });

  test('una fuente con maná y otra habilidad exige elegir sin despachar', () => {
    begin(3);
    session.busy = false;
    session.selected = null;
    session.snapshot.legal.by_object['40'] = [
      { type: 'TapLandForMana', data: { object_id: 40 } },
      { type: 'ActivateAbility', data: { source_id: 40, ability_index: 0 } }
    ];
    const dispatch = session.dispatch;
    let sends = 0;
    session.dispatch = () => { sends++; return Promise.resolve(); };
    try {
      session.selectObject(40);
      expect(session.selected).toBe(40);
      expect(sends).toBe(0);
      session.selectObject(40);
      expect(session.selected).toBeNull();
      expect(sends).toBe(0);
    } finally { session.dispatch = dispatch; }
  });

  test('deshacer maná sólo usa la lista autoritativa del asiento y cede ante una activación', () => {
    begin(3);
    session.busy = false;
    session.snapshot.state.waiting_for = { type: 'OptionalEffectChoice', data: { player: 0 } };
    session.snapshot.state.battlefield = [40, 41];
    session.snapshot.state.objects = {
      '40': { id: 40, zone: 'Battlefield', name: 'Land', tapped: true },
      '41': { id: 41, zone: 'Battlefield', name: 'Land', tapped: true }
    };
    session.snapshot.derived.undoable_mana_taps = [40];
    const dispatch = session.dispatch;
    const sent: unknown[] = [];
    session.dispatch = (action: unknown) => { sent.push(action); return Promise.resolve(); };
    try {
      session.selectObject(41);
      expect(sent).toEqual([]);
      session.selectObject(40);
      expect(sent).toEqual([{ type: 'UntapLandForMana', data: { object_id: 40 } }]);
      sent.length = 0;
      session.snapshot.derived.undoable_mana_taps = [];
      session.selectObject(40);
      expect(sent).toEqual([]);
      session.snapshot.derived.undoable_mana_taps = [40];
      session.snapshot.legal.by_object['40'] = [{ type: 'TapLandForMana', data: { object_id: 40 } }];
      session.selectObject(40);
      expect(sent).toEqual([{ type: 'TapLandForMana', data: { object_id: 40 } }]);
    } finally { session.dispatch = dispatch; }
  });

  test('el primer cambio de asiento automático pide el dispositivo', () => {
    begin(3);
    session.automaticHandoffViewer = 1;
    session.snapshot = snap(2, 1, 3);
    expect(session.needsHandoff).toBe(true);
  });

  test('tras confirmar, el resto del turno no vuelve a pedirlo', () => {
    begin(3);
    session.automaticHandoffViewer = 1;
    session.snapshot = snap(2, 1, 3);
    expect(session.needsHandoff).toBe(true);
    session.confirmHandoff();
    expect(session.needsHandoff).toBe(false);
    // La cadena sigue alternando asientos dentro del mismo turno.
    session.automaticHandoffViewer = 0;
    session.snapshot = snap(3, 0, 3);
    expect(session.needsHandoff).toBe(false);
    session.automaticHandoffViewer = 1;
    session.snapshot = snap(4, 1, 3);
    expect(session.needsHandoff).toBe(false);
  });

  test('diez ventanas automáticas cuestan a lo sumo dos confirmaciones', () => {
    begin(3);
    let confirmations = 0;
    for (let revision = 2; revision <= 11; revision += 1) {
      const viewer = revision % 2;
      session.automaticHandoffViewer = viewer;
      session.snapshot = snap(revision, viewer, 3);
      if (session.needsHandoff) {
        confirmations += 1;
        session.confirmHandoff();
        expect(session.needsHandoff).toBe(false);
      }
    }
    // P0 ya estaba revelado al empezar el turno: sólo P1 se presenta una vez.
    expect(confirmations).toBe(1);
  });

  test('un turno nuevo vuelve a pedir el dispositivo', () => {
    begin(3);
    session.confirmHandoff();
    session.automaticHandoffViewer = 1;
    session.snapshot = snap(9, 1, 4);
    expect(session.needsHandoff).toBe(true);
  });

  test('el modo «cada ventana» sigue pidiéndolo siempre', () => {
    begin(3);
    session.handoffMode = 'every';
    session.snapshot = snap(2, 1, 3);
    expect(session.needsHandoff).toBe(true);
    session.confirmHandoff();
    session.snapshot = snap(3, 0, 3);
    expect(session.needsHandoff).toBe(true);
    session.handoffMode = 'turn';
  });

  test('un asiento al que no se llegó automáticamente no exige barrera dentro del turno', () => {
    begin(3);
    // Cambio de asiento no automático dentro del mismo turno: la regla de
    // siempre (turno o mulligan) sigue siendo la única que lo pide.
    session.snapshot = snap(5, 1, 3);
    expect(session.needsHandoff).toBe(false);
  });
  test.each(['dispatch', 'preferences'])('la finalización antigua no desbloquea la partida nueva: %s', async (kind) => {
    begin(3);
    session.busy = false;
    session.status = 'ready';
    session.transportUncertain = false;
    session.queue = Promise.resolve();
    session.syncedPreferences.clear();
    session.failedPreferenceSync.clear();
    session.preferenceSyncInFlight = null;
    const original = session.client;
    let finish!: (reply: EngineSnapshot) => void;
    let entered!: () => void;
    const sent = new Promise<void>(resolve => { entered = resolve; });
    session.client = { action: () => { entered(); return new Promise<EngineSnapshot>(resolve => { finish = resolve; }); } };
    try {
      if (kind === 'dispatch') session.enqueueDispatch({type:'SetPriorityPassingMode', data:{mode:'Standard'}});
      else session.ensureEnginePreferences(session.snapshot);
      await sent;
      const oldQueue = session.queue;
      expect(session.busy).toBe(true);
      session.gameGeneration += 1;
      session.busy = true; // e.g. an explicit reconciliation in the new game
      finish(snap(2, 0, 3));
      await oldQueue;
      expect(session.busy).toBe(true);
    } finally { session.client = original; session.busy = false; session.preferenceSyncInFlight = null; }
  });

  test('un frame de presentación antiguo no contamina una nueva partida con la misma revisión', async () => {
    begin(3);
    const originalFrame = g.requestAnimationFrame;
    const originalMaybe = session.maybeAutoPass;
    const frames: Array<() => void> = [];
    g.requestAnimationFrame = (callback: () => void) => { frames.push(callback); return frames.length; };
    session.maybeAutoPass = () => {};
    try {
      await session.apply(snap(2, 0, 3));
      expect(frames).toHaveLength(1);
      session.gameGeneration += 1;
      session.snapshot = snap(2, 0, 3); // revision numbers may be reused
      session.lastMetrics = {};
      frames.shift()!();
      frames.shift()!();
      expect(session.lastMetrics.presentation_ms).toBeUndefined();
    } finally { g.requestAnimationFrame = originalFrame; session.maybeAutoPass = originalMaybe; }
  });


});

afterAll(() => {
  session.snapshot = null;

});
