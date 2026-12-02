# UX-COMBAT-DECLARATION 1.0 · declaración de combate

Estado: **implementado en rama, PR independiente en *draft***. Base: `main` `33098bd`
(Phase 0.138.0, cuatro iniciativas UX cerradas). No hay despliegue ni *merge*: esta
iniciativa entrega código, pruebas y evidencia para revisión.

Dirección aprobada: **C · híbrido campo interactivo + hoja compacta + lista accesible
sincronizada**. El campo sigue siendo la interacción principal; la hoja es la misma
declaración vista como relación, no una segunda pantalla con su propio estado.

---

## 0 · Qué cambia en una frase

Antes, una ventana de combate ofrecía **dos asientos** con el mismo botón primario
sintetizado desde el borrador local —«No atacar», «No bloquear»— y el motor rechazaba el
del asiento que no decide. Ahora la ventana pertenece al asiento que **Phase publica** en
`data.player`, el otro asiento ve la mesa sin ningún control de declaración, y la
declaración se edita en un único borrador que el campo y la hoja comparten.

---

## 1 · Autoridad por asiento (bloque A · P0)

### 1.1 De dónde sale la autoridad

`src/lib/game/combat.ts` es el único sitio que responde «¿de quién es esta ventana?»:

| Ventana | Campo de Phase | Asiento en el fixture certificado |
| --- | --- | --- |
| `DeclareAttackers` | `data.player` | 0 (activo) |
| `DeclareBlockers` | `data.player` | 1 (defensor) |
| `AssignCombatDamage` | `data.player` | 0 (activo) |
| `AssignBlockerDamage` | `data.player` | 0 (activo) |

`combatAuthority(snapshot)` devuelve `{window, actor, viewer, canAct, reason}` y
`combatRefusal(authority)` la frase exacta que se muestra cuando `canAct` es falso. Ni la
tabla de asientos ni el jugador activo se usan como sustituto: el activo **no** es el
actor en `DeclareBlockers`.

Si un pin futuro dejara de publicar `data.player`, `combatAuthority` no inventa una
restricción (`canAct: true`, `reason: 'unknown-actor'`): la autoridad final sigue siendo la
del motor, que rechaza la declaración ajena. Es la degradación honesta —no una negativa
inventada— y está probada.

### 1.2 Dónde se aplica (no sólo en el handoff)

| Superficie | Antes | Ahora |
| --- | --- | --- |
| `SEAT_SCOPED_ACTIONS` (`interaction.ts`) | sólo biblioteca y orden de robo | las cuatro ventanas de combate |
| `attackTargets` / `blockTargets` | marcaban cartas atacables/bloqueables en los dos asientos | vacío para el asiento que no decide |
| Primario del panel (`decisionProjection.ts`) | «No atacar» / «No bloquear» en ambos asientos | sólo para el actor; el otro recibe `null` |
| `session.dispatch` | enviaba y esperaba el rechazo del motor | `combatRefusal` corta el envío y explica quién decide (`code: not_your_window`) |
| `session.assignBlock` / `selectObject` | escribían el borrador desde cualquier asiento | exigen `canAct` |
| Hoja de declaración | no existía | muestra la ventana del otro asiento como estado de espera, sin controles |

El corte del despacho **no depende del handoff**: aunque la mesa esté en el asiento
contrario sin traspaso, la acción nunca llega a Phase. Y no oculta el motivo: la frase
nombra a los dos asientos.

### 1.3 La diferencia 0/1 al pulsar controles de automatización, identificada

El reconocimiento dejó dos mediciones incómodas: el contador de acciones del motor
avanzaba 0 o 1 al pulsar desde el asiento contrario, con el mismo estado y el mismo clic.
La investigación de esta fase identifica **qué** se aplicó: el control pulsado no era una
declaración sino `SetAutoPass` («Estándar», «Phase decide qué ventanas…»), un ajuste de la
mesa que Phase acepta desde cualquier asiento y que en el registro aparece como
`AutoPassConfigured`. La variación 0/1 era la de ese ajuste, no la de un combate
declarado dos veces.

