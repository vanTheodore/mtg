# UX-COMBAT-RESOLUTION · propuesta técnica

<sub>Implementada en la entrega 1.0 (ver el estado al inicio); el cuerpo conserva la propuesta original.</sub>

> **Estado (UX-COMBAT-RESOLUTION 1.0).** Esta propuesta se implementó como entrega
> independiente sobre `main` `ce0511ef`: el editor vive en
> `src/lib/components/DamageAssignment.svelte`, el contrato en
> `src/lib/game/resolution.ts` y la evidencia por nivel (contrato / modelo /
> acción aceptada / interacción) en `docs/UX-COMBAT-RESOLUTION.md`. RC-4 sigue
> **pendiente de ejecución** donde no existen las fixtures canónicas del
> generador Rust; no se declara certificada.


> Estado: **propuesta**. No hay código, ni fixtures, ni cambios de contrato en esta
> entrega. 1.2 cierra la *declaración*; el **reparto de daño de combate**
> (`AssignCombatDamage` / `AssignBlockerDamage`, CR 510.1c/d) queda como la próxima
> iniciativa, y esta nota fija qué se sabe, qué se propone y qué no se va a repetir.
>
> **Actualizada en UP-140** contra Phase `0.139.0` (`a6c30f16`). Dos cosas cambian
> respecto de la versión que acompañó a 1.2: (a) el pin publica el total del modo
> normal (`combat_damage_normal_total`) y lo usa `DamageAssignment` para su
> cabecera; (b) la afirmación sobre el orden letal obligatorio era **falsa** y está
> corregida en §2.2. El editor interactivo sigue sin implementarse.
>
> **Ampliada en UP-CLIENT-AUDIT 1.0** (§2.7): la implementación de referencia del
> cliente oficial de Phase para #11691 —`DamageAssignmentModal.tsx` y sus 23
> casos— aporta diez garantías que esta propuesta adopta, incluida una **vía de
> escape neutral** sin la cual hay ventanas que no se pueden cerrar, y el banco de
> cuatro tableros canónicos que hoy Mesa sólo usa desde Rust. También deja medido
> el defecto que la iniciativa cierra: los botones de `DamageAssignment.svelte`
> miden **32 px** y la matriz ya registra `sub44` sin exigirlo.

## 1 · Qué falta, exactamente

Cuando el daño de combate se reparte, Phase abre una ventana de **tabla**: el
jugador activo asigna el daño de cada atacante entre sus bloqueadoras (y el exceso
de arrollar al defensor), y en el caso de banding asigna el daño de la bloqueadora
entre los atacantes que bloquea. Son dos `WaitingFor` distintos:

```text
WaitingFor::AssignCombatDamage {
  player, attacker_id, total_damage,
  blockers: Vec<DamageSlot { blocker_id, lethal_minimum }>,
  assignment_modes: Vec<CombatDamageAssignmentMode>,   // Normal | AsThoughUnblocked
  trample: Option<TrampleKind>,
  defending_player, attack_target,                     // Player | Planeswalker | Battle
  pw_loyalty: Option<u32>, pw_controller: Option<PlayerId>
}
// y, en la vista derivada del mismo estado (0.139.0):
derived_views.combat_damage_normal_total: Option<u32>  // el total que el modo
                                                       // normal debe sumar, 0 incluido
WaitingFor::AssignBlockerDamage { player, blocker_id, total_damage, attackers: Vec<ObjectId> }
```

La respuesta es una acción, no una declaración:

```text
GameAction::AssignCombatDamage { mode, assignments: Vec<(ObjectId, u32)>, trample_damage, controller_damage }
GameAction::AssignBlockerDamage { assignments: Vec<(ObjectId, u32)> }
```

Hoy `DamageAssignment.svelte` **nombra** los repartos que Phase publica en
`legal.actions` y los envía tal cual. Es honesto (nunca calcula un reparto propio),
pero no es una vía: si el motor no publica candidatos para ese estado, la tabla
queda con cero filas y sin confirmación — es lo que 1.0 midió en
`combat-multi-block` y `combat-banding-blocker` (`rows 0`).

