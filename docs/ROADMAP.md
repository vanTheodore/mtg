# Mesa — Roadmap de producto

Última actualización: 2026-11-28 · UP-136 (PR independiente sobre la rama de la sesión).

Estado de las misiones, de más antigua a más reciente. «Integrado» significa
fusionado en `main`; «Draft» significa PR abierta sin fusionar ni desplegar.

| Misión | Estado | Base / commit | Nota |
| --- | --- | --- | --- |
| UX-HAND 1.1 / 1.2 | Integrado | PR #72, `7aa89ca…` | Inspeccionar ≠ ejecutar, hoja de mano, privacidad hotseat, gate de Playwright. |
| UP-131 (Phase v0.131.0) | Integrado | PR #71 | Importación aislada y procedencia. |
| UP-133 (Phase v0.133.0) | **Integrado** | PR #75 → merge `dd531f46d20b6136cb2b7a40962a210fad6a4de0` | Pin `e53689630206f113ec61f4813b41856d5cd7c8a9`, 202 pruebas UP-133 verdes, WASM, paridad y Chromium. |
| UX-DECISION 1.1 | Integrado | PR #76 | Identidad y accesibilidad de acciones; comparación con la UI base en ocho escenarios. |
| UP-134 (Phase v0.134.0) | Integrado | PR #77 | Pin `c551672c`; Archenemy no habilitado. |
| ENGINE-COVERAGE · packs `fixture`/`10e` | Pendiente declarada | — | `docs/engine-coverage.json` sigue en `c2fbb7a6…` (v0.119.0). Regenerar exige compilar `coveragepack` con el pin vigente; no se marca ninguna carta certificada sólo por parsear. |
| UX-PRIORITY 1.0–1.1 | Integrado | PR #79 → `77e5cc89` | Preferencias y paradas por asiento, Control total temporal, cancelación en vuelo, Resolve All Own y handoff. Su certificación de 0.134.0 no se reutiliza. |
| **UP-136** | **Draft** | `main@77e5cc89` | [Importación acumulativa](PHASE-UPSTREAM-2026-11-28-35A7946E.md) de 0.135.0 y 0.136.0, pin `35a7946e`; contratos, regresiones originales y nueva corrida de evidencia con los WASM del pin. Sin fusión ni despliegue. |
| UX-MOTION | Investigación; no implementada | Después de UP-136 | [Nota de arquitectura](UX-MOTION.md): un reloj visual que cede ante decisiones, handoff y movimiento reducido. |
| Preview de pagos de maná | Planificado / bloqueado por ABI | Después de UX-DECISION | Exponer en el puente WASM una operación equivalente a `previewManaPayment` con guarda de revisión; hoy `EngineClient` sólo tiene INIT/ACTION/VIEW/E2E_SCENARIO. Hasta entonces Mesa no simula fuentes (§2.3 de `UX-DECISION-1.0.md`). |
| Sugerencia de daño de combate | Planificado | Después de UX-DECISION | `DerivedViews::combat_damage_suggestion` ya llega en `snapshot.derived`; falta decidir su presentación sin duplicar la autoridad del motor. |
| UX-ZONES / siguiente importación Phase | Sin planificar | — | Requiere una nueva misión con pin verificado. |

## Criterios que no se negocian

- Phase es la autoridad mecánica; el cliente no reimplementa reglas.
- Ninguna acción legal desaparece para reducir botones.
- No se reduce la cobertura de `WaitingFor`.
- Inspeccionar una carta nunca la ejecuta; las acciones que consumen su carta
  requieren confirmación (`consumes_source`).
- El WASM de producción rechaza la operación 5 de `GameScenario`; el de pruebas
  está aislado.
- Las capturas y métricas se fijan a commits, no a fechas.
- Las PR de producto se entregan como Draft y no se fusionan ni despliegan
  automáticamente.
