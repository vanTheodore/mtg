import { describe, expect, test } from 'bun:test';
import type { EngineSnapshot, GameAction, GameObject, TargetRef } from '#lib/engine/types.ts';
import {
  effectDestination, effectTag, readTargetChoiceKind, targetActionFor, targetChoiceKindLabel,
  targetDisplayLabel, targetIntentLabel, targetingPrompt
} from '#lib/game/targeting.ts';

/**
 * DTO sintéticos con la forma que publica el puente WASM. No son reglas de
 * Magic: comprueban que la proyección lee lo que Phase envía y **no inventa**
 * cuando el pin no lo manda. Los estados con motor real viven en
 * `static/e2e-scenarios` y se ejercen en Chromium.
 */
function object(id: number, name: string, zone = 'Battlefield'): GameObject {
  return { id, card_id: id, owner: 0, controller: 0, zone, name };
}

function snapshot(patch: (s: EngineSnapshot) => void = () => {}): EngineSnapshot {
  const value: EngineSnapshot = {
    ok: true, viewer: 0, seed: 42, revision: 1, actions_applied: 0,
    state: {
      turn_number: 2, active_player: 0, priority_player: 0, phase: 'PreCombatMain',
      waiting_for: { type: 'Priority', data: { player: 0 } },
      players: [], battlefield: [], stack: [], exile: [],
      objects: { '100': object(100, 'Savannah Lions'), '300': object(300, 'Lightning Bolt', 'Stack') },
      combat: null
    },
    derived: {},
    legal: { actions: [{ type: 'PassPriority' }], spell_costs: {}, by_object: {} },
    metrics: {}
  };
  patch(value);
  return value;
}

const choose = (target: TargetRef | null): GameAction => ({ type: 'ChooseTarget', data: { target } });

function targetWindow(patch: (s: EngineSnapshot) => void = () => {}) {
  return snapshot((s) => {
    s.state.waiting_for = {
      type: 'TargetSelection',
      data: {
        player: 0,
        pending_cast: { object_id: 300, cost: { type: 'Red', amount: 1 } },
        target_slots: [{ legal_targets: [{ Player: 1 }, { Object: 100 }], effect_kind: 'DealDamage' }],
        selection: { current_slot: 0, selected_slots: [], current_legal_targets: [{ Player: 1 }, { Object: 100 }] }
      }
    };
    s.legal.actions = [choose({ Player: 1 }), choose({ Object: 100 })];
    patch(s);
  });
}

describe('UX-TARGETING · lectura del slot', () => {
  test('un slot obligatorio no ofrece «sin objetivo» aunque la interfaz lo desee', () => {
    const prompt = targetingPrompt(targetWindow())!;
    expect(prompt.slotIndex).toBe(0);
    expect(prompt.slotCount).toBe(1);
    expect(prompt.optional).toBe(false);
    expect(prompt.canSkip).toBe(false);
    expect(prompt.mustChoose).toBe(true);
    expect(prompt.skipAction).toBeNull();
    expect(prompt.choices.map((c) => c.label)).toEqual(['Jugador 2', 'Savannah Lions']);
  });

  test('un slot opcional sólo puede omitirse cuando Phase publica ChooseTarget{null}', () => {
    const prompt = targetingPrompt(targetWindow((s) => {
      (s.state.waiting_for.data as { target_slots: unknown[] }).target_slots = [
        { legal_targets: [{ Object: 100 }], optional: true, effect_kind: 'DealDamage' }
      ];
      s.legal.actions = [choose({ Object: 100 }), choose(null)];
    }))!;
    expect(prompt.optional).toBe(true);
    expect(prompt.canSkip).toBe(true);
    expect(prompt.mustChoose).toBe(false);
    expect(prompt.skipAction).toEqual(choose(null));
  });

  test('optional sin acción de omisión se muestra opcional pero sin botón', () => {
    const prompt = targetingPrompt(targetWindow((s) => {
      (s.state.waiting_for.data as { target_slots: unknown[] }).target_slots = [
        { legal_targets: [{ Object: 100 }], optional: true }
      ];
      s.legal.actions = [choose({ Object: 100 })];
    }))!;
    expect(prompt.optional).toBe(true);
    expect(prompt.canSkip).toBe(false);
  });

  test('el anunciante (chooser) se conserva; si no viene, no se inventa', () => {
    expect(targetingPrompt(targetWindow())!.chooser).toBeNull();
    const announced = targetingPrompt(targetWindow((s) => {
      (s.state.waiting_for.data as { target_slots: unknown[] }).target_slots = [
        { legal_targets: [{ Object: 100 }], chooser: 1 }
      ];
    }))!;
    expect(announced.chooser).toBe(1);
    expect(announced.authorized).toBe(true);
  });

  test('un prompt de otro asiento no autoriza al espectador', () => {
    const prompt = targetingPrompt(targetWindow((s) => { s.viewer = 1; }))!;
    expect(prompt.player).toBe(0);
    expect(prompt.authorized).toBe(false);
    // La acción existe en el snapshot, pero la superficie no debe despacharla.
    expect(targetActionFor(targetWindow((s) => { s.viewer = 1; }), { Object: 100 })).toBeUndefined();
  });

  test('ya elegidos: se muestran y no se vuelven a ofrecer', () => {
    const prompt = targetingPrompt(targetWindow((s) => {
      (s.state.waiting_for.data as { selection: unknown }).selection = {
        current_slot: 1,
        selected_slots: [{ Player: 1 }],
        current_legal_targets: [{ Player: 1 }, { Object: 100 }]
      };
      (s.state.waiting_for.data as { target_slots: unknown[] }).target_slots = [
        { legal_targets: [{ Player: 1 }] },
        { legal_targets: [{ Player: 1 }, { Object: 100 }] }
      ];
    }))!;
    expect(prompt.slotIndex).toBe(1);
    expect(prompt.slotCount).toBe(2);
    expect(prompt.chosen).toEqual([{ index: 0, target: { Player: 1 }, label: 'Jugador 2' }]);
    // Player 2 ya está elegido: aunque el slot lo declare, no es clicable otra vez.
    expect(prompt.choices.map((c) => c.label)).toEqual(['Savannah Lions']);
  });

  test('un objetivo que el slot ya no ofrece no se presenta como clicable', () => {
    const prompt = targetingPrompt(targetWindow((s) => {
      (s.state.waiting_for.data as { selection: unknown }).selection = {
        current_slot: 0, selected_slots: [], current_legal_targets: [{ Object: 100 }]
      };
    }))!;
    expect(prompt.choices.map((c) => c.label)).toEqual(['Savannah Lions']);
  });

  test('sin ventana de objetivos devuelve null (no un panel vacío)', () => {
    expect(targetingPrompt(snapshot())).toBeNull();
  });
});

