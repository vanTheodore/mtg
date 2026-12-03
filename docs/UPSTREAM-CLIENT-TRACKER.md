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
| #11691 · modos de reparto de daño en el cliente | el cliente no ofrecía todos los modos | `DamageAssignment.svelte`, `combat.ts` | **adaptación parcial del contrato** — Mesa publica el total normal y lee `assignment_modes`, pero **no** ofrece los modos (`Normal`/`AsThoughUnblocked`) al jugador; la implementación completa es de **UX-COMBAT-RESOLUTION** | sonda `damage-0139-*` (modos ofrecidos **por el motor**, no por la UI) y `publishedDamageTotal` |
| #11537 · pila y objetivos con tacto/teclado y al salir | controles inalcanzables en móvil y teclado | `StackPanel`, `TargetSelection`, foco de `DecisionPanel` | **parcial**: foco al cerrar hojas y gavetas está probado (`arena-hand-sheet`, `arena-mobile-drawer`, `ux-lab`), pero **no hay prueba de devolución de foco al salir de pila u objetivos** (`stack-panel.spec.ts` y `ux-decision.spec.ts` no la afirman) → **pendiente P2** | sin evidencia propia para el caso de pila/objetivos |
| #11533 · escalado por encima de 1080p | cartas y paneles no escalaban en pantallas grandes | `Board.svelte`, `BoardCard.svelte`, `ux-combat-windows.spec.ts` | **1920×1080 ya está medido** en la matriz de DECLARATION (§10.5, ocho viewports); lo pendiente es otra cosa: **1440p/4K**, recorte de flechas de combate y geometría de **cartas giradas y adjuntos** → **pendiente P2** | §10.5 de `UX-COMBAT-DECLARATION.md` (8 filas medidas, 1920×1080 incluida) |
| #11495 · permanentes del perdedor en 1v1 | el tablero se vaciaba al terminar | `Board.svelte` (banner `.game-over`) | **motor: certificado** por la regresión upstream `two_player_lethal_damage_loss_preserves_loser_battlefield` (selección UP-140). **Presentación en Mesa: no certificada** — Mesa mantiene el tablero y muestra el banner, y `ui-deck-10e.spec.ts` prueba que el banner aparece, pero **ninguna prueba afirma que los dos campos conserven sus permanentes** → **pendiente P1** | regresión upstream en selección UP-140 · `ui-deck-10e.spec.ts:412` (sólo el banner) |
| #11556 · identidad de daño, LKI e incarnaciones | el daño se atribuía a una encarnación equivocada | `events.ts`, LKI del motor | **resuelto por el motor** | regresión `damage_each_player_source` |
| #11506 · copias que eligen objetivos antes de la pila | las copias llegaban sin objetivos | `CopyTargetPrompt`, `CopyRetargetPrompt` | **parcial**: la proyección y el prompt están probados con payloads del motor (`copy-target-choice`, `copy-retarget`, `copy-chosen`) y `represented-variants.test.ts` sólo demuestra que el motor **declara** la variante y que Mesa la representa — **no** que la interacción completa funcione → **pendiente P1** (E2E de copia real) | motor: regresión `copies_only_selected_spells_in_chosen_order_with_independent_retargets` (UP-140); Mesa: sin E2E |
| #11707 · multiplicidades al ordenar disparos | dos disparos de la misma fuente se confundían | `TriggerOrderPrompt` | **parcial**: `trigger-order.test.ts` prueba la proyección con un payload fijo; representar la variante **no** demuestra el orden completo con dos disparos de la misma fuente → **pendiente P1** | unitario sobre payload del motor; sin E2E |
| #11479 · protección tipada | el texto de protección se leía del objeto equivocado | texto del motor | **sin superficie** | el motor publica el texto |
| #11552 · bucle de prioridad 2HG y aliado | Mesa no soporta 2HG | — | **sin superficie** | — |
| #11531 · asentamiento de acción P2P | Mesa no tiene P2P | — | **sin superficie** | — |
| #11697 · mangas de carta | cosmética | — | **sin superficie** (fuera de alcance) | — |
| #11699 · acabados foil/etched/surge | cosmética y contrato de impresión | espejo del contrato | **sin superficie** | el tipo llega y no se usa |
| #11701 · feeds de metajuego | datos del cliente React | — | **sin superficie** | — |

## 2 · Huecos propios de Mesa que el pin no resuelve

| Hueco | Estado | Nota |
| --- | --- | --- |
| Editor de reparto de daño (control numérico por fila) y elección de modo | **UX-COMBAT-RESOLUTION** | propuesta en `UX-COMBAT-RESOLUTION-PROPOSAL.md`; el pin no la cambia y esta entrega no la implementa |
| Escalado a 1440p/4K, recorte de flechas, geometría de cartas giradas y adjuntos | **UP-CLIENT-AUDIT** | 1920×1080 ya está medido en §10.5; lo pendiente es por encima y en las geometrías giradas |
| Foco al abandonar una ventana de pila/objetivos | **pendiente P2** | #11537 lo resuelve upstream; en Mesa sólo está probado al cerrar hojas y gavetas |
| Tablero terminal (ambos campos intactos tras `GameOver`) | **pendiente P1** | el motor lo garantiza; falta la afirmación en la UI |
| Copia de hechizo con elección real de objetivos, de punta a punta | **pendiente P1** | proyección y prompt probados; interacción completa sin E2E |
| Orden de disparos con dos disparos de la misma fuente | **pendiente P1** | unitario sobre payload; sin flujo completo |
| 2HG, P2P y equipos | no planificado | `teammates` llega en la vista derivada y no se usa |
| Mangas y acabados | fuera de alcance | prohibido por mandato |

## 3 · Cómo se actualiza

Cada importación de Phase añade una fila por cambio funcional de `client/` con su
estado medido. Un cambio sólo pasa a **adaptado** cuando hay una prueba que lo
demuestra; mientras no la haya, se queda en **pendiente** o en
**UP-CLIENT-AUDIT**.

Corrección de esta revisión (UP-140.1): tres filas que decían **resuelto** pasan a
**parcial/pendiente** porque su evidencia era más débil de lo que afirmaban —
tener un componente con el nombre correcto, o una prueba que sólo comprueba que el
motor declara la variante, **no** demuestra la interacción completa (#11506,
#11707, #11495 en su mitad de presentación). Y la fila de la matriz de viewports
estaba simplemente equivocada: 1920×1080 sí está medido desde DECLARATION 1.2.
