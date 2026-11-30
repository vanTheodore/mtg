#!/usr/bin/env bun
import { stackRows } from '../src/lib/game/stackView.ts';
import type { EngineSnapshot } from '../src/lib/engine/types.ts';

function makeSnapshot(count: number): EngineSnapshot {
  const stack = Array.from({ length: count }, (_, i) => ({
    id: 1000 + i, source_id: 10_000 + i, controller: i % 2, kind: { type: 'Spell' }
  }));
  const objects = Object.fromEntries(stack.map((entry, i) => [String(entry.source_id), {
    id: entry.source_id, card_id: i, owner: entry.controller, controller: entry.controller,
    name: `Spell ${i}`, zone: 'Stack'
  }]));
  const stack_entry_details = Object.fromEntries(stack.map((entry, i) => [String(entry.id), {
    source_name: `Spell ${i}`, kind_label: 'Spell', controller: entry.controller,
    targets: [{ label: 'Player 2', target: { Player: 1 } }]
  }]));
  const stack_display_groups = stack.map((entry) => ({ representative: entry.id, count: 1, member_ids: [entry.id] }));
  return { state: { stack, objects }, derived: { stack_entry_details, stack_display_groups } } as unknown as EngineSnapshot;
}

// Baseline equivalent of the original StackPanel inline row projection at the
// mission base (before reverse order, selection details and Phase groups).
function baselineProjection(snapshot: EngineSnapshot) {
  const details = (snapshot.derived.stack_entry_details ?? {}) as Record<string, {
    source_name?: string; kind_label?: string; targets?: { label: string }[]; paid?: unknown[]; controller?: number
  }>;
  return (snapshot.state.stack as { id?: number; source_id?: number; controller?: number; kind?: { type?: string } }[]).map((entry, i) => {
    const detail = details[String(entry.id)];
    const source = snapshot.state.objects[String(entry.source_id)];
    return {
      key: entry.id ?? i,
      name: detail?.source_name ?? source?.name ?? 'Objeto en la pila',
      controller: `Jugador ${(detail?.controller ?? entry.controller ?? 0) + 1}`,
      kind: detail?.kind_label ?? entry.kind?.type ?? '',
      targets: (detail?.targets ?? []).map((target) => target.label).filter(Boolean),
      paid: detail?.paid?.length ?? 0
    };
  });
}

function measure(fn: () => unknown, iterations: number): number {
  for (let i = 0; i < 300; i++) fn();
  const samples: number[] = [];
  for (let round = 0; round < 7; round++) {
    const start = performance.now();
    for (let i = 0; i < iterations; i++) fn();
    samples.push((performance.now() - start) / iterations);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

const records = [];
for (const count of [0, 1, 8, 24, 100, 500]) {
  const snapshot = makeSnapshot(count);
  const iterations = count >= 100 ? 2_000 : 10_000;
  const beforeMs = measure(() => baselineProjection(snapshot), iterations);
  const afterMs = measure(() => stackRows(snapshot), iterations);
  records.push({ count, iterations, baselineMedianMs: beforeMs, currentMedianMs: afterMs,
    deltaPercent: beforeMs === 0 ? null : ((afterMs / beforeMs) - 1) * 100 });
}
console.log(JSON.stringify({ methodology: '7 round medians, warmed, projection only (not Svelte/browser rendering)', records }, null, 2));
