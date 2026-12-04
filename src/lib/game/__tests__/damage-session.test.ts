import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { EngineSnapshot } from '../../engine/types.ts';
import {
  applySuggestion,
  canConfirm,
  createDraft,
  damageWindowAnchor,
  projectDamageWindow,
  setAmount,
  suggestionFits,
  toGameAction,
  type DamageDraft
} from '../resolution.ts';

/**
 * RESOLUTION 1.1 §C · integración del **ciclo de sesión**, no del helper.
 *
 * Importa la clase `GameSession` real (`session.svelte.ts`) con los runes
 * resueltos a valores planos y un `EngineClient` falso que habla el mismo
 * protocolo (`action`/`view`). El flujo que se ejecuta es el de producción:
 * el editor crea el borrador (`beginDamageDraft`), el jugador lo edita y
 * `submitDamageAssignment` atraviesa guarda, límite de envío y respuesta.
 *
 * Capa declarada: **sesión/despacho**, sin DOM, sin worker y sin motor. Las
 * fixtures canónicas de Phase son las de `bin/e2e_scenarios.rs`; aquí no se
 * inventa ninguna regla, sólo se comprueba qué sale hacia Phase y qué conserva
 * el borrador.
 */

type RuneShim = Record<string, unknown>;

interface FakeCall {
  viewer: number;
  action: { type: string; data?: unknown };
  revision: number;
}

const g = globalThis as unknown as RuneShim;
let session: any;
let FakeClient: new () => { calls: FakeCall[]; reply: (viewer: number) => unknown };

function snapshot(
  revision: number,
  identity: string,
  overrides: { viewer?: number; type?: string; total?: number; player?: number } = {}
): EngineSnapshot {
  const viewer = overrides.viewer ?? 0;
  return {
    ok: true,
    viewer,
    seed: 11,
    revision,
    actions_applied: revision,
    metrics: {},
    state: {
      turn_number: 4,
      active_player: 0,
      priority_player: 0,
      phase: 'CombatDamage',
      players: [
        { id: 0, name: 'P0', life: 20, poison: 0, mana_pool: {}, lands_played: 0, hand: [], graveyard: [], library: [] },
        { id: 1, name: 'P1', life: 20, poison: 0, mana_pool: {}, lands_played: 0, hand: [], graveyard: [], library: [] }
      ],
      battlefield: [1, 2, 101],
      stack: [],
      exile: [],
      objects: {
        '1': { id: 1, card_id: 1, owner: 0, controller: 0, zone: 'Battlefield', name: 'Oso 6/6', power: 6, toughness: 6 },
        '2': { id: 2, card_id: 2, owner: 1, controller: 1, zone: 'Battlefield', name: 'Bloqueadora A', power: 2, toughness: 3 },
        '101': { id: 101, card_id: 101, owner: 1, controller: 1, zone: 'Battlefield', name: 'Bloqueadora B', power: 2, toughness: 3 }
      },
      waiting_for: {
        type: overrides.type ?? 'AssignCombatDamage',
        data: {
          player: overrides.player ?? 0,
          attacker_id: 1,
          total_damage: 6,
          blockers: [
            { blocker_id: 2, lethal_minimum: 3 },
            { blocker_id: 101, lethal_minimum: 3 }
          ],
          trample: null,
          defending_player: 1,
          attack_target: { type: 'Player', data: 1 },
          assignment_modes: ['Normal']
        }
      },
      combat: { attackers: [], blocker_assignments: {}, blocker_to_attacker: {} }
    },
    derived: {
      waiting_for_identity: identity,
      combat_damage_normal_total: overrides.total ?? 6,
      attack_targets: { '1': { type: 'Player', data: 1 } }
    },
    legal: { actions: [], spell_costs: {}, by_object: {} }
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
  // El despacho mide el render con `requestAnimationFrame`; en Bun no existe.
  g.requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 0);
  g.cancelAnimationFrame = (id: ReturnType<typeof setTimeout>) => clearTimeout(id);

  const mod = await import('../session.svelte.ts');
  session = (mod as unknown as { session: any }).session;

  FakeClient = class {
    calls: FakeCall[] = [];
    /** Respuesta que el cliente falso devolverá a la próxima acción. */
    next: unknown = null;
    async action(viewer: number, action: { type: string; data?: unknown }, revision: number) {
      this.calls.push({ viewer, action, revision });
      return this.next;
    }
    async view() {
      return this.next;
    }
  } as never;
});

