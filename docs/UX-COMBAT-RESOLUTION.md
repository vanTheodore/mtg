# UX-COMBAT-RESOLUTION 1.0 / 1.1 — resolución del daño de combate

Entrega sobre `main` certificado (`ce0511ef`, pin Phase `3a8a5db3`, 0.139.0, wire 19),
independiente de UP-141 y **sin fusionar**. Sustituye la lista de candidatos de
`AssignCombatDamage`/`AssignBlockerDamage` por un editor propio que habla el
contrato exacto del pin.

La dirección es la misma que en UX-COMBAT-DECLARATION 1.2: **el motor conserva la
autoridad y la interfaz sólo publica lo que ya sabe**. Aquí se añade una regla
más estricta, porque este reparto tiene aritmética: la interfaz **valida forma y
suma**, nunca reglas generales de Magic.

---

## 1. Qué cambia y qué no

| Antes (`DamageAssignment.svelte`, 152 líneas) | Ahora |
| --- | --- |
| Nombraba los repartos que Phase publicaba en `legal.actions` | Editor con filas por destino publicado, ± , entrada numérica, atajos y confirmación |
| No dejaba repartir a mano | Reparto libre, sin orden letal obligatorio (Foundations 2024) |
| No distinguía «total ausente» de «cero explícito» | `normalTotal: number \| null`; `0` es un total válido y se confirma vacío |
| No mostraba mínimo letal por bloqueadora | Se muestra por fila (`faltan 2 (mínimo 2)`), sin imponer orden |
| Arrollar/planeswalker/bloqueadora: mismo texto | Semántica propia por ventana y por modo |
| Ratón únicamente | Ratón, teclado y táctil con objetivos ≥ 44 px |

Lo que **no** cambia: la autoridad (`player` publicado), la lista de destinos
(`blockers`/`attackers`), el total (`combat_damage_normal_total`) y el veredicto
final son de Phase. La interfaz no reconstruye capas, habilidades, daño efectivo
ni reglas generales.

## 2. Lo que el pin publica (medido, no supuesto)

Leído del motor real (`static/wasm-e2e/mtg_engine_wasm_e2e.wasm`, mismo pin que
`engine:verify`), ventana a ventana:

```jsonc
// WaitingFor::AssignCombatDamage
{ "player": 0, "attacker_id": 1, "total_damage": 2,
  "blockers": [{ "blocker_id": 2, "lethal_minimum": 3 },
               { "blocker_id": 101, "lethal_minimum": 3 }],
  "trample": null, "defending_player": 1,
  "attack_target": { "type": "Player", "data": 1 },
  "assignment_modes": ["Normal"] }

// derived_views
{ "waiting_for_identity": "1902c85f…",
  "combat_damage_normal_total": 2,
  "combat_damage_suggestion": { "assignments": [[2,2],[101,0]],
                                "trample_damage": 0, "controller_damage": 0 } }
```

Hechos que el modelo usa y que se verificaron ejecutando el motor:

1. `total_damage` conserva la **fuerza** del atacante; el total que el reparto
   normal debe sumar lo publica `combat_damage_normal_total`, que puede ser `0`
   (atacante bloqueado cuyas bloqueadoras abandonaron el combate).
2. `lethal_minimum` es por bloqueadora y ya descuenta el daño marcado (CR 510.1e).
3. `assignment_modes` es la lista de modos; sin publicar, el único verificable es
   `Normal`.
4. `combat_damage_suggestion` es del motor y viene ya sumada; nunca se aplica
   sola.
5. `AssignBlockerDamage` no tiene arrollar, ni mínimo letal, ni planeswalker: su
   acción es `{ assignments }` y su total es la fuerza publicada.

## 3. Modelo de dominio — `src/lib/game/resolution.ts`

Un solo módulo, en la línea de `combat.ts`: proyecta, edita, valida forma y
aritmética, traduce y protege.

- `projectDamageWindow(snapshot)` → `DamageWindow` con identidad
  (`waiting_for_identity`), actor, fuente, modos, destinos publicados, total
  normal (**`null` = ausente**, nunca 0 por defecto), potencia publicada, arrollar,
  objetivo y sugerencia. Devuelve `null` para cualquier otra ventana.
- `createDraft` / `setAmount` / `bumpAmount` / `clearRow` / `clearAll` /
  `setMode` / `applyLethalMinimums` / `assignRemainder` / `applySuggestion`:
  operaciones puras sobre un borrador; **ninguna envía nada**.
- `draftIssues` … `canConfirm`: sólo forma, aritmética y condiciones explícitas
  del contrato —
  `no-total`, `negative`, `not-integer`, `unknown-destination`, `over-total`,
  `under-total`, `trample-without-keyword`, `trample-over-lethal`,
  `controller-without-target`, `mode-unavailable`.
