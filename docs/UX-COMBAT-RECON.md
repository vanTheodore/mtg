# UX-COMBAT · reconocimiento de medición

Fase 3, paso 1 de `docs/UX-COMBAT-PROPOSAL.md`: **auditoría, no implementación**.
No se ha tocado ningún componente, ningún estilo y ninguna garantía de UX-STACK 1.0,
UX-PRIORITY, UX-DECISION o UX-TARGETING 1.1.

| Dato | Valor |
| --- | --- |
| Base | `main` = `9d31e03` (PR #93 documental, padres `5c15d70` + `24fba10`) |
| Motor | Phase `0.138.0` (`caf6fad…`, tarball `e9389c95…`) |
| Rama | `arena/7fa86d3d-mtg` (PR #94, **draft**) |
| Único fichero de código | `tests/e2e/ux-combat-recon.spec.ts` (medición; no interfaz) |
| Evidencia medida | CI de esta rama, run **`46802108205`** (verde: 15 jobs, `sha` del commit de mezcla `67fa4a2`) |
| Despliegue | ninguno |

El reconocimiento se apoya en tres fuentes, y cada afirmación de este documento dice
de cuál viene:

- **Contrato** — lo que el motor publica y Mesa consume: se lee en el árbol pinneado
  (`crates/phase-engine/src/types/{game_state,actions}.rs`) y en `src/lib/`.
- **Medida** — lo que ocurre en un navegador real con los fixtures del pin: sale de
  la corrida de CI de esta rama (avisos `UX-COMBAT` del check-run) y de la
  misma especificación ejecutada en local.
- **Lectura** — comportamiento deducido del código, sin navegador. Siempre marcado.

---

## §0 Cómo se mide

`tests/e2e/ux-combat-recon.spec.ts` abre dos veces cada viewport —una con
`declare-attackers` y otra con `declare-blockers`— por la URL pública
`?e2e-scenario=<id>`, espera un `data-waiting` real y lee la mesa con una sola
llamada a `page.evaluate`. No construye `GameAction`, no lee estado de Svelte, no
usa canales internos: todo lo que se publica es lo que una persona vería.

Viewports (los seis de la evidencia UX-DECISION):

| Viewport | Clase | Táctil |
| --- | --- | --- |
| 320×844 | teléfono pequeño | sí |
| 375×812 | teléfono | sí |
| 390×844 | teléfono | sí |
| 768×1024 | tableta | sí |
| 1440×900 | escritorio | no |
| 844×390 | teléfono en horizontal | sí |

Lo que se mide en cada fila:

- `horizontalOverflow` (px), `verticalScroll` (px), `panelHeightRatio` (alto de la
  sección «Decisión pendiente» ÷ alto de ventana).
- `panelButtons`, `smallestPanelButton` y `subFortyFour`: lado menor de cada control
  visible del panel, con nombre, porque un 44 px medio no dice qué botón falla.
- `smallestCardSide`, `cardTabIndex`, `cardOnScreen`.
- `cardHittable`: 25 puntos de una rejilla 5×5 sobre cada carta del campo, resueltos
  con `document.elementFromPoint`. Es la fracción de carta que un dedo alcanza **de
  verdad**: si encima hay otra cosa, ese punto no cuenta.
- `scroller`, `scrolledBy`, `pageScrollY`, `hittableAfterScroll`: qué contenedor se
  desplaza y cuánto se recupera al desplazarlo.
- `mouseDeclared`/`mouseMs`, `tapsToConfirm`, `coldTapDeclared`, `warmTapDeclared`,
  `keyboardDeclared` + `tabsToCard`, `blockerDeclared`, `handoffAvailable`.

Los números se pueden volver a leer sin abrir los registros (que este entorno no
alcanza): viajan como anotaciones del check-run con los títulos `UX-COMBAT attackers`,
`blockers`, `modalities` y `totals`. Van partidos en cuatro porque una anotación se
corta a ~4 KB y un paso admite diez.

**Límites, declarados de entrada.** No existe fixture de `AssignCombatDamage` ni de
`AssignBlockerDamage` en `crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs`, así que
la superficie de asignación de daño **no se ha medido en navegador**: se describe por
contrato y por lectura (§3). Tampoco existe fixture que proyecte una ventana de
combate al asiento que no declara (§5). Crear cualquiera de los dos es una decisión
de alcance, no un paso del reconocimiento: está en §8 como D1 y D2.

---

## §1 Contratos de combate del motor

Phase modela el combate como **dos decisiones de jugador** más un conjunto de
**prompts de daño**, y publica además bastante información de restricciones:

| Prompt (`WaitingFor`) | Quién decide | Carga útil |
| --- | --- | --- |
| `DeclareAttackers` | jugador activo | `valid_attacker_ids`, `valid_attack_targets`, `valid_attack_targets_by_attacker` (autoritativo; `None` = estado antiguo), `attacker_constraints` (must-attack / can't-attack, CR 508.1c/d) |
| `DeclareBlockers` | jugador defensor | `valid_blocker_ids`, `valid_block_targets{bloqueadora: [atacante]}`, `block_requirements{atacante:{count}}` (menace y CR 509.1b), `blocker_constraints`, `must_be_blocked_targets`, `block_capacities` |
| `AssignCombatDamage` | jugador activo | `attacker_id`, `total_damage`, `blockers: Vec<DamageSlot>`, `assignment_modes`, `trample`, `defending_player`, `attack_target`, `pw_loyalty`, `pw_controller` (CR 510.1c/d) |
| `AssignBlockerDamage` | jugador activo | `blocker_id`, `total_damage`, `attackers: Vec<ObjectId>` (CR 510.1d, banding) |

Las respuestas correspondientes son `GameAction::DeclareAttackers { attacks, bands }`,
`DeclareBlockers`, `AssignCombatDamage { mode, assignments, trample_damage,
controller_damage }` y `AssignBlockerDamage { assignments }`.

Dos hechos del contrato que condicionan todo lo demás:

1. **No hay prompt de orden de bloqueadoras.** MTG pide fijar el orden de asignación
   de daño entre varias bloqueadoras (CR 509.2); Phase no publica esa decisión: la
   resuelve dentro del reparto. Para Mesa eso significa que *no hay nada que diseñar*
   en «orden»: lo que hay que decidir es si se muestra el reparto resultante.
2. **La lista de acciones legales para `AssignCombatDamage` no es exhaustiva.** El
   generador de candidatos de Phase (`ai_support/candidates.rs`, ~3600) emite **un**
   reparto codicioso (`lethal_first_split`: letal a cada bloqueadora en orden y el
   resto a la última) más, si aplica, la variante `AsThoughUnblocked`. No enumera los
   repartos legales. Mesa sólo puede ofrecer lo que esa lista trae.

**Gap de contrato ya visible sin navegador.** Mesa consume `valid_attacker_ids`,
`valid_attack_targets`, `valid_attack_targets_by_attacker`, `attacker_constraints`,
`valid_blocker_ids`, `valid_block_targets` y `block_requirements`; **no consume**
`blocker_constraints` (tipado como `Record<string, unknown>`), `must_be_blocked_targets`
ni `block_capacities` (ni siquiera aparecen en `src/lib/engine/types.ts`). Es decir:
el motor sabe qué criatura *debe* ser bloqueada, cuántas bloqueadoras admite cada una
y qué bloqueos cumplen una obligación; la mesa no lo enseña. Esto es §8-D5.

---

## §2 Lo que Mesa hace hoy

Superficies vivas en `9d31e03`:

- **Declarar atacantes.** Se toca una criatura del campo (`.app` publica
  `data-attacker-ids` con los ids válidos) y el panel cambia su acción primaria
  `[data-decision-primary]` de «No atacar» a «Confirmar ataque (n)». Si hay varias
  estaciones legales, el panel pide destino (`AttackTargetPicker`,
  `data-target-*`); con una sola, el destino se asume.
- **Declarar bloqueadoras.** El panel ofrece «No bloquear» como primaria y las
  bloqueadoras se eligen con el mismo gesto de carta; `board-driver.declareBlocker()`
  lo hace en una llamada y el panel pasa a prioridad.
- **Asignación de daño.** `src/lib/components/DamageAssignment.svelte` (148 líneas):
  una lista de «receptores» y hasta **12** botones, cada uno un reparto completo ya
  calculado por el motor (`describeAction`). No hay arrastre, ni pasos, ni campos
  numéricos: no se reparte, se elige entre lo que ya está repartido.
- **Atajos del panel.** En `844×390` el panel llega a ofrecer botones por criatura
  («Atacar con 2/2 Vanilla»): existe ya una vía de declaración desde el panel, no sólo
  desde el campo.

Contratos de UI disponibles para pruebas de combate: `data-waiting`, `data-phase`,
`data-viewer`, `data-attacker-ids`, `[data-decision-primary]`, `data-actions-applied`,
`data-targetable`, `data-target-*`, `[data-card-id]`, `.hand-trigger`. No hay
`data-blocker-ids` ni atributo equivalente para las bloqueadoras válidas.

---

## §3 Asignación de daño y decisiones de orden

Lo medido por contrato (no en navegador, §0): el prompt existe, Mesa lo representa y
lo pinta con `DamageAssignment.svelte`. Lo que **no** existe es la decisión real,
porque la lista de repartos que el motor publica es de tamaño 1 (o 2 con
`AsThoughUnblocked`). Consecuencias concretas:

- Un 4/4 bloqueado por dos 3/3 no puede repartir 2+2 ni 3+1 a elección: el reparto
  que Phase propone (letal primero) se aplica tal cual. La interfaz no puede ofrecer
  una alternativa que no está en la lista legal.
- Con arrollar, el daño sobrante va donde dice `lethal_first_split`; el jugador no
  puede decidir quedarse corto.
- El «orden de bloqueadoras» no se pregunta en ningún momento (§1).

Esto es una **restricción de motor, no de interfaz**: cualquier solución que permita
al jugador repartir a su gusto exige que Phase enumere (o acepte) repartos legales
arbitrarios. Por la regla de la casa —no tocar upstream— aquí se **detiene la
propuesta** y se entrega como evidencia: §8-D3.

Lo que sí se puede hacer sin upstream: que la superficie deje de parecer una elección
cuando no lo es (mostrar el reparto como resultado, con su CR, en lugar de una lista
de un botón), y medir esa superficie, que hoy no tiene fixture (§8-D1).

---

## §4 Ratón, teclado y táctil

Medido en la corrida de CI de esta rama sobre `0.138.0`: run `46802108205`, árbol =
`main` `9d31e03` + esta rama (que sólo añade la especificación de medición, así que la
app medida es la de `main`). El `sha` que publican los avisos es `GITHUB_SHA`, es decir
el commit de mezcla que GitHub construye para la PR (`67fa4a2`), no la punta de la rama.

| Modalidad | Cómo | Resultado |
| --- | --- | --- |
| Ratón | `click` en la primera carta del campo | Declara en **6 de 6** viewports; 289–336 ms hasta que la primaria pasa a «Confirmar ataque (1)»; **2 pulsaciones** (criatura + confirmar) |
| Teclado | tabulación real desde el inicio | La carta es un `role="button"` con `tabIndex=0`, alcanzable tras **11 tabulaciones**; `Enter` declara (1 de 1) |
| Táctil | `touchscreen.tap` con `hasTouch`+`isMobile` a 390×844 | En frío **no declara** (el punto cae sobre el panel: 0/25); tras desplazar el contenedor 298 px, 0,84 de carta alcanzable y el **mismo toque sí declara** (1 de 1) |

Lectura: el gesto táctil no está roto — lo que falta es **alcance inicial**. La
diferencia entre «no funciona» y «no se alcanza» es la que decide qué alternativa
sirve (§9): cualquier propuesta que sólo cambie el manejador del evento no arregla
nada, porque el evento nunca llega a la carta.


---

## §5 Autoridad por asiento y privacidad

**Contrato.** El filtrado por asiento de Mesa es una lista explícita,
`SEAT_SCOPED_ACTIONS` (`src/lib/game/interaction.ts`), que hoy contiene exactamente dos
prompts: `LibraryTopArrangement` y `ChooseDrawStepOrder`. **Ningún prompt de combate
está en esa lista**, de modo que `actionsForViewer` no filtra nada durante
`DeclareAttackers`, `DeclareBlockers`, `AssignCombatDamage` o `AssignBlockerDamage`.

**Por qué hoy no se ve.** La privacidad en caliente no la da el filtro, la da el
traspaso: `settleSeat()`/handoff cambia de asiento en fronteras de turno. Mientras la
ventana de combate está abierta no hay traspaso disponible
(`handoffAvailable: false` medido), así que el asiento que no declara no llega a ver
la ventana.

**Riesgo abierto (no medido).** Si en algún momento un asiento ve una ventana de
combate que no le pertenece —handoff automático, reconexión, o un modo de espectador—
el panel le ofrecería las acciones de combate y no las filtraría, porque no están en
`SEAT_SCOPED_ACTIONS`. Medirlo exige un fixture proyectado al otro asiento (la técnica
ya existe: `viewer_override`, usada por `target-away-own` en UX-TARGETING). Es §8-D2.

---

## §6 Mediciones en los seis viewports

Los números siguientes son de la misma corrida (`46802108205`) sobre `0.138.0`. `Alcanzable` es la fracción de
carta que resuelve `elementFromPoint` (25 puntos); `Alcanzable tras desplazar` se mide
tras desplazar `MAIN.layout`.

### Declarar atacantes (`declare-attackers`)

| Viewport | Panel | Botón menor | Carta | Alcanzable | Tras desplazar | Desplazamiento | Ratón | Fuera de pantalla |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 320×844 | 37,9 % | 44 px | 100 px | **0,00** | 0,88 | 24 px | sí (291 ms) | no |
| 375×812 | 39,4 % | 44 px | 100 px | **0,00** | 0,88 | 40 px | sí (327 ms) | no |
| 390×844 | 37,9 % | 44 px | 100 px | **0,00** | 0,88 | 26 px | sí (328 ms) | no |
| 768×1024 | 24,2 % | 44 px | 124 px | 1,00 | 1,00 | 0 px | sí (297 ms) | no |
| 1440×900 | 34,4 % | 44 px | 124 px | 1,00 | 1,00 | 0 px | sí (336 ms) | no |
| 844×390 | **63,6 %** | **36 px** | 124 px | nulo¹ | 1,00 | 0 px | sí (303 ms) | **sí** |

¹ En 844×390 los 25 puntos quedan fuera del viewport: la medición no es «0 de 25»
sino «ninguno muestreado». Las dos cartas están por debajo del borde inferior.

### Declarar bloqueadoras (`declare-blockers`)

| Viewport | Panel | Botón menor | Carta | Alcanzable | Tras desplazar | Desplazamiento | Declara bloqueo | Fuera de pantalla |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 320×844 | 40,2 % | 44 px | 100 px | 1 de 2 cartas a 1,00 | 1,00 | 274 px | sí | no |
| 375×812 | 39,4 % | 44 px | 100 px | 1 de 2 a 1,00 | 1,00 | 283 px | sí | no |
| 390×844 | 37,9 % | 44 px | 100 px | 1 de 2 a 1,00 | 1,00 | 282 px | sí | no |
| 768×1024 | 26,1 % | 44 px | 124 px | 1,00 | 1,00 | 0 px | sí | no |
| 1440×900 | 36,7 % | 44 px | 124 px | 1,00 | 1,00 | 0 px | sí | no |
| 844×390 | **63,6 %** | **36 px** | 124 px | 0,00 y nulo¹ | 1,00 | 263 px | sí | **sí** |

### Totales de la corrida

| Métrica | Valor |
| --- | --- |
| Filas medidas | 15 (6 atacantes + 6 bloqueadoras + teclado + táctil + autoridad) |
| Control más pequeño del panel | **36 px** (844×390: «No atacar», «No bloquear», y los atajos «Atacar con …») |
| Carta más pequeña | 100 px |
| Desbordamiento horizontal | **0 px** en los seis viewports |
| Altura máxima del panel | **63,6 %** de la ventana (844×390) |
| Filas que necesitan desplazar el contenedor | **8 de 12** |
| Filas con el campo inalcanzable al abrir | **3** (atacantes en 320, 375 y 390) |
| Ratón | 6 de 6 |
| Toque en frío / tras desplazar | 0 de 1 / 1 de 1 |
| Teclado | 1 de 1, 11 tabulaciones |

Con esto, la respuesta a la pregunta que abría el reconocimiento —«¿qué impide hoy
declarar en el teléfono?»— no es el gesto ni el tamaño de la carta (100 px es
holgado), sino **la hoja de decisión y el desplazamiento interno**: en los tres
teléfonos verticales el campo está tapado al abrir, y en horizontal ocupa dos tercios
y deja las cartas fuera de pantalla.


---

## §7 Casos extremos y escenarios reproducibles

| Caso | Cómo se reproduce | Qué se ve |
| --- | --- | --- |
| Panel tapa el campo (teléfono) | `?e2e-scenario=declare-attackers` a 320×844, 375×812, 390×844 | 0 de 25 puntos de la carta alcanzables al abrir; la hoja de decisión ocupa ~38 % de la ventana |
| Teléfono en horizontal | 844×390 | la hoja ocupa ~64 %; las cartas quedan **fuera** del viewport (`cardOnScreen: false`) y los controles bajan a 36 px |
| Alcance recuperable | desplazar `MAIN.layout` (`scrollIntoViewIfNeeded`) | la carta pasa a ~84 % alcanzable; `pageScrollY` sigue en 0 |
| Gesto táctil | contexto con `hasTouch`+`isMobile` a 390×844 | el toque en frío no declara; el mismo toque tras desplazar **sí** declara |
| Sin bloqueadoras válidas | `declare-blockers` | primaria «No bloquear»; el panel no distingue «no quieres» de «no puedes» más allá del texto |
| Menace / multi-bloqueo | `block_requirements` del motor | no se muestra: el dato no llega a la UI (§1) |
| Varias bloqueadoras | `AssignCombatDamage` | un único reparto legal; el botón es un resultado, no una elección (§3) |
| Banding | `AssignBlockerDamage` | mismo componente, sin dimensión de arrollar ni planeswalker |

Los tres primeros se pueden reproducir en un minuto con la especificación de esta
rama; los dos últimos necesitan fixture (§8-D1).

---

## §8 Decisiones de producto pendientes

Estas son las decisiones que **no** se han tomado en este reconocimiento, con el
coste de cada una.

- **D1 · Fixture de asignación de daño.** Sin él, §3 no se puede medir. Coste: una
  entrada en `crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs` + regeneración del WASM
  E2E + su digest en el manifiesto. No toca interfaz ni upstream.
- **D2 · Fixture proyectado al otro asiento.** Es la única forma de saber si un
  no-declarante ve acciones de combate (§5). Coste: igual que D1, reutilizando la
  técnica de `viewer_override`.
- **D3 · Repartir daño de verdad.** Requiere que Phase enumere repartos legales.
  **Bloqueante de upstream**: no se implementa; si se quiere, se presenta a Phase y se
  espera. Mientras tanto, la alternativa honesta es presentar el reparto como
  resultado (§9-B).
- **D4 · Viewports canónicos.** UX-DECISION usa 320/375/390×844, 768×900, 1440×900 y
  844×390; UX-TARGETING declara 768×1024 y 1280×720. Este reconocimiento ha medido
  375×812 y 768×1024 además. Hay que fijar **un** conjunto para no volver a discutir
  números que no son comparables.
- **D5 · Datos de restricción que no se muestran.** `must_be_blocked_targets`,
  `block_capacities` y `blocker_constraints` existen en el motor y no en la mesa. Es
  un cambio de representación (badges en carta), no de motor.
- **D6 · Objetivo táctil en horizontal.** En 844×390 los controles del panel miden
  36 px. Corregir eso es cosmética de accesibilidad: cambia estilos, así que queda
  fuera de una auditoría.
- **D7 · Declaración desde el panel o desde el campo.** Hoy hay dos caminos (atajos
  del panel y toque en carta) con reglas distintas de visibilidad. Hay que elegir uno
  primario y uno secundario, no dos a medias.
- **D8 · ¿Se acepta depender del desplazamiento interno?** El gesto funciona sólo
  después de que `MAIN.layout` se desplace. Si la respuesta es no, hace falta una de
  las alternativas de §9.

---

## §9 Alternativas para la superficie de declaración

**A · Hoja compacta durante el combate.** El panel se reduce a una tira de estado
(nombre de la ventana + «No atacar» + contador) mientras se eligen criaturas.
*Ventajas:* el campo queda alcanzable sin desplazar nada; conserva el gesto actual;
una sola regla para todos los viewports. *Inconvenientes:* toca `DecisionPanel` y
`Board`, los dos componentes con más superficie certificada; hay que revalidar
UX-DECISION completa. *Coste:* alto (componentes + 42 capturas + pruebas).

**B · Declaración desde el panel con lista de criaturas.** El panel lista las
criaturas válidas con su nombre y estado; el campo pasa a ser confirmación visual.
*Ventajas:* funciona igual con teclado, ratón y dedo; los objetivos táctiles se
controlan y se pueden llevar a 44 px; no depende del desplazamiento interno.
*Inconvenientes:* aleja el gesto de la mesa (dos representaciones del mismo estado);
en escritorio se siente más lento que tocar la carta. *Coste:* medio-alto.

**C · Modo declaración de dos pasos.** «Atacar» entra en un modo en el que el panel se
minimiza y el campo es la única superficie; «Confirmar» cierra. *Ventajas:* un solo
camino, explícito y reversible; resuelve la oclusión sin rediseñar la hoja.
*Inconvenientes:* añade un paso a la acción más frecuente; hay que definir qué pasa si
se cancela. *Coste:* medio.

**D · Desplazamiento automático al abrir la ventana.** Al aparecer `DeclareAttackers`
o `DeclareBlockers`, el campo se desplaza para dejar visibles las criaturas válidas.
*Ventajas:* mínimo cambio, no toca la hoja, arregla el 0 % de alcance inicial.
*Inconvenientes:* movimiento inesperado del campo; no arregla 844×390, donde las
cartas están fuera del viewport y la hoja ocupa dos tercios; puede pelearse con el
desplazamiento manual. *Coste:* bajo, pero es el que menos arregla.

**E · No hacer nada y documentar.** El gesto existe y funciona tras desplazar.
*Ventajas:* coste cero. *Inconvenientes:* deja el descubrimiento en manos del azar y
el 36 px de horizontal como deuda. *Coste:* cero.

**Recomendación.** C como comportamiento (un camino explícito, reversible) + B como
representación dentro de ese modo (lista seleccionable con objetivos de 44 px), y A
sólo si se decide tocar la hoja. D no basta por sí sola en 844×390. Antes de tocar
nada: D4 (viewports) y D1/D2 (fixtures), porque sin ellos no hay forma de demostrar
que el cambio mejora lo que dice mejorar.

---

## §10 Qué no se ha hecho

- No se ha modificado ningún componente, estilo, texto ni contrato de UI.
- No se ha empezado UX-COMBAT: no hay superficies nuevas, sólo medición.
- No se ha tocado el motor, ni el pin, ni el toolchain, ni las dependencias.
- No se ha desplegado nada.
- Las cuatro garantías previas siguen en pie: la especificación añadida no sustituye
  ni relaja ninguna prueba existente y publica sus números como avisos, no como
  aserciones de producto.

El siguiente paso natural es resolver D1–D4 y volver a medir con los mismos seis
viewports antes de elegir alternativa.