function mount(fx: EngineSnapshot, game = 3, client = new FakeClient()) {
  (session as any).client = client;
  session.snapshot = fx;
  session.gameGeneration = game;
  session.viewer = fx.viewer;
  session.busy = false;
  session.damageNotice = null;
  session.damageConfirmedIdentity = null;
  session.damageDraftAnchor = null;
  session.damageSubmitting = false;
  session.error = null;
  return client as InstanceType<typeof FakeClient>;
}

/** Lo que hace la hoja al nacer el borrador: crea y ancla la ventana. */
function openDraft(): { window: ReturnType<typeof projectDamageWindow>; draft: DamageDraft } {
  const anchor = session.beginDamageDraft();
  const window = projectDamageWindow(session.snapshot);
  if (!window || !anchor) throw new Error('ventana esperada');
  return { window, draft: createDraft(window, anchor) };
}

describe('§C · ciclo de sesión del reparto de daño', () => {
  test('la doble confirmación no envía dos acciones', async () => {
    const fx = snapshot(12, 'id-1');
    const client = mount(fx);
    let release: (value: unknown) => void = () => {};
    const pending = new Promise((resolve) => { release = resolve; });
    (client as any).next = pending;
    const { window, draft } = openDraft();
    const edited = setAmount(window!, draft, 2, 6);
    expect(canConfirm(window!, edited)).toBe(true);

    const first = session.submitDamageAssignment(window!, edited);
    const second = await session.submitDamageAssignment(window!, edited);
    expect(second.kind).toBe('rejected');
    expect(second.code).toBe('assignment_in_flight');
    expect(client.calls.length).toBe(1);

    release(snapshot(13, 'id-2'));
    const accepted = await first;
    expect(accepted.kind).toBe('accepted');
  });

  test('el borrador de una ventana anterior no se envía', async () => {
    const client = mount(snapshot(12, 'id-1'));
    const { window, draft } = openDraft();
    const edited = setAmount(window!, draft, 2, 6);
    // Otra mesa avanzó: la vista se refresca a una ventana nueva del mismo tipo.
    session.snapshot = snapshot(13, 'id-2');
    const outcome = await session.submitDamageAssignment(window!, edited);
    expect(outcome.kind).toBe('stale');
    // RESOLUTION 1.3: la ventana se identifica por `waiting_for_identity`, no
    // por la revisión global; el código dice qué cambió.
    expect(outcome.code).toBe('window_identity_changed');
    expect(client.calls.length).toBe(0);
    expect(session.damageDraftAnchor).toBeNull();
  });

  test('otra ventana del mismo tipo en la misma revisión no se envía', async () => {
    const client = mount(snapshot(12, 'id-1'));
    const { window, draft } = openDraft();
    session.snapshot = snapshot(12, 'id-2');
    const outcome = await session.submitDamageAssignment(window!, setAmount(window!, draft, 2, 6));
    expect(outcome.kind).toBe('stale');
    expect(outcome.code).toBe('window_identity_changed');
    expect(client.calls.length).toBe(0);
  });

  test('un cambio de partida se detecta aunque la identidad coincida', async () => {
    const client = mount(snapshot(12, 'id-1'), 3);
    const { window, draft } = openDraft();
    session.gameGeneration = 4;
    const outcome = await session.submitDamageAssignment(window!, setAmount(window!, draft, 2, 6));
    expect(outcome.kind).toBe('stale');
    expect(outcome.code).toBe('game_changed');
    expect(client.calls.length).toBe(0);
  });

  test('un cambio de asiento rechaza sin borrar el borrador', async () => {
    const client = mount(snapshot(12, 'id-1'));
    const { window, draft } = openDraft();
    session.snapshot = snapshot(12, 'id-1', { viewer: 1 });
    const outcome = await session.submitDamageAssignment(window!, setAmount(window!, draft, 2, 6));
    expect(outcome.kind).toBe('rejected');
    expect(outcome.code).toBe('not_your_window');
    expect(client.calls.length).toBe(0);
    expect(session.damageDraftAnchor).not.toBeNull();
  });

  test('un rechazo real conserva el borrador, no anuncia éxito y se corrige', async () => {
    const client = mount(snapshot(12, 'id-1'));
    const { window, draft } = openDraft();
    const wrong = setAmount(window!, draft, 2, 6);
    // Phase rechaza: mismo revision, sin nueva ventana.
    (client as any).next = { ok: false, code: 'invalid_action', rejected: true, error: 'Ese reparto no es legal.' };
    const rejected = await session.submitDamageAssignment(window!, wrong);
    expect(rejected.kind).toBe('rejected');
    expect(client.calls.length).toBe(1);
    expect(session.damageNotice).toBeTruthy();
    expect(String(session.damageNotice)).not.toContain('confirmado');
    // El borrador sigue vivo y el ancla también: se corrige y se reenvía.
    expect(session.damageDraftAnchor).not.toBeNull();
    (client as any).next = snapshot(13, 'id-2');
    const retried = await session.submitDamageAssignment(window!, setAmount(window!, draft, 2, 6));
    expect(retried.kind).toBe('accepted');
    expect(client.calls.length).toBe(2);
    expect((client.calls[1].action.data as { assignments: [number, number][] }).assignments).toEqual([[2, 6]]);
  });

  test('tras aceptar, una nueva asignación usa un ancla nueva', async () => {
    const client = mount(snapshot(12, 'id-1'));
    const { window, draft } = openDraft();
    (client as any).next = snapshot(13, 'id-2');
    expect((await session.submitDamageAssignment(window!, setAmount(window!, draft, 2, 6))).kind).toBe('accepted');
    expect(session.snapshot.revision).toBe(13);
    // La siguiente ventana nace con su propio ancla y se puede confirmar.
    const next = openDraft();
    expect(session.damageDraftAnchor?.identity).toBe('id-2');
    (client as any).next = snapshot(14, 'id-3');
    expect((await session.submitDamageAssignment(next.window!, setAmount(next.window!, next.draft, 2, 6))).kind).toBe('accepted');
    expect(client.calls.length).toBe(2);
  });

  test('la sugerencia ofrecida produce un borrador que la sesión envía', async () => {
    const fx = snapshot(12, 'id-1');
    (fx.derived as Record<string, unknown>).combat_damage_suggestion = {
      assignments: [[2, 3], [101, 3]],
      trample_damage: 0,
      controller_damage: 0
    };
    const client = mount(fx);
    const { window } = openDraft();
    const anchor = session.beginDamageDraft()!;
    expect(suggestionFits(window!, anchor)).toBe(true);
    const draft = applySuggestion(window!, anchor)!;
    expect(canConfirm(window!, draft)).toBe(true);
    expect(toGameAction(window!, draft)).not.toBeNull();
    (client as any).next = snapshot(13, 'id-2');
    expect((await session.submitDamageAssignment(window!, draft)).kind).toBe('accepted');
  });

  test('sin total publicado la sesión no envía nada', async () => {
    const fx = snapshot(12, 'id-1');
    delete (fx.derived as Record<string, unknown>).combat_damage_normal_total;
    const client = mount(fx);
    const { window, draft } = openDraft();
    expect(window!.totalState).toBe('absent');
    const outcome = await session.submitDamageAssignment(window!, setAmount(window!, draft, 2, 6));
    expect(outcome.kind).toBe('rejected');
    expect(outcome.code).toBe('incomplete_assignment');
    expect(client.calls.length).toBe(0);
  });
});