- `toGameAction(window, draft)` traduce al `GameAction` exacto del pin y devuelve
  `null` si el borrador no puede confirmarse (no se inventa una acción a medias):
  `Normal` → `{ mode, assignments, trample_damage, controller_damage }`;
  `AsThoughUnblocked` → `{ mode, assignments: [], trample_damage: 0, controller_damage: 0 }`;
  bloqueadora → `{ assignments }`.
- `damageAuthority`, `damageWindowAnchor`, `damageWindowStatus`,
  `damageAssignmentGuard`, `damageBoundaryRefusal`: la doctrina de DECLARATION 1.2
  aplicada a esta ventana.

Decisiones explícitas:

- **Sin orden letal obligatorio.** Con arrollar sí se exige cubrir el mínimo de
  cada bloqueadora antes del exceso (CR 702.19b); sin arrollar no se exige nada
  más que sumar el total.
- **Cero es un total.** `0` publicado se confirma con reparto vacío; ausente no
  se interpreta como cero (la ventana queda sin confirmación por aritmética).
- **`AsThoughUnblocked` no tiene filas**: se responde vacío, y cambiar a ese modo
  limpia el borrador sin enviar nada.
- **Ningún destino inventado**: si una bloqueadora abandonó el combate no está en
  `blockers` y no aparece.

## 4. Editor — `DamageAssignment.svelte`

Hoja compacta dentro del panel de decisión, coherente con COMBAT-DECLARATION:

- cabecera con la fuente y el total publicado;
- grupos de radios para los modos (sólo si Phase ofrece más de uno);
- una fila por destino: nombre, estado (`letal (mínimo 2)` / `faltan 2 (mínimo 2)`),
  `−`, entrada numérica, `+`, `Limpiar`;
- fila de exceso de arrollar sólo si `trample !== null`; fila de controlador sólo
  con `attack_target.type === "Planeswalker"`;
- atajos que **escriben el borrador**: `Mínimo letal`, `Asignar resto`,
  `Resto a arrollar`, `Sugerencia del motor` (sólo si encaja con la ventana),
  `Limpiar reparto`;
- pie fijo (`position: sticky`) con el **restante siempre visible** y la
  confirmación; mensajes de impedimento y el aviso de Phase;
- un asiento que no decide ve un aviso y **no ve el editor**.

A11Y-1: grupos con etiqueta (`aria-labelledby` de fila), entradas numéricas
semánticas con `aria-label` destino+cantidad y `aria-describedby` al estado de la
fila, modos como radios en `fieldset`, estados por **texto** y no sólo por color,
restante anunciado con retardo (400 ms, `aria-live="polite"` en un nodo oculto)
para no saturar al escribir, objetivos ≥ 44 px, `prefers-reduced-motion` sin
transiciones y **ningún atajo global**: mientras el foco está en la hoja, las
teclas son de la hoja.

## 5. Garantías de sesión (`session.svelte.ts`)

- El borrador se liga a la **identidad** de la ventana (`waiting_for_identity`),
  no sólo a su tipo.
- `submitDamageAssignment(window, draft)`:
  1. rechaza localmente si el asiento no es el publicado, si la identidad cambió
     o si esa identidad ya se confirmó (`duplicate_confirmation`);
  2. encola con `expectedSnapshot` (asiento, revisión, ventana, partida): la
     comprobación se repite **en el límite de envío** (`damageBoundaryRefusal`);
  3. un rechazo del motor **conserva el borrador** y deja el mensaje; un envío
     aceptado fija la identidad confirmada y cualquier avance de revisión la
     limpia;
  4. no inventa `undo`: lo que Phase aplica es lo que queda.
- `clearDamageDraft()` no sobrevive a un cambio de partida/asiento: `apply()`
  limpia la identidad confirmada en cada avance del snapshot.

## 6. Evidencia por nivel

Cuatro niveles, sin mezclarlos (motor certificado ≠ interacción certificada):

| Nivel | Qué acredita | Dónde |
| --- | --- | --- |
| **Contrato** | Phase publica lo que el modelo lee | `scripts/derive-damage-resolution-fixtures.ts` (motor real, afirmaciones 1–8 antes de escribir) |
| **Modelo** | Forma, aritmética, modos, sugerencia e identidad | `src/lib/game/__tests__/resolution.test.ts` (33 pruebas, 83 expectativas) |
| **Acción aceptada** | El `GameAction` que sale es el que el motor aplica | `tests/e2e/ux-combat-resolution.spec.ts` (filas `engine`, CI, fixtures canónicas) |
| **Interacción real** | Ratón/teclado/táctil, geometría, axe | `tests/e2e/ux-combat-resolution.spec.ts` (8 viewports, `sub44 === 0`, `overflow ≤ 1`, Tab hasta confirmar, `tap()`, axe 0 graves) |

### RC-1 · contrato leído, no supuesto

