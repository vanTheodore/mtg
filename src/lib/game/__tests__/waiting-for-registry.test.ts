import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  WAITING_FOR_SURFACE_MODES,
  surfaceModeForWaiting,
  type DecisionSurfaceMode
} from '../waiting-for-registry.ts';

function extractUpstreamWaitingKinds(): string[] {
  const src = readFileSync('client/src/adapter/types.ts', 'utf8');
  const start = src.indexOf('export type WaitingFor =');
  expect(start).toBeGreaterThan(-1);
  const end = src.indexOf(';\n\n', start + 24);
  const block = src.slice(start, end > start ? end : undefined);
  const matches = [...block.matchAll(/^  \|\s*\{\s*type:\s*"([A-Za-z0-9_]+)"/gm)].map((m) => m[1]);
  return [...new Set(matches)].sort();
}

test('WAITING_FOR_SURFACE_MODES covers 100% of upstream @48da1400 WaitingFor variants bijectively', () => {
  const upstreamKinds = extractUpstreamWaitingKinds();
  expect(upstreamKinds.length).toBeGreaterThanOrEqual(140);
  const registeredKinds = Object.keys(WAITING_FOR_SURFACE_MODES).sort();
  expect(registeredKinds).toEqual(upstreamKinds);
});

test('surfaceModeForWaiting maps core Phase windows to spatial tabletop surfaces', () => {
  expect(surfaceModeForWaiting('Priority')).toBe('floating-rail');
  expect(surfaceModeForWaiting('DeclareAttackers')).toBe('floating-rail');
  expect(surfaceModeForWaiting('DeclareBlockers')).toBe('floating-rail');
  expect(surfaceModeForWaiting('ManaPayment')).toBe('mana-bar');
  expect(surfaceModeForWaiting('TargetSelection')).toBe('board-banner');
  expect(surfaceModeForWaiting('MultiTargetSelection')).toBe('board-banner');
  expect(surfaceModeForWaiting('SearchChoice')).toBe('modal');
  expect(surfaceModeForWaiting('MulliganDecision')).toBe('modal');
  expect(surfaceModeForWaiting(undefined)).toBe('floating-rail');
});

test('every registered variant declares a valid DecisionSurfaceMode', () => {
  const allowed: DecisionSurfaceMode[] = ['floating-rail', 'mana-bar', 'board-banner', 'modal'];
  for (const [kind, mode] of Object.entries(WAITING_FOR_SURFACE_MODES)) {
    expect(allowed, `${kind} -> ${mode}`).toContain(mode);
  }
});
