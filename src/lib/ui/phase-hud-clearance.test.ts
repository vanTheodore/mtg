import { describe, expect, test } from 'bun:test';
import { phaseHudControlSide } from './phase-hud-clearance';

const view={width:390,height:844};
const hud={left:174,top:590,right:220,bottom:638};
const control={width:52,height:19};
describe('Phase HUD side-control clearance',()=>{
  test('keeps the original right anchor when no rail crosses it',()=>{
    expect(phaseHudControlSide(hud,control,null,view)).toBe('right');
    expect(phaseHudControlSide(hud,control,{left:280,top:650,right:390,bottom:844},view)).toBe('right');
  });
  test('uses the opposite edge when the rail covers the original anchor',()=>{
    expect(phaseHudControlSide(hud,control,{left:224,top:560,right:384,bottom:840},view)).toBe('left');
  });
  test('keeps Phase position on equal obstruction and avoids the screen edge',()=>{
    expect(phaseHudControlSide(hud,control,{left:0,top:0,right:390,bottom:844},view)).toBe('right');
    expect(phaseHudControlSide({left:350,top:590,right:388,bottom:638},control,null,view)).toBe('left');
  });
});
