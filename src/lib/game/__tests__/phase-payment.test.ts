import { describe, expect, test } from 'bun:test';
import { phasePaymentAction } from '../phase-payment.ts';
import type { GameAction } from '#lib/engine/types.ts';

describe('Phase payment preference', () => {
  test('stamps the full cast family and activations without mutating offers', () => {
    for (const type of ['CastSpell', 'CastSpellForFree', 'CastSpellAsMiracle', 'CastSpellAsMadness', 'CastSpellAsSneak', 'CastSpellAsWebSlinging', 'ActivateAbility']) {
      const action: GameAction = { type, data: { object_id: 12, payment_mode: { type: 'Auto' } } };
      expect(phasePaymentAction(action, true)).toEqual({ type, data: { object_id: 12, payment_mode: { type: 'Manual' } } });
      expect(action.data?.payment_mode).toEqual({ type: 'Auto' });
      expect(phasePaymentAction(action, false)).toBe(action);
    }
  });
  test('honors preference precedence and never downgrades a manually offered ability', () => {
    const cast: GameAction = {type:'CastSpell',data:{object_id:12}};
    expect(phasePaymentAction(cast, false, 'autoExceptSacrificialMana').data?.payment_mode).toEqual({type:'AutoExceptSacrificialMana'});
    expect(phasePaymentAction(cast, true, 'autoExceptSacrificialMana').data?.payment_mode).toEqual({type:'Manual'});
    const ability: GameAction = {type:'ActivateAbility',data:{source_id:12,payment_mode:{type:'Manual'}}};
    expect(phasePaymentAction(ability, false, 'autoExceptSacrificialMana')).toBe(ability);
    const pass: GameAction = {type:'PassPriority'};
    expect(phasePaymentAction(pass, true)).toBe(pass);
  });
});