`bun scripts/derive-damage-resolution-fixtures.ts` juega acciones reales
(`DeclareBlockers` + dos `PassPriority`) hasta la ventana y **afirma antes de
escribir**: tipo, `waiting_for_identity`, actor, destinos exactos, total
publicado (incluido `0` explícito), `trample`, modos, coherencia de **todas** las
acciones legales de daño (misma fuente, destinos publicados, suma ≤ total) y que
la sugerencia del motor encaja. Si algo falla, no se escribe nada y sale con
código 1. `--check` re-deriva y compara byte a byte.

Salida medida en este entorno (`combat-decl-two-blockers`, total 2, dos
bloqueadoras de mínimo 3, sugerencia `[[2,2],[101,0]]`).

**Límite declarado**: el ABI sólo expone el estado **proyectado** para un asiento
y ese estado no vuelve a entrar por `InitRequest`/`ScenarioInitRequest` (le faltan
campos que la proyección oculta, p. ej. `mana`). Por eso el script produce
evidencia (`.cache/combat-resolution`), **no** una fixture reiniciable:
las fixtures de estado las escribe el generador Rust, que sí parte del estado
completo.

### RC-2 · modelo

`resolution.test.ts`: proyección (modos, total ausente vs cero, destinos
publicados, sugerencia), reparto libre y no letal, ± acotado, suma incompleta y
suma excedida, mínimo letal, asignar resto, arrollar con y sin umbral,
controlador sólo con planeswalker, bloqueadora (sin arrollar ni mínimo), total
cero, identidad/asiento/duplicado y límite de envío.

### RC-3 · interfaz

Medido en 8 viewports (320×844 … 1920×1080): `sub44 === 0`, `overflow ≤ 1`,
`position: sticky` en el pie, Tab desde la última fila hasta la confirmación,
`tap()` sobre `Limpiar reparto`, axe sin violaciones graves y `transition: 0s`
con movimiento reducido.

### RC-4 · acción aceptada e interacción con el motor

Ejecutado en Chromium real contra las fixtures canónicas del generador Rust
(`Mesa CI` **47063153589**, shard `browser (2)`); evidencia publicada como
anotaciones del job, no como un contador:

| Caso | Ventana de entrada | Reparto enviado | Respuesta de Phase | Tiempo hasta respuesta visible |
| --- | --- | --- | --- | --- |
| `combat-multi-block` | `AssignCombatDamage` (total 6, 2 bloqueadoras de mínimo 3) | `[[2,3],[3,3]]` | **aceptada**: `actions_applied` 2→3, ventana → `Priority`, registro con daño | 171 ms |
| `combat-trample` | `AssignCombatDamage` (total 6, 1 bloqueadora, arrollar) | `[[2,2]]` + `4` de exceso | **aceptada**: 2→3, → `Priority` | 95 ms |
| `combat-banding-blocker` | `AssignBlockerDamage` (total 3, 2 atacantes) | `[[1,3],[2,0]]` | **aceptada**: 2→3, → `Priority` | 112 ms |
| `combat-multi-block-away` | `AssignCombatDamage` vista por el asiento que no decide | — | editor oculto, aviso «pertenece a otro asiento» | — |

Antes de cada envío, el mismo caso comprobó el **impedimento local**: con un
punto asignado y cinco sin repartir la confirmación estaba deshabilitada, y en
`combat-trample` el exceso sin cubrir el mínimo letal produjo
`Faltan 5 de daño por repartir.` y
`Con arrollar, cada bloqueadora debe recibir al menos su mínimo letal antes del
exceso.` sin que Phase llegase a recibir nada.

**Lo que no quedó cubierto en este intento** (el estado lo dice, no se supone):

- `combat-first-strike` y `combat-double-strike` abren en `Priority/EndCombat`,
  no en una ventana de reparto: la fila se publica como «sin ventana» y no
  certifica nada de la hoja.
- `combat-planeswalker` abre `DeclareAttackers`; el reparto sobre planeswalker
  sigue sin tablero propio.
- Total normal `0` (bloqueadoras que abandonaron el combate) y la reanudación
  tras pausa de reemplazo (wire 19) no tienen fixture en este pin.

En local, sin esas fixtures, los seis casos se publican como `pending` con el
motivo y la suite **falla en CI si falta la fixture** (`requireFixture`).

## 6-bis. Historial de intentos de CI (no se oculta)

1. `Mesa CI` **47057486035** — **falló**: tres aserciones de esta suite y una
   prueba del laboratorio que todavía afirmaba la lista de candidatos eliminada
   (`ux-lab.spec.ts`). Causas: el clic por coordenadas no desplazaba el panel
   hasta el control, y la certificación no usaba la sugerencia del motor antes
   de los atajos.
2. Correcciones: `clickAt` con `scrollIntoViewIfNeeded` + hit-test
   (`elementFromPoint`), sugerencia del motor como primer relleno, la prueba del
   laboratorio reescrita sobre el contrato nuevo, y un solo aviso de geometría
   para no perder las anotaciones del motor por el recorte de GitHub.
