import { describe, expect, test } from 'bun:test';
import { calloutSelection, initialCalloutState, transitionCallout, type CalloutEvent, type CalloutState } from '../stack-callout-policy.ts';

const entries = [
  { id: 1, members: [1, 2], ability: true, top: false },
  { id: 3, members: [3], ability: true, top: true },
  { id: 4, members: [4], ability: false, top: false },
];
function send(state: CalloutState, ...events: CalloutEvent[]) { return events.reduce(transitionCallout, state); }
function ready() { return send(initialCalloutState(), { type:'sync', entries }, { type:'layout', fits:true, collapsed:false }); }

describe('Phase stack callout transition policy', () => {
  test('default is the top ability only when there is room and the panel is expanded', () => {
    let state = ready();
    expect(calloutSelection(state)).toEqual({active:3,visible:3});
    state = send(state,{type:'layout',fits:false,collapsed:false});
    expect(calloutSelection(state)).toEqual({active:3,visible:null});
    state = send(state,{type:'tap',id:1});
    expect(calloutSelection(state)).toEqual({active:1,visible:1});
    state = send(state,{type:'layout',fits:true,collapsed:true});
    expect(calloutSelection(state)).toEqual({active:1,visible:null});
    state = send(state,{type:'layout',fits:true,collapsed:false},{type:'focus',id:4});
    expect(calloutSelection(state)).toEqual({active:4,visible:null});
  });
  test('claim outranks focus, hover and tap; asking another entry releases only the claim', () => {
    let state = send(ready(), {type:'tap',id:1}, {type:'hover',id:3}, {type:'focus',id:4}, {type:'claim',id:1});
    expect(calloutSelection(state)).toEqual({active:1,visible:1});
    state = send(state,{type:'focus',id:4});
    expect(calloutSelection(state)).toEqual({active:4,visible:null});
    state = send(state,{type:'blur',id:4});
    expect(calloutSelection(state)).toEqual({active:3,visible:3});
    state = send(state,{type:'unhover',id:3});
    expect(calloutSelection(state)).toEqual({active:1,visible:1});
    state = send(state,{type:'outside'});
    expect(calloutSelection(state)).toEqual({active:3,visible:3});
  });
  test('dismissal survives leaving and other selections, applies to every member, and is cleared only by an explicit ask', () => {
    let state = send(ready(),{type:'claim',id:1},{type:'dismiss',id:1});
    expect(state.dismissed).toEqual([1,2]);
    state = send(state,{type:'hover',id:1});
    expect(calloutSelection(state).visible).toBeNull();
    state = send(state,{type:'unhover',id:1},{type:'focus',id:3},{type:'blur',id:3},{type:'hover',id:1});
    expect(calloutSelection(state).visible).toBeNull();
    state = send(state,{type:'ask',id:1});
    expect(calloutSelection(state).visible).toBe(1);
    state = send(state,{type:'dismiss',id:1},{type:'focus',id:1},{type:'dismiss',id:1},{type:'focus',id:1});
    expect(calloutSelection(state).visible).toBeNull(); // focus moving inside is not a fresh arrival
    state = send(state,{type:'blur',id:1},{type:'focus',id:1});
    expect(calloutSelection(state).visible).toBe(1);
  });
  test('regrouping retains member dismissals, departed entries cannot claim, and reset drops all state', () => {
    let state = send(ready(),{type:'claim',id:1},{type:'dismiss',id:1},{type:'sync',entries:[{id:2,members:[2],ability:true,top:true}]});
    expect(state.dismissed).toEqual([2]);
    expect(calloutSelection(state).visible).toBeNull();
    expect(send(state,{type:'claim',id:1})).toEqual(state);
    state = send(state,{type:'claim',id:2});
    expect(calloutSelection(state).visible).toBe(2);
    state = send(state,{type:'sync',entries:[]});
    expect(state.dismissed).toEqual([]);
    expect(calloutSelection(state)).toEqual({active:null,visible:null});
    expect(send(state,{type:'reset'})).toEqual(initialCalloutState());
  });
});
