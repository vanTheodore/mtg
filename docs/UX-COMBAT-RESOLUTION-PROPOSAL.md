# UX-COMBAT-RESOLUTION · propuesta técnica (no implementada)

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
