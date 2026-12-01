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
