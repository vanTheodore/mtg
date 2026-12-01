# UX-TARGETING 1.0 — auditoría y propuesta de misión

> **Estado**: auditoría **de sólo lectura** + propuesta. No se implementó nada de UX-TARGETING.
> **Pin auditado**: Phase `59cc9f8a332336f2a5749a6873f3002906ac228f` (v0.137.0), el mismo que certifica `docs/UP-138.md` §10.
> **Base**: `main` tras el merge commit `e0410dc` de UP-138.1.

## 0. Método

1. Leer los contratos de anuncio de objetivos que el pin **publica en el cable** hacia `crates/mtg-engine-wasm` y los que sólo existen dentro del motor.
2. Leer lo que Mesa consume hoy, con archivo y línea, incluidos los caminos que el motor ya ofrece y la interfaz no usa.
3. Separar tres cosas que suelen confundirse: *qué ofrece el motor*, *qué infiere Mesa* y *qué decide el jugador*.
4. Proponer una misión con escenarios reproducibles sobre el mecanismo que ya existe (`GameScenario` + opcode 5 + Chromium), no con maquetas.

## 1. Contratos del motor (lo que el pin realmente dice)

### 1.1 Un anuncio de objetivos es una secuencia de *slots*

`WaitingFor::TargetSelection { player, pending_cast, target_slots, mode_labels, selection }`
(`crates/phase-engine/src/types/game_state.rs:23423`) y su gemelo `TriggerTargetSelection`
(`:24478`, el camino de las habilidades disparadas ya en la pila). El progreso viaja en
`TargetSelectionProgress { current_slot, selected_slots, current_legal_targets }`
(`:15874`).

Cada `TargetSelectionSlot` (`:15770`) publica, por slot:

| Campo | Qué significa | CR |
| --- | --- | --- |
| `legal_targets` | el conjunto **declarado** por la habilidad | 115.1 |
| `optional` | ese "target" puede quedarse sin elegir ("up to") | 115.6 |
| `chooser: Option<PlayerId>` | quién **anuncia** ese slot cuando no es el controlador | 601.2c + 115.1 |
| `effect_kind` | qué le hará la habilidad al objetivo | 115.1 |
| `effect_detail` | el dato que `effect_kind` no lleva (destino, dirección de P/T) | 115.1 |

El conjunto **vivo** que la interfaz debe pintar no es `legal_targets` sino
`selection.current_legal_targets`: el motor lo estrecha por restricciones entre slots
(CR 115.3) y por viabilidad de completar la secuencia.

### 1.2 Responder

- `GameAction::ChooseTarget { target: Option<TargetRef> }` (`types/actions.rs:351`): `Some` elige;
  `None` es una respuesta **real** y sólo existe cuando el slot actual es `optional`.
- `GameAction::SelectTargets { targets }` (`:348`) para conjuntos.
- `legal_actions` publica `ChooseTarget { target: None }` **únicamente** si el slot es opcional
  (`ai_support/mod.rs:2288–2320` y `ai_support/candidates.rs:539,564,3508,3575,5607`, que es donde
  nace el candidato). No es un botón de "cancelar": es la respuesta "sin objetivo".

### 1.3 Cancelar no es posible durante el anuncio

`CancelCast` **se acepta** en `TargetSelection` (`game/engine.rs:13946`), pero `legal_actions`
lo **suprime** explícitamente: `if allows_cancel_cast && !matches!(state.waiting_for, WaitingFor::TargetSelection { .. })`
(`ai_support/candidates.rs:4308`). Es decir: el motor aceptaría la acción, pero no la ofrece, y no
existe acción de "deshacer objetivo" ni de volver al slot anterior.

Consecuencia de diseño para la interfaz: **no** debe inventar un botón de cancelar durante el
anuncio; sí debe explicar que los objetivos se anuncian en orden y que, en un slot opcional,
la salida es elegir "sin objetivo".

### 1.4 Conjuntos con ventana

`WaitingFor::MultiTargetSelection { player, legal_targets: Vec<ObjectId>, min_targets, max_targets, pending_ability }`
(`game_state.rs:24885`) es **otra** forma: una ventana `min..=max` sobre **objetos**, sin jugadores
(el tipo es `ObjectId`, no `TargetRef`). Se responde con `SelectCards`. Por eso un "hasta dos
jugadores objetivo" nunca puede llegar por aquí: cae en slots.

### 1.5 Lo que el pin nuevo cambió en objetivos

De los 19 commits de UP-138, uno toca directamente la semántica de objetivos:
`5e76b656` — *«un segundo objetivo de daño opcional se puede omitir; los "otros objetivos" de
Drakuseth; un "up to one" posterior mantiene obligatorio el primer objetivo del disparo»*.
Introduce `FilterProp::OtherThanEarlierTargets` (CR 115.3), separa la opcionalidad **por slot**
del vocabulario del disparo y publica un cambio de protocolo declarado
(`protocol/changes/4b925c0e-….json`, superficies `full` y `wire`).

Esto convierte la opcionalidad por slot en algo que ya no es teórico: hay cartas cuyo **segundo**
objetivo es opcional y cuyo **primero** sigue siendo obligatorio, y cartas cuyos objetivos no
pueden repetir los anteriores.

### 1.6 El motor ya publica proyecciones que Mesa no lee

- `derived.current_target_kind: Option<TargetChoiceKind>` (`game/derived_views.rs:870`), construido
  en `:1597` y clasificado en `TargetChoiceKind::{Players, Objects{category}, ObjectsAndPlayers{category}}`
  (`:598`) con `TargetObjectCategory::{Spell, Creature, Planeswalker, NonlandPermanent, Permanent, Object}`.
  **Viaja en el cable**: `snapshot_reply` incluye `derived` (`crates/mtg-engine-wasm/src/lib.rs:200–231`).
  Ausente a propósito cuando no hay oferta (slot opcional que se omite), y degrada a `Object` cuando
  el espectador no puede resolver las características (CR 400.2).
- `game::interaction::target_sequence_projection` (`game/interaction.rs:1447`) compone
  `candidates` + `min`/`max` + `unique` + `action` + `keep` + `intent` (la etiqueta sale de
  `target_intent(slot.effect_kind, slot.effect_detail)`). Es la proyección "de una pieza" que
  Phase usa en su propio cliente… pero **no está en el snapshot de Mesa**: `derive_viewer_interaction`
  no se serializa en `mtg-engine-wasm`. Consumirla exigiría un campo nuevo en el puente.

## 2. Lo que Mesa hace hoy

