# Evidence: responsive presentation fixture (partial)

Captured in Chromium with `tests/e2e/arena-quality-gate.spec.ts`, Phase-Svelte follow-up after `6c6dad8`. Command:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chromium \
  bunx playwright test tests/e2e/arena-quality-gate.spec.ts --workers=1 --output=/tmp/mesa-quality
```

This is `/stress?hand=7&tokens=4&mirror=1`, a **presentation fixture**, not a real game; network requests to Scryfall are deliberately blocked, so no copyrighted card art is included. Screenshots are unmodified viewport captures after keyboard and touch interaction. The JSON files document viewport/geometry, pointer hit test and axe counts. Screenshots shown here are 320×800, 390×844 and 1440×900; all seven profiles were tested. At 320×800 the document scrolls vertically 64px; at 844×390 it scrolls 154px. No horizontal overflow was measured. See the Playwright test for the full assertions and to regenerate all seven screenshots.

These captures are not the required original Phase / previous Mesa / new Svelte visual comparison, do not cover light and dark themes, and do not establish gameplay equivalence. That comparison and the rest of certification remain open.
