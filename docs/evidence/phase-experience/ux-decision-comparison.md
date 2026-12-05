# UX-DECISION 1.1 · comparación cuantitativa

- Baseline: `dd531f46d20b6136cb2b7a40962a210fad6a4de0` (UI del commit base, WASM y fixtures de la PR)
- Resultado: `local` (UI del HEAD de la PR)
- Pares medidos: **55** · escenarios: priority-empty, priority-stack, target-cast, manual-payment, declare-attackers, declare-blockers, obligatory-decision, optional-decision

| Métrica (recuento, informativo) | Baseline | Resultado | Δ |
| --- | ---: | ---: | ---: |
| visibleControls | 95 | 170 | 75 |
| hittableControls | 91 | 167 | 76 |
| primaryControls | 52 | 52 | 0 |
| totalControls | 97 | 526 | 429 |
| advancedStopsVisible | 312 | 216 | -96 |
| interactionsNeeded | 79 | 79 | 0 |
| effectiveTouchTargets | 34 | 167 | 133 |
| touchTargetsBelow44 | 57 | 0 | -57 |
| panelHeight | 16325 | 16604 | 279 |

| boardSharePercent (por escenario) | Baseline | Resultado |
| --- | --- | --- |
| priority-empty | avg 8.7% · min 7.3% · max 12.5% | avg 33.2% · min 28% · max 40.4% |
| priority-stack | avg 8.8% · min 7.3% · max 13.8% | avg 35.1% · min 28% · max 41.8% |
| target-cast | avg 8.5% · min 7.3% · max 11.8% | avg 33.2% · min 28% · max 40.4% |
| manual-payment | avg 20.6% · min 13.8% · max 29.2% | avg 35.1% · min 28% · max 41.8% |
| declare-attackers | avg 22.2% · min 19.4% · max 30.4% | avg 35.1% · min 28% · max 41.8% |
| declare-blockers | avg 22.2% · min 19.4% · max 30.4% | avg 35.1% · min 28% · max 41.8% |
| obligatory-decision | avg 25.2% · min 19.7% · max 34.8% | avg 35.1% · min 28% · max 41.8% |
| optional-decision | avg 22.2% · min 19.4% · max 30.4% | avg 35.1% · min 28% · max 41.8% |

Tablero sobre pantalla, todos los pares: baseline avg 16.2% · min 7.3% · max 34.8% · resultado avg 34.4% · min 28% · max 41.8%.

El gate es de identidad y accesibilidad: ventana medida = ventana declarada,
acción principal alcanzable con su identidad publicada, interacciones
ejecutadas sin aumentar, ningún objetivo alcanzable bajo 44 px y ningún
control avanzado inalcanzable con la superficie abierta. El número total de
botones **no** es un gate: quitar un control genuinamente redundante no
penaliza.

**Gate: OK** — integridad por identidad y accesibilidad conservada en todos los pares.