3. `Mesa CI` **47060026711** — **verde** (15/15).
4. `Mesa CI` **47063153589** — **falló** por una prueba ajena a esta entrega
   (`arena-card-tools-reachability.spec.ts`, herramienta de mano fuera del
   scrollport), que estaba verde en el intento anterior. De ahí salen las
   evidencias de RC-4 de este documento.
5. El relanzamiento de ese intento quedó **`cancelled`** al empujar la
   documentación que lo cita (47065514411 lo sustituyó): no se contabiliza como
   verde.
6. `Mesa CI` **47065514411** — **verde** (15/15) sobre este árbol.
7. `Mesa CI` **47168829945** (1.1) — **falló**: ocho aserciones de la escena del
   laboratorio y una del laboratorio (`ux-lab`) porque la escena `/ux?scene=damage`
   seguía publicando el contrato de 1.0 (`assignment_modes: []`,
   `trample: "Normal"`, sin `combat_damage_normal_total`), y un caso de
   `AssignBlockerDamage` con «fallo Playwright» sin causa visible. Aun así, el job
   de fixtures pasó: los escenarios nuevos de arrollar sobre planeswalkers y del
   modo alternativo se ejecutaron contra Phase.
8. `Mesa CI` **47172587991** — **falló** sólo en `daño de bloqueadora`: el reparto
   llegaba a confirmable (total 3, restante 0) y el clic por coordenadas no salía.
9. `Mesa CI` **47174747122** — **falló** en el mismo caso, ahora con la sonda
   publicada: el punto central de la confirmación estaba tapado por
   `HEADER.zone-head` («Tu mano · Jugador 1»). Es el hallazgo que la misión pedía:
   llegar con `scrollIntoViewIfNeeded` no es estar alcanzable.
10. Corrección: `clickAt` comprueba `elementFromPoint`, y si el punto no es el
    control centra el control en su contenedor y repite **una** vez; el hit-test
    no se relaja. El caso de la bloqueadora publica sonda, pasos y motivo del clic
    en un solo aviso.
11. `Mesa CI` **47178400955** — **verde (15/15)** sobre `8f9873e`, con las
    evidencias de §9.4.
12. `Mesa CI` **47181429941** — **verde (15/15)** sobre `531b25f`, el HEAD
    documental que fija estas cifras.

## 7. Gates preservados (cifras de 1.0; las de 1.1 están en §9.J)

`bun test src/lib` 997 pruebas / 0 fallos · `bun run check` 0 errores ·
`engine:verify` 6/6 · UX-PRIORITY, UX-DECISION, UX-STACK, UX-TARGETING y
UX-COMBAT-DECLARATION 1.2 sin tocar · fixtures canónicas intactas · sin
dependencias nuevas, sin React, sin actualizar Phase · Chromium completo con los
escenarios de DECLARATION 1.2 conservados.

## 8. Deuda declarada (no verde)

1. RC-4 y las 16 certificaciones de la propuesta §H: sólo se ejecutan donde
   existen las fixtures (CI). Faltan tableros canónicos para **total 0**
   (bloqueadoras que abandonaron el combate), **pausa de reemplazo wire 19** y
   **reparto sobre planeswalker** (`combat-planeswalker` abre `DeclareAttackers`).
2. El exceso de arrollar se bloquea localmente cuando queda una bloqueadora por
   debajo de su mínimo; el motor sigue siendo la autoridad y puede aceptar
   repartos que la interfaz no ofrece (no se certificó el caso inverso).
3. El pie usa `position: sticky`; con la hoja dentro de una página que desplaza
   (laboratorio) el botón sólo queda a la vista al entrar en la hoja. En el panel
   de decisión real el contenedor es propio.
4. No se tocó el registro de la partida ni la pila: las transiciones posteriores
   (daño, muertes, disparos) se leen, no se rediseñan.

## 9. RESOLUTION 1.1 — completitud del contrato e integridad de la interacción

La versión 1.0 certificó que la hoja mueve el reparto correcto en las ventanas
que ya existían. 1.1 cierra los huecos que 1.0 dejó por escrito en §8, con el
mismo principio: **la interfaz no calcula reglas, lee lo que Phase publica**.

### §A · Total publicado, cero y ausente

`publishedDamageTotal()` dejó de tener respaldo. Antes devolvía
`data.total_damage ?? 0` cuando el pin no publicaba el derivado; eso mezclaba
tres cosas distintas. Ahora:

| Estado | Origen | Efecto en el editor |
| --- | --- | --- |
| Total normal **positivo** | `derived.combat_damage_normal_total` | se confirma contra ese número |
| Total normal **cero** | el mismo campo, con `0` | reparto vacío confirmable; el cero **no** es «ausente» |
| Total normal **ausente** | el campo falta o no es número | `no-total`: no se confirma por aritmética propia |
| Fuerza publicada | `data.total_damage` | se muestra como fuerza; **nunca** sustituye al total |
| Total propio de `AssignBlockerDamage` | `data.total_damage` de esa ventana | total de la bloqueadora, sin dimensión de arrollar |

