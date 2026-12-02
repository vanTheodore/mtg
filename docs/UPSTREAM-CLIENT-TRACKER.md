# Inventario del cliente upstream · estado inicial (UP-140)

> Este documento abre el seguimiento del **cliente de Phase** (el React upstream)
> frente a Mesa. No es una lista de deseos: cada fila es un cambio funcional que el
> pin `0.139.0` (`a6c30f16`) trae en `client/` o un hueco de superficie que Mesa ya
> tenía, con el estado **medido** en esta entrega. La auditoría completa de los
> cambios de cliente posteriores vive en la misión **UP-CLIENT-AUDIT**.
>
> Regla de clasificación:
>
> - **resuelto** — Mesa ya ofrece la conducta por su cuenta y sus pruebas la
>   cubren; no se toca nada.
> - **adaptado** — esta entrega incorpora lo estrictamente necesario.
> - **sin superficie** — el cliente upstream cubre algo que Mesa no tiene
>   (P2P, 2HG, cosmética). No se porta; se documenta.
> - **UP-CLIENT-AUDIT** — mejora real que no bloquea el pin.

## 1 · Cambios del pin 0.139.0 con superficie de cliente

| Cambio upstream | Problema que resuelve | Superficie de Mesa | Estado | Evidencia |
| --- | --- | --- | --- | --- |
| #11691 · modos de reparto de daño en el cliente | el cliente no ofrecía todos los modos | `DamageAssignment.svelte`, `combat.ts` | **adaptado** | sonda `damage-0139-*`, pruebas de `publishedDamageTotal` |
| #11537 · pila y objetivos con tacto/teclado y al salir | controles inalcanzables en móvil y teclado | `StackPanel`, `TargetSelection`, foco de `DecisionPanel` | **resuelto** + **UP-CLIENT-AUDIT** (foco al salir) | `stack-panel.spec.ts`, `ux-decision.spec.ts` |
| #11533 · escalado por encima de 1080p | cartas y paneles no escalaban en pantallas grandes | `Board.svelte`, `BoardCard.svelte` | **resuelto** en lo esencial + **UP-CLIENT-AUDIT** (viewport ≥ 1920) | matriz de ocho viewports |
| #11495 · permanentes del perdedor en 1v1 | el tablero se vaciaba al terminar | `GameOver`, `Board.svelte` | **resuelto por el motor** | estado intacto tras `GameOver` |
| #11556 · identidad de daño, LKI e incarnaciones | el daño se atribuía a una encarnación equivocada | `events.ts`, LKI del motor | **resuelto por el motor** | regresión `damage_each_player_source` |
| #11506 · copias que eligen objetivos antes de la pila | las copias llegaban sin objetivos | `CopyTargetPrompt`, `CopyRetargetPrompt` | **resuelto** | `represented-variants.test.ts` |
| #11707 · multiplicidades al ordenar disparos | dos disparos de la misma fuente se confundían | `TriggerOrderPrompt` | **resuelto** (índice de motor) | `decisionProjection` |
| #11479 · protección tipada | el texto de protección se leía del objeto equivocado | texto del motor | **sin superficie** | el motor publica el texto |
| #11552 · bucle de prioridad 2HG y aliado | Mesa no soporta 2HG | — | **sin superficie** | — |
| #11531 · asentamiento de acción P2P | Mesa no tiene P2P | — | **sin superficie** | — |
| #11697 · mangas de carta | cosmética | — | **sin superficie** (fuera de alcance) | — |
| #11699 · acabados foil/etched/surge | cosmética y contrato de impresión | espejo del contrato | **sin superficie** | el tipo llega y no se usa |
| #11701 · feeds de metajuego | datos del cliente React | — | **sin superficie** | — |

## 2 · Huecos propios de Mesa que el pin no resuelve

| Hueco | Estado | Nota |
| --- | --- | --- |
| Editor de reparto de daño (control numérico por fila) | **UP-CLIENT-AUDIT** | propuesta en `UX-COMBAT-RESOLUTION-PROPOSAL.md`; el pin no la cambia |
| Viewport ≥ 1920×1080 en la matriz | **UP-CLIENT-AUDIT** | hoy la matriz llega a 1440×900 |
| Foco al abandonar una ventana de pila/objetivos | **UP-CLIENT-AUDIT** | #11537 lo resuelve upstream; Mesa lo mantiene por su cuenta |
| 2HG, P2P y equipos | no planificado | `teammates` llega en la vista derivada y no se usa |
| Mangas y acabados | fuera de alcance | prohibido por mandato |

## 3 · Cómo se actualiza

Cada importación de Phase añade una fila por cambio funcional de `client/` con su
estado medido. Un cambio sólo pasa a **adaptado** cuando hay una prueba que lo
demuestra; mientras no la haya, se queda en **UP-CLIENT-AUDIT**.