describe('RESOLUTION 1.2 · bloqueantes', () => {
  test('§1 el ancla pertenece al borrador: sin ancla de sesión no se legitima', async () => {
    const client = mount(snapshot(12, 'id-1'));
    const { window, draft } = openDraft();
    const edited = setAmount(window!, draft, 2, 6);
    // La sesión perdió el espejo del ancla y la mesa avanzó a otra ventana.
    session.damageDraftAnchor = null;
    session.snapshot = snapshot(13, 'id-2');
    const outcome = await session.submitDamageAssignment(window!, edited);
    expect(outcome.kind).toBe('stale');
    expect(outcome.code).toBe('window_identity_changed');
    expect(client.calls.length).toBe(0);
  });

  test('§1 un borrador sin ancla se rechaza (fail-closed), no se re-ancla', async () => {
    const client = mount(snapshot(12, 'id-1'));
    const { window } = openDraft();
    const forged = { mode: 'Normal', amounts: { '2': 6 }, trampleDamage: 0, controllerDamage: 0 } as unknown as DamageDraft;
    const outcome = await session.submitDamageAssignment(window!, forged);
    expect(outcome.kind).toBe('rejected');
    expect(outcome.code).toBe('missing_anchor');
    expect(client.calls.length).toBe(0);
  });

  test('§1 el ancla es inmutable: reescribirla no cambia el borrador', () => {
    const fx = snapshot(12, 'id-1');
    mount(fx);
    const { draft } = openDraft();
    expect(Object.isFrozen(draft.anchor)).toBe(true);
    expect(() => { (draft.anchor as { identity: string }).identity = 'otra'; }).toThrow();
    expect(draft.anchor.identity).toBe('id-1');
    expect(damageWindowAnchor(fx, 3)!.identity).toBe('id-1');
  });

  test('§2 total normal cero con fuerza positiva: se envía un reparto vacío', async () => {
    const fx = snapshot(12, 'id-0');
    (fx.derived as Record<string, unknown>).combat_damage_normal_total = 0;
    (fx.state.waiting_for.data as Record<string, unknown>).total_damage = 7;
    (fx.state.waiting_for.data as Record<string, unknown>).blockers = [];
    const client = mount(fx);
    const { window, draft } = openDraft();
    expect(window!.normalTotal).toBe(0);
    expect(window!.publishedPower).toBe(7);
    expect(canConfirm(window!, draft)).toBe(true);
    (client as any).next = snapshot(13, 'id-1');
    const outcome = await session.submitDamageAssignment(window!, draft);
    expect(outcome.kind).toBe('accepted');
    expect(client.calls.length).toBe(1);
    expect((client.calls[0].action.data as { assignments: unknown[] }).assignments).toEqual([]);
  });

  test('§3 un reparto manual distinto de la sugerencia viaja tal cual', async () => {
    const fx = snapshot(12, 'id-1');
    (fx.derived as Record<string, unknown>).combat_damage_suggestion = {
      assignments: [[2, 3], [101, 3]],
      trample_damage: 0,
      controller_damage: 0
    };
    const client = mount(fx);
    const { window, draft } = openDraft();
    let manual = setAmount(window!, draft, 2, 1);
    manual = setAmount(window!, manual, 101, 5);
    expect(canConfirm(window!, manual)).toBe(true);
    (client as any).next = snapshot(13, 'id-2');
    expect((await session.submitDamageAssignment(window!, manual)).kind).toBe('accepted');
    expect((client.calls[0].action.data as { assignments: [number, number][] }).assignments).toEqual([[2, 1], [101, 5]]);
  });
});