Regresiones: `combat.test.ts` (el número de Phase manda, también 0; sin número
no se interpreta) y `resolution.test.ts` §A, que prueba **`AssignCombatDamage`
sin el campo derivado** —no sólo `AssignBlockerDamage`, que tiene otro total—.

### §B · Arrollar tipado y destinos efectivos

`TrampleKind` del pin (`Standard` / `OverPlaneswalkers`) se conserva en la
ventana junto con `pw_loyalty`, `pw_controller`, el destino **vivo** publicado en
`derived.attack_targets` y el destino declarado en el prompt. Con eso:

1. el destino del exceso sale de `resolve_damage_target`: jugador, planeswalker
   o **battle** —un battle es un permanente y nunca se etiqueta como jugador—;
2. si el atacante ya no apunta a nada, no hay exceso: la única excepción es
   `OverPlaneswalkers` sobre un planeswalker, que conserva al jugador defensor
   (CR 702.19e); no se inventa destinatario;
3. atacar un planeswalker **no** basta para ofrecer el controlador: se exigen
   `OverPlaneswalkers`, planeswalker declarado, controlador publicado y lealtad
   publicada;
4. el derrame exige cubrir antes la lealtad publicada;
5. el mínimo letal de cada bloqueadora sólo condiciona el exceso
   (CR 702.19b), sin imponer orden (Foundations 2024).

### §C · Ancla original del borrador

`beginDamageDraft()` captura el ancla **al crear el borrador** —partida, asiento,
actor publicado, revisión, tipo de ventana e identidad— y esa ancla viaja hasta
el límite de envío. `submitDamageAssignment()` ya no construye el ancla con el
snapshot del momento: detecta cambio de partida, de asiento, de tipo de ventana,
de revisión y de identidad aunque `waiting_for_identity` coincida. Un reparto en
vuelo no se duplica.

Pruebas de **ciclo de sesión** (`damage-session.test.ts`): importa la clase
`GameSession` real con un `EngineClient` falso y ejecuta el flujo de producción —
doble confirmación antes de la primera respuesta, borrador de ventana anterior,
otra ventana del mismo tipo, cambio de partida con identidad coincidente, cambio
de asiento, rechazo real que conserva el borrador y se corrige, y respuesta
aceptada seguida de una asignación nueva.

### §D · La sugerencia pasa por el mismo predicado

`draftFromSuggestion()` convierte la sugerencia en un borrador con la misma
forma que el manual (destinos publicados, enteros no negativos, sin duplicados) y
`suggestionFits()` lo pasa por **el mismo** `draftIssues` que usa el editor. Se
rechazan destinos desconocidos o repetidos, importes inválidos, sumas de otra
ventana, exceso sin arrollar y controlador no permitido. Si no hay sugerencia
válida, el editor manual sigue disponible; la sugerencia nunca confirma.

### §E · Escenarios canónicos añadidos (`e2e_scenarios.rs`)

`ux_combat_resolution_fixtures()` produce y **afirma** antes de serializar:

| Fixture | Ventana | Hecho afirmado |
| --- | --- | --- |
| `resolution-trample-planeswalker` | `AssignCombatDamage` | `trample: "Standard"`, sin `pw_loyalty` ni `pw_controller`; el exceso va al planeswalker (lealtad 6→2) y el controlador se rechaza |
| `resolution-over-planeswalkers` | `AssignCombatDamage` | `trample: "OverPlaneswalkers"`, `pw_loyalty: 3`, `pw_controller: P1`; derrame sin cubrir lealtad rechazado; `3+1` aceptado y P1 pierde 1 vida |
| `resolution-as-though-unblocked` | `AssignCombatDamage` | modos `Normal` y `AsThoughUnblocked`; el modo alternativo se ejecuta y hace 7 al defensor |
| `resolution-zero-total` (probe, sin fixture) | proyección | con la ventana sin bloqueadoras, Phase publica `0` y no la fuerza |

Los doce casos de la misión se cubren así: reparto libre 6+0 / 4+2 y no letal
(probes existentes de `ux_combat_damage_probe` + editor en Chromium), total cero
(§A en modelo, proyección en Rust: **la partida no abre esa ventana**, porque
`power == 0` se salta y un atacante bloqueado sin bloqueadoras no es
interactivo), `AsThoughUnblocked`, cambio de modo sin despacho, arrollar normal
sobre planeswalker y `OverPlaneswalkers` con y sin lealtad cubierta. El destino
que abandonó el combate y la pausa de reemplazo wire 19 no se pueden producir
desde una partida en este pin: quedan como deuda declarada, con la regla leída en
el código del motor y cubierta por el modelo.

### §F · Rechazos y corrección