| Superficie | Comportamiento | Evidencia |
| --- | --- | --- |
| `TargetSelection` / `TriggerTargetSelection` | Panel con nombre del hechizo, coste, «Objetivo X de Y», etiqueta de modo, lista de elegidos y una lista accesible **plegada** (`<details data-target-list>`) con cada `ChooseTarget` legal, incluido «No elegir objetivo» cuando el motor lo ofrece | `src/lib/components/DecisionPanel.svelte:470–490` |
| Clic en el tablero | Sólo si existe la acción `ChooseTarget` de ese objeto: `targetAction` busca en `legal.actions`, no calcula legalidad | `src/lib/game/interaction.ts:43–47`, `session.svelte.ts:815` |
| Etiqueta accesible de carta | `objectSelectLabel` → «Elegir como objetivo» | `interaction.ts:5183` |
| Arcos de objetivo | Origen = `pending_cast` o cima de la pila; destino = `current_legal_targets` (con respaldo en las acciones legales) | `src/lib/ui/board-lines.ts:107–190` |
| Conjuntos | `MultiTargetPrompt` con `min`/`max`, gating del botón bajo el mínimo, `aria-pressed`, bloqueo al llegar al máximo | `src/lib/components/MultiTargetPrompt.svelte` |
| Reapuntar | `RetargetPrompt` (CR 115.7: un bloque por posición, `single` obliga a mover) y `CopyRetargetPrompt` (CR 707.10c: `can_keep`/`can_decline`/`can_keep_rest` **del motor**) | ambos componentes, documentados en su cabecera |
| Otras decisiones | `CopyTargetChoice`, `ChooseObjectsSelection`, `DistributeAmong`, `ProliferateChoice`, etc. tienen panel propio: no son "elegir objetivo" | `DecisionPanel.svelte` (cadena de `{:else if}`) |

Mesa, por tanto, **no infiere legalidad de objetivos**: todo destino clicable nace de una acción
legal del motor. Lo que falta no es corrección de reglas, es información.

## 3. Brechas concretas

| # | Brecha | Evidencia | Riesgo |
| --- | --- | --- | --- |
| G1 | La opcionalidad por slot no se anuncia: «No elegir objetivo» vive dentro de un `<details>` cerrado y el panel dice siempre «Objetivo X de Y», como si todos los slots fueran obligatorios | `DecisionPanel.svelte:470–490` vs `TargetSelectionSlot.optional` | El jugador no sabe que puede omitir; en el caso que arregla `5e76b656` la omisión es la jugada correcta |
| G2 | No se usa `chooser`: un slot anunciado por otro jugador se presenta como si lo eligiera el espectador | `chooser` en `game_state.rs:15782`; sin lectores en `src/` | En multijugador, el panel pide la elección a quien no le toca |
| G3 | El panel de objetivos **no** comprueba `data.player === viewer`, a diferencia del resto de ramas y de los arcos del tablero, que sí lo hacen | `interaction.ts:20` (`isTargetPrompt` sólo mira el tipo); guarda explícita en `board-lines.ts:141–143` | Posible fuga de la ventana de otro asiento en hot-seat; hay que probarlo con `privacy-handoff` |
| G4 | No se usa `derived.current_target_kind`: no se dice de qué clase es la oferta («criatura», «jugador», «cualquier objetivo») | disponible en el cable; cero lectores en `src/` | El jugador ve una lista sin categoría; se pierde la distinción CR 115.1 objeto/jugador |
| G5 | No se usa `effect_kind`/`effect_detail`: el panel no dice qué le pasará al objetivo («exiliar», «−3/−3») | `game_state.rs:15770–15810`; `target_intent` existe en el motor | El jugador elige a ciegas entre objetivos con efectos distintos (el caso "chained" que documenta `target_sequence_projection`) |
| G6 | Un objeto en la pila como objetivo (contrarrestar) no tiene superficie en el tablero ni en la pila: `StackPanel` sólo **inspecciona** objetivos, y el tablero no dibuja entradas de pila | `StackPanel.svelte:25–41,114–123`; `BoardCard.svelte:31` | El único camino es la lista accesible plegada: un flujo central escondido |
| G7 | Cartas en otras zonas: `ZoneViewer` sí selecciona si `canSelectObject`, pero no hay pista de objetivo ni etiqueta específica en el visor | `ZoneViewer.svelte:45` | Descubribilidad; misma acción, distinta affordance |
| G8 | Cobertura E2E débil: la prueba de objetivos acepta `ManaPayment`/`Priority` como estados válidos y sólo comprueba que el `<details>` **existe**, sin abrirlo ni elegir un objetivo | `tests/e2e/ux-decision.spec.ts:163–186` | Un fallo real de selección de objetivos puede pasar verde |
| G9 | Sin cobertura de accesibilidad específica de objetivos: `a11y.spec.ts` no menciona targets; no hay prueba de teclado que elija un objetivo desde la lista ni anuncio del nuevo conjunto legal | `tests/e2e/a11y.spec.ts` | La lista accesible puede romperse sin que nada lo note |
| G10 | `MultiTargetSelection` es sólo de objetos: si el motor necesitara "hasta dos jugadores", la ventana no puede expresarlo y cae en slots; la interfaz no lo advierte | `legal_targets: Vec<ObjectId>` | No es un bug de Mesa, pero condiciona el diseño de los dos caminos |

## 4. Propuesta de misión: UX-TARGETING 1.0

**Objetivo.** Que el anuncio de objetivos sea una superficie de primera clase: qué se está apuntando,
a qué clase de cosa, qué le pasará, si es obligatorio u opcional, quién lo anuncia, cómo se omite y
cómo se elige sin ratón. Sin tocar el motor y sin inventar legalidad.

**No objetivos.** No tocar los cinco árboles vendorizados; no cambiar `install-ci-wasm.ts`; no
rediseñar combate ni repartos de daño (ya tienen panel); no sustituir `RetargetPrompt` ni
`CopyRetargetPrompt`, que ya consumen permisos del motor.

**Contratos que se consumen (todos ya en el cable, sin cambios de puente):**

1. `target_slots[i].optional` → obligatorio/opcional por slot, y botón «Sin objetivo» **fuera** del
   desplegable cuando el motor publica `ChooseTarget { target: None }`.
2. `target_slots[i].chooser` → si `chooser !== viewer`, el panel dice a quién le toca y no ofrece
   controles (y la guarda `player === viewer` se aplica también aquí).
3. `derived.current_target_kind` → etiqueta de la oferta («criatura», «jugador», «cualquier objetivo»),
   con `Object` como respuesta honesta cuando el motor no puede clasificar para ese espectador.
4. `mode_labels` (ya usado) + `effect_kind`/`effect_detail` → línea de intención por slot.
5. `selection.current_legal_targets` sigue siendo la única fuente de destinos clicables.

**Fuera de alcance de 1.0 (y por qué).** `target_sequence_projection` y `ViewerInteraction` no
viajan en el snapshot de Mesa; exponerlos es un cambio de puente que merece su propia misión, con
prueba de que la proyección del motor no filtra información entre asientos.

### Escenarios reproducibles

Mecanismo existente: `GameScenario` generado por `crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs`
sobre `static/data/cards.json`, ejecutado en el WASM E2E por el opcode 5 y conducido en Chromium
(`tests/e2e/ux-decision.spec.ts`, `startGameScenario`). Los fixtures ya están versionados en
`static/e2e-scenarios/`.