afterAll(() => {
  session.snapshot = null;
});

describe('RESOLUTION 1.3 · la revisión no identifica la ventana', () => {
  test('una sincronización de preferencias que sube la revisión no invalida el borrador', async () => {
    // Reproduce el fallo medido en Chromium (`stale_window` con la identidad
    // intacta): la ventana nace en la revisión 0, el asiento sincroniza sus
    // preferencias —dos acciones que no tocan `waiting_for`— y la confirmación
    // llegaba con `revision: 2` contra un ancla de revisión 0.
    const client = mount(snapshot(0, 'id-1'));
    (client as any).next = snapshot(3, 'id-1', { type: 'Priority' });
    const { window, draft } = openDraft();
    const edited = setAmount(window!, draft, 2, 6);
    session.snapshot = snapshot(2, 'id-1');
    const outcome = await session.submitDamageAssignment(window!, edited);
    expect(outcome.kind).toBe('accepted');
    expect(client.calls.length).toBe(1);
    expect(client.calls[0].action.type).toBe('AssignCombatDamage');
    expect(client.calls[0].revision).toBe(2);
    expect(session.damageNotice).toBeNull();
  });

  test('un rechazo por ventana muerta deja el motivo visible', async () => {
    const client = mount(snapshot(0, 'id-1'));
    const { window, draft } = openDraft();
    const edited = setAmount(window!, draft, 2, 6);
    session.snapshot = snapshot(3, 'id-2');
    const outcome = await session.submitDamageAssignment(window!, edited);
    expect(outcome.kind).toBe('stale');
    // Antes, `clearDamageDraft()` borraba el aviso que acababa de escribirse y
    // la negativa quedaba muda.
    expect(session.damageNotice).toContain('no es la misma');
    expect(client.calls.length).toBe(0);
  });
});
