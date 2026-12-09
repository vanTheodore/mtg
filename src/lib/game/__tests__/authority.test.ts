import { describe, expect, test } from 'bun:test';
import type { EngineSnapshot } from '../../engine/types.ts';
import { canDecideFor, decisionHandSeat } from '../authority.ts';

function state(): EngineSnapshot {
  return {viewer:0, state:{waiting_for:{type:'Priority',data:{player:1}}, priority_player:1,
    players:[{id:0,hand:[10]},{id:1,hand:[20]}],objects:{'10':{id:10,display_visible_to_viewer:true},'20':{id:20,display_visible_to_viewer:true}}},
    derived:{unique_authorized_submitter:0},viewer_interaction:{canSubmit:true,authorizedSubmitters:[0],autoPassRecommended:false}} as unknown as EngineSnapshot;
}

describe('Phase decision authority and controlled hand', () => {
  test('requires both an authorized viewer and the engine unique submitter for another owner', () => {
    const s=state();
    expect(canDecideFor(s,1)).toBe(true);
    expect(decisionHandSeat(s)).toBe(1);
    s.derived.unique_authorized_submitter=1;
    expect(canDecideFor(s,1)).toBe(false);
    expect(decisionHandSeat(s)).toBe(0);
    s.derived.unique_authorized_submitter=0;
    s.viewer_interaction!.canSubmit=false;
    expect(canDecideFor(s,1)).toBe(false);
    expect(canDecideFor(s,0)).toBe(false);
    s.viewer_interaction!.canSubmit=true;
    s.viewer_interaction!.authorizedSubmitters=[1];
    expect(canDecideFor(s,1)).toBe(false);
  });
  test('never exposes a hidden hand, an unrelated prompt or a legacy delegated owner', () => {
    const s=state();
    s.state.objects['20'].display_visible_to_viewer=false;
    expect(decisionHandSeat(s)).toBe(0);
    s.state.objects['20'].display_visible_to_viewer=true;
    s.state.waiting_for={type:'TargetSelection',data:{player:1}} as EngineSnapshot['state']['waiting_for'];
    expect(decisionHandSeat(s)).toBe(0);
    s.viewer_interaction=undefined;
    expect(canDecideFor(s,1)).toBe(false);
    expect(canDecideFor(s,0)).toBe(true);
    expect(canDecideFor(s,null)).toBe(false);
  });
});
