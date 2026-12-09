import { describe, expect, test } from 'bun:test';
import { boardChoiceHasExtraActions, boardChoiceResponseType, type BoardChoiceView } from './board-choice';

const base: BoardChoiceView = { kind: 'keep-exact', player: 0, eligible: [1, 2], intent: 'keep', selection: { type: 'count', min: 1, max: 1, immediate: false }, sourceId: null };
describe('board choice response and other engine actions', () => {
  for (const [kind, response] of [['keep-exact', 'ChooseKeptPermanents'], ['keep-power', 'ChooseKeptCreatures'], ['effect-zone', 'SelectCards']] as const) {
    test(`${kind} does not duplicate its own response but retains other actions`, () => {
      const choice = { ...base, kind };
      expect(boardChoiceResponseType(choice)).toBe(response);
      expect(boardChoiceHasExtraActions(choice, [{type: response}])).toBe(false);
      expect(boardChoiceHasExtraActions(choice, [{type: response}, {type: 'CancelCast'}])).toBe(true);
    });
  }
});