Con esta fase la clasificación deja de depender de la etiqueta: en la ventana de
declaración el asiento que no decide tiene `primary: null` (`declarationPrimary: none` en
la evidencia), así que **cualquier** avance del contador que se mida ahí proviene de un
ajuste o de una acción de prioridad, nunca de una declaración de combate.

Y así se midió en CI (run `46838327534`, HEAD `bd22698`), en el mismo par de filas que
antes mostraba el defecto:

```
A|A1|own |viewer 0|DeclareAttackers|9 controles|9 habilitados|primary "No atacar"|advanced 1|rejected 0|pressed "No atacar"
A|A1|away|viewer 1|DeclareAttackers|4 controles|4 habilitados|primary none      |advanced 0|rejected 0|pressed "Estándar Phase decide qué ventanas recom…"
A|A2|own |viewer 1|DeclareBlockers |8 controles|8 habilitados|primary "No bloquear"|advanced 1|rejected 0|pressed "No bloquear"
A|A2|away|viewer 0|DeclareBlockers |4 controles|4 habilitados|primary none      |advanced 1|rejected 0|pressed "Estándar Phase decide qué ventanas recom…"
```

Las dos filas `away` son la prueba de las dos mitades del hallazgo: **no hay primario de
declaración** (antes había «No atacar»/«No bloquear») y el único avance (`A2`, 1) corresponde
al ajuste `SetAutoPass`, con `rejected 0` —antes había 2 rechazos del motor por autoridad—.
Los cuatro controles que quedan en el panel del asiento que mira son ajustes de la mesa
(`Estándar`, `Saltar ventanas de poco uso`, `Control total`, `Abrir paradas de fase`).

---

## 2 · Un solo borrador, sin supuestos 1:1 (bloque E)

`session.attacks: Record<attacker, AttackTarget>` se mantiene (1 destino por atacante, que
es lo que el motor acepta). El borrador de bloqueos cambia de forma:

```ts
// antes
blocks: Record<ObjectId, ObjectId>        // bloqueadora → atacante
// ahora
blocks: BlockDraft = Record<ObjectId, ObjectId[]>   // bloqueadora → atacantes
```

Motivo: `DeclareBlockers.assignments` es una **lista de pares** y el pin publica
`block_capacities` (`HashMap<ObjectId, Option<u32>>`, `combat.rs::block_capacities`) para
decir cuántos atacantes admite cada bloqueadora. Un mapa 1:1 no puede expresar a una
bloqueadora con `ExtraBlockers` bloqueando a dos criaturas; el formato nuevo sí, y la
aritmética del borrador (`blockPairsOf`, `blockersOf`, `capacityUsed`) nunca asume
cardinalidad.

Reglas del borrador:

- un par sólo entra si está en `valid_block_targets[bloqueadora]` **y** cabe en
  `block_capacities` (`blockAssignmentCheck`, un único punto de decisión);
- el mismo gesto quita un par ya asignado (edición reversible antes de confirmar);
- «Limpiar borrador» vacía ataque y bloqueo sin tocar nada que Phase haya aceptado;
- al cambiar de ventana o de revisión, `apply()` reinicia los borradores (ya existía);
- un rechazo de Phase **no** destruye el borrador: no hay snapshot nuevo que reiniciar, y
  la frase del motor se muestra tal cual.

La confirmación es **una**: el primario del panel de decisión (`data-origin="draft"`), que
ya existía y sigue siendo el que el gate de Playwright y los drivers de partida conocen. La
hoja no duplica el botón.

---

## 3 · Restricciones reales (bloque D)

Nada de reglas en TypeScript. Lo que se consume, y de dónde:

