# UX-COMBAT · propuesta (sin implementar)

Estado: **propuesta**. No hay código, ni rama, ni PR. Se apoya en el `main` certificado
`5c15d70` (Phase 0.138.0) y en las cuatro iniciativas UX ya cerradas.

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
4. **Orden de daño simultáneo** (`OrderTriggers`, `AssignCombatDamage` con varios bloques) —
   reutilizar el patrón de orden que ya usa `library_top_arrangement` en la pila.
5. **Fin de combate** — disparos diferidos «this combat» (Phase 0.138.0) anunciados en su
   ventana; el `caf6fad` garantiza que no se pierden ni se duplican.

Fuera de alcance: animaciones nuevas, rediseño del tablero, modos de juego nuevos,
Archenemy. Tampoco se toca el motor.

## 3. Contratos de prueba que debe cumplir

- **Medición, no impresión**: como UX-TARGETING, un `ux-combat-evidence.spec.ts` con
  escenarios deterministas × seis viewports (320×844 … 844×390), midiendo control tocable
  mínimo ≥ 44 px, desbordamiento 0 px y altura de prompt ≤ 0.7.
- **Autoridad**: el asiento que no declara no ve botones de declaración; la prueba del
  asiento ajeno se ejecuta en Chromium contra el WASM real, como en 1.1.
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
- **Riesgo de alcance**: convertir el resumen de daño en una calculadora. No: el motor
  publica la asignación y Mesa la muestra.

## 5. Primer paso propuesto (si se autoriza)

Rama independiente desde `5c15d70`; preflight idéntico al de UP-139; un solo commit de
reconocimiento que mida el estado actual de las cinco superficies con los siete escenarios
de UX-TARGETING como molde, **sin tocar interfaz**, para decidir después qué se implementa.
Ese reconocimiento es la única parte de esta propuesta que se puede ejecutar sin decisión
de producto.

> **Ejecutado** (fase 3, reconocimiento): ver `docs/UX-COMBAT-RECON.md`. Se midieron
> los dos únicos fixtures de combate del pin (`declare-attackers`, `declare-blockers`)
> en seis viewports. Asignación de daño, orden de bloqueadoras y la vista del asiento
> que no declara **no tienen fixture** y por eso quedan como decisiones D1–D3 de ese
> documento, no como medidas.
