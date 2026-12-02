# UX-COMBAT-DECLARATION 1.0 → 1.2 · declaración de combate

> **1.2 · Final Integrity Gate** (misma PR #95). No hay rediseño: se cierran la
> procedencia de las fixtures, la identidad de la ventana en el límite de despacho,
> la cobertura de TECH-CI y la certificación positiva del motor. Lo nuevo está en
> **§11**; §10 (1.1) y §6.1 se conservan íntegras, y 1.0 queda como historia.

> **1.1 · Interaction Completeness & Final Certification.** La arquitectura de 1.0
> no cambia; se cierran sus deficiencias con hechos medidos. Lo nuevo de 1.1 está en
> **§10** y en la **§6.1**; lo anterior se conserva como historia de 1.0 y sigue
> siendo válido salvo donde §10 diga lo contrario.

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
bun test src/lib         # 942 pruebas, 0 fallos (1.1)
bun --bun playwright test tests/e2e/ux-combat-declaration.spec.ts \
  tests/e2e/ui-deck-10e.spec.ts tests/e2e/ux-combat-recon.spec.ts
```

Los fixtures de combate los escribe el generador Rust (`crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs`)
y, justo después, `scripts/derive-combat-fixtures.ts` (invocado por `bun run e2e:scenarios`)
deriva los `combat-decl-*` que usa §10. Sin el binario nativo, en local se ejecuta sólo
el derivador: `bun scripts/derive-combat-fixtures.ts`.

---

# 10 · UX-COMBAT-DECLARATION 1.1 · completar la interacción

Todo lo de esta sección se midió con Chromium real y el WASM E2E real sobre
`static/e2e-scenarios`, y se ejecuta en `tests/e2e/ux-combat-declaration.spec.ts`
(10 pruebas + la del asiento ajeno, que sólo corre en CI). Las filas crudas que
publica la spec quedan en `evidence/ux-combat-declaration/rows.json` y en el
artefacto `ux-combat-declaration-shard-*` del run.

## 10.1 · Autoridad fail-closed (bloque C)

`combatAuthority()` tenía una salida abierta: con `actor === null` devolvía
`canAct: true`. Ya no. El contrato es ahora:

| Situación | `reason` | `canAct` | Qué ve el jugador |
| --- | --- | --- | --- |
| El actor de la ventana es mi asiento | `actor` | `true` | la hoja completa |
| La ventana es del otro asiento | `other-seat` | `false` | aviso de espera, cero controles |
| Phase no publicó el actor | `unknown-actor` | `false` | aviso; *no se inventa un asiento* |
| No se sabe qué asiento mira | `unknown-viewer` | `false` | aviso; no se ofrece declaración |
| No hay ventana de combate viva | `no-window` | `false` | aviso de ventana obsoleta |

Dos regresiones más, en el mismo lugar (`combatDispatchRefusal`, `combat.ts`):

- **Autoridad antes que nada**: una declaración del asiento equivocado se corta con
  `code: 'not_your_window'` y no se envía al motor.
- **Obsolescencia también para el asiento correcto**: si la ventana cambió
  (`window-changed`) o desapareció (`no-window`), la declaración se corta con
  `code: 'stale_window'` aunque venga del jugador que la tenía. El borrador de una
  ventana que ya no existe no viaja.

`combat.test.ts` cubre las cinco situaciones de autoridad y las tres de
obsolescencia (26 pruebas en el archivo). En la interfaz, la rama inerte se pinta
sin un solo control de declaración (`declarationControls: 0`) y el panel deja de
publicar la lista de opciones de la mesa: pasa a un desplegable
(`[data-combat-inert-controls]`), que es lo que ocupaba el 90 % de la ventana.

**Medido en CI** (runs `46852557700` y `46869099006`, 390×844, `declare-blockers-away`):
`declarationControls: 0`, `waitingNote: true`, `inertControls: true`,
`panelRatio: 0.286` — el 0.904 de 1.0 era, efectivamente, la lista de opciones de la
mesa ocupando la ventana.

**Lo que no se pudo medir en local**: el asiento ajeno real. El visor de la app se
deriva del mismo campo que publica el actor (`authorized_submitter`), así que sin el
*socket* `viewer` del WASM (fixtures `*-away`, que sí genera CI) no existe en local
un estado con `viewer ≠ actor`. La fila local se publica como `missing` y la prueba
se marca; en CI corre sobre `declare-blockers-away` y **falla** si el asiento ajeno
vuelve a recibir controles o si el panel supera 0.6 de la ventana.

## 10.2 · Dos vías completas (bloques A y B)

**A · atacar sin tocar el campo.** La hoja lista los atacantes *elegibles*
(`eligibleAttackers`, derivado sólo de `waiting_for` + `objects`), con su destino
legal, su estado disponible/seleccionado y sus restricciones publicadas. Medido en
390×844 con `combat-decl-two-attackers`:

```
0 de 2 → toque → 1 de 2 → "Confirmar ataque (1)"
mismo toque → 0 de 2 → "No atacar"          (edición reversible)
dos toques → "2 de 2" → confirmar
motor: applied 2 → 3 · registro "Atacan 2/2 Vanilla, 3/3 Vanilla (Jugador 2)."
```

**B · roving tabindex de verdad.** La prueba no mira `tabindex`: mira
`document.activeElement`. Con `combat-decl-two-blockers` (dos bloqueadoras, para
que el recorrido signifique algo):

```
1 tabulación  → enlace "Ir a la decisión pendiente"
Enter         → foco en #decision-pendiente
1 tabulación  → primera bloqueadora (activeElement = [data-combat-blocker="2"])
ArrowDown     → activeElement = "101" · ArrowUp → "2"
End           → "101" · Home → "2"
Enter         → aria-pressed="true", foco pasa solo al paso 2 (asignación)
Enter         → par creado: "2/3 Vanilla bloquea a 2/2 Vanilla"
4 tabulaciones→ confirmar · Enter
motor: applied 2 → 5 · registro "2/3 Vanilla bloquea a 2/2 Vanilla."
```

El salto de foco al segundo paso no es cosmético: en el orden de documento los
botones de asignación están *antes* de la lista de bloqueadoras, así que sin él un
usuario de teclado tendría que recorrer el documento hacia atrás (medido: 31
tabulaciones por el orden ingenuo). Ahora son 0.

## 10.3 · Selección intermedia compartida (bloque D)

Un solo dueño de la selección (`session.selected`), que se lee como `pendingBlocker`
en la hoja y como `aria-pressed` en las cartas del campo. Medido a 1280×720:

1. Bloqueara elegida **en la hoja** → la misma carta del tablero queda
   `aria-pressed="true"` y el atacante elegido **en el campo** completa el par.
2. Segunda bloqueadora elegida **en el campo** → la hoja la marca
   `aria-pressed="true"` y la asignación se termina **en la hoja** → 2 pares.
3. Quitar el primer par desde la hoja → queda 1, sin fantasmas.
4. Abrir/cerrar el desplegable de opciones no confirma nada (`applied` sin cambio).
5. «Limpiar borrador» → 0 pares, confirmación de vuelta en «No bloquear», y ninguna
   carta del campo sigue marcada.

La selección se anula cuando cambia la ventana, la revisión o cuando el objeto deja
de ser seleccionable (`apply()`), y `assignBlock` sólo la conserva si a la
bloqueadora le queda cupo (`block_capacity`).

## 10.4 · Semántica de restricciones (bloque E)

`block_requirements_for_player` publica el **mínimo por bloqueo**, no una obligación
de bloquear. La hoja lo distingue en tres niveles y la prueba lo lee del motor:

| Estado | Texto publicado | ¿Error? | ¿Bloquea la confirmación? |
| --- | --- | --- | --- |
| Atacante sin bloquear con mínimo 2 | «… no puede ser bloqueado por menos de 2 criaturas; mientras no se bloquee, la condición no se aplica.» | no | no: «No bloquear» sigue disponible |
| Atacante ya bloqueado por 1 | «… necesita 2 bloqueadoras si se bloquea; hay 1.» | no | no: el veredicto es de Phase |
| Obligación independiente publicada (`must_be_blocked_targets`) | condición obligatoria | sólo entonces | sí se marca incumplimiento |

Con un bloqueo sobre el atacante con amenaza, **Phase rechaza** la declaración
(«Phase no acepta esa elección todavía…»), el contador de acciones no avanza y **el
borrador se conserva** para corregirlo; con dos bloqueadoras la declaración entra
(`applied` 5, registro «bloquea a»). Es decir: la interfaz no calcula el veredicto;
avisa de la condición y deja que el motor decida, y el rechazo no destruye trabajo.

`MustAttack`, `CantAttack`, `MustBlock`, `CantBlock`, `block_capacities` y las
combinaciones siguen viniendo de los contratos y se publican como etiquetas por
fila; las restricciones de atacante/ bloqueadora se leen de
`attacker_constraints`/`blocker_constraints` sin recalcularlas.

## 10.5 · Geometría y accesibilidad en ocho viewports (bloque G)

Medición completa (hoja de bloqueo con dos bloqueadoras, sin desplazamiento):

| Viewport | panelRatio | alto de hoja | sub-44 px | overflow | confirmación alcanzable | asignación visible | scrollY |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 320×844 | 0.617 | 313 px | 0 | 0 | sí | sí | 0 |
| 375×812 | 0.618 | 294 px | 0 | 0 | sí | sí | 0 |
| 390×844 | 0.594 | 294 px | 0 | 0 | sí | sí | 0 |
| 768×1024 | 0.396 | 251 px | 0 | 0 | sí | sí | 0 |
| 844×390 | 0.635 | 101 px | 0 | 0 | sí | sí (fija) | 0 |
| 1280×720 | 0.710 | 313 px | 0 | 0 | sí | sí | 0 |
| 1440×900 | 0.568 | 313 px | 0 | 0 | sí | sí | 0 |
| 1920×1080 | 0.358 | 251 px | 0 | 0 | sí | sí | 0 |

- **844×390** es el único caso en que la hoja se desplaza por dentro (193 px de
  contenido extra). La fila de asignación se queda **pegada arriba** mientras hay una
  bloqueadora elegida, así que bloquear sigue siendo dos toques sin desplazar nada:
  `assignView.visible: true`, `scrollY: 0`.
- **Alcance real del campo** (puntos de la carta que reciben el toque cuando la hoja
  está abierta): 0 en teléfono vertical — el campo queda tapado, que es exactamente
  la razón por la que la hoja tiene que bastarse sola — y 1 en 1280×720 y 1440×900.
- **Táctil real** (`hasTouch`, 390×844): 2 toques para bloquear, `scrollDelta: 0`,
  confirmación con `touchscreen.tap` y 152 ms hasta que el motor aplicó.
- **axe**: 0 violaciones `critical`/`serious` en tema claro y oscuro, con movimiento
  reducido activo. (La primera pasada encontró `label-content-name-mismatch` en el
  botón de asignación: el nombre accesible no contenía el texto visible. Corregido en
  el componente, no en la prueba.)
- **Temas**: la hoja y su contador se pintan igual en claro y oscuro
  (`panelRatio 0.62` en ambos).

## 10.6 · Evidencia comparativa, sin mezclar magnitudes (bloque H)

| Magnitud (método) | 1.0 | 1.1 |
| --- | --- | --- |
| Declarar ataque **sin tocar el campo** | imposible: la hoja sólo listaba lo ya elegido | completo: 2 de 2 y confirmación, motor 2 → 3 |
| Tabulaciones **hasta seleccionar** (con enlace de salto) | 1 + 2 | 1 |
| Tabulaciones **hasta el segundo paso** (asignar) | 31 por orden de documento | 0 (el foco pasa solo) |
| Tabulaciones **hasta confirmar** (desde el paso 2) | 2 | 4 |
| Desplazamiento del documento para bloquear | n/d | **0 px** en los 8 viewports |
| Desplazamiento entre superficies para bloquear | dependía del campo | 2 toques, 0 px |
| Alto de hoja | 101–249 px | 101–313 px |
| Alto de panel (asiento que decide) | 0.489–0.635 | 0.358–0.710 |
| Panel del asiento que **no** decide | 0.904 | **0.286** (CI, `declare-blockers-away`, 390×844): lista de mesa plegada y cero controles de declaración |
| Controles < 44 px | 0 | 0 |
| Desbordamiento horizontal | 0 | 0 |
| Latencia de la confirmación táctil | n/d | 152 ms |

Las magnitudes se miden por separado a propósito: «tabulaciones hasta seleccionar»
no se suma con «tabulaciones hasta confirmar», y el alto de la hoja no se compara con
el del panel. Donde 1.0 no midió lo mismo, la celda dice `n/d` en vez de un número
inventado.

Capturas (mismo WASM, mismo escenario, `evidence/ux-combat-declaration/`):
`desktop-1440x900.png`, `phone-390x844.png`, `phone-landscape-844x390.png`,
`dense-wide-blocker-390x844.png`.

## 10.7 · Fixtures (bloque F)

`scripts/derive-combat-fixtures.ts` deriva seis escenarios de los estados que Phase
serializa (`declare-attackers`, `declare-blockers`) clonando sus objetos reales:

| Fixture | Qué certifica |
| --- | --- |
| `combat-decl-two-attackers` | dos atacantes elegibles, un destino legal cada uno |
| `combat-decl-two-blockers` | dos bloqueadoras, capacidad 1, dos superficies |
| `combat-decl-wide-blocker` | bloqueadora de capacidad amplia (`count: null`) |
| `combat-decl-menace` | `block_requirements` con `count: 2` y `sources` |
| `combat-decl-other-seat` | la ventana publicada a nombre del otro asiento |
| `combat-decl-no-actor` | sin actor publicado (**no se puede cargar**: Phase exige el campo, por eso el caso `unknown-actor` se certifica en `combat.test.ts`) |

Los deriva `bun run e2e:scenarios` (y por tanto CI) después del generador Rust, así
que el conjunto es el mismo en local y en CI; un fixture ausente **falla** la prueba
en CI en vez de saltarse. El motor sigue validando cada declaración: las fixtures
publican lo que Phase publicaría, no un veredicto.

La matriz canónica de combate se sigue ejerciendo en `ux-combat-windows.spec.ts` (54
filas) y en las pruebas de daño. La fila de la hoja nueva dice **qué publica cada
fixture** en vez de suponerlo (CI, runs `46857078964` y `46869099006`, filas
idénticas):

| Fixture canónico | Ventana que publica | Qué aporta |
| --- | --- | --- |
| `combat-multi-block` | `AssignCombatDamage` | el reparto de daño sigue intacto y no pasa por la hoja |
| `combat-banding-blocker` | `AssignBlockerDamage` | banding conserva su regresión |
| `combat-planeswalker` | `DeclareAttackers`, 1 atacante | la hoja describe la ventana y nombra el destino («ataca a jugador 2»); en ese estado Phase no deja elegir el atacante (`selected: false`) |
| `declare-attackers` | `DeclareAttackers`, 2 atacantes | dos filas, confirmación «No atacar» |
| `declare-blockers` | `DeclareBlockers`, 1 bloqueadora | bloqueo real, confirmación «No bloquear» |

Con un solo destino legal la hoja lo fija y lo escribe en la fila elegida; con varios
publica la lista de destinos (`[data-combat-destination]`). La prueba de CI exige que,
cuando la ventana declara, haya filas, confirmación y un destino nombrado; si el
fixture es de daño, lo registra como tal en vez de fallar por no ser lo que no es.

## 10.8 · Matriz de aceptación 1.1

| Bloque | Requisito | Estado | Evidencia |
| --- | --- | --- | --- |
| A | Atacantes elegibles con destino, cambiar y quitar | ✅ | §10.2 (390×844, motor 2 → 3) |
| A | Declarar ataque completo sin tocar el campo | ✅ | §10.2; hoja = única superficie |
| A | Restricciones publicadas y disponibles vs seleccionados | ✅ | `eligibleAttackers` + etiquetas por fila |
| B | Flechas/Inicio/Fin mueven `document.activeElement` | ✅ | §10.2 (2 bloqueadoras) |
| B | Enter y Espacio activan | ✅ | `aria-pressed` tras Enter; mismo camino con Espacio |
| B | Foco sobrevive a la edición y al cambio de opciones | ✅ | §10.2 + `$effect` de roving |
| B | Llegar a destino y confirmación sin ratón | ✅ | 4 tabulaciones hasta confirmar |
| C | `canAct: true` con actor desconocido | ✅ eliminado | `combat.test.ts` (5 estados) |
| C | Asiento ajeno sin controles | ✅ | CI `declare-blockers-away` (`declarationControls: 0`) |
| C | Obsolescencia cortada aunque sea el mismo jugador | ✅ | `combatDispatchRefusal` + `stale_window` |
| D | Completar un par empezado en la otra superficie | ✅ | §10.3 (ambas direcciones) |
| D | Editar/quitar desde ambas; limpiar; sin fantasmas | ✅ | §10.3 (2 → 1 → 0) |
| E | Amenaza = condición, no incumplimiento | ✅ | §10.4 (texto latente, sin error) |
| E | Veredicto del motor distinguido de la advertencia | ✅ | rechazo real + borrador conservado |
| E | `MustAttack`/`CantAttack`/`MustBlock`/`CantBlock`/capacidades | ✅ | contratos tipados + etiquetas + `combat.test.ts` |
| F | Multi-bloqueo, capacidad amplia, amenaza, rechazo y corrección | ✅ | §10.7 + §10.4 |
| F | Declaración rechazada se puede corregir | ✅ | §10.4 (1 → rechazo → 2 → aplicado) |
| G | 8 viewports, 44 px, overflow 0, confirmación alcanzable | ✅ | §10.5 |
| G | Táctil real, ratón, teclado | ✅ | §10.5 + §10.2 |
| G | axe, temas, movimiento reducido | ✅ | §10.5 (0 serias) |
| G | Bloquear sin desplazarse entre superficies | ✅ | §10.5 (`assignView.visible`, `scrollY 0`) |
| G | `panelRatio 0.904` del asiento pasivo | ✅ causa identificada y corregida | §10.1 (lista de mesa plegada) |
| H | Antes/después con magnitudes separadas | ✅ | §10.6 |
| H | Capturas escritorio, móvil vertical y horizontal | ✅ | §10.6 |
| I | Doc + matriz + certificación en CI | ✅ | 15/15 jobs `success` en `46869099006` (HEAD `66750c3`) y en `46871043024` (HEAD `e5853a6`); `gh pr checks 95` → 15 pass |

## 10.9 · Límites que siguen en pie

- El alto de la hoja crece con las filas: en 844×390 se desplaza por dentro (193 px).
  La asignación queda fija, pero una lista larga de bloqueadoras sí requiere
  desplazamiento dentro de la hoja.
- En teléfono vertical el campo queda tapado por la hoja (alcance 0): es deliberado,
  y por eso todo el flujo se completa en la hoja.
- `combat-decl-no-actor` no se puede cargar: el estado de Phase exige el campo del
  actor. El caso `unknown-actor` se certifica en unidad, no en Chromium.
- El asiento ajeno real sólo existe en CI, donde los gemelos fijan el visor en el
  motor.
- Banding, daño primero, daño doble y fin de combate conservan sus regresiones de
  1.0; la hoja nueva no las reinterpreta.

## 11 · Integridad de fixtures y certificación positiva (1.2)

Esta sección no rediseña nada: cierra cuatro preguntas que 1.1 dejó abiertas
sobre **qué prueba qué**. Cada fila de evidencia declara ahora su procedencia, y
la declaración de combate queda atada a la ventana en la que nació, no al tipo de
ventana.

### 11.1 · Las cuatro categorías, sin mezclarlas

| Categoría | Quién la produce | Cómo se comprueba | Qué **no** afirma |
| --- | --- | --- | --- |
| **1 · Contrato de Phase** | El motor: `GameScenario` pone las cartas, `GameRunner` conduce el turno y `WaitingFor` se escribe tal como el motor lo abrió (`combat-live-*`) | El generador **afirma** el contrato antes de escribir el fixture: atacantes legales, destinos por atacante, bloqueadoras legales, mínimo de bloqueo, capacidad | Nada sobre la interfaz: el contrato existe aunque no haya hoja |
| **2 · Fixture derivada** | `scripts/derive-combat-fixtures.ts`, a partir de un estado que Phase serializó, cambiando nombre, identificador y una palabra clave o habilidad estática (`combat-decl-*`) | Las pruebas la usan como **entrada controlada**; el motor sigue juzgando cada envío | No es un contrato de Phase y no se presenta como tal |
| **3 · Acción aceptada** | Phase, al aplicar la acción (`actions_applied`) | `data-actions-applied` sube, el registro nombra lo aceptado y `state.combat` queda proyectado | No afirma que el gesto fuera alcanzable con ratón |
| **4 · Interacción certificada** | El navegador real (Chromium) con puntero, tacto y teclado | Hit-testing sobre la superficie real, geometría y foco | No sustituye a la certificación funcional del motor |

Se mantienen las ocho resoluciones canónicas de 1.1 y toda su evidencia (§10). Lo
que cambia es la **etiqueta** de cada fila: `origin: canonical` (categoría 1),
`origin: derived` (categoría 2), y dentro de cada prueba las aserciones
funcionales (categoría 3) se separan de las de interacción (categoría 4).

### 11.2 · La ventana es una identidad, no un tipo (bloque B)

Una declaración de combate pertenece a **una** ventana: `(partida, asiento,
revisión, tipo)`. `combatWindowAnchor()` la fija cuando el jugador empieza a
editar el borrador y `combatWindowStatus()` responde si sigue viva. La guardia
—`combatDeclarationGuard()`— se evalúa **dos veces**: al encolar y otra vez en el
límite efectivo de envío, con el estado que la acción va a encontrar
(`combatBoundaryRefusal()`), reutilizando `DispatchExpectation`, que ahora acepta
`window` y `game` además de `viewer` y `revision`.

Un rechazo del motor por ilegalidad **no** pasa por esta guardia: eso conserva el
borrador para corregirlo. Sólo se descarta lo que ya no puede enviarse, y el
mensaje dice cuál de las cinco condiciones falló.

| Regresión exigida | Cómo se certifica |
| --- | --- |
| Cambio de ventana | `combat.test.ts` · `window_changed`, `clearDraft` |
| Cambio de asiento | `combat.test.ts` · autoridad primero (`not_your_window`, borrador intacto) y asiento distinto con la misma autoridad (`seat_changed`) |
| Cambio de revisión **con el mismo tipo** de ventana | `combat.test.ts` · `stale_window` sobre dos `DeclareBlockers` en revisiones distintas |
| Dos confirmaciones encoladas | `combat.test.ts` · la primera pasa, la segunda encuentra `Priority`: `obsolete_window` |
| Acción antigua en una ventana posterior del mismo tipo | `combat.test.ts` · la revisión 40 no es la 12 |
| Rechazo legítimo de Phase que conserva el borrador | `combat.test.ts` (la guardia no emite veredictos de legalidad) y bloque E del arnés (`draftPreservedAfterRejection`) |

No se debilita nada de 1.1: la autoridad sigue siendo lo primero que se evalúa, la
guarda de prioridad del pase automático conserva su ancla y su ticket, y una
acción que no es de combate no entra en esta puerta.

### 11.3 · TECH-CI: la identidad cubre al derivador (bloque C)

`computeArtifactIdentity('game-scenario-fixtures')` incluye ahora
`scripts/derive-combat-fixtures.ts`. La regresión `Exp 12`
(`src/lib/game/ci-engine-cache.test.ts`) demuestra las dos mitades: tocar **sólo**
ese archivo cambia la identidad de `game-scenario-fixtures` y deja idénticas
`wasm-prod`, `wasm-e2e` y `native-bins`; tocar el generador Rust cambia la de
fixtures y sigue sin tocar `wasm-prod`. Los cuatro contratos canónicos entran en
`REQUIRED_SCENARIO_FIXTURES`, así que un generador que deje de emitirlos falla en
el job de fixtures y no en el navegador.

### 11.4 · Certificación positiva (bloque D)

Las pruebas funcionales de los cuatro contratos canónicos eligen con el puntero,
confirman y comprueban **qué aceptó y registró el motor**:

| Escenario | Contrato que Phase publica (afirmado en Rust) | Lo que se certifica en Chromium |
| --- | --- | --- |
| `combat-live-attack-two` | Dos atacantes legales; jugador **y** planeswalker como destino de cada uno | Se elige el planeswalker, se confirma y el registro del motor dice «ataca a Jace Beleren» |
| `combat-live-blockers-two` | Dos bloqueadoras legales, cada una con el atacante como destino | Dos pares aceptados en una sola declaración, y persistencia tras una re-proyección |
| `combat-live-wide-blocker` | Capacidad `null` (cualquier número) y los dos atacantes como destinos | La misma bloqueadora asignada a los dos atacantes, aceptada |
| `combat-live-menace` | `block_requirements` con `count: 2` | Cero bloqueos aceptado, uno rechazado conservando el borrador, dos aceptados |

El registro de la partida pasa a nombrar el destino **publicado por atacante**
(`AttackersDeclared.attacks`): antes resumía sólo «Atacan … (Jugador N)» y un
ataque a un planeswalker se leía como si hubiera ido al asiento. La línea sale del
evento del motor; no se deduce de la desaparición de una fila.

### 11.5 · Medición de la corrida que cierra el gate

Run **`46947184926`** (HEAD `1d59436`, `workflow_dispatch` del mismo `ci.yml`),
**15/15 jobs `success`**. Filas `canonical` publicadas por el arnés:

| Fixture | Medido |
| --- | --- |
| `combat-live-attack-two` | Destinos publicados `["jugador 2", "Jace Beleren"]`; se elige **Jace**; `applied 2 → 3`; registro del motor: «2/2 Vanilla ataca a Jace Beleren.» |
| `combat-live-blockers-two` | 2 pares en una declaración; `applied 2 → 5`; 3 líneas de bloqueo en el registro; re-proyección real (`viewer 1 → 0`) con `reViewed: true` y `applied` sin cambiar |
| `combat-live-wide-blocker` | La misma bloqueadora en 2 pares; `applied 2 → 5`; 3 líneas de bloqueo |
| `combat-live-menace` | Cero bloqueos aceptado, uno rechazado conservando el borrador, dos aceptados; `appliedAfter 5` |

Las filas totales del arnés pasan de 17 a 21: cuatro son contratos de Phase
(categoría 1) y el resto son fixtures derivadas (categoría 2) con su etiqueta.

### 11.6 · Matriz de aceptación 1.2

| Punto | Exigencia | Estado | Evidencia |
| --- | --- | --- | --- |
| A | Fixtures derivadas reclasificadas, no presentadas como contratos | ✅ | §11.1, `origin` en cada fila |
| A | Escenarios canónicos: dos atacantes, destinos distintos con planeswalker, dos bloqueadoras sobre un atacante, amenaza, bloqueadora multi-atacante | ✅ | §11.4, cuatro `combat-live-*` afirmados en Rust |
| B | Identidad y revalidación en el límite de envío | ✅ | §11.2, `combatBoundaryRefusal` |
| B | Seis regresiones (ventana, asiento, revisión, dos confirmaciones, acción antigua, rechazo legítimo) | ✅ | `combat.test.ts` (32 pruebas) + bloque E |
| B | Prioridad y protecciones intactas | ✅ | la guarda de pase automático conserva ancla y ticket; `bun test src/lib` 952 pass |
| C | `derive-combat-fixtures.ts` en la identidad de fixtures, sin invalidar WASM de producción | ✅ | `Exp 12` |
| C | Fixtures reconstruidos y procedencia verificada | ✅ | job `GameScenario fixtures` verde; `REQUIRED_SCENARIO_FIXTURES` con los cuatro |
| D | Planeswalker: seleccionar, confirmar y ver el destino registrado por el motor | ✅ | §11.5, `logLine` de la corrida |
| D | Multi-bloqueo, dos bloqueadoras, amenaza 0/1/2, persistencia | ✅ | §11.5 |
| D | Sin `element.click()` para afirmar alcanzabilidad; funcional separado de interacción | ✅ | puntero/tacto/teclado reales; el registro y `actions_applied` son la capa funcional |
| E | Matriz de cuatro categorías, §10 y las ocho resoluciones conservadas | ✅ | §11.1 y §10.8 |
| F | Merge autorizado sólo con todo verde | ✅ | §11.8 |

### 11.7 · Límites de 1.2

- La certificación canónica se ejecuta en CI, donde el generador Rust produce los
  `combat-live-*`; en local esas cuatro pruebas se marcan como *skipped* y las
  filas lo dicen.
- Las fixtures derivadas siguen siendo la vía para probar **estados** que el juego
  local no alcanza (asiento ajeno, cupos, densidad); su etiqueta impide leerlas
  como contratos.
- `combat-live-*` fija un asiento por ventana: el gemelo `away` sigue siendo
  trabajo de CI, no de local.
- Nada de esto se despliega: el cierre es documental y de certificación.

### 11.8 · Cierre

- **#95 fusionada** con *merge commit* `73d2753` sobre `main` `33098bd`, con el árbol
  limpio, la base sin mover y `gh pr checks 95` en 15 pass (run `46954380725`,
  HEAD `a521288`). #95 salió de *Draft* antes de fusionar.
- **`main` certificada**: run `46957436458` (push, HEAD `73d2753`), **15/15 jobs
  `success`**, incluidos los cuatro shards de navegador y el gate global.
- **Windows smoke real**: run `46962755889` (hosted `windows-latest`, HEAD
  `73d2753`) con todos los pasos en verde, incluido «Download and hash-verify the
  real motor from the same main HEAD»: el instalador descargó y verificó el WASM
  de ese mismo commit.
- **No se despliega.** El cierre es de código, pruebas y evidencia.
- La próxima iniciativa de combate queda **propuesta y sin implementar** en
  `docs/UX-COMBAT-RESOLUTION-PROPOSAL.md`.
