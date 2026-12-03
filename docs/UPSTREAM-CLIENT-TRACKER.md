# Cliente upstream vs Mesa · inventario y auditoría (UP-CLIENT-AUDIT 1.0)

> Este documento es el seguimiento del **cliente oficial de Phase** (la app React)
> frente a Mesa. No es una lista de deseos: cada fila es un cambio funcional del
> cliente upstream con el estado **medido** en el repositorio de Mesa, y cada
> afirmación dice con qué se comprobó.
>
> Regla de clasificación:
>
> - **resuelto** — Mesa ya ofrece la conducta y hay una prueba propia que la
>   ejercita.
> - **resuelto por contrato** — Mesa no reimplementa la regla: consume la oferta
>   del motor, que es la autoridad. La prueba propia cubre la proyección, no la
>   regla.
> - **parcial** — existe la superficie y parte de la conducta, pero **no** hay
>   prueba de la interacción completa.
> - **pendiente** — Mesa no lo tiene; lleva prioridad (P0–P3, §5).
> - **sin superficie / N/A** — el cliente upstream cubre algo que Mesa no tiene
>   (P2P, 2HG, borradores) o que Mesa resolvió por otra vía.
>
> Una fila **no** pasa a *resuelto* porque exista un componente con nombre
> parecido, ni porque una prueba compruebe que el motor declara una variante.
> Eso es exactamente lo que esta revisión corrigió en cinco filas (§2, notas).

## 1 · Dónde empezó la separación

El primer documento de importación del repositorio,
`docs/PHASE-UPSTREAM-2026-11-02.md`, lo dice sin ambigüedad: el pin de partida era
`c2fbb7a6634a440c7c6b47e6a87a554cc7382f05` (29 Oct 2026) y el import trajo
**sólo** `phase-engine`, `phase-ast` y `phase-parser` — «not the React app or
server». La separación, por tanto, empieza en ese pin: desde entonces el cliente
de Phase evoluciona por su cuenta y el de Mesa (Svelte) por la suya.

**Ventana auditada:** `c2fbb7a6` (29 Oct) → `a6c30f16` (30 Nov, 0.139.0). En ese
mes, el cliente oficial tocó **207 commits** (195 PRs distintos), medidos con
`GET /repos/phase-rs/phase/commits?path=client&since=2026-10-29T00:00:00Z&until=2026-11-30T23:59:59Z`.

Reparto aproximado por asunto del commit (los asuntos se agrupan por palabra
clave: es un mapa del volumen, no la clasificación final, que está en §2):

| Banda | Commits |
| --- | ---: |
| Motor / parser (llega a Mesa por el pin, no por el cliente) | 44 |
| Correcciones de interfaz (`fix(client)`, `fix(stack)`, …) | 32 |
| Otros (releases, scripts, features de motor, feeds) | 50 |
| Mantenimiento (`chore`, versiones, feeds) | 41 |
| Modos que Mesa no tiene (draft, sealed, Archenemy, 2HG, Commander draft) | 13 |
| Funciones nuevas de interfaz (`feat(client)`) | 11 |
| Cosmética e impresión (mangas, foil, arte) | 8 |
| Online / P2P (lobby, hand-off, asientos) | 6 |
| Accesibilidad | 1 |
| Rendimiento | 1 |

## 2 · Inventario por superficie