| Contrato | Uso en la interfaz | Origen verificado |
| --- | --- | --- |
| `valid_attacker_ids` | contador «N de M», qué cartas se pueden tocar | `game_state.rs` `DeclareAttackers` |
| `valid_attack_targets_by_attacker` | destinos ofrecidos al elegir atacante | ídem |
| `attacker_constraints` (`#[serde(tag="kind")]`: `MustAttack`/`CantAttack`/`MustBlock`/`CantBlock`) | distintivo y nota; nunca un cálculo propio | `game/combat.rs` 177–232 |
| `must_be_blocked_targets` | «debe ser bloqueado» y `mustBeBlockedBy` por fila | tipado nuevo en `engine/types.ts` |
| `valid_blocker_ids` | qué bloqueadoras se ofrecen | `game_state.rs` |
| `valid_block_targets` | pares aceptables (única fuente del par) | ídem |
| `block_requirements` (`{count, sources}`) | «necesita N bloqueadoras» + `unmet` | `game/combat.rs` 265–269 |
| `blocker_constraints` | «debe bloquear» / «no puede bloquear» | `game/combat.rs` |
| `block_capacities` (`null` = cualquiera) | cupo por bloqueadora | `game/combat.rs::block_capacities` |

Dos contratos que estaban sin tipar y ahora lo están en `src/lib/engine/types.ts`:
`block_capacities` y `must_be_blocked_targets`; además se tiparon `block_requirements`
(`BlockRequirement`), `attacker_constraints`/`blocker_constraints` (`CombatRequirement`) y
los payloads de daño (`AssignCombatDamageData`, `AssignBlockerDamageData`).

Distinción explícita en el modelo (`declarationModel`): las restricciones **individuales**
(qué par es legal, quién puede bloquear, cupo) se verifican por criatura; las
**evaluables sólo sobre la declaración completa** (`block_requirements.count`,
`must_be_blocked_targets`) se muestran como pendientes (`unmet`, `notes`) y **no** se
bloquean localmente. El generador no enumera todas las declaraciones válidas y no se
supone que lo haga: Phase conserva la autoridad y su rechazo se explica con su frase.

---

## 4 · Superficie (bloques B, C, F, G)

`src/lib/components/CombatDeclaration.svelte`, dentro del panel de decisión:

1. **Atacantes** — contador `N de M`, filas `carta → destino` con «Quitar». El destino se
   elige en el campo (jugador, planeswalker, batalla); no hay paso de modo previo.
2. **Bloqueos, relación completa** — por atacante: destino, bloqueadoras asignadas (chips
   que quitan el par), mínimo exigido y «debe ser bloqueado»; por bloqueadora: cupo
   `usados/total`, atacantes legales, restricciones. Asignar es «elegir bloqueadora y
   después atacante» en la propia lista, o tocar las cartas en el campo: el arrastre no es
   obligatorio y no hay desplazamiento entre extremos de la pantalla.
3. **Notas** (`declarationModel.notes`) con lo que falta, en el idioma de la mesa.
4. **Accesibilidad**: cada lista es `ul` con `aria-label`; la de bloqueadoras usa *roving
   tabindex* (un punto de tabulación, flechas/Inicio/Fin, Enter/Espacio), `aria-pressed`
   para la selección, `role="status"` para el paso pendiente y una lista
   `aria-label="Bloqueos elegidos"` que nombra los pares con palabras («X bloquea a Y»).
   Ningún estado se comunica sólo por color: el cupo y el mínimo son texto.
5. **Geometría**: todo control esencial mide ≥44 px (`min-height`/`min-width`), la hoja
   tiene `max-height: min(42vh, 320px)` con desplazamiento propio y `overflow: 0` en la
   página en los cinco viewports medidos.

---

## 5 · Medición «después» (bloque I)

Método: `tests/e2e/ux-combat-declaration.spec.ts`, Chromium real, motor WASM real,
fixtures `declare-attackers` / `declare-blockers`. **No se reutilizan** los números de la
primera auditoría (`46809821637`); la referencia «antes» es la corrida certificada del
reconocimiento (`46825417538`) y, donde esa corrida no midió la magnitud, se declara
`n/d` en vez de comparar cosas distintas.

