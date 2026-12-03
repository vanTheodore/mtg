# UX-COMBAT-RESOLUTION 1.0 — resolución del daño de combate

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

## 7. Gates preservados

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