Nota de esta revisión: cinco filas que antes decían **resuelto** bajan de estado
porque su evidencia era más débil que la afirmación (#11495 en su mitad de
presentación, #11506, #11707) o porque la fila estaba simplemente equivocada
(#11533: 1920×1080 **sí** está medido desde DECLARATION 1.2).

| Cambio upstream | Categoría | Código upstream | Equivalente en Mesa | Prueba upstream | Evidencia en Mesa | Estado |
| --- | --- | --- | --- | --- | --- | --- |
| **#11691** · ofrecer todos los modos de reparto de daño | contrato + geometría | `components/combat/DamageAssignmentModal.tsx` | `src/lib/components/DamageAssignment.svelte` | `combat/__tests__/DamageAssignmentModal.test.tsx` (23 casos sobre 4 tableros impresos) | `tests/e2e/ux-combat-windows.spec.ts` cuenta `slots` y `options`; la sonda `damage-0139-*` mide el contrato del motor | **parcial** — Mesa nombra las distribuciones publicadas; no ofrece modos ni edición |
| **#11307** · atajos de reparto (letal, resto, limpiar) | geometría + a11y | `StepperRow` + `damageShortcuts()` | — | «uses the lethal minimum, caps at remaining…» | — | **pendiente P1** |
| División de bloqueadora (banding, CR 510.1e) | contrato | `BlockerDamageAssignmentModal` | misma `DamageAssignment.svelte` | «is shared by the banding blocker division modal» | sonda `damage-0139-*` (banding); **la fixture canónica no trae ningún tablero `AssignBlockerDamage`** (los cuatro son `AssignCombatDamage`, `bandingBlocker` incluido) | **parcial** — sin editor y **sin escenario canónico propio**: hay que añadirlo (RC-1) |
| **#11537** · pila y objetivos usables por tacto, teclado y al salir | a11y + geometría | `components/stack/*`, `components/targeting/*` | `StackPanel.svelte`, `TargetPrompt.svelte` | `stack/__tests__/StackUiPolish.test.tsx` | `stack-panel.spec.ts`, `ux-targeting.spec.ts` | **parcial P2** — sin animación de salida `inert`, sin prueba de foco al salir |
| **#11482** · agrupar entradas de pila por controlador y resaltar la flecha del siguiente grupo | geometría | `components/stack/StackTargetArcs.tsx` | `StackPanel.svelte` (`controller`, `×N`) + `BoardOverlay.svelte` (arcos) | `stack/__tests__` | `ux-combat-windows.spec.ts` (arcos), `stack-panel.spec.ts` | **parcial P2** — se pinta el controlador y el arco; no hay agrupación ni resalte del siguiente grupo |
| **#11145** · desplazar una pila larga dentro de su panel | geometría | `StackDisplay.tsx` | `StackPanel.svelte` | — | `.stack-list` no tiene `max-height` ni `overflow` | **pendiente P2** |
| **#11015** · acotar los diálogos a la pantalla con cabecera y pie fijos | geometría | `modal/DialogShell.tsx` | `DecisionPanel.svelte` | `modal/__tests__` | `DecisionPanel`: `max-height: calc(100dvh - 1.2rem); overflow-y: auto` | **casi resuelto P2** — se acota y desplaza; cabecera/pie fijos no están garantizados |
| **#11121** · abrir ayudas sólo con hover o foco de teclado | a11y | `GameplayTooltip` | `CardView.svelte` | — | `CardView`: las herramientas sólo aparecen con `@media (hover: hover) and (pointer: fine)`; en táctil siguen visibles | **resuelto** |
| **#11512** · Enter y Espacio dentro de diálogos no disparan atajos de juego | a11y | `game/dispatch.ts` | `Board.svelte` | — | Mesa no tiene atajos globales de juego y el único atajo de mesa (menú de carta) ya sale con `if (document.querySelector('dialog[open]')) return` | **N/A hoy** (la lección queda anotada) |
| **#11495** · conservar los permanentes del perdedor en 1v1 | corrección funcional | motor + `TerminalResult` | `Board.svelte` (`.game-over`) | regresión `two_player_lethal_damage_loss_preserves_loser_battlefield` | selección UP-140 (152/152); `ui-deck-10e.spec.ts:412` sólo afirma el banner | **motor: resuelto** · **presentación: pendiente P1** |
| **#11511** · reparar filas de rejilla guardadas malformadas | rendimiento/robustez | `hooks` de preferencias | — | `__tests__` | Mesa no guarda rejilla de tablero (sólo estilo, densidad y ancho) | **N/A** |
| **#11017** · rebobinar el registro al deshacer | corrección funcional | `log/` | `HistoryPanel.svelte` ← `session.history` | `log/__tests__` | el registro se compone de `reply.events` y se reinicia con la partida; Mesa **no tiene undo** | **N/A** (la lección vale si algún día lo hay) |
| **#10518** · respetar `library_position` al colocar al fondo | contrato | `EffectZoneChoice` | `TopOrBottomPrompt.svelte` | — | envía la oferta publicada e interpreta `top_position` (incluido `NthFromTop`) | **resuelto por contrato** |
| **#10989** · un lanzamiento alternativo por instancia de palabra clave | contrato | `AlternativeCostModal` | `AlternativeCastPrompt.svelte`, `CastingVariantPrompt.svelte` | — | lista las ofertas del motor (`legal.actions`) | **resuelto por contrato**; sin E2E con dos instancias → **verificar P2** |
| **#10443** · ofrecer las dos caras de una carta hechizo//tierra al resolver | contrato | `ModalFace` | `ModalFacePrompt.svelte`, `CastOfferPrompt.svelte` | — | `CastOfferPrompt` distingue `adventure` (CR 715.3a) y las caras | **parcial** — sin E2E del caso de resolución → **P2** |
| **#11506** · copias que eligen objetivos antes de la pila | contrato | `EachPlayerCopyChosenModal` | `CopyTargetPrompt`, `CopyRetargetPrompt`, `CopyChosenPrompt` | regresión `copies_only_selected_spells_in_chosen_order_with_independent_retargets` (UP-140) | `copy-target-choice.test.ts`, `copy-retarget.test.ts` (proyección sobre payload del motor); `represented-variants.test.ts` sólo cuenta variantes declaradas | **parcial P1** — sin prueba de la interacción completa |
| **#11707** · conservar el orden de disparos con 256 fuentes idénticas | corrección funcional | motor + `TriggerOrderModal` | `TriggerOrderPrompt.svelte` | upstream (256) | `trigger-order.test.ts` (proyección con payload fijo) | **parcial P1** — representar la variante no demuestra el orden completo |
| **#11440** · mostrar el consentimiento de «resolver todo» al asiento que puede responder | corrección funcional | `ResolveAllConsent` | `ResolveAllConsentPrompt.svelte` | — | sólo se pinta si `representative === viewer` y las respuestas salen de `legal.actions` | **resuelto** |
| **#11334** · mover las comprobaciones de comandante del constructor al motor | contrato | motor | `DeckBuilder.svelte` | — | validación del motor en el pin | **verificar P3** |
| **#11298 / #10326** · una impresión por entrada de mazo, visible para todos | funcionalidad nueva | `PrintingPickerModal` | — | «keeps each printing…» | Mesa no elige impresión por entrada | **N/A hoy** (ver §3.8) |
| **#11699 / #11697** · acabados (foil, etched, surge) y mangas | cosmética | `DeckSleeveControl`, contrato de impresión | espejo del contrato | — | el tipo llega y no se usa | **no aplicable por mandato**; oportunidades en §3.8 |
| **#11055** · arrastrar filas de orden de reemplazo por un asa | geometría | `SortableRows` | `ReplacementOrderPrompt.svelte` | — | no hay arrastre: se ordena con botones | **N/A** |
| **#11013** · revelar el resultado cuando la moneda cae | cosmética | `contest` | registro de la partida | — | sin animación: el resultado se lee del registro | **pendiente P3 (cosmético)** |
| Correlación de acciones (**#11531** sin P2P) | contrato | `game/dispatch.ts`, `actionRejectionReporter.ts`, `staleStateWatchdog.ts`, `engineRecovery.ts` | `game/dispatchOutcome.ts`, `game/combat.ts` (`combatWindowAnchor`, `staleDeclaration`), `session.prioritySync*` | `game/__tests__` | 955 pruebas unitarias; `dispatch-outcome`, `ux-decision-transport` | **parcial P2** — Mesa tiene expectativa y ancla por ventana; le falta el vigilante de estado obsoleto |

## 3 · Investigación prioritaria

### 3.1 · #11537 — foco, controles compactos y salida

El PR upstream (`fix(stack): keep stack and targeting controls usable by touch,
keyboard and during exit`, 28 archivos) resuelve cinco cosas a la vez: el panel
de la pila **desaparecía sin animación de salida**, los objetivos más allá del
segundo no se podían abrir, el nombre del controlador, el botón de texto impreso y
los chips de objetivo se solapaban, y el foco no se conservaba al alternar. Deja
explícito que el panel que se va anima **inerte** (inmediato con movimiento
reducido) y que los menús en portal siguen usables durante la salida.

En Mesa: `StackPanel.svelte` pinta filas de 42 px con `min-height`, resalta la
entrada objetivo (`li.targetable`) y publica `×N` cuando el motor agrupa; el panel
no tiene animación de salida ni `inert`, y **ninguna prueba afirma la devolución
de foco al salir de la pila o de los objetivos** (`stack-panel.spec.ts` y
`ux-decision.spec.ts` sólo hacen `focus()` para entrar). El foco al cerrar sí está
probado en hojas y gavetas (`arena-hand-sheet`, `arena-mobile-drawer`, `ux-lab`).
Eso es exactamente lo que separa «parcial» de «resuelto».

### 3.2 · #11533 — escalado, recorte, giradas y adjuntos

El PR upstream (`fix(board): scale card and panel size limits above 1080p`, 34
archivos) sube los topes de tamaño de cartas, previsualizaciones, pila y filas de
tablero **por encima** de 1920×1080, los recalcula cuando una pestaña oculta
vuelve, y trata los viewports altos.

En Mesa, 1920×1080 **ya está medido** (`UX-COMBAT-DECLARATION.md` §10.5, ocho
viewports, `1920×1080` incluida; `ux-combat-windows.spec.ts` la usa). Lo pendiente
es otro cosa:

- **escalado por encima de 1080p** (1440p/4K) — la matriz llega a 1920×1080;
- **recorte de flechas**: Mesa dibuja los arcos en `BoardOverlay.svelte` (marcadores
  por color, `data-lines`), sin prueba de que un arco hacia un destino en el borde
  no se recorte;
- **geometría de cartas giradas y adjuntos**: no hay medición publicada.

### 3.3 · #11495 — el campo de los dos jugadores tras GameOver

Separación que faltaba:

- **motor**: certificado. La regresión upstream
  `two_player_lethal_damage_loss_preserves_loser_battlefield` se ejecuta en la
  selección UP-140 (152/152) y exige que el perdedor conserve su campo.
- **presentación en Mesa**: no certificada. `Board.svelte` mantiene el tablero y
  pinta `.game-over` («La partida terminó. Puedes revisar el tablero…»), y
  `ui-deck-10e.spec.ts:412` prueba que el banner aparece al final de una partida
  real — pero **ninguna prueba afirma que los dos campos sigan poblados** después.
  Es un hueco de una sola aserción (P1).

### 3.4 · #11506 — copias y sus objetivos

Mesa tiene `CopyTargetPrompt`, `CopyRetargetPrompt` y `CopyChosenPrompt`, y tres
pruebas unitarias que cubren la proyección con payloads reales del motor. Lo que
**no** existe es una prueba de la interacción completa: elegir los objetivos de
una copia en una partida y ver el resultado en la pila. `represented-variants.test.ts`
no sirve para eso: comprueba que el motor declara las variantes y que Mesa las
representa — cobertura estática, no conducta.

### 3.5 · #11707 — multiplicidad y orden de disparos

Upstream conserva el número exacto de apariciones de una fuente en una decisión de
orden (Krenko + Intruder Alarm pueden generar 256 disparos de la misma fuente, y el
orden enviado se respeta). En Mesa, `TriggerOrderPrompt` consume la lista publicada
y `trigger-order.test.ts` prueba la proyección con un payload fijo. Representar la
variante no demuestra el orden completo: falta una prueba con dos disparos de la
misma fuente donde el orden elegido sea el que llega a la pila.

### 3.6 · Adventures y ventanas nuevas

`CastOfferPrompt.svelte` ya distingue la oferta `adventure` (CR 715.3a) y ofrece
«lanzar la aventura» frente a «lanzar la criatura»; las ventanas nuevas de 0.139
(variantes de lanzamiento, caras modales, ofertas de pila) llegan por
`legal.actions` y Mesa las lista. Los huecos son de **prueba**, no de superficie:
dos instancias de flashback (#10989) y el hechizo//tierra al resolver (#10443).

### 3.7 · Correlación de acciones

Upstream separa cuatro piezas: `dispatch.ts` (una acción por ticket), 
`actionRejectionReporter.ts` (un rechazo se explica, no se traga),
`staleStateWatchdog.ts` (una instantánea vieja se detecta) y `engineRecovery.ts`
(recuperarse de una pérdida de estado). Mesa tiene equivalentes propios para las
dos primeras — `dispatchOutcome.ts` (`dispatchExpectationMatches`) y
`combat.ts` (`staleDeclaration`, `combatWindowAnchor`, códigos
`not_your_window`/`stale_window`/`window_changed`/`seat_changed`/`game_changed`)
— y banderas de sincronización en `session` (`prioritySyncPending`,
`prioritySyncFailed`). **No tiene** un vigilante de estado obsoleto: si el puente
deja de publicar revisiones, nada lo declara. Es el hueco P2 más claro de esta
banda, y no depende de P2P.

### 3.8 · Impresión, foil, etched, surge y mangas

El contrato de 0.139 ya trae `CardFinish`, `resolved_finish` y `Player.sleeve`, y
Mesa los espeja sin usarlos. Posibilidades que **no** se implementan aquí:
mostrar el acabado en la ficha (una insignia, no un rediseño), usar `printings`
para elegir arte por entrada de mazo, y mangas por jugador. Las tres exigen
decisión de producto, no de motor; quedan en P3 con su nota.

## 4 · Huecos propios de Mesa que el pin no resuelve

| Hueco | Estado | Nota |
| --- | --- | --- |
| Editor de reparto de daño (control numérico por fila) y elección de modo | **UX-COMBAT-RESOLUTION** | propuesta en `UX-COMBAT-RESOLUTION-PROPOSAL.md` |
| Escalar por encima de 1080p; recorte de arcos; cartas giradas y adjuntos | **P2** | 1920×1080 ya medido |
| Desplazamiento interno de una pila larga | **P2** | `.stack-list` sin `max-height` |
| Foco al abandonar una ventana de pila/objetivos | **P2** | probado en hojas y gavetas, no en pila/objetivos |
| Tablero terminal (dos campos intactos tras `GameOver`) | **P1** | motor certificado; falta la aserción en la UI |
| Copia de hechizo con objetivos, de punta a punta | **P1** | proyección probada; interacción no |
| Orden de disparos con dos disparos de la misma fuente | **P1** | unitario sobre payload; sin flujo completo |
| Vigilante de estado obsoleto | **P2** | upstream lo tiene; Mesa sólo publica banderas de sincronización |

## 5 · Backlog priorizado

Cada misión es pequeña, mergeable por separado y ninguna despliega.

### P0 · autoridad, integridad o reglas

Ninguno abierto: las puertas de autoridad de DECLARATION 1.2, la procedencia 5/5 y
la paridad nativa/WASM están verdes en `main`. Cualquier hallazgo P0 futuro entra
aquí y **para** la entrega en curso.

### P1 · funciones del motor que Mesa desaprovecha

| Misión | Qué hace | Evidencia de que hace falta | Aceptación |
| --- | --- | --- | --- |
| **RC-1 · Editor de reparto** | hoja con una fila por destino, resto visible, modos y atajos (letal/resto/limpiar) **y** un escenario canónico de `AssignBlockerDamage` que hoy no existe | `DamageAssignment.svelte` sólo nombra candidatos; los 4 tableros de `combat_damage_submissions.json` son del atacante | los cuatro tableros resueltos por teclado y tacto **+** el escenario de bloqueadora nuevo; `sub44 0`; rechazo conserva el borrador |
| **RC-2 · Tipar la sugerencia** | dar forma a `derived.combat_damage_suggestion` (`assignments`, `trample_damage`, `controller_damage`) y ofrecerla como «Reparto del motor» | `decisionProjection.ts` sólo comprueba su presencia | la sugerencia se ofrece sólo si pasa la misma comprobación que el borrador |
| **RC-3 · Leer `derived.attack_targets`** | etiquetar el exceso de arrollar con el destino real y no inventarlo cuando el destino abandonó el combate | Mesa no consume el campo | prueba con planewalker que sale del combate |
| **RC-4 · Fixture canónica en TS** | **hecho en su parte diagnóstica**: `damage-fixture-contract.test.ts` lee la fixture desde TS (9 casos: forma, tipos de ventana, modos ofrecidos, casos declarados, total publicado). **Pendiente la parte funcional**: que esos envíos se compongan y el motor los acepte | antes sólo la leía un test de Rust | declaración de un caso ≠ ejecución: falta el envío real contra el motor |
| **CL-1 · Tablero terminal** | afirmar que los dos campos siguen poblados tras `GameOver` | `ui-deck-10e.spec.ts:412` sólo mira el banner | E2E con partida real |
| **CL-2 · Copia con objetivos** | E2E de una copia que elige objetivos antes de la pila | sólo hay proyección unitaria | la pila y el registro muestran el orden elegido |
| **CL-3 · Orden de disparos** | E2E con dos disparos de la misma fuente | sólo hay proyección unitaria | el orden enviado es el que resuelve |

### P2 · accesibilidad, UX y rendimiento

| Misión | Qué hace | Evidencia |
| --- | --- | --- |
| **A11Y-1 · 44 px en la ventana de daño** | subir los botones de `DamageAssignment` de 32 px y **cerrar la puerta** | el CSS mide 32 px; `ux-combat-windows.spec.ts` ya registra `sub44` y no lo exige |
| **A11Y-2 · Foco al salir de pila/objetivos** | devolver el foco a la entrada o a la carta origen y probarlo | #11537; hoy no hay prueba |
| **GEO-1 · Pila larga con desplazamiento propio** | `max-height` + `overflow` en `.stack-list` con el resto visible | #11145 |
| **GEO-2 · Arcos sin recorte** | medir el arco contra los bordes del viewport, con cartas giradas y adjuntos | #11533 |
| **GEO-3 · Escalado por encima de 1080p** | añadir 2560×1440 y 3840×2160 a la matriz de geometría | #11533 |
| **CL-4 · Agrupar la pila por controlador** | agrupar y resaltar el arco del siguiente grupo | #11482 |
| **OPS-1 · Vigilante de estado obsoleto** | declarar cuando la revisión publicada deja de avanzar | §3.7 |

### P3 · cosmética y futuro

- Acabados (foil/etched/surge) como insignia en la ficha; mangas por jugador.
- Impresión por entrada de mazo y arte variable de tierras básicas.
- Animaciones de moneda y golpe de combate (hoy el resultado se lee del registro).
- Constructor de mazos: comprobaciones de comandante servidas por el motor (#11334).

## 6 · Cómo se actualiza

Cada importación de Phase añade una fila por cambio funcional de `client/` con su
estado medido y su evidencia. Un cambio sólo pasa a **resuelto** cuando hay una
prueba propia que lo ejercita; a **resuelto por contrato** cuando Mesa consume la
oferta del motor y la prueba cubre la proyección. Todo lo demás se queda en
**parcial** o **pendiente**, con la prioridad del §5.

## 7 · Ventanas revisadas

### 7.1 UP-CLIENT-AUDIT 1.0 (cierre)

La auditoría del cliente oficial desde la separación (`c2fbb7a6`, 2026-10-29) se
cerró con el merge de **PR #99** (`0a2c30e`, padres `9042e0b` + `a9abdb1`): dos
commits, cuatro archivos, sin cambio de producto — tres documentos y un test
diagnóstico. `Mesa CI` del HEAD exacto `a9abdb1`: **15/15**.

Certificación de `main` tras el merge (run `47034380013`, intento 3): **15/15**.
Los intentos 1 y 2 fallaron en **dos pruebas Chromium distintas** (una aserción de
44 px y un *timeout* de checkpoint) sobre un árbol idéntico al que había pasado
15/15 en el PR; se declara inestabilidad del banco, no regresión, y no se oculta.
`Phase source regressions` `47034391847`: nueve selecciones, **1 830 ejecutadas /
1 830 aprobadas**. Windows smoke `47039895949`: success con la descarga y
verificación del WASM del mismo HEAD.

Dos afirmaciones se corrigieron antes de fusionar, y quedan corregidas aquí:

- **RC-4 avanza sólo en su parte diagnóstica.** `damage-fixture-contract.test.ts`
  lee la fixture canónica desde TypeScript (9 casos: forma, tipos de ventana,
  modos ofrecidos por tablero, casos declarados, total publicado). Que un caso
  *nombre* un modo no demuestra que el motor lo acepte: la comprobación de modos
  es estructural sobre `cases[].action.data.mode` y está rotulada como
  declaración, no como cobertura. La certificación funcional sigue pendiente.
- **`bandingBlocker` no es una ventana de bloqueadora.** Medido en la fixture:
  los cuatro tableros son `AssignCombatDamage`, incluido ese, cuyo nombre alude a
  banding pero cuya ventana es la del atacante (letal 1, dos modos). El test
  afirma a propósito que **ningún** tablero es `AssignBlockerDamage`, para que
  nadie lea la fixture como cobertura; el escenario canónico de división de
  bloqueadora queda como requisito de RC-1.

### 7.2 UP-141 (`3a8a5db3`)

Cuatro niveles, y una fila sólo sube un nivel cuando hay evidencia de ese nivel:
**contrato** (lo que Phase produce), **modelo** (lo que Mesa representa y prueba
en TypeScript), **acción aceptada** (el motor acepta el envío exacto) e
**interacción** (una persona completa la decisión en Chromium real).

| Superficie | Commits | Contrato | Modelo | Acción aceptada | Interacción | Evidencia |
| --- | --- | --- | --- | --- | --- | --- |
| Impresiones y acabados de comandantes | #11700 | producido | no aplica | no aplica | no aplica | el crate WASM de Mesa no expone `get_face_by_name`; `resolve_deck_list` / `load_and_hydrate_decks` ya usan `round_trip_name` internamente; no hay UI que elija impresión |
| Decisiones complejas: Plumb the Forbidden | #11703 | producido | no hay modelo propio | **sí** | no hay UI propia | `mesa_phase_up141`: 17 pruebas de `plumb_the_forbidden_sacrifice` |
| Decisiones complejas: Liberated Livestock y sus Auras | #11501 | producido | no hay modelo propio | **sí** | no hay UI propia | 31 pruebas de `liberated_livestock_token_run` y 35 de `aura_explicit_host_entry_legality` |
| Decisiones complejas: objetivos por jugador | #11714 | producido | no hay modelo propio | **sí** | no hay UI propia | 12 pruebas de `for_each_player_choose_target_group` |
| Decisiones complejas: Colfenor's Urn | #11730 | producido | no hay modelo propio | **sí** | no hay UI propia | 9 pruebas de `colfenors_urn` |
| Datos derivados nuevos | #11730, fichas en #11719, #11530, #11501, #11714 | producido | — | — | — | `test_fixture.json` refrescado desde el pin; 30 fichas del catálogo (24 altas, 6 refrescos) sobre 8 876 filas; el pin tiene 9 196 claves, así que quedan **320 fichas de brecha medida** |
| Ventana de reparto de daño | #11691, #11565 | producido | **sí** (`resolution.ts`, `resolution.test.ts`) | **sí** (`combat-multi-block`, `combat-trample` y `combat-banding-blocker` aceptadas en Chromium real) | **parcial** (UX-COMBAT-RESOLUTION 1.0 §7.3) | propuesta revalidada en UP-141; editor propio entregado sin fusionar |
| Archenemy Commander | #11566 | — | — | — | — | medido: el commit sólo publica `client/public/changelog*.json` y `scripts/changelog/state.json`; ningún código importable. Fuera de alcance |

**Lo que «motor certificado» no significa.** Las cuatro filas de decisiones
complejas tienen el **motor** certificado: el pin resuelve esas reglas y Mesa
ejecuta las pruebas originales de upstream contra él. Ninguna es todavía una
**interacción de cliente certificada**: Mesa no tiene superficie propia para esas
decisiones y este documento no la reclama. La primera fila que sí distingue los
cuatro niveles es la ventana de reparto de daño, y sólo cuando exista la hoja.

### 7.3 UX-COMBAT-RESOLUTION 1.0 (sobre `main` `ce0511ef`, sin fusionar)

| Superficie | Contrato | Modelo | Acción aceptada | Interacción | Evidencia |
| --- | --- | --- | --- | --- | --- |
| Ventana de reparto (`AssignCombatDamage`) | producido y **afirmado** | `resolution.ts` + 33 pruebas | **sí** (`combat-multi-block`: `[[2,3],[3,3]]`, 2→3 acciones aplicadas, 171 ms) | **parcial**: 8 viewports, teclado, táctil y axe sobre la escena del laboratorio | `Mesa CI` 47063153589 (`browser (2)`) + `scripts/derive-damage-resolution-fixtures.ts` |
| Reparto libre y no letal | publicado (`lethal_minimum` por bloqueadora) | **sí**: sin orden obligatorio | **sí** (`combat-multi-block`, reparto por debajo del mínimo en una bloqueadora) | sí (escena) | `resolution.test.ts`; la hoja no impone orden y el mensaje dice el mínimo, no una regla |
| Arrollar y exceso | publicado (`trample`, `lethal_minimum`) | **sí**: umbral letal antes del exceso | **sí** (`combat-trample`: `[[2,2]]` + `4` de exceso, aceptada en 95 ms) | sí (escena de `trample: "Normal"`) | el impedimento local se midió antes del envío; no se certificó el caso inverso (motor aceptando lo que la hoja no ofrece) |
| `AsThoughUnblocked` | publicado (`assignment_modes`) | **sí**: `assignments: []`, ambos excesos 0 | **no ejecutado** (ninguna fixture abre ese modo) | **no** (la escena del laboratorio no lo ofrece) | contrato del pin + pruebas del modelo |
| Total normal cero | publicado (`combat_damage_normal_total: 0`) | **sí**: cero explícito ≠ ausente | **no ejecutado** (sin tablero canónico de bloqueadoras que abandonan el combate) | **no** | pruebas del modelo |
| `AssignBlockerDamage` | publicado (`attackers`, sin arrollar ni mínimo) | **sí**: acción propia | **sí** (`combat-banding-blocker`: `[[1,3],[2,0]]`, aceptada en 112 ms) | **no** (la escena del laboratorio no lo ofrece) | `Mesa CI` 47063153589 |
| Autoridad y duplicados | publicado (`player`, `waiting_for_identity`) | **sí** (ancla, límite de envío, `duplicate_confirmation`) | **sí** (`combat-multi-block-away`: editor oculto y aviso del asiento) | sí (aviso y editor oculto en la escena) | `damageAssignmentGuard` / `damageBoundaryRefusal` |
| A11Y-1 | — | — | — | **sí** en los 8 viewports | `sub44 === 0`, `overflow ≤ 1`, Tab hasta confirmar, `tap()`, axe 0 graves, `transition: 0s` |

### 7.4 UX-COMBAT-RESOLUTION 1.1 (misma PR #101, sin fusionar)

| Superficie | Contrato | Modelo | Acción aceptada | Interacción | Evidencia |
| --- | --- | --- | --- | --- | --- |
| Total publicado (positivo / cero / ausente) | `derived.combat_damage_normal_total`; `total_damage` es la fuerza | **sí**: tres estados, ninguno se disfraza | **sí**: el reparto se confirma contra el número publicado | sí | `combat.test.ts` + `resolution.test.ts` §A (incluye `AssignCombatDamage` sin el derivado) |
| Total normal cero | proyección de Phase | **sí**: cero explícito ≠ ausente | **no ejecutado**: la partida no abre esa ventana (`power == 0` se salta y sin bloqueadoras no es interactiva) | no | sonda `resolution-zero-total` sobre una ventana real proyectada |
| Arrollar normal sobre planeswalker | `trample: Standard`, sin `pw_loyalty` | **sí**: exceso al permanente, nunca al controlador | **sí** (`resolution-trample-planeswalker`: `2+4` aceptado en Chromium; el motor rechaza el controlador en la sonda Rust) | sí | `Mesa CI` 47178400955 |
| `OverPlaneswalkers` | `trample: OverPlaneswalkers` + `pw_loyalty` + `pw_controller` | **sí**: derrame sólo tras cubrir la lealtad | **sí** (`resolution-over-planeswalkers`: `[[2,2]] + 3 + 1` aceptado en Chromium; `1+3` rechazado por Phase en la sonda Rust) | sí | `Mesa CI` 47178400955 |
| `AsThoughUnblocked` | `assignment_modes` | **sí**: respuesta vacía | **sí** (`resolution-as-though-unblocked`: modo alternativo aceptado en Chromium; 7 al defensor en la sonda Rust) | sí: cambiar de modo no despacha | `Mesa CI` 47178400955 |
| Destino que abandonó el combate | `derived.attack_targets` | **sí**: sin destino vivo no hay exceso (702.19e sólo `OverPlaneswalkers`) | **no ejecutado**: no se puede producir desde una partida en este pin | no | regla leída en `resolve_damage_target` + modelo |
| Ancla del borrador | partida, asiento, actor, revisión, tipo, identidad | **sí** (`beginDamageDraft`) | **sí**: ventana vieja, otra partida, otro asiento y doble confirmación rechazadas sin llegar a Phase | sí | `damage-session.test.ts` (clase `GameSession` real), 9 casos |
| Sugerencia del motor | `combat_damage_suggestion` | **sí**: mismo `draftIssues` que el manual | **sí**: sugerencia aplicada, modificada y confirmada | sí | `resolution.test.ts` §D + envío de sesión |
| Geometría en partida real | — | — | — | **sí**, 8 viewports: viewport + scrollport, `elementFromPoint`, pie tras scroll, 44 px, desbordamiento; el caso de la bloqueadora encontró el `HEADER` de la mano tapando la confirmación y el editor ahora centra el control antes de pulsar | `Mesa CI` 47178400955 |

**Lo que 7.4 no dice.** El destino que abandonó el combate y la pausa de
reemplazo wire 19 siguen sin escenario jugable; se publican como deuda, no como
verdes. El total cero se certifica en la proyección y en el modelo, no como
ventana de partida.

**Lo que esta fila no dice.** El reparto de las tres ventanas se ejecutó en
Chromium contra el motor, pero `combat-first-strike`/`combat-double-strike` abren
en `Priority/EndCombat` (sin ventana), `combat-planeswalker` abre
`DeclareAttackers`, y no hay fixture para total `0` ni para la pausa de reemplazo
wire 19. Esas filas se publican como «no ejecutado», no como verdes, y la suite
**falla en CI si falta una fixture que sí debería existir**.

