# UX-COMBAT · reconocimiento de medición (segunda iteración)

Fase 3, paso 1 de `docs/UX-COMBAT-PROPOSAL.md`: **auditoría, no implementación**.
No se ha tocado ningún componente, ningún estilo, ningún contrato de UI ni el motor.
La PR **#94** sigue en *draft*.

| Dato | Valor |
| --- | --- |
| Base | `main` = `9d31e03` (PR #93 documental, padres `5c15d70` + `24fba10`) |
| Motor | Phase `0.138.0` (`caf6fad…`, tarball `e9389c95…`) |
| Rama | `arena/7fa86d3d-mtg` — PR **#94**, *draft* |
| Único fichero de código | `tests/e2e/ux-combat-recon.spec.ts` (medición; no interfaz) |
| Evidencia medida | CI run **`46808360023`**, `sha` de mezcla **`752957b3e0ac65b41ce2c3078a5d1694431bcf65`** |
| Despliegue | ninguno |

Tres fuentes, y cada afirmación dice de cuál viene:

- **Contrato** — lo que el motor publica y Mesa consume: árbol pinneado
  (`crates/phase-engine/src/types/{game_state,actions}.rs`, `ai_support/`) y `src/lib/`.
- **Medida** — navegador real con los fixtures del pin, CI de esta rama.
- **Lectura** — deducido del código, sin navegador. Siempre marcado.

---

## §0 Cómo se mide (versión corregida)

`tests/e2e/ux-combat-recon.spec.ts` abre cada viewport dos veces —`declare-attackers` y
`declare-blockers`— por la URL pública `?e2e-scenario=<id>`, exige el `WaitingFor`
**exacto** del fixture y lee la mesa con una sola llamada a `page.evaluate`. No
construye `GameAction`, no lee estado de Svelte, no usa canales internos.

**Superficies.** Las cartas se miden sólo dentro de las dos secciones de campo:

```css
section.battlefield[data-side="player"]   /* campo propio */
section.battlefield[data-side="opponent"] /* campo rival  */
```

Nunca `[data-card-id]` a secas: la mano, el cementerio y el exilio no son la mesa.
Cada lectura publica `n`, `minSide`, alcanzabilidad por carta, `onScreen`, cuántas
tienen opción de ataque (`[data-attack-options] > 0`), cuántas de bloqueo
(`[data-block-options] > 0`) y cuántas están `Atacando` (`data-combat-role`).

**Separación geometría / acción.** Son pruebas distintas:

- *geometría*: lee y desplaza. No pulsa nada. Ninguna acción del juego.
- *acción*: pulsa. No vuelve a medir accesibilidad después de confirmar.

**Desplazamiento antes de actuar.** El contenedor que se mueve de verdad es
`main.layout` (no la página: `windowScrollY` se queda en 0 en las 46 lecturas). Se
desplaza la carta válida al centro y se espera a que el desplazamiento se estabilice
—sin esperas fijas—, y sólo entonces se pulsa. Las lecturas «antes» y «después» se
hacen **sobre el mismo estado**, comprobado con `data-actions-applied` y
`data-waiting`: `stateDrift: 0` en las 18 comparaciones.

**Latencia hasta el cambio visible.** Nada de `waitForTimeout(250)`: se sondea hasta
que ocurre un cambio observable —`aria-pressed="true"` en la carta, la primaria pasa a
«Confirmar ataque/bloqueos», o `data-actions-applied` avanza— y se publica el tiempo
medido. Cuando el cambio no ocurre, se publica que no ocurrió.

**Puntero por coordenadas.** Para apuntar a una carta se usa `page.mouse.click(x, y)` o
`page.touchscreen.tap(x, y)` sobre un punto que `document.elementFromPoint` confirma que
es la carta. **`locator.click()` no se usa para cartas**: comprueba accionabilidad y, si
el elemento no es accionable, lo desplaza. Esa es la razón por la que la primera versión
declaraba ataques con la carta tapada; hay una prueba dedicada (§4) que lo demuestra:
`autoScrolledBy: 298` px y la carta pasa de 0 a 0,88 de alcance.

**Viewports medidos.** 320×844, 375×812, 390×844, 768×1024, 1440×900 y 844×390. **No
son exactamente los seis de UX-DECISION**: coinciden cuatro (320×844, 390×844, 1440×900,
844×390); 375×812 y 768×1024 son presets de dispositivo, frente a los 375×844 y 768×900
de la evidencia UX-DECISION. Unificar el conjunto es la decisión **D4**; hasta entonces
las cifras no son comparables fila a fila con las de UX-DECISION.

**Cómo se vuelve a leer.** Los números viajan como anotaciones del check-run con los
títulos `UX-COMBAT attackers-open`, `attackers-scrolled`, `attackers-action`,
`blockers-open`, `blockers-scrolled`, `blockers-rival`, `blockers-action`, `modalities` y
`totals`. Van partidos porque una anotación se corta a ~4 KB y un paso admite diez.

---

## §1 Correcciones respecto de la primera iteración

La primera versión de esta auditoría se ejecutó, publicó cifras y **algunas estaban
contaminadas**. Se conservan aquí porque el documento tiene que dejar claro qué se
corrigió y por qué.

| Afirmación de la 1.ª iteración | Qué pasó | Cifra corregida |
| --- | --- | --- |
| «El ratón declara en 6 de 6 viewports, 289–336 ms» | `locator.click()` desplazaba la carta hasta hacerla accionable: la medición de ratón incluía el auto-scroll de Playwright y una espera fija de 250 ms | En frío, el centro de la carta **sólo** está dentro de la carta en 768×1024 y 1440×900; en teléfono cae sobre el panel. Latencia real hasta `aria-pressed`: **7–29 ms**; hasta que el motor avanza: **49–102 ms** |
| «Desplazamiento de 24–40 px para revelar la carta en teléfono» | El clic previo ya había desplazado 270–290 px; se medía el resto | **297–323 px** (`main.layout`), medidos sin ninguna acción previa |
| «2 cartas en el campo» en `declare-blockers` | Se contaban todos los `[data-card-id]`: era 1 bloqueadora propia + 1 atacante rival | **1 y 1**, en campos distintos |
| «Bloqueadora alcanzable 1,00 / atacante 0,00 al abrir» | El orden del array era el del DOM (primero el campo rival) | Al abrir en teléfono: **bloqueadora 0,00** (tapada) y **atacante 1,00** (alcanzable) |
| «Alcance tras desplazar: 0,88» | Medición a mitad de la animación | **1,00** con el desplazamiento estabilizado |
| «8 de 12 filas necesitan desplazar el contenedor» | Contaba filas y desplazamientos de forma ambigua | **9 de 12 lecturas** desplazaron; **8 de 12** no eran alcanzables al abrir (6 tapadas, 2 fuera de pantalla) |
| «La autoridad del asiento ajeno está certificada» | No se midió nunca: sólo que el traspaso no está disponible | **No certificada**. Sólo se mide `handoffAvailable: false` (§5) |

Lo que **sí** se sostuvo: la hoja tapa el campo en los tres teléfonos verticales, el
mismo toque declara después de desplazar (frío `false`, caliente `true`), la carta es un
`role="button"` alcanzable por teclado, y no hay desbordamiento horizontal.

---

## §2 Contratos de combate del motor

Phase publica **dos decisiones de combate** y **dos prompts de daño**, más información de
restricciones:

| Prompt (`WaitingFor`) | Quién decide | Carga útil |
| --- | --- | --- |
| `DeclareAttackers` | jugador activo | `valid_attacker_ids`, `valid_attack_targets`, `valid_attack_targets_by_attacker` (autoritativo; `None` = estado antiguo), `attacker_constraints` (CR 508.1c/d) |
| `DeclareBlockers` | jugador defensor | `valid_blocker_ids`, `valid_block_targets{bloqueadora: [atacante]}`, `block_requirements{atacante: {count}}` (menace, CR 509.1b), `blocker_constraints`, `must_be_blocked_targets`, `block_capacities` |
| `AssignCombatDamage` | jugador activo | `attacker_id`, `total_damage`, `blockers: Vec<DamageSlot>`, `assignment_modes`, `trample`, `defending_player`, `attack_target`, `pw_loyalty`, `pw_controller` (CR 510.1c/d) |
| `AssignBlockerDamage` | jugador activo | `blocker_id`, `total_damage`, `attackers` (CR 510.1d, banding) |

Respuestas: `GameAction::{DeclareAttackers, DeclareBlockers, AssignCombatDamage,
AssignBlockerDamage}`.

### Tres cosas que no son la misma

Conviene no mezclarlas, porque el nombre «orden» invita a ello:

1. **Orden de disparos simultáneos** — sí existe como decisión: `WaitingFor::OrderTriggers`
   (y `OrderCostReductions`, `ReplacementDecisionOrder`). Es APNAP sobre objetos que se
   disparan a la vez; nada que ver con el combate.
2. **Orden de bloqueadoras (CR 509.2)** — el reglamento pide fijar el orden en que una
   atacante reparte daño entre varias bloqueadoras. **Phase no publica esa decisión**:
   no hay campo `damage_order` ni `blocker_order` en el pin, y el reparto se resuelve
   dentro de `AssignCombatDamage`. Para Mesa no hay superficie que diseñar; lo que hay
   que decidir es cómo se muestra el reparto ya resuelto.
3. **Asignación de daño (CR 510.1c/d)** — sí existe como prompt interactivo
   (`combat_damage.rs` lo abre para dos o más bloqueadoras).

### Automático y seleccionable

La lista que llega a la interfaz es `legal.actions`, que sale de
`validated_candidate_actions` → `candidate_actions_exact`: un **conjunto acotado de
candidatas**, no la enumeración de jugadas legales. Para `AssignCombatDamage` esa lista
contiene **un** reparto (`lethal_first_split`: letal a cada bloqueadora en orden y el
resto a la última) y, si procede, la variante `AsThoughUnblocked`.

Consecuencia que el reconocimiento deja sentada: **el reparto automático que publica
Phase y las alternativas realmente seleccionables son el mismo objeto**. Un 4/4 bloqueado
por dos 3/3 no puede repartir 2+2 ni 3+1 a elección, no porque la interfaz lo impida,
sino porque esa alternativa no está en la lista. Ampliarlo exige upstream (D3).

### Gap de contrato, visible sin navegador

Mesa consume `valid_attacker_ids`, `valid_attack_targets`,
`valid_attack_targets_by_attacker`, `attacker_constraints`, `valid_blocker_ids`,
`valid_block_targets` y `block_requirements`. **No consume** `blocker_constraints`
(tipado como `Record<string, unknown>`), `must_be_blocked_targets` ni `block_capacities`
(no aparecen en `src/lib/engine/types.ts`). El motor sabe qué criatura *debe* ser
bloqueada, cuántas bloqueadoras admite y qué bloqueos cumplen una obligación; la mesa no
lo enseña. Es **D5**.

---

## §3 Lo que Mesa hace hoy

- **Declarar atacantes.** Se toca una criatura del campo propio (`.app` publica
  `data-attacker-ids`) y la primaria `[data-decision-primary]` pasa de «No atacar» a
  «Confirmar ataque (n)». Con varias estaciones legales, el panel pide destino
  (`AttackTargetPicker`); con una sola, el destino se asume.
- **Declarar bloqueadoras.** Primaria «No bloquear»; la bloqueadora se elige con el mismo
  gesto de carta y después hay que **señalar la atacante en el campo rival**.
- **Asignación de daño.** `src/lib/components/DamageAssignment.svelte` (148 líneas): una
  lista de receptores y hasta **12** botones, cada uno un reparto ya calculado por el
  motor. No hay arrastre, ni pasos, ni campos numéricos.
- **Atajos del panel.** En 844×390 el panel ofrece botones por criatura («Atacar con 2/2
  Vanilla», 160×36 px): existe ya una vía de declaración desde el panel.

Contratos de UI útiles para pruebas: `data-waiting`, `data-phase`, `data-viewer`,
`data-attacker-ids`, `[data-decision-primary]`, `data-actions-applied`,
`data-attack-options`, `data-block-options`, `data-combat-role`, `aria-pressed` en carta,
`[data-card-id]`, `section.battlefield[data-side]`. **No** hay `data-blocker-ids`.

---

## §4 Ratón, teclado y táctil (medido)

Corrida `46808360023`, `0.138.0`.

| Modalidad | Cómo se midió | Resultado |
| --- | --- | --- |
| Ratón, en frío | `elementFromPoint` en el centro de la carta, sin desplazar | Dentro de la carta sólo en **768×1024** y **1440×900**. En 320/375/390 el centro cae en `div.prompt` / `p.svelte…` / `section.decision`; en 844×390 no hay nada ahí (la carta está fuera del viewport) |
| Ratón, tras desplazar | clic por coordenadas sobre un punto confirmado | **12 de 12** ventanas declararon (6 atacantes + 6 bloqueadoras). Hasta `aria-pressed`: **7–29 ms**; hasta que el motor avanza: **49–102 ms** (atacantes) y **26–157 ms** (bloqueos) |
| Teclado | tabulación real desde el inicio | La carta es `role="button"`; **11 tabulaciones** hasta el campo. La tabulación **también desplaza** `main.layout` (298 px) para dejar la carta a la vista. `Enter` selecciona en **7 ms** |
| Táctil, en frío | `touchscreen.tap` en el centro dibujado, sin desplazar | **No declara** (el dedo cae en el panel: `div.prompt`) |
| Táctil, tras desplazar | mismo dedo, misma carta, 298 px después | **Declara** en **11 ms**; 0,84 de carta alcanzable |
| `locator.click()` | prueba dedicada al auto-desplazamiento | Desplaza **298 px** por su cuenta y la carta pasa de 0 a 0,88: exactamente el artefacto que contaminó la primera iteración |

Lectura: **el gesto no está roto, falta alcance inicial**. Cualquier propuesta que sólo
cambie el manejador del evento no arregla nada, porque el evento nunca llega a la carta.

---

## §5 Autoridad por asiento y privacidad

**Contrato.** El filtrado por asiento es una lista explícita, `SEAT_SCOPED_ACTIONS`
(`src/lib/game/interaction.ts`), con dos entradas: `LibraryTopArrangement` y
`ChooseDrawStepOrder`. **Ningún prompt de combate está en esa lista**, así que
`actionsForViewer` no filtra nada durante `DeclareAttackers`, `DeclareBlockers`,
`AssignCombatDamage` ni `AssignBlockerDamage`.

**Lo único medido** (no inferido):

| Hecho | Valor |
| --- | --- |
| Visor durante la ventana de bloqueo | `1` (el que declara) y no cambia |
| Controles de traspaso en el DOM durante la ventana | `0` |
| `settleSeat()` | devuelve `decision`: no hay traspaso que hacer |
| `handoffAvailable` | `false` |
| Vista del asiento que no declara | **no medida** (`otherSeatViewMeasured: false`) |

**Lo que este reconocimiento NO demuestra, y no debe leerse como certificado:** qué ve el
asiento que no declara durante una ventana de combate. Que el traspaso no esté disponible
en caliente es un hecho medido; la ausencia de fuga es una **inferencia** que sólo se
puede comprobar con un fixture proyectado (la técnica existe: `viewer_override`, la misma
de `target-away-own` en UX-TARGETING 1.1). Eso es **D2**, y hasta entonces la autoridad de
combate sigue **pendiente**, no certificada.

---

## §6 Mediciones por viewport

### Declarar atacantes (`declare-attackers`: campo propio = 2 criaturas, rival sin permanentes)

| Viewport | Panel | Botón menor | `sub 44 px` | Alcance al abrir | Desplazamiento para centrar | Alcance tras desplazar | Selección | Motor avanza |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 320×844 | 37,9 % | 44 px | 0 | **0,00 · 0,00** | 297 px | 1,00 · 1,00 | 8 ms | 85 ms |
| 375×812 | 39,4 % | 44 px | 0 | **0,00 · 0,00** | 313 px | 1,00 · 1,00 | 18 ms | 102 ms |
| 390×844 | 37,9 % | 44 px | 0 | **0,00 · 0,00** | 298 px | 1,00 · 1,00 | 7 ms | 54 ms |
| 768×1024 | 24,2 % | 44 px | 0 | 1,00 · 1,00 | 0 px | 1,00 · 1,00 | 22 ms | 49 ms |
| 1440×900 | 34,5 % | 44 px | 0 | 1,00 · 1,00 | 0 px | 1,00 · 1,00 | 29 ms | 85 ms |
| 844×390 | **63,5 %** | **36 px** | **3** | fuera de pantalla | 323 px | 1,00 · 1,00 | 7 ms | 71 ms |

Confirmación: 2 pulsaciones (criatura + confirmar) en las seis ventanas. Los tres botones
de 36 px en horizontal son «No atacar» y los dos atajos «Atacar con …».

### Declarar bloqueadoras (`declare-blockers`: campo propio = 1 bloqueadora, rival = 1 atacante)

| Viewport | Alcance al abrir (propia / rival) | Desplazar a la bloqueadora | Rival tras eso | Desplazar al atacante | Propia tras eso | ¿Par alcanzable a la vez? |
| --- | --- | --- | --- | --- | --- | --- |
| 320×844 | **0,00** / 1,00 | 419 px | fuera de pantalla | −327 px | **0,00** | **no** |
| 375×812 | **0,00** / 1,00 | 426 px | fuera de pantalla | −328 px | **0,00** | **no** |
| 390×844 | **0,00** / 1,00 | 411 px | fuera de pantalla | −326 px | **0,00** | **no** |
| 768×1024 | 1,00 / 1,00 | 170 px | 0,60 | −170 px | 1,00 | **sí** |
| 1440×900 | 1,00 / 1,00 | 0 px | 1,00 | 0 px | 1,00 | **sí** |
| 844×390 | fuera de pantalla / 0,00 | 469 px | fuera de pantalla | −262 px | **0,00** | **no** |

Lo que esto significa, sin adornos: en teléfono **nunca hay un instante en que la
bloqueadora y su atacante sean alcanzables a la vez**. El emparejamiento se completa —12
de 12 ventanas confirmaron— porque la selección **persiste** mientras se desplaza: unos
746 px de recorrido en dos direcciones (419 + 327 a 390×844) para declarar un bloqueo. En
horizontal ni siquiera caben en pantalla juntos.

### Totales

| Métrica | Valor |
| --- | --- |
| Filas medidas | 46 (12 geometría al abrir, 12 tras desplazar, 6 tras desplazar al rival, 12 acciones, 4 modalidades) |
| Filas donde el campo propio **no** era alcanzable al abrir | **8 de 12** (6 tapadas por la hoja, 2 fuera de pantalla) |
| Desbordamiento horizontal | **0 px** en las 46 lecturas |
| Altura máxima del panel | **63,5 %** de la ventana (844×390) |
| Control más pequeño del panel | **36 px** (844×390) |
| Carta más pequeña | 100 px |
| Deriva de estado entre lecturas | **0** |
| Ratón | 12 de 12 confirmaron |
| Toque en frío / tras desplazar | **no** / **sí** (11 ms) |
| Teclado | 11 tabulaciones; `Enter` selecciona en 7 ms |
| Auto-desplazamiento de `locator.click()` | 298 px |

---

## §7 Casos extremos y escenarios reproducibles

| Caso | Cómo se reproduce | Qué se ve |
| --- | --- | --- |
| Hoja sobre el campo (teléfono) | `?e2e-scenario=declare-attackers` a 320×844, 375×812, 390×844 | 0 de 25 puntos de la criatura alcanzables; el centro cae en el panel |
| Teléfono en horizontal | 844×390 | hoja al 63,5 %; cartas fuera del viewport; controles a 36 px |
| Alcance recuperable | desplazar `main.layout` ~300 px | la carta pasa a 1,00; `windowScrollY` sigue en 0 |
| Gesto táctil | `hasTouch`+`isMobile` a 390×844 | el toque en frío no declara; el mismo toque tras desplazar sí |
| Emparejar un bloqueo | `declare-blockers` en teléfono | dos desplazamientos opuestos (~746 px) y ningún instante con las dos cartas alcanzables |
| Sin bloqueadoras válidas | `declare-blockers` en 844×390 | la hoja no distingue «no quieres» de «no puedes» más allá del texto |
| Menace / multi-bloqueo | `block_requirements` del motor | no se muestra: el dato no llega a la UI (§2) |
| Varias bloqueadoras | `AssignCombatDamage` | un único reparto disponible; el botón es un resultado, no una elección (§2) |
| Banding | `AssignBlockerDamage` | mismo componente, sin dimensión de arrollar ni planeswalker |

Los cinco primeros se reproducen con la especificación de esta rama; los dos últimos
necesitan fixture (§8-D1).

---

## §8 Decisiones de producto pendientes

- **D1 · Fixture de asignación de daño.** Sin él, la superficie de §2/§3 no se puede
  medir. Coste: una entrada en `crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs`, el WASM
  E2E regenerado y su digest en el manifiesto. No toca interfaz ni upstream.
- **D2 · Fixture proyectado al otro asiento.** Única forma de medir la autoridad de
  combate (§5). Coste: igual que D1, reutilizando `viewer_override`.
- **D3 · Repartir daño de verdad.** Requiere que Phase enumere (o acepte) repartos
  legales arbitrarios. **Bloqueante de upstream**: no se implementa; se documenta y, si
  se quiere, se propone a Phase.
- **D4 · Viewports canónicos.** Hoy se miden 375×812 y 768×1024, que no son los 375×844 y
  768×900 de UX-DECISION. Fijar un conjunto antes de comparar nada.
- **D5 · Datos de restricción sin representación.** `must_be_blocked_targets`,
  `block_capacities` y `blocker_constraints` existen en el motor y no en la mesa.
- **D6 · Objetivo táctil de 36 px en horizontal.** Es cosmética de accesibilidad
  (`DecisionPanel`/`Board`), fuera de una auditoría.
- **D7 · Declaración desde el panel o desde el campo.** Hoy hay dos caminos con reglas
  distintas de visibilidad; hay que elegir uno primario.
- **D8 · Dependencia del desplazamiento interno.** El gesto sólo funciona después de
  desplazar `main.layout` ~300 px, y emparejar un bloqueo cuesta ~746 px en dos
  direcciones. Si no se acepta, hace falta una de las alternativas de §9.

---

## §9 Alternativas para la superficie de declaración

**A · Hoja compacta durante el combate.** El panel se reduce a una tira de estado (ventana
+ «No atacar» + contador) mientras se eligen criaturas.
*Ventajas:* el campo queda alcanzable sin desplazar; conserva el gesto; una sola regla
para todos los viewports. *Inconvenientes:* toca `DecisionPanel` y `Board`, la superficie
con más garantías certificadas; obliga a revalidar UX-DECISION completa. *Coste:* alto.

**B · Declaración desde el panel con lista de criaturas.** El panel lista las criaturas
válidas; el campo queda como confirmación visual.
*Ventajas:* igual para dedo, ratón y teclado; objetivos de 44 px controlables; no depende
del `main.layout`; resuelve el emparejamiento bloqueadora/atacante sin dos desplazamientos.
*Inconvenientes:* dos representaciones del mismo estado; en escritorio más lento que tocar
la carta. *Coste:* medio-alto.

**C · Modo declaración de dos pasos.** «Atacar» entra en un modo donde el panel se
minimiza y el campo es la única superficie; «Confirmar» cierra.
*Ventajas:* un solo camino, explícito y reversible; resuelve la oclusión sin rediseñar la
hoja. *Inconvenientes:* un paso más en la acción más frecuente; hay que definir la
cancelación. *Coste:* medio.

**D · Desplazamiento automático al abrir la ventana.** Al aparecer la ventana, el campo se
desplaza para dejar visibles las criaturas válidas.
*Ventajas:* cambio mínimo, no toca la hoja, arregla los 6 casos de 0,00 inicial.
*Inconvenientes:* movimiento inesperado; no arregla 844×390 (cartas fuera del viewport,
hoja al 63,5 %); no arregla el emparejamiento a dos bandas de los bloqueos. *Coste:* bajo,
pero el que menos arregla.

**E · No hacer nada y documentar.** *Ventajas:* coste cero. *Inconvenientes:* deja el
descubrimiento al azar y los 36 px como deuda. *Coste:* cero.

**Recomendación.** C como comportamiento + B como representación dentro de ese modo, y A
sólo si se decide tocar la hoja. D no basta: con los números de §6, el emparejamiento de
bloqueos en teléfono sigue costando dos desplazamientos opuestos y ningún instante con las
dos cartas alcanzables. Antes de tocar nada: D4 (viewports) y D1/D2 (fixtures), porque sin
ellos no hay forma de demostrar que un cambio mejora lo que dice mejorar.

---

## §10 Qué no se ha hecho

- No se ha modificado ningún componente, estilo, texto ni contrato de UI.
- No se ha empezado UX-COMBAT: no hay superficies nuevas, sólo medición.
- No se ha tocado el motor, ni el pin, ni el toolchain, ni las dependencias.
- No se ha desplegado nada y la PR #94 sigue en *draft*.
- Las cuatro garantías previas siguen en pie: la especificación añadida no sustituye ni
  relaja ninguna prueba existente; publica sus números como avisos, no como aserciones de
  producto.

**Limitaciones verificadas**, para que nadie las confunda con resultados:

1. ~~La asignación de daño no se ha medido: no hay fixture.~~ **Cerrado en §11**: hay ocho
   fixtures nuevos y cuatro ventanas de daño reproducidas con el motor real.
2. ~~La vista del asiento que no declara no se ha medido.~~ **Cerrado en §12**: pares
   proyectados en las cuatro ventanas.
3. ~~La expresividad del reparto está acotada por el motor.~~ **Corregido en §13**: la
   restricción está en el generador de candidatas y en Mesa; el motor acepta otros repartos.
4. ~~Los seis viewports no son los de UX-DECISION.~~ **Cerrado en §14**: matriz canónica.
5. Los tiempos publicados son de una sola corrida en CI con ruido de runner; se citan como
   rangos, no como constantes.

El siguiente paso natural es resolver D1–D4 y repetir esta misma especificación antes de
elegir alternativa.

## §11 Fixtures de combate (D1)

Ocho fixtures nuevos en `crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs`, todos con
`GameScenario` + `GameRunner`, conducidos con las acciones reales del motor
(`advance_to_combat`, `declare_attackers`, `declare_blockers`, `combat_damage`,
`advance_to_phase`) y escritos con el mismo `write_runner_fixture` que ya existía. No se
fabrica ningún DTO, ninguna lista de acciones legales ni ninguna ventana: se conduce el
motor y se documenta **qué dejó vivo**. Si Phase no abre prompt, el fixture lo dice.

| Fixture | Mesa | Ventana que publica Phase |
| --- | --- | --- |
| `combat-multi-block` | 6/6 ataca; dos 3/3 bloquean | `AssignCombatDamage` en `CombatDamage`: `total_damage 6`, `blockers [{3, lethal_minimum 3}, {3, 3}]`, `assignment_modes ["Normal"]`, `trample null`, `attack_target Player(1)` |
| `combat-trample` | 6/6 con arrollar; un 2/2 bloquea | `AssignCombatDamage` en `CombatDamage`: `total 6`, un bloqueador con `lethal_minimum 2`, `trample "Standard"` |
| `combat-first-strike` | 2/2 con dañar primero; 2/2 bloquea | **Sin prompt**: `combat_damage()` atraviesa los dos subtramos y deja `Priority` en `EndCombat`. la bloqueadora queda en el cementerio y el atacante sigue en el campo, sin daño marcado — con daño simultáneo habrían muerto las dos |
| `combat-double-strike` | 2/2 con dañar dos veces; 5/5 bloquea | **Sin prompt**: mismo recorrido hasta `Priority` en `EndCombat`; la bloqueadora queda con 4 de daño marcado (2 + 2), que es lo que distingue dos subtramos de uno |
| `combat-menace` | 2/2 con amenaza; dos 2/2 esperan | `DeclareBlockers`: `block_requirements {atacante: {count 2, sources [atacante]}}`, `block_capacities {bloqueadora: 1}`, `valid_block_targets`, `valid_blocker_ids` |
| `combat-planeswalker` | 2/2 y un planeswalker rival | `DeclareAttackers` con `valid_attack_targets [{Player 1}, {Planeswalker 2}]`: Phase publica el planeswalker como destino legal |
| `combat-banding-blocker` | 2/2 y 2/2 con banding atacan; 3/3 con `ExtraBlockers` bloquea a los dos | `AssignBlockerDamage` en `CombatDamage`: `total_damage 3`, `attackers [a, b]` — **nunca se había reproducido en este pin** |
| `combat-end-of-combat` | 2/2 ataca, 1/1 bloquea, combate completo | `Priority` en la fase `EndCombat`: **sin prompt de orden**. Con criaturas vanilla no hay disparos que ordenar, y fabricar una habilidad de fin de combate sería inventar el escenario |

Lo que estos fixtures demuestran, y lo que no:

- **Tres de las cuatro ventanas de decisión de combate existen de verdad** y se alcanzan con
  reglas normales: declarar atacantes, declarar bloqueadoras, repartir el daño entre varias
  bloqueadoras y repartir el daño de una bloqueadora con banding. La cuarta
  (`AssignBlockerDamage`) no era una sospecha de código: es una ventana viva.
- **El prompt aparece por regla, no por escenario**: una bloqueadora única no abre
  `AssignCombatDamage` salvo que haya arrollar; varias bloqueadoras sí; dañar primero o dos
  veces no abre nada porque no hay ninguna elección que tomar.
- **No hay prompt de orden de bloqueadoras** y no es una carencia de Phase: *Foundations*
  (noviembre 2024) eliminó ese paso del juego. Lo que sí existe —y es lo que Mesa no deja
  elegir— es el **reparto** del daño (CR 510.1c/d), que es el tema de §13.
- **`OrderTriggers` en fin de combate no se ha reproducido**: haría falta una permanente
  impresa con un disparo de fin de combate; construir esa habilidad a mano sería fabricar el
  escenario, así que queda declarado como no medido en lugar de simulado.
- Los dos fixtures de daño llevan **una carta en cada mano** para que el par proyectado de
  §12 tenga información privada real que medir.

## §13 El reparto de daño (D3): cinco capas, medidas por separado

La pregunta no es «¿puede el jugador elegir el reparto?» sino **dónde** se pierde esa
capacidad. Se miden las cinco capas por separado, y cada una se prueba por su propio camino.

| # | Capa | Qué se midió | Resultado |
| --- | --- | --- | --- |
| 1 | Generador de candidatas | `legal_actions(state)` en el prompt | **1** candidata por ventana (`candidate_actions_exact` → un reparto letal-primero, más `AsThoughUnblocked` cuando aplica) |
| 2 | `GameAction` | El variante acepta un `assignments: Vec<(ObjectId, u32)>` completo, no un índice | Código: `types/actions.rs` |
| 3 | Validación del motor | Repartos legales e ilegales enviados con `GameRunner::act` | Ver tabla siguiente |
| 4 | Puente WASM | `submit()` deserializa `ActionRequest {actor, action}` y llama `apply_with_rejection(state, actor, action)`; no hay lista blanca por tipo de acción | El puente no restringe el reparto; el actor lo pone el cliente y el motor lo valida |
| 5 | Mesa | `DamageAssignment.svelte` | Nombra **sólo** las candidatas de Phase; si no hay ninguna, cae a `legal.actions.slice(0, 12)`. No hay control para editar cifras |

### Capa 3 · lo que el motor acepta (medido)

`AssignBlockerDamage` (banding, potencia 3, dos atacantes):

| Reparto | Aceptado | Respuesta del motor |
| --- | --- | --- |
| 2 + 1 | sí | — |
| 1 + 2 | sí | — |
| 3 + 0 | sí | — |
| 1 + 1 | no | `Blocker ObjectId(5) damage assignment total 2 != combat power 3` |
| 3 + 3 | no | `Blocker ObjectId(5) damage assignment total 6 != combat power 3` |

`AssignCombatDamage` (6/6 atacante, dos 3/3 bloqueadoras). La única candidata que publica
el generador es `3 + 3`:

| Reparto | ¿Aceptado? | Daño marcado resultante | Respuesta del motor |
| --- | --- | --- | --- |
| 3 + 3 (la candidata) | sí | las dos mueren | — |
| 4 + 2 | sí | la primera muere, la segunda sobrevive con 2 | — |
| 6 + 0 | sí | la primera muere, la segunda intacta | — |
| 2 + 4 | sí | la primera sobrevive con 2, la segunda muere | — |
| 5 + 1 | sí | la primera muere, la segunda sobrevive con 1 | — |
| 3 + 2 (suma 5) | no | — | `Damage assignment total 5 != expected 6` |
| 3 a una bloqueadora que no lo es | no | — | `ObjectId(9999) is not a blocker of attacker ObjectId(1)` |

Dos cosas que esta tabla cambia respecto de lo que la auditoría suponía:

1. El motor **no** enumera repartos, pero tampoco impone uno: acepta cualquier partición de
   la fuerza entre las bloqueadoras de ese atacante.
2. **No exige el mínimo letal primero** (2 + 4 y 5 + 1 se aceptan). Es coherente con el
   cambio de *Foundations*: el jugador reparte el daño como quiera entre las bloqueadoras,
   sin orden previo que respetar. El `lethal_minimum` del prompt es una pista del generador
   para su candidata codiciosa, no una restricción del motor.

**Lectura.** El motor **no** impone un reparto: impone las reglas del reparto (suma exacta,
mínimo letal antes de pasar a la siguiente bloqueadora, y en banding la suma igual a la
fuerza). Los repartos legales que el jugador podría elegir existen y el motor los acepta;
lo que no existe es un camino para **enunciarlos** desde la interfaz, porque (1) el generador
publica uno solo y (5) Mesa pinta exactamente lo que publica el generador.

**Consecuencia para el producto.** Esto no exige cambios en Phase. Exige decidir si Mesa
ofrece un editor de reparto validado por el motor —con los mínimos letales que el propio
prompt publica en `blockers[].lethal_minimum`, nunca cifras calculadas en TypeScript— o si
se mantiene la única candidata y se declara explícitamente que el reparto lo propone el
motor. La recomendación está en la propuesta (§7 C y §8).

## §12 Autoridad por asiento (D2): el mismo estado visto desde los dos asientos

Cada una de las cinco ventanas se abre **dos veces** con el mismo estado: la proyección sin
`viewer` (la que Phase produce sola, es decir el asiento autorizado) y la gemela que fija
`viewer` al otro asiento. Ese campo existe sólo en el build `e2e-scenarios` del puente: es
una herramienta de evidencia, no un mecanismo de producto. La diferencia entre las dos mesas
es exactamente la perspectiva.

Método, en este orden y sin mezclar: (1) se lee la geometría y los controles; (2) se pulsa
el botón primario —o, si la ventana no tiene uno, el primer control habilitado del panel—;
(3) se compara `data-actions-applied` antes y después y se recoge el aviso de error.

| Ventana | Asiento | `viewer` | Botones / habilitados | Primario | Motor avanzó | Rechazo |
| --- | --- | --- | --- | --- | --- | --- |
| DeclareAttackers | decide | 0 | 9 / 9 | «No atacar» | sí | no |
| DeclareAttackers | ajeno | 1 | 5 / 5 | «No atacar» | **no** | **sí** |
| DeclareBlockers | decide | 1 | 7 / 7 | «No bloquear» | sí | no |
| DeclareBlockers | ajeno | 0 | 5 / 5 | «No bloquear» | **no** | **sí** |
| AssignCombatDamage (varias bloqueadoras) | decide | 0 | 6 / 6 | — (no hay) | sí | no |
| AssignCombatDamage (varias bloqueadoras) | ajeno | 1 | 4 / 4 | — (no hay) | no | no |
| AssignCombatDamage (arrollar) | decide | 0 | 6 / 6 | — (no hay) | sí | no |
| AssignCombatDamage (arrollar) | ajeno | 1 | 4 / 4 | — (no hay) | no | no |
| AssignBlockerDamage (banding) | decide | 0 | 6 / 6 | — (no hay) | sí | no |
| AssignBlockerDamage (banding) | ajeno | 1 | 4 / 4 | — (no hay) | no | no |

Lo que esto demuestra, y lo que no:

1. **La proyección por asiento funciona**: en las diez filas el `viewer` publicado es el del
   fixture, y el conjunto de acciones legales cambia con él (9 frente a 5 botones, 7 frente
   a 5, 6 frente a 4). No hay ni un caso de «mismo panel para los dos asientos».
2. **El defecto de autoridad es real y reproducible, y está acotado**: en las **dos** ventanas de declaración el
   asiento ajeno recibe un botón primario **habilitado** con la misma etiqueta que el
   asiento que decide («No atacar», «No bloquear»), lo pulsa, y **el motor rechaza** con un
   aviso visible. No es una fuga de reglas —Phase decide y rechaza— pero sí un control
   ofrecido sin autoridad: fricción garantizada para el jugador que toca algo que no puede
   hacer. Coincide con lo previsto: los prompts de combate no están en `SEAT_SCOPED_ACTIONS`.
3. **Las ventanas de daño no tienen botón primario**: `[data-decision-primary]` no existe en
   `AssignCombatDamage` ni en `AssignBlockerDamage`; la única vía es la lista de candidatas
   del panel, es decir la que §13 mide: una sola opción. Pulsando el primer control
   habilitado, el asiento que decide **sí** avanza el motor (su candidata se llama «3 a 3/3
   Vanilla, 3 a 3/3 Vanilla», «2 a 2/2 Vanilla, 4 de exceso a Jugador 2», «3 a 2/2
   Vanilla») y el asiento ajeno **no**: sus cuatro botones son de automatización explícita
   de Phase («Estándar», «Phase decide qué ventanas…»), no acciones de la ventana, y
   pulsarlos no mueve el motor. **Aquí no hay fuga de autoridad**: el reparto no se le
   ofrece al asiento que no decide.
4. **Privacidad**: la región de mano dibuja una sola mano, la del visor, y las dos
   proyecciones de los fixtures de daño —que llevan una carta en cada mano— enseñan una
   carta cada una. Ninguna superficie publica la mano del otro asiento, y el registro no
   nombra cartas que el visor no deba ver.
5. **Un dato que no se repite igual en dos corridas idénticas**: al pulsar el primer
   control habilitado del asiento ajeno en las ventanas de daño, el motor avanzó **1** vez
   en la última corrida y **0** en la anterior. Ese control es de automatización de Phase
   (`SetAutoPass`), no una acción de combate: el reparto nunca se le ofrece al asiento
   ajeno. Se publica el rango, no una constante, y se deja anotado que la automatización
   acepta pulsaciones de cualquier asiento — es una cuestión aparte, ya existente, que este
   reconocimiento no abre.
6. **Lo que no se demuestra**: que la autoridad del asiento ajeno esté *certificada*. Se
   demuestra que el motor la aplica y que la interfaz no la respeta en las ventanas de
   declaración. Corregir la interfaz es trabajo de UX-COMBAT-DECLARATION, no de este
   reconocimiento.

## §14 Matriz de viewports canónicos (D4)

Conjunto fijado: **320×844, 375×812, 390×844, 768×1024, 844×390, 1280×720, 1440×900,
1920×1080**. Las tres ventanas de daño se recorren enteras; las de declaración siguen en la
matriz histórica de `ux-combat-recon.spec.ts`, que no se reescribe.

`panel` = fracción del alto de pantalla que ocupa el panel de decisión; `mín` = lado menor
del botón más pequeño del panel, en píxeles; `campo` = peor fracción alcanzable de una carta
del campo propio al abrir (0.00 = ninguna carta alcanzable, `na` = ninguna carta con muestras
dentro del viewport).

| Viewport | panel (D1/D2/D3) | mín (D1/D2/D3) | campo propio (D1/D2/D3) |
| --- | --- | --- | --- |
| 320×844 | 0.410 / 0.397 / 0.375 | 32 / 44 / 32 | 0.00 / 0.00 / 0.00 |
| 375×812 | 0.401 / 0.364 / 0.390 | 32 / 32 / 32 | 0.00 / 0.00 / 0.00 |
| 390×844 | 0.385 / 0.350 / 0.375 | 32 / 32 / 32 | 0.00 / 0.00 / 0.00 |
| 768×1024 | 0.280 / 0.280 / 0.280 | 32 / 32 / 32 | 0.00 / 0.80 / 0.00 |
| 844×390 | 0.635 / 0.635 / 0.635 | 32 / 32 / 32 | na / na / na |
| 1280×720 | 0.468 / 0.452 / 0.426 | 32 / 44 / 32 | 0.40 / 1.00 / 0.40 |
| 1440×900 | 0.374 / 0.361 / 0.341 | 32 / 44 / 32 | 1.00 / 1.00 / 1.00 |
| 1920×1080 | 0.261 / 0.261 / 0.261 | 32 / 32 / 32 | 0.00 / 0.20 / 0.00 |

Lectura y excepciones, que se documentan en vez de promediarse:

- **32 px es el botón típico de las ventanas de daño** en 21 de las 24 combinaciones: por
  debajo del mínimo de 44 px de D6. Los 44 px aparecen sólo en la ventana de arrollar y sólo
  en 320×844, 1280×720 y 1440×900 —no en los tres tamaños pequeños ni en el resto—, lo que
  sugiere que el tamaño depende del texto de la candidata y de cómo parte la línea, no de
  una regla de diseño.
- **844×390 es el peor caso de la matriz**: el panel ocupa el 63.5 % del alto y no queda ni
  una carta del campo propio con muestras dentro del viewport (`na`). Es el mismo 0.635 de
  la auditoría aprobada, ahora medido también en las tres ventanas de daño.
- **1920×1080 no es «mejor» que 1440×900**: con más píxeles, el campo propio vuelve a 0.00
  (D1 y D3) porque el tablero queda fuera de alcance en todos los puntos muestreados. No se
  interpreta: se deja como excepción medida y se comprueba en la misión de implementación.
- **El campo rival siempre es alcanzable** (1.00 en las ocho filas que tienen campo rival; las
  dos de `declare-attackers` no tienen permanentes rivales y quedan en `na`):
  el problema no es el tamaño de la pantalla sino la posición y la ocultación del campo
  propio bajo el panel.
- **Desbordamiento horizontal 0 px** en las 54 lecturas.
- La infraestructura no se ha reescrito: `ux-combat-recon.spec.ts` conserva sus seis
  viewports históricos y esta matriz vive en `ux-combat-windows.spec.ts`.