| Escenario | Cómo se produce | Qué debe probar |
| --- | --- | --- |
| `target-cast` (existe) | `Lightning Bolt` en mano de P0 + `Spectral Sailor` en la de P1 | Endurecer la prueba: abrir la lista accesible, elegir el jugador **desde la lista**, comprobar que el motor acepta y que el estado avanza; repetir con clic en el tablero |
| `target-optional-second` (nuevo) | carta real del fixture de integración con "second target optional" (familia de `5e76b656`) | Primer slot obligatorio, segundo opcional: el panel ofrece «Sin objetivo», el motor lo acepta y resuelve |
| `target-choose-for-opponent` (nuevo) | slot con `chooser = P1` (familia "of an opponent's choice") | P0 ve «elige P1», sin controles; P1 ve la lista |
| `target-stack-object` (nuevo) | hechizo en la pila como objetivo legal | Existe un camino visible, no sólo el `<details>` cerrado |
| `target-other-zone` (nuevo) | objeto en cementerio/exilio como objetivo | El visor de zona permite elegirlo y lo anuncia |
| `target-set-up-to-two` (existe el camino) | `MultiTargetSelection` con `min=0,max=2` | Sin regresión: gating bajo el mínimo, bloqueo en el máximo, confirmación con nombres |
| `privacy-handoff` (existe) | dos manos privadas | El panel de objetivos no se muestra al asiento que no anuncia (G3) |

### Criterios de aceptación

1. **Obligatorio vs opcional**: con `optional=false` no existe ninguna acción "sin objetivo" en la
   interfaz; con `optional=true` existe, es visible sin desplegar nada y despacha
   `ChooseTarget { target: null }`, aceptado por el motor.
2. **Clase de oferta**: cuando `derived.current_target_kind` está presente, la interfaz muestra su
   categoría; cuando está ausente, no inventa ninguna (ni "criatura" ni "permanente").
3. **Intención**: el panel nombra el efecto del slot actual con `effect_kind`/`effect_detail`; si el
   motor no los distingue (`None`), no se escribe nada.
4. **Asiento**: ningún panel de objetivos se renderiza para un `viewer` distinto del `player` del
   prompt, y un slot con `chooser` distinto lo dice.
5. **Accesibilidad**: un objetivo se puede elegir con teclado, sin puntero, desde la lista; el botón
   lleva `aria-pressed` cuando corresponde; el foco no se pierde al avanzar de slot; `a11y.spec.ts`
   cubre el flujo.
6. **Sin inferencia**: cada destino clicable corresponde a una acción legal del motor; una prueba
   debe fallar si la interfaz ofreciera un destino que el motor no publicó.
7. **Pruebas que muerden**: la prueba de objetivos de `ux-decision.spec.ts` deja de aceptar
   `ManaPayment`/`Priority` como resultado válido de una pulsación de objetivo y exige que el
   `revision` avance tras elegir.
8. **Sin cambios de motor**: `git diff` no toca `crates/phase-*`; sólo `src/`, `tests/e2e/` y
   `static/e2e-scenarios/` (fixtures regenerados por el generador, no a mano).

### Presupuesto de evidencia

- Un `GameScenario` nuevo por escenario nuevo, regenerado por `bun run e2e:scenarios` (identidad
  `game-scenario-fixtures`), nunca editado a mano.
- Las pruebas de UI van a Chromium; las de contrato (qué ofrece el motor) a `bun test`.
- La evidencia visual de `/ux` (laboratorio de instantáneas) **no** sustituye a un escenario real:
  `/ux` no ejecuta reglas (`src/routes/ux/+page.svelte:1–10`).

## 5. Riesgos

1. **Doble camino de conjuntos**: `TargetSelection` por slots y `MultiTargetSelection` con ventana.
   Unificarlos en la interfaz sin unificarlos en el motor escondería el hecho de que el segundo
   sólo admite objetos.
2. **`current_target_kind` es del *conjunto ofrecido*, no del filtro**: usarlo para describir la
   carta sería mentir cuando el motor estrecha el conjunto.
3. **Multijugador**: la guarda por asiento (G3) hay que probarla, no deducirla.
4. **Rendimiento**: `target_sequence_projection` recalcula por snapshot; cualquier propuesta que lo
   traiga al puente debe medir el coste antes de adoptarlo.

---

## 6. Resultados de la implementación

Lo que sigue documenta la rama `arena/7fa86d3d-mtg` (PR borrador independiente sobre
`1ee6163`). El motor no se toca: `git diff` contra `main` no contiene nada bajo
`crates/phase-*`, y los cinco árboles vendorizados siguen intactos.

### 6.1 Una sola traducción: `src/lib/game/targeting.ts`

| Contrato de Phase | Dónde se lee | Qué produce |
| --- | --- | --- |
| `waiting_for.data.player` | `targetingPrompt().player` | `authorized = player === viewer`; sin eso no se construye ninguna acción |
| `data.selection.current_slot` | `slotIndex` | «Objetivo n de m» |
| `data.target_slots[i]` | `slot` | `optional`, `chooser`, `effect_kind`, `effect_detail` |
| `data.target_slots[i].optional` | `optional` / `obligation` | chip «Opcional»/«Obligatorio» (una omisión sólo es legal si además se publica la acción) |
| `ChooseTarget { target: null }` | `skipAction` / `canSkip` | botón «Sin objetivo · omitir este objetivo»: existe porque el motor lo publica, no porque la interfaz lo decida |
| `data.selection.selected_slots` | `chosen` | lista de ya elegidos |
| `data.mode_labels` | `modeLabel` | modalidad del slot |
| `derived.current_target_kind` | `kindLabel` | clase de la oferta *viva* (CR 115.1 / 109.1), no el filtro de la carta |
| `effect_kind` + `effect_detail` | `intentLabel` | verbo («Hará daño», «Destruirá», «+2/+2»…) o silencio |
| `legal.actions` (sólo `ChooseTarget`) | `choices` | destinos clicables, en el orden de Phase y filtrados por `current_legal_targets` |

Trece pruebas unitarias (`src/lib/game/__tests__/targeting.test.ts`) fijan esas
reglas, incluida la que impide actuar por otro asiento y la que exige que cada
destino clicable corresponda a una acción publicada.

### 6.2 Una superficie: `TargetPrompt.svelte`

Anuncia qué se apunta, a qué clase de cosa, qué le hará, cuántos objetivos hay y
cuál se está eligiendo; muestra los ya elegidos; publica la lista completa
**siempre visible** (sin `<details>`); da al «sin objetivo» el rango de botón
primario cuando es legal y, cuando no lo es, dice en su lugar que el anuncio no se
puede deshacer; y cuando la ventana pertenece a otro asiento (`player !== viewer`)
muestra un aviso inerte, sin un solo control.