| Magnitud | Antes (certificado) | Después (esta rama) |
| --- | --- | --- |
| Controles de declaración ofrecidos al asiento ajeno | 5 (`offSeatControls`), con primario «No atacar»/«No bloquear» | **0** (`declarationControls: 0`, `primary: null`) |
| Rechazos del motor por autoridad | 2 (`offSeatRejected`) | **0** esperados: la acción no se envía (corte en `dispatch`) |
| Tabulaciones hasta la declaración | 11 (auditoría §keyboard); 23 medidas con el orden de documento de hoy | **3** (ataques) / **4** (bloqueos), con el enlace de salto «Ir a la decisión pendiente» |
| Alto del panel | 0.261–0.635 de la ventana (ventanas de daño) | 0.39 (ataques 1440×900) · 0.489 (390×844) · 0.496 (1440×900) · 0.541 (320×844) · 0.621 (1280×720) · 0.635 (844×390) |
| Alto de la hoja | n/d | 101–249 px |
| Controles <44 px en la hoja | 29 en 54 lecturas (panel completo) | **0** |
| Desbordamiento horizontal | 0 px | **0 px** en 5 viewports + 1280×720 |

Filas crudas publicadas por la spec (`::notice UX-COMBAT-DECLARATION evidence`):

```
attackers own-seat 1440x900: controls 0 dentro de la hoja (sin borrador),
  declarationControls 1 (el primario del panel), confirm "No atacar",
  count "0 de 2", panelRatio 0.39, sheetHeight 153, overflow 0, sub44 0,
  toSkip 1, toConfirm 1, total 3, focusLandedOnDecision true
blockers sheet-flow 1440x900: blocker "2/3 Vanilla", actionsApplied 2 → 5,
  log "2/3 Vanilla bloquea a 2/2 Vanilla."
blockers field-and-sheet 1280x720: drafted true, panelRatio 0.621, sub44 0, overflow 0
blockers keyboard 390x844: toSkip 1, toConfirm 2, total 4, onList true, pressed true, canAssign 1
geometry: 320x844 0.541 · 390x844 0.489 · 844x390 0.635 · 1280x720 0.621 · 1440x900 0.496
  (minHeight 44, sub44 0, overflow 0 en todos)
```

**Qué recibió y aplicó el motor** (no basta con que el panel cambie): tras confirmar un
bloqueo desde la hoja, `data-actions-applied` pasó de 2 a 5 y el registro de la partida
contiene «2/3 Vanilla bloquea a 2/2 Vanilla.». La prueba falla si el contador no avanza.

### 5.1 Lo mismo en CI (`46838327534`, HEAD `bd22698`, 15/15 jobs)

La fila del asiento que no decide se midió con su gemelo real
(`declare-attackers-away`), no en local:

```
attackers away-seat 1440x900: declarationControls 0, confirm null, count null,
  enabledLabels ["Estándar …", "Saltar ventanas de poco uso …", "Control total …",
  "Abrir paradas de fase"], panelRatio 0.904, overflow 0, sub44 0, stillWaiting DeclareAttackers
blockers sheet-flow 1440x900: actionsApplied 2 → 5, log "2/3 Vanilla bloquea a 2/2 Vanilla."
blockers keyboard 390x844: toSkip 1, toConfirm 2, total 4, onList true, pressed true
```

El `panelRatio 0.904` del asiento que mira no es la hoja de combate: es el panel de ajustes
de la mesa más el aviso de espera («Phase asignó esta ventana al jugador 1…»), que en ese
asiento sustituye a cualquier control de declaración. En la vista que decide, el panel mide
0.39–0.635 (tabla anterior).

Los gemelos `*-away` los genera el binario de escenarios **en CI**; en local la fila se
publica como `missing` y la prueba se marca como *skipped*, nunca como verde.

---

## 6 · Matriz de aceptación