`damageNotice` muestra el rechazo tal cual; el editor conserva el borrador, el
ancla sigue viva y la corrección se reenvía (probado en sesión: segundo envío con
otro reparto, aceptado). La hoja anuncia éxito **sólo** cuando el despacho
devuelve `accepted`. No se añadió ningún «deshacer»: una acción aplicada no se
revierte desde el editor.

### §G · Interacción y geometría sobre una partida real

`partida real: geometría y alcance en los ocho viewports` abre
`combat-multi-block` y, en cada viewport, mide intersección real con viewport y
scrollport, `elementFromPoint` sobre la confirmación, `position` del pie, que la
confirmación siga alcanzable **tras desplazar** la lista, objetivos < 44 px,
desbordamiento horizontal y el desplazamiento que introduce
`scrollIntoViewIfNeeded` (se registra, no se da por hecho).

### §H · Refinamiento visual acotado

Cada destino muestra nombre, estadísticas cuando existen y su mínimo letal; el
importe es la cifra dominante de la fila; «Resto a …» nombra el destino; el
controlador aparece con la lealtad que hay que cubrir; los mensajes no dicen
«faltan -2» (el exceso se informa como «Te pasas por N»); cuando no hay destino
vivo no se afirma que el daño llegará al defensor, se dice que Phase no publica
destino. La hoja no se rediseñó.

### §I · TECH-CI

`scripts/derive-damage-resolution-fixtures.ts` escribe en
`.cache/combat-resolution/` y **no** participa en los gates ni genera fixtures
canónicas: es evidencia diagnóstica declarada. `engine:verify` reconcilia el
histórico «6/6» con lo que el script hace hoy: recorre **cinco** árboles
vendorizados (`crates/phase-engine/src`, `phase-ast/src`, `phase-ast/data`,
`phase-parser/src`, `phase-engine/data`) y añade una comprobación de cabecera con
el commit del pin; la suma es la que se contaba como 6. No hay una sexta
comprobación oculta ni una cacheada: el script recalcula cada sha256 en cada
ejecución. No se cachean artefactos del generador TS.

### §J · Gates con este árbol

`bun test src/lib` **1012** pruebas / 0 fallos (antes 997: +39 del modelo y +9 de
ciclo de sesión menos duplicados) · `bun run check` 0 errores / 2 avisos
preexistentes · `engine:verify` 6/6 · superficies DECLARATION, TARGETING, STACK,
PRIORITY, DECISION y las diez selecciones Phase sin cambios · sin dependencias
nuevas, sin actualizar Phase.

### §9.4 · Evidencia ejecutada en CI (`Mesa CI` 47178400955, verde 15/15)

| Caso | Ventana | Reparto enviado | Respuesta de Phase |
| --- | --- | --- | --- |
| `resolution-over-planeswalkers` | `AssignCombatDamage` (`OverPlaneswalkers`, lealtad 3, controlador P1) | `[[2,2]]` + `trample 3` + `controller 1` | **aceptada** (`actions_applied` 2→3, ventana → `Priority`); antes, `trample 1 + controller 3` quedó como impedimento local: «Debes cubrir la lealtad publicada (3)…» |
| `resolution-trample-planeswalker` | `AssignCombatDamage` (`Standard`) | `[[2,2]]` + `trample 4` | **aceptada**; el texto declara «Ataca a Jace Beleren; el exceso de arrollar va a Jace Beleren» y no hay fila de controlador |
| `resolution-as-though-unblocked` | `AssignCombatDamage` (modos `Normal` y `AsThoughUnblocked`) | cambio de modo → `AsThoughUnblocked` vacío | **aceptada**; cambiar de modo no aplicó nada (`actions_applied` 2 antes de confirmar) |
| `combat-multi-block` | `AssignCombatDamage` (total 6) | `[[2,3],[3,3]]` | **aceptada** (116 ms) |
| `combat-banding-blocker` | `AssignBlockerDamage` (total 3) | `[[1,3],[2,0]]` | **aceptada**; el reparto parcial (`1`) no confirmaba y el restante bajaba 3→2→0 |
| Geometría en partida real | `combat-multi-block` | — | 8 viewports: `smallTargets 0`, `hitConfirm true`, `overflow 0`, pie `sticky` y alcanzable tras desplazar la lista |
| Laboratorio | escena `/ux?scene=damage` | — | `sub44 0`, `overflowMax 0`, teclado hasta confirmar en los 8, táctil real, axe 0 graves |

La sonda de la bloqueadora deja el detalle del hallazgo: con el panel desplazado,
el `HEADER` de la zona de la mano quedaba sobre el punto central de la
confirmación (`topTag: "HEADER"`, `topClass: "zone-head"`). Sin `elementFromPoint`
el clic «funcionaba» y el reparto no salía; con él, el editor centra el control y
el envío ocurre. Es exactamente la diferencia entre llegar y estar alcanzable.

## 10. RESOLUTION 1.2 — los cinco bloqueantes y el bucle de relevo