### 6.3 Selección directa en las superficies del juego

| Superficie | Cómo se elige | Cómo se inspecciona |
| --- | --- | --- |
| Campo de batalla | `CardView` marcado `data-targetable` + `◎`, `aria-label` «nombre. Elegir… como objetivo» | Shift+clic / botón de inspección (sin cambios) |
| Asientos | botón de vida `data-player-target-button` con «Elegir Jugador n como objetivo m vidas» | la barra no cambia |
| Pila | la fila **es** el objetivo (`data-stack-target-id`) mientras dure el anuncio | `⋯` / `data-stack-details`, un control distinto |
| Cementerio, exilio, otras zonas | `ZoneViewer` marca las cartas legales y cuenta «N carta(s) de esta zona son objetivos legales» | «Ampliar» como siempre |

En cualquier otra ventana la fila de la pila vuelve a ser el botón de inspección
de siempre: elegir y mirar nunca son el mismo gesto.

## 7. Matriz de criterios de aceptación

| # | Criterio (auditoría §4) | Estado | Dónde se comprueba |
| --- | --- | --- | --- |
| C1 | `optional=false` ⇒ ninguna acción «sin objetivo»; `optional=true` ⇒ visible sin desplegar y despacha `ChooseTarget { target: null }` | Cumplido | unitario `targeting.test.ts`; E2E `target-optional` (botón visible, motor avanza, anuncio se cierra) |
| C2 | Con `current_target_kind` se muestra su categoría; sin él no se inventa nada | Cumplido | unitario (categorías y ausencia); chip `data-target-kind-label` |
| C3 | `effect_kind`/`effect_detail` nombran la intención; `None` ⇒ silencio | Cumplido | unitario (`targetIntentLabel` + detalles); chip `data-target-intent-label` |
| C4 | Ningún anuncio se renderiza para un `viewer` distinto del `player`, y `chooser` distinto se dice | Cumplido | unitario (`authorized`, `targetActionFor`), E2E laboratorio `targetAway` (sin controles) y, desde 1.1, el par `target-away-own`/`target-away-real` sobre la mesa real (misma ventana de Phase, dos asientos) |
| C5 | Elección con teclado, sin puntero; foco estable al avanzar de slot; cubierto por la auditoría | Cumplido | E2E «teclado: Tab y Enter», evidencia axe por escenario |
| C6 | Cada destino clicable es una acción legal del motor; una prueba falla si la interfaz ofreciera otro | Cumplido | unitario (`targetActionFor` devuelve `undefined` sin acción publicada) + E2E `target-cast`/`target-arc-trail`/`target-counter-spell`/`target-graveyard`/`target-exile` (sólo se despacha lo que Phase publicó) + E2E `target-away-real` (cero controles cuando la ventana es de otro asiento) |
| C7 | La prueba de `ux-decision.spec.ts` deja de aceptar `ManaPayment`/`Priority` como respuesta a una pulsación de objetivo | Cumplido | `ux-decision.spec.ts`: elige un objetivo real y exige que `actions_applied` avance y el anuncio se cierre |
| C8 | Sin cambios de motor; sólo `src/`, `tests/e2e/`, generador de fixtures y CI | Cumplido | `git diff --stat main` |

## 8. Escenarios reproducibles: lo planificado y lo entregado

| Escenario | Mecanismo real | Qué demuestra |
| --- | --- | --- |
| `target-cast` (existente, endurecido) | `Lightning Bolt` en mano | elección directa desde el asiento y desde la lista; el motor avanza y el anuncio se cierra |
| `target-counter-spell` (1.0 sin anuncio · **corregido y certificado en 1.1**) | dos Rayos de P1 en la pila; P0 con Counterspell y dos manás azules | CR 115.1 sobre la pila: las dos filas se marcan, la lista ofrece exactamente las dos y la elección vuelve a Phase (§12) |
| `target-graveyard` (1.0 sin anuncio · **corregido y certificado en 1.1**) | Raise Dead en mano + dos criaturas en el cementerio propio | CR 115.1 sobre el cementerio: el visor de zona marca las dos cartas y elegir una responde a Phase |
| `target-exile` (1.1) | Pull from Eternity en mano + dos cartas exiliadas propias | CR 115.1 sobre el exilio, la tercera zona con superficies propias (visor del exilio) |
| `target-away-own` / `target-away-real` (1.1) | el mismo estado de Phase, serializado **dentro** del anuncio de P1: una vez con el asiento autorizado y otra proyectado a P0 | privacidad y autoridad sobre la mesa real: la ventana es idéntica y lo único que cambia es el asiento; el asiento no autorizado no recibe ni un control |
| `target-optional` (nuevo) | Gold Rush («hasta una criatura objetivo») con criatura disponible | «Sin objetivo» existe porque Phase lo publica; omitir no es cancelar |
| `target-arc-trail` (nuevo) | Arc Trail («cualquier objetivo y cualquier OTRO objetivo») | CR 115.3: la segunda ranura excluye la primera y lo dice |
| `targetAway` (nuevo, laboratorio) | instantánea de interfaz con `player = 1` y `viewer = 0` | la guarda por asiento: aviso inerte, cero controles |

Los fixtures nuevos de `GameScenario` **no fabrican la ventana**: paran la mesa una
acción antes y es el navegador quien lanza, de modo que las ranuras, su `optional`
y el conjunto legal los publica Phase durante la prueba. El generador comprueba en
cada ejecución que ese lanzamiento llega de verdad a una ventana de objetivos
(`report_cast_target_window` en `e2e_scenarios.rs`): si no, publica una anotación
`::error` en el check-run del job de fixtures en lugar de dejar que lo descubra un
job de navegador veinte minutos después.

Desde 1.1 ese guardián comprueba además **cuántos** objetivos legales ofrece cada
ranura obligatoria y falla si una sola ofrece menos de dos: Phase resuelve sola
cualquier ranura con una única asignación legal (§12), así que un fixture de un
solo objetivo no puede producir anuncio por mucho que el motor lo implemente. Es
la causa exacta de que 1.0 marcara estos dos escenarios como «sin anuncio en este
pin», y la razón de que la anotación ya no exista.

`target-away-real` es la excepción deliberada: se serializa **dentro** de una
ventana real y se proyecta para el asiento que no decide mediante el campo
`viewer` del cargador de escenarios (`initialize_scenario`, sólo en la build
`e2e-scenarios`). Es la única forma de que un motor correcto enseñe a un asiento
la ventana de otro sin dejar de ser el motor el que publicó la ventana.

El pin dura **toda la sesión**, no un snapshot: la primera sincronización de
preferencias que la aplicación envía al motor ya es un viaje de ida y vuelta, y un
pin de un solo uso convertiría al asiento que mira en el asiento autorizado a mitad
de la prueba — que es exactamente lo que la prueba tiene que impedir. Fuera de
`e2e-scenarios` el campo no existe: la ABI de producción sigue contestando
`current_viewer` sin excepciones.

