import { describe, expect, test } from 'bun:test';
import { phaseCanActForStatus, phaseWaitingSeat } from './phase-turn-status';

describe('Phase semantic waiting seat for the action rail', () => {
  test('uses the published actor, not the active or priority seat', () => {
    expect(phaseWaitingSeat({type:'Priority',data:{player:0}})).toBe(0);
    expect(phaseWaitingSeat({type:'DeclareBlockers',data:{player:1}})).toBe(1);
    expect(phaseWaitingSeat({type:'LibraryTopArrangement',data:{chooser:2,player:1}})).toBe(2);
    expect(phaseWaitingSeat({type:'AssistPayment',data:{chosen:3,caster:1}})).toBe(3);
    expect(phaseWaitingSeat({type:'LoopShortcut',data:{proposer:2,player:1}})).toBe(2);
    expect(phaseWaitingSeat({type:'PrecastCopyShortcutOffer',data:{proposer:0}})).toBe(0);
    expect(phaseWaitingSeat({type:'VoteChoice',data:{player:1,actor:{type:'Delegated',data:0}}})).toBe(0);
    expect(phaseWaitingSeat({type:'VoteChoice',data:{player:1,actor:{type:'SubjectActs'}}})).toBe(1);
  });
  test('honors submitter, team bindings, and control instead of assuming priority_player', () => {
    const waiting = {type:'Priority', data:{player:1}};
    expect(phaseCanActForStatus({waiting,viewer:0,priorityPlayer:0})).toBe(false);
    expect(phaseCanActForStatus({waiting,viewer:0,uniqueSubmitter:0})).toBe(true);
    expect(phaseCanActForStatus({waiting,viewer:0,priorityBindings:[{authorized_actor:0}]})).toBe(true);
    expect(phaseCanActForStatus({waiting,viewer:0,activePlayer:1,turnController:0})).toBe(true);
    expect(phaseCanActForStatus({waiting,viewer:1,uniqueSubmitter:0})).toBe(false);
  });
  test('does not fabricate a seat for absent, terminal, or consent states', () => {
    expect(phaseWaitingSeat(null)).toBeNull();
    expect(phaseWaitingSeat({type:'Priority',data:{}})).toBeNull();
    expect(phaseWaitingSeat({type:'GameOver',data:{player:0}})).toBeNull();
    expect(phaseWaitingSeat({type:'ResolveAllConsent',data:{representative:0}})).toBeNull();
  });
});