1.2 no añade funciones: cierra los cinco bloqueantes que 1.1 dejó abiertos y un
defecto de progresión que la revisión visual encontró fuera del editor.

### §1 · El ancla pertenece al borrador (inmutable)

En 1.1 el ancla vivía en la sesión (`damageDraftAnchor`) y el envío la
reconstruía con `this.damageDraftAnchor ?? this.beginDamageDraft()`. Eso dejaba
un agujero demostrable: si la sesión perdía el espejo del ancla y la mesa
avanzaba a otra ventana, el borrador viejo **se legitimaba solo** con la ventana
viva. Medido antes del cambio: `submitDamageAssignment` con ancla nula y otra
ventana → `accepted`, 1 acción enviada.

Ahora `DamageDraft` lleva `readonly anchor` y `damageWindowAnchor()` devuelve un
objeto congelado. `submitDamageAssignment(window, draft)` usa **sólo**
`draft.anchor`; sin ancla devuelve `missing_anchor` y no llega a Phase. Ninguna
copia del borrador pierde el ancla: `setMode`, `clearAll`, `setAmount`,
`bumpAmount` y `draftFromSuggestion` la conservan.

Pruebas: `damage-session.test.ts` §1 (sin espejo en la sesión → `stale`,
0 acciones; borrador sin ancla → `missing_anchor`; el ancla está congelada).

### §2 · Total normal cero con fuerza positiva

La ventana puede publicar `combat_damage_normal_total: 0` con
`total_damage: 7` (`normal_assignment_total` del pin devuelve 0 cuando no hay
bloqueadoras publicadas ni arrollar). El editor ya confirmaba vacío, pero el pie
decía «Restante 0 de 0» y la explicación aparecía sólo si no había ninguna fila.
Ahora el aviso es explícito —«el total normal publicado es 0 (la fuerza
publicada, 7, no es el total)»—, el pie dice «Nada que repartir · total 0» y la
sesión envía `assignments: []`. La fuerza publicada se sigue mostrando como
fuerza y nunca sustituye al total.

### §3 · Reparto manual distinto de la sugerencia

Dos defectos cerrados. En el modelo, la sugerencia se aplicaba con un `onclick`
que reconstruía el borrador desde la sugerencia y perdía el ancla (§1). En la
interfaz, `DecisionPanel` evaluaba `{:else if selected}` **antes** de la ventana
de daño: seleccionar la bloqueadora en el campo sustituía el editor por las
acciones de esa carta, y el reparto manual quedaba inaccesible mientras la
sugerencia seguía ofreciéndose. La ventana de daño pasa a tener prioridad sobre
la selección: con `AssignCombatDamage`/`AssignBlockerDamage` vivo, el panel
muestra el editor y nada más.

Prueba: sesión, sugerencia `[[2,3],[101,3]]` y reparto manual `[[2,1],[101,5]]`
→ se envía exactamente `[[2,1],[101,5]]`.

### §4 · Oclusión de la confirmación

El síntoma medido en 1.1: con el panel desplazado, el `HEADER.zone-head` de la
mano quedaba sobre el centro de la confirmación (`topTag: "HEADER"`); el clic
«funcionaba» y el reparto no salía. La corrección de 1.1 centraba el control
(`scrollIntoView`), lo que ocultaba el problema sin resolverlo.

Ahora la hoja es su propio contenedor: `.resolution` es una rejilla de dos
filas (`minmax(0,1fr) auto`) con altura máxima `min(70vh, 620px)`, el cuerpo
(`.body`) se desplaza dentro y el pie es una fila más, no `sticky`. La
confirmación no puede quedar debajo de otra zona porque no comparte superficie
con el resto de la página. La certificación mide `elementFromPoint` en el punto
central **antes y después** de desplazar el cuerpo, en los ocho viewports.

### §5 · Decodificación y destinos

Se certifica contra el pin (`crates/phase-ast/src/types/attack_target.rs`,
`#[serde(tag = "type", content = "data")]`; `DamageSlot` con `blocker_id` y
`lethal_minimum`; `CombatDamageSplit` con `assignments`, `trample_damage` y
`controller_damage`) con seis casos nuevos: los tres destinos etiquetados
(`Player`/`Planeswalker`/`Battle`), una forma antigua numérica que **no** se
interpreta, ausencia de `attack_targets` (sin exceso inventado), los atacantes
de `AssignBlockerDamage` en el orden publicado, un `blocker_id` no numérico que
se descarta y las filas con cero que no viajan.

### §6 · El bucle de relevo (fuera del editor)

Diagnóstico del informe visual §5.1: en `?e2e-scenario=priority-long-stack` el
aviso «Pasa el dispositivo» volvía a aparecer en cada ventana automática —
`revision` 3→6→7→8 y auto-pasos 1→4—, porque cada auto-paso que cambiaba de
asiento marcaba `automaticHandoffViewer` y la barrera bloqueaba a su vez el
siguiente auto-paso. La partida progresaba, pero exigía una confirmación por
objeto de la pila.