`MultiTargetSelection` (la ventana con `min`/`max`) ya tenía cobertura propia en
`MultiTargetPrompt` y en el laboratorio (`multiTarget`, `multiTargetExact`); no se
reescribe en esta entrega porque su contrato es otro (sólo objetos) y sus pruebas
siguen verdes.

## 9. Evidencia medida

La evidencia se produce en el job `ux-evidence` (Chromium, WASM E2E aislado,
fixtures de `GameScenario`): un fichero `metrics.json` por ejecución y capturas en
`evidence/ux-targeting/`, más avisos acotados en el check-run. Cada número sale de
la ejecución, no de una tabla escrita a mano:

- `interactionsToAnnouncement` — clics reales (mano, «Lanzar», pago publicado) hasta
  que Phase publica el anuncio.
- `choices` y `skipVisible` — lo que el anuncio ofrece.
- `minTapSidePx` — el lado menor del control tocable más pequeño (objetivo 44 px).
- `overflowPx` — desbordamiento horizontal real.
- `promptHeightRatio` — proporción de la pantalla que ocupa el anuncio.
- `answerDispatched` — la elección llegó al motor y `actions_applied` avanzó.
- `axeSerious` — violaciones `critical`/`serious` del anuncio.

Viewports: 320×844, 375×812, 768×1024, 1280×720, 1440×900 y 844×390 (horizontal).

### 9.1 Medición publicada (run 46622984184, `0c8fc71`)

| Medida | Valor |
| --- | --- |
| Escenarios medidos | 4 (`target-cast`, `target-arc-trail`, `target-optional`, `targetAway`) |
| Mediciones (escenario × viewport) | 24 |
| Anuncios documentados (`announcementVisible`) | 24 / 24 |
| Respuestas despachadas (`answerDispatched`) | 18 (las 18 de los tres escenarios de motor; el de laboratorio no despacha) |
| Lado menor del control tocable más pequeño | 44 px |
| Desbordamiento horizontal máximo | 0 px |
| Proporción máxima de pantalla que ocupa el anuncio | 0.628 |
| `axe` `critical`/`serious` en el anuncio (1440×900) | 0 |

Las 18 respuestas despachadas son el número que importa: cada una es un
`ChooseTarget` que salió de un control del anuncio y que Phase aceptó, con
`actions_applied` avanzando en el snapshot. Los 6 restantes son el escenario de
laboratorio, que por diseño no tiene motor detrás.

El `smallestTapSidePx` de la primera ejecución verde de la tanda fue **36 px**: el
botón «Sin objetivo» heredaba el recorte a 36 px que el panel de decisión aplica en
girado (844×390) para que todos los botones quepan en dos filas. El anuncio no
hereda ese recorte (`arena.css`, regla `[data-target-prompt] .actions > button`), y
la prueba de evidencia ahora exige ≥ 44 px por escenario y viewport, así que la
cifra no puede volver a bajar sin que falle el job.

La misma ejecución dejó el resto del gate en verde: 372 de 373 pruebas de Chromium
(la única omitida es la de red real a Scryfall, que ya se omitía antes), sin
omisiones inesperadas y sin fallos en las 28 pruebas obligatorias.

### 9.2 Medición publicada de 1.1 (run 46741126357, `819b17d`)

| Medida | 1.0 (`0c8fc71`) | 1.1 (`819b17d`) |
| --- | --- | --- |
| Escenarios medidos | 4 | **7** (`target-cast`, `target-arc-trail`, `target-optional`, `target-counter-spell`, `target-graveyard`, `target-exile`, `targetAway`) |
| Mediciones (escenario × viewport) | 24 | **42** |
| Anuncios documentados | 24 / 24 | **42 / 42** |
| Respuestas despachadas al motor | 18 | **36** (las 36 de los seis escenarios de motor; el de laboratorio no despacha) |
| Lado menor del control tocable | 44 px | **44 px** |
| Desbordamiento horizontal máximo | 0 px | **0 px** |
| Proporción máxima de pantalla del anuncio | 0.628 | **0.628** |
| `axe` `critical`/`serious` (1440×900) | 0 | **0** |

Las tres familias nuevas se midieron **en positivo**: `target-counter-spell` publica
2 alternativas en los seis viewports (sin omitir), `target-graveyard` y
`target-exile` publican 2 dentro del visor de su zona, y en las 36 mediciones de
motor la respuesta salió de un control del anuncio y Phase la aceptó
(`answerDispatched`). El guardián de fixtures publicó, en la misma ejecución y para
cada caso, el número de objetivos legales que Phase ofrece:

```
target-counter-spell: 1 slot, 2 legal      target-graveyard: 1 slot, 2 legal
target-exile:         1 slot, 2 legal      target-optional: 1 slot, 1 legal optional
target-arc-trail:     2 slots, 4 legal + 4 legal
```

`pointerReachable` se sigue **registrando** (¿el `elementFromPoint` del primer
candidato devuelve el propio botón?) pero no se exige: es un hit-test de tiempo
real y sin animaciones garantizadas, y cambia entre ejecuciones sin que cambie el
layout. Lo que sí se exige —y se cumplió en las 36 mediciones de motor— es que la
respuesta despachada llegue al motor.

## 10. Decisiones arquitectónicas

1. **La traducción vive en un módulo, no en el componente.** `targeting.ts` es la
   única puerta entre el DTO de Phase y la interfaz; las cuatro superficies
   (campo, asientos, pila, zonas) y el panel consultan el mismo objeto. Así una
   superficie no puede ensanchar la autoridad que el panel respeta.
2. **`authorized` es parte del valor, no una comprobación del llamador.** Un panel
   que renderizara controles para `waiting_for.data.player` ajeno estaría
   ampliando la autoridad del asiento; ahora es imposible hacerlo por descuido,
   porque `targetActionFor` devuelve `undefined` para el asiento equivocado.
3. **La lista deja de ser un desplegable y pasa a ser una alternativa.** El
   `<details>` cerrado era el defecto G1: escondía la única acción legal en
   escenarios donde la superficie no existe (pila, zonas). Ahora convive con la
   selección directa, siempre visible.
4. **Inspeccionar y elegir son controles distintos.** En la pila, la fila elige
   sólo durante el anuncio y `⋯` abre detalles; en el campo, el nombre accesible
   incluye la acción y la inspección sigue siendo su propio gesto.
5. **Silencio antes que invención.** Sin `effect_kind`, sin `current_target_kind` o
   sin `mode_labels`, el panel omite la línea. Un texto genérico verdadero es
   preferible a una regla de Magic reimplementada en TypeScript.

## 11. Limitaciones, separadas por causa

**Implementado en esta entrega.** Selección directa en campo/asientos/pila/zonas;
anuncio semántico con progreso, obligación, clase e intención; omisión de un
objetivo opcional cuando el motor la publica; guarda por asiento con aviso inerte;
atajos de teclado y toque; pruebas con motor real para los escenarios de objetivos
que el pin publica y evidencia medida en seis viewports.