| Bloque | Requisito | Estado | Evidencia |
| --- | --- | --- | --- |
| A | Autoridad centralizada con el actor de Phase | ✅ | `combat.test.ts` §autoridad; `declarationPrimary: none` |
| A | No depender sólo del handoff | ✅ | corte en `session.dispatch` (`combatRefusal`) |
| A | Diferencia 0/1 identificada | ✅ | §1.3 (`SetAutoPass`, no una declaración) |
| A | Regresiones positivas y negativas contra WASM | ✅ | `ux-combat-declaration.spec.ts` + `ui-deck-10e.spec.ts` (3.3 min, 4/4) |
| B | Interacción directa sin paso de modo | ✅ | destino desde el campo; contador y resumen |
| B | Confirmación explícita y «No atacar» | ✅ | primario `data-origin="draft"` |
| C | Relación compacta sin suponer 1:1 | ✅ | `BlockDraft`, `block_capacities`, varias bloqueadoras |
| C | Arrastre no obligatorio, sin extremos | ✅ | lista + campo; sin desplazamiento medido |
| D | Contratos consumidos y tipados | ✅ | `engine/types.ts` (2 nuevos + 3 tipados) |
| D | No reconstruir reglas; Phase decide | ✅ | sólo se consume; rechazo se explica |
| E | Un borrador, sin duplicados ni fantasmas | ✅ | campo↔hoja en la misma prueba; una sola confirmación |
| E | Edición reversible | ✅ | quitar el par devuelve «No bloquear» |
| F | ≥44 px, cero desbordamiento | ✅ | 5 viewports |
| G | Ratón/teclado completan lo mismo | ✅ | `keyboard` (Enter activa, flechas mueven) |
| G | Menos tabulaciones | ✅ | 3–4 (antes 11 / 23) |
| H | Escenarios y pruebas de lo aplicado | ⚠️ parcial | 17 unitarias + 5 e2e; la matriz completa de fixtures (menace, banding, planeswalker, rechazos, handoff) se ejecuta en CI |
| I | Antes/después sin números contaminados | ✅ | §5 |
| J | Fuera de alcance respetado | ✅ | sin editor de reparto, sin actualizar Phase, sin tocar árboles upstream, `DamageAssignment` intacto salvo su autoridad |
| K | Certificación | ✅ | run `46838327534` (HEAD `bd22698`): 15/15 jobs `success` — scope, static, Production/E2E WASM, paridad nativa, fixtures, árbol Phase retenido, UX-PRIORITY, UX-DECISION, browser 1–4, Chromium global gate, Required CI gate |

---

## 7 · Fuera de alcance (sin cambios)

- El editor de reparto de daño (`DamageAssignment.svelte`) sigue como estaba: sólo hereda
  la autoridad por asiento del despacho. Los repartos alternativos quedan para
  UX-COMBAT-RESOLUTION.
- Phase no se actualiza; los árboles vendorizados no se tocan.
- No se añaden modos de juego ni se rediseña el tablero fuera de la ventana de combate.

---

## 8 · Riesgos y lo que no se afirmó

- **Números de la primera auditoría**: no se reutilizan como «después» ni como «antes»
  cuando la magnitud no es la misma (p. ej. el alto del panel se midió allí sobre ventanas
  de daño). Donde no hay comparable, la tabla dice `n/d`.
- **Matriz de fixtures de combate**: menace, banding, planeswalker, first strike y fin de
  combate se ejercitan en CI a través de `ux-combat-windows.spec.ts` (54 filas) y de la
  matriz canónica de daño; la hoja nueva sólo se mide a fondo en las dos ventanas que
  declaran, que son las que existen localmente. El bloque H queda por tanto **parcial** y
  así está marcado en la matriz.
- **Cupo y mínimos**: el borrador respeta `block_capacities` y avisa de `block_requirements`
  incumplidos, pero **confirma igualmente**: Phase es quien decide si la declaración es
  legal, y un mínimo puede cumplirse con una bloqueadora que la interfaz no había
  preseleccionado. No se bloquea el botón por una regla recalculada aquí.

## 9 · Cómo reproducir

```bash
bun run check            # 0 errores, 2 avisos conocidos (Hand.svelte, DecisionTiers.svelte)
bun test src/lib         # 932 pruebas, 0 fallos
bun --bun playwright test tests/e2e/ux-combat-declaration.spec.ts \
  tests/e2e/ui-deck-10e.spec.ts tests/e2e/ux-combat-recon.spec.ts
```

Los fixtures de combate los escribe el generador Rust (`crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs`)
en CI; en local existen los de declarar ataque y bloqueo, que son los que esta spec usa
para la matriz canónica.
