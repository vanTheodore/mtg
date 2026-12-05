# Evidence: responsive presentation fixture (partial)

Captured in Chromium with `tests/e2e/arena-quality-gate.spec.ts`, Phase-Svelte follow-up after `6c6dad8`. Command:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chromium \
  bunx playwright test tests/e2e/arena-quality-gate.spec.ts --workers=1 --output=/tmp/mesa-quality
```

This is `/stress?hand=7&tokens=4&mirror=1`, a **presentation fixture**, not a real game; network requests to Scryfall are deliberately blocked, so no copyrighted card art is included. Screenshots are unmodified viewport captures after keyboard and touch interaction. The JSON files document viewport/geometry, pointer hit test and axe counts. Screenshots shown here are 320×800, 390×844 and 1440×900; all seven profiles were tested. At 320×800 the document scrolls vertically 64px; at 844×390 it scrolls 154px. No horizontal overflow was measured. See the Playwright test for the full assertions and to regenerate all seven screenshots.

These captures are not the required original Phase / previous Mesa / new Svelte visual comparison, do not cover light and dark themes, and do not establish gameplay equivalence. That comparison and the rest of certification remain open.

## Synthetic tabletop microbenchmark (partial)

The raw files `tabletop-before-key.json` and `tabletop-after-key.json` capture the same local worktree immediately before and after changing the battlefield group key to its primary object's ID. They are not measurements of the PR base or the original Phase client. With the local Vite development server running, reproduce with:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chromium \
  node scripts/benchmark-tabletop.mjs http://127.0.0.1:5173 /tmp/tabletop.json
```

The fixture is `/stress?hand=30&tokens=60&mirror=1`, with Scryfall blocked; Chromium 153.0.8010.0, reduced motion, 12 programmatic expand/collapse cycles per viewport. The script counts DOM nodes and mutation records' added/removed nodes, and times a programmatic expand click to the second animation frame. The sample includes frame scheduling and is **not user-input or engine latency**. First expansion, both widths: 1,017 nodes/52 card elements collapsed and 1,958/111 expanded; before/after added 198/199 and removed 19/27 nodes. The representative card's actual DOM identity across expand/collapse is separately asserted by `arena-zones.spec.ts`.

For 320×800, before/after median 50.3/43.9 ms and nearest-rank p95 62.5/62.2 ms; for 1440×900, 65.6/76.0 ms and 93.7/83.3 ms. With 12 samples, one environment and no controlled repeated runs, these are descriptive only and do not establish a performance improvement. No old-Mesa or Phase baseline, full gameplay updates, engine latency or production-build timings are measured.

## Open regressions observed after the published `fe80e87`

The local follow-up passes the direct 320px attack/block touch tests and the hand tests in `phase-combat-hit.spec.ts` and `phase-hand-reachability.spec.ts`; opening the combat options can still obstruct the field. The real `target-cast` scenario is used for the spell/target and combat tests; the 30-card hand and multiple alternatives are presentation fixtures. `phase-fallback-actions.spec.ts` injects a synthetic worker reply to exercise 15 global choices and the outgoing action; it does not validate the game rules or object-indexed actions.

Individual legacy failures remain to be addressed, not silently removed: `arena-viewport-matrix.spec.ts` measures a 52px battlefield tile in the 1440×900 `/stress` fixture against its 70px floor (potential readability regression); another test expects the former sticky HUD and drawer despite the new floating layout. All three `arena-mobile-drawer.spec.ts` tests still demand `.hand-trigger` and fail after removal of the drawer; their remaining keyboard, sizing and field-layout assertions need individual migration or investigation. The interrupted audit also passed the first eight `ux-lab.spec.ts` cases; it was not a complete run. Existing CI on `fe80e87` has failed browser shards and UX-DECISION; the local follow-up is not yet a green full CI run.

`ui-deck-10e.spec.ts`'s pasted-deck/start case passed locally; its natural-play blocking case timed out after 600 seconds at priority, EndCombat, 297 actions. It did not reach its blocking assertion; this is not a passing gameplay test. The separate deterministic real-engine combat scenarios do not replace coverage of the full natural-play route.

The eight light-theme fixture audit batches completed successfully locally. The run was stopped before the remaining dark-theme batches completed; screenshots overwritten by the test were restored, so these are not new three-way comparison evidence. In the same run the UX decision tests passed; the 10E full-game and privacy cases passed, but the separate blocking case timed out as above. The run included an experimental fallback test against a temporary change subsequently reverted; its result is not counted as validation of the committed code. The separately run `phase-fallback-actions.spec.ts` tests the retained projection.