**No disponible en Phase 0.137.0 (no es un defecto de Mesa).**
- No hay deshacer por ranura ni volver a la anterior: el contrato no lo publica.
- `CancelCast` se acepta en el reductor pero se suprime de `legal_actions` durante
  `TargetSelection`, así que la interfaz no puede ofrecer cancelar el anuncio; lo
  que sí hace es decir que el anuncio ya no se puede deshacer.
- `MultiTargetSelection` sólo admite objetos (`legal_targets: Vec<ObjectId>`): una
  ventana «hasta dos jugadores» no se puede expresar y cae en slots.
- `target_sequence_projection` y `ViewerInteraction` no viajan en el snapshot de
  Mesa; traerlos sería un cambio de puente con su propia medición.
- La clase de la oferta (`current_target_kind`) describe el conjunto vivo; cuando
  el motor no la envía, el panel no la deduce.
- ~~Un hechizo cuyo efecto el pin no implementa se lanza sin pedir objetivo.~~
  **Retirado en 1.1: era un diagnóstico equivocado.** `Counterspell` y `Raise Dead`
  sí piden objetivo en este pin; el fixture les daba **un solo** objetivo legal y
  Phase resolvió sola la ranura (§12). Las superficies «fila de la pila» y «carta
  en el cementerio» dejan de estar sin escenario: se certifican en positivo en
  `target-counter-spell`, `target-graveyard` y `target-exile`, y la afordancia
  inexistente sin ventana sigue comprobada en `target-away-real`.

**Defectos propios corregidos durante la misión (no del motor).**
- **`targetAction`/`canSelectObject` no comprobaban de quién era la ventana**
  (encontrado por el fixture de privacidad de 1.1 sobre la mesa real). El panel sí
  (`targetingPrompt().authorized`), pero la tarjeta del campo, la fila de la pila y
  el asiento preguntaban por el `ChooseTarget` del snapshot sin comparar
  `waiting_for.data.player` con el `viewer`; con un snapshot proyectado a otro
  asiento habrían marcado cosas como seleccionables. La regla vive ahora una sola
  vez (`targetWindowPlayer` en `interaction.ts`), la usan `targetActionFor` y
  `targetAction`, y hay una prueba unitaria que la fija
  («una ventana de otro asiento no deja seleccionar nada»).
- El panel de objetivos no comprobaba `player === viewer` (G3): corregido en
  `targeting.ts` y probado.
- La lista de candidatos vivía en un `<details>` cerrado (G1): eliminada.
- Un objeto de la pila no tenía superficie de selección (G6): la fila lo es.
- El mismo texto accesible se publicaba en el asiento y en la lista, lo que hacía
  ambiguo cualquier localizador por nombre: la lista pasó a ser `group` y el
  asiento conserva su nombre; las pruebas que existen para probar el tablero se
  acotan al tablero.
- La lista de candidatos publicaba dentro del botón una etiqueta de clase que su
  nombre accesible no contenía (axe `label-content-name-mismatch`): la clase se
  anuncia una vez, en la cabecera.

**Límites del entorno de prueba.** El sandbox de esta sesión no tiene toolchain de
Rust ni navegador: la compilación, los fixtures y toda la evidencia de Chromium
proceden de CI. El host de artefactos de Actions no es accesible desde el sandbox,
así que las medidas se publican además como avisos acotados del check-run.

## 12. UX-TARGETING 1.1 · causa raíz de `Counterspell` y `Raise Dead`

La pregunta era si el pin no sabe apuntar a una carta de la pila o del cementerio.
La respuesta, con código y ejecución: **sí sabe; los fixtures de 1.0 no le daban
nada que elegir**. La clasificación exigida es `escenario inválido`, no «carta sin
soporte», no «familia sin soporte» y no «limitación de nuestra integración».

### 12.1 La carta y la familia existen en el pin

El pool de cartas del pin (`crates/phase-engine/tests/fixtures/integration_cards/`,
8 677 cartas) declara el filtro de objetivo en la propia carta, y el parser lo
publica tal cual:

| Carta | Efecto parseado | Filtro de objetivo |
| --- | --- | --- |
| Counterspell | `Counter` | `StackSpell` |
| Raise Dead | `ChangeZone { Graveyard → Hand }` | `Typed { Creature, You, InZone Graveyard }` |
| Pull from Eternity | `ChangeZone { → Graveyard }` | `Typed { Card, InZone Exile, Not FaceDown }` |

Barrido completo del pool por zona de objetivo: **137** cartas apuntan a
`StackSpell`, **260** a una carta en el cementerio y **11** a una carta en el
exilio (`Pull from Eternity` entre ellas). La familia no sólo existe: está poblada.
En el pack de Mesa (`static/data/cards.json`, 90 cartas) `Counterspell` también
está, con `abilities[0] = { kind: "Spell", effect: { type: "Counter", target: {
type: "StackSpell" } } }`; las otras dos no están en ese pack, y por eso los
fixtures las toman de la base de integración de Phase.

### 12.2 El camino del código llega a la ranura

1. `Effect::target_filter()` (`crates/phase-ast/src/types/ability.rs`) incluye
   `Effect::Counter { target, .. }` y `Effect::ChangeZone { target, .. }`; ninguna
   de las dos está en las exclusiones de `extract_target_filter_from_effect`.
2. `build_target_slots` → `collect_target_slots_inner`
   (`crates/phase-engine/src/game/ability_utils.rs`) convierte ese filtro en una
   ranura cuando hay al menos un objetivo legal.
3. `find_legal_targets_with_context` (`game/targeting.rs`) enumera el conjunto:
   para `StackSpell`, `filter_targets_stack_spells` + `add_stack_spells` recorren
   `state.stack` (`targetable_stack_spell_entries`) y `stack_spell_matches_filter`
   devuelve `true` para `TargetFilter::StackSpell`; para el cementerio y el exilio
   el barrido por zona explícita (`Zone::Graveyard`, `Zone::Exile`) recorre
   `state.players[..].graveyard` y `state.exile`.
4. `prepare_spell_cast` (`game/casting.rs`) construye las ranuras y **antes de
   publicar nada** llama a `auto_select_targets_for_ability`
   (`ability_utils.rs`), que enumera como mucho dos asignaciones legales y
   devuelve `Some(targets)` cuando hay exactamente una.

Ese cuarto paso, y sólo ese, es lo que se disparaba: con un Rayo en la pila el
Counterspell tenía **un** objetivo legal; con una criatura en el cementerio, Raise
Dead tenía **uno**. CR 601.2c queda satisfecho por el único desenlace posible, así
que Phase lanza sin ventana y responde `Priority`.

### 12.3 Ejecución: el mismo motor, uno y dos objetivos

Sobre el WASM E2E publicado en este repositorio (sin Playwright, sin interfaz),
partiendo de `priority-empty` y llegando a la mesa con acciones reales del motor:

