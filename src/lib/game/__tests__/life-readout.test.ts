import { describe, expect, test } from 'bun:test';
import { playerLifeReadout } from '../life-readout.ts';

const seat = { id: 1, life: 15 };
describe('Phase published life readout', () => {
  test('uses the individual amount if no side is published', () => {
    expect(playerLifeReadout(seat, undefined)).toEqual({ value: '15', shared: false, low: false });
  });
  test('reads the side current by membership, not seat index', () => {
    const derived = { shared_life: [{ members: [2, 3], current: 9, starting: 30 }, { members: [0, 1], current: 4, starting: 30 }] };
    expect(playerLifeReadout(seat, derived)).toEqual({ value: '4', shared: true, low: true });
    expect(playerLifeReadout({ id: 3, life: 2 }, derived)).toEqual({ value: '9', shared: true, low: false });
  });
  test('only the engine-published magnitude represents infinity', () => {
    expect(playerLifeReadout({ id: 1, life: 1_000_000_000 }, {} ).value).toBe('1000000000');
    expect(playerLifeReadout(seat, { life_magnitude: { 1: 'Unbounded' } }).value).toBe('∞');
    expect(playerLifeReadout(seat, { life_magnitude: { 0: 'Unbounded' } }).value).toBe('15');
  });
});
