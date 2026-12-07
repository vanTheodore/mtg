import type { GameAction } from '#lib/engine/types.ts';

/** Phase castPaymentMode.ts: game-only Manual overrides the saved preference.
 * No legality is inferred here; it only stamps an action already offered by
 * the engine, and leaves all other actions and their payloads unchanged. */
export function phasePaymentAction(
  action: GameAction,
  manualOverride: boolean,
  preference: 'auto' | 'manual' | 'autoExceptSacrificialMana' = 'auto'
): GameAction {
  const mode = manualOverride || preference === 'manual' ? 'Manual'
    : preference === 'autoExceptSacrificialMana' ? 'AutoExceptSacrificialMana' : null;
  if (!mode || !['CastSpell', 'CastSpellForFree', 'CastSpellAsMiracle', 'CastSpellAsMadness',
    'CastSpellAsSneak', 'CastSpellAsWebSlinging', 'ActivateAbility'].includes(action.type)) return action;
  if (action.type === 'ActivateAbility' && (action.data?.payment_mode as { type?: string } | undefined)?.type === 'Manual') return action;
  return { ...action, data: { ...action.data, payment_mode: { type: mode } } };
}