| Mesa | Objetivos legales | Resultado de `CastSpell` |
| --- | --- | --- |
| P1 lanza un Rayo, P0 responde con Counterspell | 1 | `Priority` — sin anuncio, el lanzamiento se aplica |
| P1 lanza dos Rayos, P0 responde con Counterspell | 2 | `TargetSelection` con `[{Object: 900}, {Object: 3}]` — los dos hechizos |
| idéntico pero con los dos Rayos colocados por fixture | 2 | `TargetSelection` con los dos |
| P0 con Counterspell sobre una pila de 11 hechizos | 11 | `TargetSelection` con los once |

Las dos primeras filas sólo se diferencian en un hechizo más en la pila. Es la
misma carta, el mismo maná y el mismo camino de código: lo único que cambia es si
la ranura admite una o varias respuestas. La conclusión no admite otra lectura.

### 12.4 Qué se corrigió, y qué no se tocó

- **No se modificó Phase** ni se actualizó el pin: el código anterior ya era
  correcto. Las líneas de arriba son citas del árbol vendorizado, sin ediciones.
- **Se corrigieron los fixtures** (dos objetivos legales por ranura obligatoria) y
  **el guardián** que lo comprueba en cada ejecución del job de fixtures, para que
  el diagnóstico equivocado de 1.0 no pueda repetirse en silencio.
- **Se añadió** el fixture de exilio y el par de privacidad, más las pruebas
  positivas de las tres familias.

## 13. Matriz de capacidades (estado real al pin actual)

Cuatro estados: **certificado** (Phase lo publica y una prueba de Mesa lo
demuestra en positivo contra el motor real), **implementado sin certificar**
(Mesa lo soporta y lo cubre en unitario o laboratorio, pero no hay escenario de
motor que lo certifique), **no soportado por el pin** y **defecto pendiente de
Mesa**.

| Capacidad | Estado | Prueba que lo sostiene |
| --- | --- | --- |
| Objetivo en el campo de batalla | Certificado | `target-cast` (asiento y campo), evidencia 6 viewports |
| Objetivo «jugador» | Certificado | `target-cast`, `target-away-own` |
| Objetivo «carta en la pila» | Certificado | `target-counter-spell` (dos hechizos, marca en la pila, lista y despacho) |
| Objetivo «carta en el cementerio» | Certificado | `target-graveyard` (visor del cementerio, dos cartas marcadas, despacho) |
| Objetivo «carta en el exilio» | Certificado | `target-exile` (visor del exilio, dos cartas marcadas, despacho) |
| Objetivo opcional omitido desde una acción publicada | Certificado | `target-optional` (`ChooseTarget { target: null }`) |
| Dos ranuras con restricción «otro objetivo» | Certificado | `target-arc-trail` (CR 115.3) |
| Guarda por asiento sobre la mesa real | Certificado | `target-away-own` / `target-away-real` |
| Guarda por asiento en cada superficie (tarjeta, pila, asiento, visor) | Certificado | la misma pareja de fixtures + unitario «una ventana de otro asiento no deja seleccionar nada» |
| Elección con teclado y con toque (≥ 44 px) | Certificado | suites de teclado/táctil + evidencia medida |
| `MultiTargetSelection` (ventana `min`/`max`, sólo objetos) | Implementado sin certificar | unitario y laboratorio `multiTarget`; el pin no expone hoy un caso de motor en el pack de Mesa |
| `target_sequence_projection` / `ViewerInteraction` | Defecto pendiente de Mesa (no consumidos) | §11: el puente no los transporta; traerlos pide su propia medición |
| Deshacer una ranura / volver al objetivo anterior | No soportado por el pin | el contrato no lo publica |
| `CancelCast` durante el anuncio | No soportado por el pin | el reductor lo acepta pero se suprime de `legal_actions` |
| Elegir objetivo para una ranura con `chooser` ajeno | No soportado por el pin en el pack de Mesa | ninguna carta del pack produce `chooser`; el panel sí lo anuncia si llega |

Ninguna fila de esta tabla se apoya en una aserción negativa. Las dos filas que
1.0 no podía certificar están arriba como certificadas con un escenario propio, y
las que siguen sin estarlo dicen exactamente por qué.

## 14. Auditoría del diff completo de PR #88

**Una sola traducción.** `targeting.ts` es el único módulo que lee
`waiting_for.data.*` y `legal.actions`. Las superficies (`Board`, `PlayerPanel`,
`StackPanel`, `ZoneViewer`, `TargetPrompt`) sólo preguntan por
`targetActionFor`/`targetingPrompt`: ninguna vuelve a decidir legalidad. La prueba
unitaria lo fija (`targeting.test.ts`) y el E2E lo comprueba de punta a punta,
porque el conjunto ofrecido sale siempre del `legal.actions` del snapshot.

**Uso correcto de los campos del contrato.**

| Campo | Uso en Mesa | Comprobación |
| --- | --- | --- |
| `target_slots[i].optional` | sólo el chip de obligación; **no** habilita omitir | `targeting.test.ts`; E2E `target-optional` |
| `target_slots[i].chooser` | se anuncia el anunciante, no se le sustituye | unitario + `target-away-real` (`data-target-chooser="1"`) |
| `target_slots[i].effect_kind` | etiqueta de intención; `None` ⇒ silencio | unitario `targetIntentLabel` |
| `target_slots[i].effect_detail` | matiz de la etiqueta (destino, dirección) | unitario (`effectDestination`, `effectDirection`) |
| `optional_targeting` | no se usa para habilitar «Sin objetivo» | el botón depende sólo de `ChooseTarget { target: null }` |
| `legal.actions` | única fuente de candidatos y del despacho | `targetActionFor`; doble pulso = un solo `ChooseTarget` |

**Omitir sólo por una acción publicada.** `canSkip` se deriva de la presencia de
`ChooseTarget { target: null }` en `legal.actions`, nunca de `optional`. Un
objetivo opcional que Phase no ofrezca omitir no produce botón.

**Inspeccionar no confirma.** En `CardView` la inspección es un `<button>`
separado (`Ampliar`) con su propio nombre accesible, y la tarjeta no publica el
objetivo dentro de su `aria-label`; el E2E de teclado y el de doble pulso cubren
que una pulsación produce exactamente una acción.

**Ratón, teclado y toque son equivalentes.** Los tres activan el mismo botón y el
mismo `targetActionFor`; la evidencia mide el lado menor de cada control tocable
en seis viewports y exige ≥ 44 px, y la suite táctil repite el flujo completo a
375×812.

**Sin regresiones en las otras decisiones.** El gate mantiene verdes las suites de
prioridad (`ux-priority`), decisión (`ux-decision`), pila, combate y las 28
pruebas obligatorias; la única omisión de Chromium es la de Scryfall, que ya
existía.

