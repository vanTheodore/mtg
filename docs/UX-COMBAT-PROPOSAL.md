# UX-COMBAT · propuesta (sin implementar)

Estado: **propuesta implementada en revisión**. El reconocimiento se mergeó en `main`
(`33098bd`, PR **#94**) y la dirección **C** está implementada en la PR **#95** (*draft*),
documentada en [`UX-COMBAT-DECLARATION.md`](./UX-COMBAT-DECLARATION.md). Se apoya en el `main` certificado `9d31e03` (Phase 0.138.0) y en las cuatro
iniciativas UX ya cerradas.

## 1. Qué hereda, sin reabrir nada

| Iniciativa | Garantía que UX-COMBAT no puede romper |
| --- | --- |
| UX-STACK 1.0 | La pila es la fuente del orden; agrupar por controlador y resaltar el grupo siguiente (Phase 0.138.0) se pinta, no se recalcula. |
| UX-PRIORITY | Modos `Standard`/`SkipLowUseWindows`/`FullControl`, `data-priority-sync-pending` y los tres tiempos de respuesta siguen midiéndose con las mismas siete filas. |
| UX-DECISION | Ninguna acción legal desaparece (`integrity.unclassified` vacío) y ninguna elección estratégica se ejecuta sola. |
| UX-TARGETING 1.1 | Autoridad por asiento en campo, pila, cementerio y exilio; 42/42 mediciones y 36/36 respuestas como línea base. |

Regla de oro: **toda decisión de combate que ya publica Phase se presenta con la lista legal
del motor**. UX-COMBAT organiza, no decide.

## 2. Alcance propuesto (una sola pregunta de producto)

> ¿Puede un jugador declarar y resolver un combate completo en teléfono, con el mismo
> contrato de autoridad y las mismas medidas de UX-TARGETING 1.1, sin leer texto de reglas?

Superficies, en este orden:

1. **Declaración de atacantes** — elegir atacantes desde el campo, con el carril de la
   criatura como control principal y la lista legal como respaldo. `DeclareAttackers` ya
   existe; lo nuevo es la geometría táctil y el resumen de destinos.
2. **Declaración de bloqueadores** — arrastrar desde la criatura bloqueadora al atacante
   concreto; el motor ya publica `blocker_to_attacker`.
3. **Asignación de daño** — `AssignCombatDamage`/`AssignBlockerDamage` con la misma regla de
   autoridad por asiento que UX-TARGETING 1.1 y confirmación explícita; sin auto-asignación.
4. **Reparto de daño** (`AssignCombatDamage` con una o varias bloqueadoras,
   `AssignBlockerDamage` con banding) — CR 510.1c/d. Ojo con la referencia: desde
   *Foundations* (noviembre 2024) ya **no** existe el paso de *ordenar* bloqueadoras,
   así que su ausencia no es una carencia de Phase; lo que sí hay es un reparto que el
   jugador elige y que hoy Mesa sólo puede mostrar como la única candidata que publica
   el generador (D3).
5. **Fin de combate** — disparos diferidos «this combat» (Phase 0.138.0) anunciados en su
   ventana; el `caf6fad` garantiza que no se pierden ni se duplican.

Fuera de alcance: animaciones nuevas, rediseño del tablero, modos de juego nuevos,
Archenemy. Tampoco se toca el motor.

## 3. Contratos de prueba que debe cumplir

- **Medición, no impresión**: como UX-TARGETING, un `ux-combat-evidence.spec.ts` con
  escenarios deterministas × seis viewports, midiendo control tocable mínimo ≥ 44 px,
  desbordamiento 0 px y altura de prompt ≤ 0.7. El conjunto canónico lo fijó D4 en
  320×844, 375×812, 390×844, 768×1024, 844×390, 1280×720, 1440×900 y 1920×1080; las
  dimensiones históricas (1440×900 ya estaba, 375×844 y 768×900 de UX-DECISION) se
  conservan donde hacen falta y no se reescribe la infraestructura existente.
- **Autoridad**: el asiento que no declara no ve botones de declaración. **Medido en el
  reconocimiento (D2)**: con el mismo estado abierto para los dos asientos, el asiento
  ajeno recibe en las **dos ventanas de declaración** un botón primario habilitado con la
  misma etiqueta («No atacar», «No bloquear»), lo pulsa y **el motor lo rechaza** con aviso
  visible. Las ventanas de daño sí están bien acotadas: al asiento ajeno no se le ofrece el
  reparto, sólo controles de automatización que no mueven el motor. El defecto está
  reproducido; corregirlo es criterio de salida de UX-COMBAT-DECLARATION.
- **Legalidad**: la lista de atacantes/bloqueadores se toma de `legal.actions`; ninguna
  criatura se añade o quita por regla propia.
- **Determinismo**: mismos `seed` y `GameScenario`; el reporte publica el `sha` del commit,
  como ya hace la evidencia actual.
- **Persistencia**: el combate declarado sobrevive a guardar/recuperar, igual que el
  asentamiento de disparos de Phase 0.138.0.

## 4. Coste y riesgos

- **Coste**: una iniciativa del tamaño de UX-TARGETING (una rama, un PR, una suite nueva y
  la matriz completa) más el trabajo de geometría táctil del tablero, que es lo único que
  hoy no está medido.
- **Riesgo principal**: la geometría de bloqueo en 320 px. Mitigación: la decisión se puede
  responder siempre por lista legal, así que la geometría táctil es una mejora, no un
  camino único — exactamente el criterio con el que UX-TARGETING 1.1 cerró la pila.
- **Riesgo medido, ya no supuesto**: en 844×390 el panel ocupa el **63.5 %** del alto y no
  queda ni una carta del campo propio alcanzable; en 20 de las 24 combinaciones de las
  ventanas de daño el botón más pequeño mide **32 px** (D6 pide 44). Y en 1920×1080 el campo
  propio vuelve a 0.00: el problema no es el ancho, es la ocultación bajo el panel.
- **Riesgo de alcance**: convertir el resumen de daño en una calculadora. La auditoría
  supuso que el motor imponía un único reparto; **D3 lo corrige**: el generador publica
  **un** reparto codicioso, pero el motor acepta cualquier partición de la fuerza entre las
  bloqueadoras de ese atacante (medido: 3+3, 4+2, 6+0, 2+4 y 5+1 aceptados; sólo se rechazan
  la suma incorrecta y una bloqueadora que no lo es). El riesgo, por tanto, ya no es
  «prometer una elección que el motor no ofrece» —sí la ofrece— sino **dónde** se calcula:
  las cifras deben salir del prompt de Phase y el motor debe validar al confirmar. Nada de
  esto exige tocar Phase.

## 5. Primer paso propuesto (si se autoriza)

Rama independiente desde `9d31e03`; preflight idéntico al de UP-139; un solo commit de
reconocimiento que mida el estado actual de las cinco superficies con los siete escenarios
de UX-TARGETING como molde, **sin tocar interfaz**, para decidir después qué se implementa.
Ese reconocimiento es la única parte de esta propuesta que se puede ejecutar sin decisión
de producto.

## 6. Modelo relacional del bloqueo

Una declaración de combate no es un gesto: es una **relación** y un conjunto de
restricciones que Phase ya publica. Cualquiera de las tres direcciones tiene que
representar exactamente esto, ni más ni menos:

```
declaración de combate
├─ atacantes        { (criatura, destino) }        destino ∈ {jugador, planeswalker, batalla}
├─ bloqueos         { (bloqueadora, atacante) }   N:1 por atacante (varias bloqueadoras);
│                                                 1:N sólo si Phase lo permite (`ExtraBlockers`)
├─ sin asignar      atacantes sin bloqueadora, bloqueadoras sin usar
├─ restricciones    lo que publica Phase y no se reconstruye en TypeScript
│   ├─ block_requirements { atacante: {count, sources} }   amenaza, «debe ser bloqueada», …
│   ├─ block_capacities   { bloqueadora: n }               «puede bloquear N»
│   ├─ must_be_blocked_targets                             provocar
│   └─ valid_block_targets / valid_blocker_ids              conjunto legal exacto
└─ confirmación     la `GameAction` que sale del borrador (`DeclareAttackers`/`DeclareBlockers`)
```

Reglas de producto que se derivan del modelo (y que las tres direcciones deben cumplir):

1. **Un solo borrador.** Campo, hoja y lista editan el *mismo* objeto; ninguna
   superficie tiene su propia copia. Sin esto, D7 («panel completo sincronizado con
   el mismo borrador») se cumple sólo de palabra.
2. **Reversible hasta confirmar.** Quitar una bloqueadora del borrador no es un
   *undo* de una acción aceptada: el motor no ha visto nada todavía. Lo que no
   existe —y no se va a inventar— es deshacer una declaración ya aceptada.
3. **Restricciones prestadas.** `block_requirements`, `block_capacities`,
   `must_be_blocked_targets` y los conjuntos legales se pintan tal como llegan en
   `waiting_for.data`. Mesa no calcula reglas de combate (D5).
4. **Dos modalidades, un resultado.** Tocar criatura y luego contraparte escribe en
   el borrador lo mismo que arrastrar. Arrastrar nunca es la única forma de declarar.
5. **Confirmación explícita.** La acción que se envía es exactamente el borrador; no
   hay auto-confirmación al cerrar la hoja ni al tocar el campo.

Invariantes comprobables (los contratos de la misión de implementación):

- `borrador.bloqueos ⊆ valid_block_targets` y cada bloqueadora respeta su `block_capacities`.
- Por cada atacante, `|bloqueadoras(borrador, atacante)| ≥ block_requirements[atacante].count`
  antes de habilitar «Confirmar».
- Confirmar envía el borrador, y sólo el borrador.
- Cancelar devuelve el borrador al estado con el que se abrió la ventana.

## 7. Tres direcciones

Las tres son alternativas de **superficie**; ninguna toca el motor ni el puente.

### A · Hoja compacta + campo directo

El panel pasa a ser una hoja inferior con una fila por atacante («Ataca a P1», «Bloqueada
por 2») y fichas de bloqueadora; el campo sigue permitiendo tocar para asignar, y la hoja
es el resumen editable.

- **A favor**: cambio pequeño; reutiliza el panel actual; los controles pueden cumplir 44 px.
- **En contra**: no elimina el defecto medido. La hoja ocupa el 63.5 % del alto en 844×390
  y el recorrido de 746 px entre bloqueadora y atacante sigue existiendo para el camino de
  campo; con dos superficies vivas, el riesgo de que diverjan es real si no comparten borrador.

### B · Modo de declaración con lista compacta

Al entrar en la ventana, la mesa atenúa lo que no participa y el panel muestra la lista
completa de pares legales (atacante → bloqueadora). La lista es el camino principal y el
campo sólo abre la lista en el par tocado.

- **A favor**: independiente de la geometría; recorrido cero; teclado y lector de pantalla
  funcionan sin trucos; el estado del arte es una lista de acciones legales, no un gesto.
- **En contra**: degrada el campo a atajo, y D7 pide que la interacción directa con el campo
  sea el camino principal cuando es alcanzable. Además añade un modo con entrada y salida
  que hoy no existe en ninguna otra ventana.

### C · Híbrido: campo + hoja + lista sincronizada

El mismo borrador se pinta tres veces: el campo (tocar par), una hoja anclada a la zona del
par (fichas compactas, no una hoja a pantalla completa) y una lista accesible equivalente.
El campo es el camino principal; la hoja y la lista completan la declaración sin obligar a
desplazarse entre superficies alejadas.

- **A favor**: cumple D6 (≥ 44 px), D7 (campo primero, panel completo y sincronizado) y D8
  (ningún recorrido interno obligatorio) a la vez, y deja Phase como única autoridad.
- **En contra**: es la de más trabajo, y su único riesgo serio es la divergencia entre las
  tres vistas; se mitiga con un reducer único y tres componentes de sólo lectura.

## 8. Recomendación

**C**, en dos misiones separadas:

1. **UX-COMBAT-DECLARATION** — reducer del borrador + hoja anclada al par + lista accesible.
   Criterios de salida: en 320×844, 375×812, 390×844 y 844×390 el par se alcanza sin
   desplazamiento interno obligatorio, o la lista completa la declaración con cero
   desplazamientos; objetivo táctil ≥ 44 px también en horizontal; toda restricción mostrada
   es la que publica Phase; ninguna acción legal desaparece del panel.
2. **UX-COMBAT-RESOLUTION** — superficie de reparto de daño. Hoy el panel ofrece **una**
   opción (la candidata de Phase) y no permite editar cifras; D3 decide si eso es un límite
   del generador o del motor. Si el motor acepta otros repartos legales, la superficie puede
   ofrecer un editor numérico **sólo** con los mínimos letales que publica el prompt
   (`blockers[].lethal_minimum`) y validación del motor al confirmar; nunca una cifra
   calculada en TypeScript.

Por qué no A ni B: A no elimina el recorrido medido —lo reparte entre dos superficies— y B
elimina el camino de campo que D7 protege. C es la única que satisface los tres criterios
(D6, D7, D8) sin inventar reglas ni duplicar el estado.

> **Ejecutado** (fase 3, reconocimiento): ver `docs/UX-COMBAT-RECON.md`. Se midieron
> los dos únicos fixtures de combate del pin (`declare-attackers`, `declare-blockers`)
> en seis viewports, con geometría y acciones separadas y las cartas acotadas a los dos
> campos. Tres cosas quedan **fuera** de lo medido y así se declaran: la asignación de
> daño y su orden (sin fixture, D1), la vista del asiento que no declara (sin fixture
> proyectado, D2) y la expresividad del reparto (acotada por el motor, D3). El orden de
> disparos simultáneos (`OrderTriggers`) es otro problema distinto del orden de
> bloqueadoras (CR 509.2) y de la asignación de daño (CR 510.1c/d): no se mezclan.