## 2 · Lo que ya sabemos y condiciona el diseño

1. **«Sólo candidatos publicados» no basta.** `legal.actions` no siempre trae
   repartos (y cuando los trae, suele ser el de lethal-first). Una interfaz que sólo
   liste candidatos no puede expresar la decisión real del jugador.
2. **El validador es la autoridad, no la interfaz — y el orden letal ya no es una
   obligación.** Hasta el *Foundations* de 2024, CR 510.1b exigía asignar daño
   letal a una bloqueadora antes de pasar a la siguiente; esa obligación **se
   eliminó** ([Foundations update
   bulletin](https://magic.wizards.com/en/news/announcements/foundations-update-bulletin)),
   y el motor de `0.139.0` la refleja: el jugador reparte **libremente** entre las
   bloqueadoras y el validador sólo exige que la suma sea el total publicado y que
   cada destino sea una bloqueadora de ese atacante. El mínimo letal sigue siendo
   el umbral del **exceso de arrollar** (CR 702.19b): con arrollar normal el exceso
   va al defensor; con arrollar sobre planeswalker, al planeswalker hasta su
   lealtad y el resto al controlador (CR 702.19c). Por eso `lethal_minimum` y
   `pw_loyalty` se **muestran** como información, no como una regla que la hoja
   aplique: el veredicto es de Phase y un rechazo debe conservar el reparto
   editado.
   La sonda `ux_combat_damage_0139_probe()` (UP-140) mide ese contrato en cada
   corrida: publica el total del modo normal, comprueba que un reparto **no** letal
   primero se acepta y exige el rechazo cuando la suma no es el total publicado.
3. **`AssignBlockerDamage` no tiene dimensión de letal, arrollar ni planeswalker**:
   se reparte libremente entre los atacantes bloqueados (CR 510.1d). Es una tabla
   distinta y merece una superficie distinta, no una variante de la primera.
4. **La ventana es una identidad** (1.2): `(partida, asiento, revisión, tipo)`. Un
   reparto empezado en una ventana no puede viajar a otra; la guardia
   `combatDeclarationGuard` / `combatBoundaryRefusal` y su doble comprobación (al
   encolar y en el envío efectivo) se reutilizan tal cual.
5. **Prohibido certificar con `element.click()`.** La alcanzabilidad se prueba con
   puntero, tacto y teclado reales; el veredicto se lee del motor
   (`actions_applied`, registro, `state.combat`).
6. **Cada fila declara su procedencia** (1.2 §11.1): contrato de Phase, fixture
   derivada, acción aceptada o interacción certificada. Nada de mezclarlas.

### 2.7 · Lo que el cliente oficial de 0.139.0 ya resuelve (y aquí se adopta)

UP-CLIENT-AUDIT leyó la implementación de referencia —`components/combat/
DamageAssignmentModal.tsx` y sus 23 casos en `__tests__/DamageAssignmentModal.test.tsx`—
y estas garantías entran en la propuesta. No se copia código: se copian las
**decisiones**, porque cada una nació de un defecto real.

1. **Predicado de confirmación explícito, y el motor sigue siendo la autoridad.**
   La hoja sólo habilita Confirmar si la suma es el total publicado; si se asigna
   exceso más allá de las bloqueadoras, cada una tiene su mínimo letal cubierto
   (CR 702.19b es **precondición del exceso**, no del reparto); y bajo arrollar
   sobre planeswalker, la lealtad se cubre antes de derramar al controlador
   (CR 702.19c). El validador del motor sigue mandando: un rechazo conserva el
   borrador.
2. **`AsThoughUnblocked` es una vía de escape, no un adorno.** Se envía con
   `assignments: []`, `trample_damage: 0` y `controller_damage: 0`, y las filas de
   reparto se deshabilitan mientras está elegido. Importa porque hay ventanas que
   **sólo** se pueden cerrar así: si el planeswalker atacado salió del combate, el
   prompt pierde su destino de exceso (`trample: null`) y el total normal ya no
   se puede colocar en ninguna bloqueadora. Sin este modo la ventana queda sin
   confirmación posible (upstream lo prueba como «quantity-neutral bypass»).
3. **Modos como grupo accesible, y sólo si hay más de uno.** `fieldset` + `legend`
   con radios de 44 px cuando `assignment_modes` trae dos; con una sola entrada no
   se pinta nada. Si el prompt heredado no trae lista, se asume `[Normal]`.
4. **Sugerencia del motor como atajo, nunca como sustituto.** El pin publica
   `derived.combat_damage_suggestion` (reparto completo). Se ofrece como «Reparto
   del motor» **sólo si** pasa el mismo predicado de confirmación; se aplica de una
   vez y es idempotente. Es lo que hace que la sugerencia no pueda mentir.
5. **Atajos por fila puramente aritméticos.** «Letal» asigna
   `min(lethal_minimum, valor + resto)` — nunca se pasa del mínimo; «repartir el
   resto» suma lo que queda; «limpiar» pone 0. Ninguno decide legalidad: mueven
   números y el motor juzga.
6. **La fila de banding comparte los atajos y no tiene mínimos.** En
   `AssignBlockerDamage` la única condición es que la suma sea `total_damage`
   (CR 510.1e): el mismo cromo, sin columna de letal.
7. **Asignación normal vacía.** Cuando `combat_damage_normal_total` es 0 (atacante
   bloqueado sin bloqueadoras y sin arrollar), la hoja lo dice en el título y
   Confirmar se habilita con reparto vacío. No es un error, es el caso.
8. **Una acción por ventana.** El envío se marca en un ref antes de despachar; un
   doble toque no produce dos `AssignCombatDamage`.
9. **44 px de verdad.** Los radios de modo y los botones de atajo son de 44 px en
   el cliente oficial. En Mesa, `DamageAssignment.svelte` pinta sus botones a
   **32 px** y la matriz de `ux-combat-windows.spec.ts` ya **registra** `sub44`
   sin exigirlo: es el defecto medido que esta iniciativa cierra, no una opinión.
10. **Los cuatro tableros canónicos son el banco de pruebas — y ninguno es de
    bloqueadora.** `fixtures/adapter-contract/combat_damage_submissions.json` trae
    `loneWolfBlocked` (2 de daño, letal 4: reparto no letal), `bearsDoubleBlocked`
    (dos bloqueadoras, sólo `Normal`), `lastBlockerGone` (sin bloqueadoras, total
    publicado **0**, dos modos: la vía neutral) y `bandingBlocker` (letal 1, dos
    modos). Los **cuatro** son `AssignCombatDamage`: `bandingBlocker` alude a
    banding en el nombre y su ventana es la del atacante, así que **no** demuestra
    la división de bloqueadora. El test de referencia exige que **cada modo
    ofrecido** funcione en **cada** tablero; hoy Mesa los usa sólo desde Rust, y
    `damage-fixture-contract.test.ts` (UP-CLIENT-AUDIT) ya comprueba su forma —
    declaración, no ejecución. El escenario canónico de `AssignBlockerDamage` hay
    que **crearlo** (§4).

## 3 · Diseño propuesto

### 3.1 Superficie

Una hoja «Reparto de daño» con **una fila por destino** y un control numérico por
fila, no una lista de repartos ya cocinados:

- Cabecera: fuente (`attacker_id` o `blocker_id`), `total_damage` y el **resto**
  pendiente, siempre visible.
- Filas de atacante→bloqueadoras: cada bloqueadora con `lethal_minimum` visible
  («letal 3»), control `0..resto`, y atajos ±1/±5.
- Fila de arrollar: sólo si `trample` es `Some`, con el exceso y, cuando
  `pw_loyalty` existe, su parte al planeswalker y la del controlador.
- Modo: selector cuando `assignment_modes` incluye `AsThoughUnblocked`; sin él, no
  se ofrece. Ese modo **no lleva reparto**: el motor enruta todo el daño y rechaza
  cualquier `assignments`/`trample_damage`/`controller_damage` distinto de vacío
  («As-though-unblocked assignment does not use blocker or trample splits»), así
  que la hoja no debe habilitar las filas mientras esté seleccionado.
- Atajos por fila (§2.7.5): «Letal» (capado al mínimo), «Repartir el resto» y
  «Limpiar», con etiqueta accesible que nombre el destino y la cantidad
  («Asignar los 2 restantes a Oso», «Limpiar el daño de Oso»).
- «Reparto del motor» cuando `derived.combat_damage_suggestion` exista **y** pase el
  predicado de confirmación (mismo botón para el borrador entero, idempotente).
- Fila de arrollar etiquetada con `derived.attack_targets[attacker]` cuando el
  destino no es el jugador, y **sin** etiqueta de destino cuando el atacante ya no
  tiene destino (salió del combate): en ese caso la vía es el modo neutral.
- Confirmar exige el predicado del §2.7.1; con `combat_damage_normal_total = 0` el
  título dice que no hay daño que asignar y Confirmar se habilita vacío.
- `AssignBlockerDamage`: misma estructura sin letal, sin arrollar y sin
  planeswalker; sólo la lista de atacantes y el resto.
- Confirmar se habilita cuando **todo** el daño está colocado; el resto distinto de
  cero es un estado visible, no un error silencioso.

El usuario nunca escribe una regla: los topes, los mínimos letales y el destino del
exceso salen de la ventana. La interfaz no calcula «lo legal», sólo lo expone.

### 3.2 Teclado y accesibilidad

- Roving tabindex por fila; flechas arriba/abajo entre filas, izquierda/derecha ±1,
  `Shift` ±5, `Inicio`/`Fin` a 0 y al máximo de esa fila.
- Cada control es un `spinbutton` con `aria-valuenow/min/max` y nombre que incluye
  la carta destino y el mínimo letal.
- Un solo `aria-live` para el resto pendiente; el resto de la hoja es silenciosa.
- Radios de modo dentro de `fieldset`/`legend`, con nombre («Asignar el daño
  normalmente», «Como si no estuviera bloqueada») y no como botones sueltos.
- Todo control accionable mide **44 px** como mínimo, y el gate lo exige
  (`sub44 0`) en los ocho viewports y en 320×844, no sólo lo registra.
- Nada de campos de texto libre: el valor siempre es válido por construcción y el
  motor juzga el conjunto.

### 3.3 Despacho

- Nuevo predicado `isCombatResolutionAction` (separado de
  `isCombatDeclarationAction`: fundirlos emborronaría la semántica de
  `staleDeclaration`).
- Ancla `combatWindowAnchor` propia del borrador de reparto; `expectedSnapshot` con
  `window` + `game`; revalidación en el envío efectivo con
  `combatBoundaryRefusal`-equivalente.
- Un rechazo de Phase **conserva** el reparto para corregirlo (misma regla que la
  declaración); sólo se descarta cuando la ventana ya no existe.
- Prioridad y pase automático intactos: el reparto entra por la misma cola y la
  misma guarda de ticket.

## 4 · Qué habría que certificar (y con qué)

| Categoría | Contenido |
| --- | --- |
| Contrato de Phase | Cinco escenarios canónicos nuevos en `e2e_scenarios.rs`, con el propio generador afirmando el contrato: `combat-live-damage-free-split` (2 bloqueadoras, reparto libre), `-trample-spill`, `-pw-spill` (`pw_loyalty`), `-blocker-band` (`AssignBlockerDamage`), `-as-though-unblocked` (modo publicado) |
| Fixture derivada | Sólo si hace falta densidad o un asiento ajeno; etiquetada `derived` |
| Acción aceptada | `actions_applied` sube, el registro nombra el daño por destino y `state.combat`/`damage_marked` lo refleja |
| Interacción | Puntero, tacto y teclado reales sobre la hoja; geometría en los ocho viewports y `sub44 0` |

Banco canónico obligatorio: los cuatro tableros de
`fixtures/adapter-contract/combat_damage_submissions.json` (`loneWolfBlocked`,
`bearsDoubleBlocked`, `lastBlockerGone`, `bandingBlocker`), cada uno con **todos**
los modos que ofrece, y la sugerencia del motor aplicada y confirmada en los dos
tableros de arrollar. **Falta uno**: los cuatro son `AssignCombatDamage`, así que
`AssignBlockerDamage` (banding, CR 510.1e) necesita su propio escenario canónico —
dos atacantes bloqueados por una bloqueadora, reparto libre que sume
`total_damage` sin mínimos letales— generado por el generador y afirmado por él,
no derivado de un tablero del atacante.

Casos obligatorios (corregidos tras el *Foundations* de 2024): reparto **libre**
aceptado aunque no asigne letal primero; rechazo cuando la suma no es el total
publicado (`combat_damage_normal_total`), incluido el caso de un atacante bloqueado
sin bloqueadoras y sin arrollar, cuyo total es **0**; exceso de arrollar al
defensor; exceso sobre planeswalker con remanente al controlador; reparto libre de
una bloqueadora con banding; modo «como si no estuviera bloqueada» cuando el motor
lo publica, con reparto vacío; dos confirmaciones encoladas; cambio de ventana con
el mismo tipo; persistencia tras re-proyección real. Arrollar normal y arrollar
sobre planeswalker se verifican **por separado**: comparten el umbral letal, no el
destino del exceso.

## 5 · Riesgos y no-alcance

- **Riesgo 1 · Reimplementar reglas.** Si la hoja calcula «lo legal» acaba mintiendo
  cuando Phase cambie. Mitigación: los números vienen de la ventana; el envío es
  fail-closed; el rechazo conserva el borrador.
- **Riesgo 2 · Tabla ilegible en teléfono.** Muchas filas + muchos controles. Se
  acepta el desplazamiento interno (como en 1.1) sólo si el resto y la confirmación
  quedan fijos y la vía completa se demuestra en 320×844.
- **Riesgo 3 · Sustituir los candidatos por un editor.** No se eliminan los
  candidatos publicados: se ofrecen como «Reparto del motor» cuando existan, y el
  editor es la vía general.
- **No-alcance:** multiplayer simultáneo, undo del reparto ya aceptado, cambios en
  Phase, y cualquier rediseño de la declaración (1.2 la cierra).

## 6 · Fases propuestas

1. **Contratos**: los cinco escenarios canónicos + sus afirmaciones en Rust (sin
   interfaz). Gate: job de fixtures verde.
2. **Modelo**: `resolution.ts` (borrador, resto, validación de forma) con pruebas de
   unidad; sin tocar componentes.
3. **Superficie**: hoja + teclado + geometría; el editor envía lo que el motor
   acepta; el rechazo conserva.
4. **Certificación**: las cuatro categorías en el arnés, con procedencia declarada y
   evidencia en CI.
5. **Cierre**: documentación y matriz; merge sólo con el gate completo verde.

Cada fase es mergeable por separado y ninguna necesita desplegar.

## 7 · Revalidación contra el pin `3a8a5db3` (UP-141)

La propuesta se revisó contra el pin siguiente a 0.139.0 con mediciones:

| Afirmación | Estado |
| --- | --- |
| Cuatro tableros canónicos | **sin cambios**: `fixtures/adapter-contract/` no aparece en los 11 commits |
| Forma de las ventanas `AssignCombatDamage` / `AssignBlockerDamage` | **sin cambios**: `game/combat.rs` y `game/combat_damage.rs` idénticos entre pines; el contrato del adaptador sólo gana un campo aditivo de costes adicionales |
| `Normal` / `AsThoughUnblocked`, total publicado (cero incluido), repartos libres, sugerencia, arrollar, destinos que abandonaron el combate | sin cambios |
| Banding real y `AssignBlockerDamage` | sigue **sin escenario canónico**: este pin no lo añade (§4) |
| Ventana interrumpida por una pausa de reemplazo | **cambia el reanudado**: `RESOLUTION_STATE_WIRE_VERSION` 18 → 19 y la pausa retiene `destroy_provenance`; lo que la hoja ya exigía —no inventar estado al reanudar— sigue siendo el requisito |

Nada de esto altera la hoja ni autoriza a implementarla aquí: el editor sigue
siendo trabajo posterior y separado.