**Las 18 respuestas registradas en 1.0 siguen siendo válidas.** Se revisaron los 18
despachos de las 24 mediciones de 1.0 (3 escenarios de motor × 6 viewports): todos
son `ChooseTarget` con `target` publicado, todos avanzaron `actions_applied` y
ninguno necesitó relajarse. En 1.1 se añaden 18 mediciones más (3 escenarios de
motor nuevos) con la misma regla, y las expectativas **suben** de nivel: las dos
aserciones que 1.0 tenía en negativo se sustituyen por positivas, y el guardián de
fixtures pasa de «hay ventana» a «la ventana tiene al menos dos objetivos».

**Nada se debilitó para poner el CI en verde.** Se retiró una expectativa negativa
(`target-counter-spell`/`target-graveyard` sin anuncio) porque su premisa era
falsa, y en su lugar quedan tres pruebas positivas más una de privacidad sobre la
mesa real. El número de escenarios medidos sube de 4 a 7 y el de mediciones de 24
a 42.

## 15. Puerta final de 1.1 y veredicto

Run **46741126357** sobre `819b17d` (PR #88, en Draft): **14 de 14 jobs en verde**.

| Job | Resultado |
| --- | --- |
| `scope` (provenance de Phase + alcance) | verde — provenance **5/5**, árbol vendorizado sin cambios |
| `static` (tipos y unitarias) | verde — 0 errores de `svelte-check`, **907** unitarias |
| `Production WASM` / `E2E WASM` | verde |
| `Native parity and explicit mechanics scenarios` | verde |
| `GameScenario fixtures` | verde — 5 anotaciones de ranura (`counter-spell`, `graveyard`, `exile`: 2 legales; `optional`: 1 opcional; `arc-trail`: 4 + 4), **ningún `::error`** |
| `Retained Phase integration tree compiles (UP-138)` | verde |
| `UX-PRIORITY evidence` / `UX-DECISION evidence` | verde |
| `browser (1..4)` + `Chromium global gate` | **378** pruebas · 377 pasadas · **0** fallidas · 0 reintentos · 0 flaky · 28/28 obligatorias · única omisión la de Scryfall que ya existía · pared máxima 457 s |
| `Required CI gate` | verde (14/14) |

Evidencia de la misma ejecución: **42/42** anuncios documentados, **36/36**
respuestas despachadas, control tocable más pequeño **44 px**, desbordamiento
máximo **0 px**, altura máxima del anuncio **0.628**, `axe` serio **0** a 1440×900.

### Veredicto

**1.1 cierra la pregunta que abrió**: la pila, el cementerio y el exilio se
certifican en positivo contra el motor real, la causa raíz de 1.0 era un fixture
con un único objetivo legal (auto-selección de CR 601.2c) y no una carencia del
pin, y la privacidad y la autoridad quedan medidas sobre la mesa real, no sobre el
laboratorio. En el camino apareció y se corrigió un defecto propio: la guarda por
asiento vivía sólo en el panel, no en las superficies que preguntaban por el
`ChooseTarget` del snapshot.

Lo que **no** está certificado sigue en la matriz de §13 con su causa, y nada de
esa lista se apoya en una aserción negativa. `MultiTargetSelection` (sólo objetos),
las proyecciones de secuencia que el puente aún no transporta y el deshacer /
cancelar del anuncio son las tres deudas conocidas; ninguna bloquea las decisiones
de objetivo que el pin publica hoy.

Sin merge y sin despliegue: el PR sigue en Draft y la decisión es del usuario.

## 16. Cierre certificado: merge de PR #88 y `main`

### 16.1 Preflight definitivo (antes del merge)

| Comprobación | Resultado |
| --- | --- |
| HEAD exacto auditado | `9680560e64a876dc4c9bc3576e6e281d132e1393` = `origin/arena/7fa86d3d-mtg` |
| Árbol de trabajo | limpio (`git status --porcelain` vacío) |
| `main` actualizado | `origin/main` = `1ee6163`; rama `0` commits por detrás / `22` por delante |
| PR #88 | `MERGEABLE` / `CLEAN`, todavía en Draft |
| Checks del HEAD auditado | **15 jobs de Mesa CI, todos en `success`** (12 claves de `ci.yml`, una de ellas matriz de cuatro `browser`), incluidos `Chromium global gate` y `Required CI gate` |
| Provenance de Phase | `bun scripts/verify-engine.ts` → `ok: true`, **5/5** árboles (505 / 34 / 5 / 404 / 3 archivos) |
| Inventario de pruebas de retención | 34 ficheros / 392 pruebas; UX-STACK se apoya en `stack-panel.spec.ts` (2) y `up136-ward.spec.ts` (2) según [`UX-STACK.md`](UX-STACK.md) |

Todo coincidió con lo declarado en §15: no hubo que reabrir ninguna comprobación.

### 16.2 Merge

PR #88 salió de Draft y se fusionó con **merge commit** (sin squash ni rebase):

- commit de merge: **`12d0616ad8db1c39275c520ab9940fe04c284233`**, 2026-12-01T21:46:17Z;
- `git diff 9680560 12d0616` **vacío**: `main` transporta exactamente los bytes certificados, ni una línea más;
- sin despliegue.

### 16.3 CI sobre el nuevo `main`

Run **46752553509** (`push` sobre `12d0616`): **15/15 jobs en `success`** — `scope`,
`static`, `Production WASM`, `E2E WASM`, `Native parity and explicit mechanics
scenarios`, `GameScenario fixtures`, `Retained Phase integration tree compiles
(UP-138)`, `UX-PRIORITY evidence`, `UX-DECISION evidence`, `browser (1..4)`,
`Chromium global gate` y `Required CI gate`. Provenance re-verificada en el árbol
de `main`: **5/5**.

### 16.4 Windows smoke

El workflow `windows-install-smoke.yml` no forma parte de los 15 jobs de Mesa CI y
sólo ejecuta el runner Windows real cuando el instalador cambió. La ejecución
automática posterior al merge (`workflow_run` **46756216443**, `12d0616`) dejó el
job `Hosted Windows runner` **omitido a propósito** por esa condición. Por eso se
lanzó de forma **explícita** sobre `main` (`workflow_dispatch`):

- run **46757054951**, `head_sha` **`12d0616`**, evento `workflow_dispatch`;
- job `Hosted Windows runner: CLI and installer contracts`: **`success`** en
  `windows-latest`, incluido el paso *«Download and hash-verify the real motor
  from the same main HEAD»*, que descarga el WASM del artifact del mismo HEAD y
  comprueba su SHA-256 y su tamaño.

### 16.5 Estado final de la fase

`main` queda certificado con la evidencia de esta sección: HEAD limpio, CI
completo, provenance 5/5, paridad nativa y las dos WASM separadas, cuatro
especímenes UX completos, Windows real y **ningún despliegue**. Con esto se cierra
UX-TARGETING 1.1 y queda habilitado el arranque de UP-139 desde este `main`.