describe('UX-TARGETING · metadatos del motor', () => {
  test('current_target_kind se traduce y se conserva el degradado a Object', () => {
    expect(targetChoiceKindLabel(readTargetChoiceKind({ current_target_kind: { type: 'Players' } }))).toBe('Jugador');
    expect(targetChoiceKindLabel(readTargetChoiceKind({
      current_target_kind: { type: 'Objects', data: { category: 'Creature' } }
    }))).toBe('Criatura');
    expect(targetChoiceKindLabel(readTargetChoiceKind({
      current_target_kind: { type: 'ObjectsAndPlayers', data: { category: 'Permanent' } }
    }))).toBe('Objeto o jugador · Permanente');
    expect(readTargetChoiceKind({ current_target_kind: { type: 'Objects' } })?.type).toBe('Objects');
    expect(readTargetChoiceKind({})).toBeNull();
    expect(readTargetChoiceKind({ current_target_kind: 'Players' })).toBeNull();
  });

  test('effect_kind acepta la forma string y la forma etiquetada', () => {
    expect(effectTag('DealDamage')).toBe('DealDamage');
    expect(effectTag({ type: 'Destroy' })).toBe('Destroy');
    expect(effectTag(null)).toBeNull();
    expect(effectTag({})).toBeNull();
  });

  test('la intención sólo se nombra cuando el tag es reconocible', () => {
    expect(targetIntentLabel('Destroy', null)).toBe('Destruirá');
    expect(targetIntentLabel('Counter', null)).toBe('Contrarrestará');
    expect(targetIntentLabel('ChangeZone', { type: 'Destination', data: 'Graveyard' })).toBe('Moverá a el cementerio');
    expect(targetIntentLabel('ChangeZone', { type: 'Destination', destination: 'Exile' })).toBe('Moverá a el exilio');
    expect(targetIntentLabel('Pump', { type: 'Modification', data: 'Up' })).toBe('Aumentará fuerza y resistencia');
    expect(targetIntentLabel('Pump', { type: 'Modification', data: 'Down' })).toBe('Reducirá fuerza y resistencia');
    expect(targetIntentLabel('RuntimeHandled', null)).toBeNull();
    expect(targetIntentLabel(null, null)).toBeNull();
  });

  test('effectDestination no inventa una zona que el detalle no nombre', () => {
    expect(effectDestination({ type: 'Destination', data: 'Library' })).toBe('la biblioteca');
    expect(effectDestination({ type: 'Modification', data: 'Up' })).toBeNull();
    expect(effectDestination('Graveyard')).toBeNull();
  });

  test('la etiqueta de un objetivo de la pila dice dónde está', () => {
    const objects = { '100': object(100, 'Savannah Lions'), '300': object(300, 'Lightning Bolt', 'Stack'), '7': object(7, 'Raise Dead', 'Graveyard') };
    expect(targetDisplayLabel({ Object: 300 }, objects)).toBe('Lightning Bolt');
    expect(targetDisplayLabel({ Object: 7 }, objects)).toBe('Raise Dead (el cementerio)');
    expect(targetDisplayLabel({ Player: 0 }, objects)).toBe('Jugador 1');
  });
});
