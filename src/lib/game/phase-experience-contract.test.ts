import { describe, expect, test } from 'bun:test';
import { compareObservedDecision } from '../../../scripts/phase-mirror/experience.mjs';

const observed = () => ({actor:0, gestures:[{kind:'select-object',objectId:5}], selected:[5], accepted:true, priority:1,
  position:{viewer:1, waiting:{type:'Priority',data:{player:1}}, battlefield:[6], graveyards:[[5],[]]}});
describe('observable experience comparison', () => {
  test('matches equivalent outcomes without comparing private transport commands', () => {
    expect(compareObservedDecision({...observed(), transport:{type:'interaction'}}, {...observed(), transport:{type:'action'}})).toEqual([]);
  });
  test('mutations of actor, gestures, selection, acceptance, priority or state are distinct', () => {
    for (const mutant of [
      {...observed(),actor:1}, {...observed(),gestures:[...observed().gestures,...observed().gestures]},
      {...observed(),selected:[6]}, {...observed(),accepted:false}, {...observed(),priority:0},
      {...observed(),position:{...observed().position,battlefield:[]}}
    ]) expect(compareObservedDecision(observed(), mutant).length).toBeGreaterThan(0);
  });
  test('fails closed on missing evidence or mismatched perspective', () => {
    expect(() => compareObservedDecision(observed(), {...observed(),gestures:[]})).toThrow('incomplete');
    expect(() => compareObservedDecision(observed(), {...observed(),position:{...observed().position,viewer:0}})).toThrow('perspectives');
  });
});