Regla nueva: la barrera de privacidad se levanta la **primera** vez que un
asiento aparece en el turno (`revealedSeats`: asiento → turno). Dentro del mismo
turno, un asiento ya presentado no vuelve a pedir el dispositivo; un turno nuevo
(con su robo) sí. El modo «cada ventana» conserva su comportamiento y los
cambios de asiento no automáticos siguen la regla de siempre (turno o mulligan).

Medición en Chromium real de `priority-long-stack`: **1 confirmación** y
`revision` 22 con la pila vacía al final, frente a las cuatro confirmaciones con
bucle de 1.1. Pruebas de sesión: `handoff-session.test.ts` (6 casos, incluido un
recorrido de diez ventanas que exige ≤2 confirmaciones).

### §9 · Gates con este árbol

`bun test src/lib` **1029 / 0** (antes 1012) · `bun run check` 0 errores / 2
avisos preexistentes · `engine:verify` 6/6 · `bun run build` correcto ·
`ux-combat-resolution.spec.ts` 8/8 viewports con el nuevo gate de oclusión y
axe 0 graves · fixtures canónicas intactas · sin dependencias nuevas.

Deuda que sigue declarada y no se convierte en misión: los siete casos de
`AssignCombatDamage` que requieren fixtures canónicas del generador Rust siguen
`skipped` con motivo, porque este entorno no compila Rust (`cargo` no está
instalado) y las fixtures se generan ejecutando el motor.

## 11. RESOLUTION 1.3 — recuperar la suite de Chromium (TECH-CI)

Los siete fallos de `ux-combat-resolution.spec.ts` que aparecieron al pasar de
`2f037dc` (último HEAD verde) a `f23d1b2` no eran rechazos de Phase. La traza de
despacho (§11.1) lo dejó medido: **la acción nunca salía del cliente**.

### 11.1 Instrumentación

`src/lib/game/dispatch-trace.ts` registra el recorrido completo y sólo escribe
si `localStorage.mesaTrace === '1'` (lo activan las pruebas de Chromium). Etapas:
`ui/confirm-click` → `anchor/created` → `confirm/entered` → `confirm/refused` →
`queue/entered` → `queue/boundary` → `engine/send` → `engine/reply` →
`confirm/outcome`. La prueba adjunta la traza a la anotación cuando el sondeo no
ve cambio, así que el diagnóstico deja de depender de la consola del navegador.

### 11.2 Primer punto de divergencia

```
1363:anchor/created  {identity: 283f8dc8…, revision: 0, actor: 0, game: 1}
1819:confirm/entered {anchor: 283f8dc8…, revision: 2, viewer: 0, window: AssignBlockerDamage, busy: false}
1819:confirm/refused {code: stale_window, kind: stale}
```

La identidad de la ventana era la misma; lo que había cambiado era la **revisión
global**: la sincronización de preferencias del asiento envía acciones al motor y
sube `actions_applied` de 0 a 2 sin tocar `waiting_for`. RESOLUTION 1.2 había
puesto la revisión dentro del ancla del borrador, así que todo borrador nacido
antes de esa sincronización quedaba «obsoleto» y la confirmación se descartaba en
la guarda local. Phase no llegó a ver ninguna acción.

Segundo defecto, silencioso: `clearDamageDraft()` ponía `damageNotice` a `null`
justo después de escribir el motivo, así que la negativa no se veía en ninguna
parte (`rejection: null` en la evidencia).

### 11.3 Corrección

- La ventana se identifica por `derived.waiting_for_identity`, que Phase publica
  para eso, más tipo, actor, asiento y partida. `damageWindowStatus` deja de
  comparar la revisión; el campo sigue en el ancla como diagnóstico.
- El motivo del rechazo se publica **después** de descartar el borrador muerto.
- Regresiones: `damage-session.test.ts` §RESOLUTION 1.3 (revisión 0 → 2 con la
  misma ventana se envía; identidad distinta se rechaza; el motivo queda
  visible) y `resolution.test.ts` (estado `ok` con revisión nueva; rechazo con
  otra identidad en el guard y en el límite de envío).

### 11.4 Gates

`bun test src/lib` **1032 / 0** · `bun run check` 0 errores / 2 avisos
preexistentes · `engine:verify` 6/6 · `bun run build` correcto · CI de
`d4a92b9` **verde** con los 442 casos de Playwright (434 passed, 7 skips
declarados, 0 fallos). No se subió ningún timeout ni se omitió ninguna prueba.

### 11.5 · Cierre

RESOLUTION entró en `main` con el merge commit **`4526595`** (PR #101), junto con
UP-142. La certificación de `main` —Mesa CI 15/15, las once selecciones de Phase
y el smoke de Windows— está en [`UP-142.md`](UP-142.md) §9.
