# UX-BOARD 2.0 · experimento ejecutable

Documento de la **etapa 3**: qué se construyó para poder decidir, qué se midió y
qué recomendación sale de las capturas. No se fusiona la transformación visual y
no se despliega nada. La evidencia visual está en
[`docs/ux-board-2.0/index.html`](ux-board-2.0/index.html) (10 capturas reales).

> **Estado desde TECH-CI (RESOLUTION 1.3).** UX-BOARD 2.0 queda **detenido** y su
> código sale del árbol de producción: el banco `/lab` vive en el tag
> `ux-board-2.0-experiment` (`bd3ddf8`), recuperable con
> `git show ux-board-2.0-experiment:src/routes/lab/+page.svelte`.
>
> **Clasificación corregida de la evidencia.** Las capturas son de la aplicación
> real en Chromium (no hay maquetas ni arte inventado), pero **los estados son
> sintéticos**: `+page.svelte` construía a mano un `EngineSnapshot` con objetos y
> ventanas de ejemplo y lo publicaba en la sesión. No son partidas completas
> ejecutadas por Phase, no prueban reglas y no certifican el motor. Sirven para
> comparar geometría y jerarquía, nada más.

## 1. Qué existe ahora en el árbol

| Pieza | Ruta | Qué es |
| --- | --- | --- |
| Banco de composiciones | `src/routes/lab/+page.svelte` | Ruta **experimental** (no enlazada desde la app). Construye seis estados con la forma de `EngineSnapshot`, los publica en la sesión real y monta una de las cuatro composiciones. |
| Composición | `src/lib/components/lab/LabBoard.svelte` | Las cuatro variantes (D1, D3, M1, M2) sobre el mismo estado: cambian geometría y prioridades, no los componentes de decisión. |
| Campo adaptativo | `src/lib/components/lab/LabField.svelte` | Filas por clase, fichas idénticas agrupadas con contador, desbordamiento agrupado «+N» que se abre y se pliega; el tope de fila depende del viewport. |
| Mano | `src/lib/components/lab/LabHand.svelte` | Tres modos reales: abanico (escritorio ancho), bandeja con desplazamiento y paginador (móvil). |
| Carta de mesa | `src/lib/components/lab/LabCard.svelte` | Ficha a escala de mesa: color por tipo, nombre, P/T o lealtad, girada. El texto completo no vive aquí: vive en la inspección. |

Superficies **reales** reutilizadas sin cambios: `DecisionPanel` (con todas sus
ventanas, incluido `DamageAssignment`), `StackPanel` y la sesión
(`session.snapshot`). Ninguna regla se implementa en el laboratorio.

Estados disponibles: `initial`, `dense`, `combat`, `damage`, `hand`, `stack`.
Se abren con `/lab?variant=d1&state=dense`; `&chrome=0` oculta la leyenda para
capturas limpias.

## 2. Qué hace distinto el tablero

- **No impone tres filas rígidas.** Cada asiento pinta sólo las filas con
  contenido (criaturas · otros · tierras) y reparte el alto entre las que hay.
- **Aprovecha el espacio vacío**: con dos permanentes el campo no reserva media
  pantalla; con quince, agrupa y despliega.
- **Desbordamiento agrupado y distinguible**: la ficha «+N» es un control de
  44 px (`button`) con etiqueta de fila; al pulsarla aparecen los objetos
  individuales, que siguen siendo seleccionables uno a uno. Nunca se sustituye
  un permanente por un número sin abrirlo.
- **Fichas idénticas**: un solo tile con contador `×N`; el resto de objetos
  mantiene su tile.
- **Densidad por composición**: 9 por fila en D1, 14 en D3, 2 en M1 y 5 en M2.
- **Prioridad cuando hay decisión**: en M1, si la ventana abierta es de combate o de
  reparto de daño, la mesa cede alto a la hoja (30/52 en vez de 52/30). Es la
  única regla de "tablero inteligente" que depende de la decisión actual y no
  sólo del número de permanentes.

## 3. Medidas (Chromium real, `/lab`)

| Composición | Viewport | Desbordamiento de página | Cartas pintadas | Observación |
| --- | --- | --- | --- | --- |
| D1 densa | 1920×1080 | 0 px | 28 | mesa de 5 + 15 permanentes, raíl de 384 px |
| D1 daño | 1920×1080 | 0 px | 11 | editor real con dos bloqueadoras y arrollar |
| D1 combate | 1920×1080 | 0 px | 15 | `DeclareAttackers` en el raíl |
| D1 mano 17 | 1920×1080 | 0 px | 24 | bandeja con desplazamiento |
| D3 densa | 3840×2160 | 0 px | 28 | cartas de 112 px, HUD en esquinas |
| M1 densa | 390×844 | 0 px | 14 | mano paginada; la hoja desplaza por dentro |
| M1 daño | 390×844 | 0 px | 9 | la mesa cede alto y el editor completo queda a la vista |
| M2 densa | 844×390 | 0 px | 25 | dos bandas con scroll interno; mano de 46 px |
| M2 combate | 844×390 | 0 px | 15 | dos bandas + decisión a la derecha |

## 4. Hallazgos que condicionan la dirección

1. **El host de decisión es el cuello de botella, no el tablero.** En D1 con
   336 px el editor truncaba los nombres de las bloqueadoras y su pie quedaba
   fuera de la vista; con 384 px sigue necesitando desplazamiento con dos filas.
   Cualquier composición con raíl exige un editor de una sola columna realmente
   compacto (fila de 56–64 px, nombre a dos líneas, importe y stepper en la
   misma línea).
2. **`DecisionPanel` trae su propio ancho y su propio aire.** En la banda de D3
   el contenido se agrupa a la derecha y deja una región vacía a la izquierda; en
   móvil su altura por defecto excede el viewport y hay que darle contenedor
   acotado con scroll propio (`overflow: auto` + `min-height: 0`) o la página
   entera crece. Reutilizarlo da fidelidad, pero la dirección final necesita un
   host que acepte densidad (variante compacta del panel, sin duplicar
   capacidades).
3. **La mano en abanico no escala sola.** Con 17 cartas el abanico real se
   recorta; la bandeja con desplazamiento (D1) y el paginador (M1) sí funcionan.
4. **D3 gana en 4K sin discusión** (mesa a sangre, cartas grandes, cero
   desbordamiento). Su coste es información permanente reducida a una franja.
5. **M2 es la composición más lejos de estar lista**: en 390 px de alto dos
   filas por campo no caben con la carta mínima legible. Con 58 px por carta
   (81 px de alto) cada banda sólo muestra una fila y el resto se desplaza; con
   menos de 56 px la ficha deja de ser legible.

## 5. Recomendación

- **Escritorio (900–1999 px): D1 evolucionado**, tal como se pidió, con el raíl a
  384 px y el editor rediseñado en una columna compacta; fases arriba y mano en
  bandeja.
- **≥ 2000 px y 4K: D3**, que es la única que aprovecha el espacio sin dejar
  huecos.
- **Móvil vertical: M1**, con la hoja de decisión y mano paginada; hay que
  resolver el desbordamiento del panel (variante compacta, no scroll de página).
- **Móvil horizontal: M2 se descarta en su forma actual**; se conserva la idea
  (bandas + decisión a la derecha) para una segunda iteración con **una fila por
  campo** y desbordamiento agrupado, a 58–64 px por carta.

Ninguna de las cuatro se lleva a producción en esta entrega: la decisión de
dirección es del usuario, y el corte de implementación (host de decisión primero)
está descrito en [`UX-BOARD-2.0.md`](UX-BOARD-2.0.md) §6.

## 6. Lo que no se tocó

Producción (`/`, `Board`, `Hand`, `Battlefield`, `DecisionPanel`) queda intacta;
la ruta `/lab` es un banco aislado. Contratos del motor, autoridad de Phase y
privacidad de mano no cambian: el laboratorio sólo publica snapshots en la
sesión y usa sus superficies.

## 7. Reproducir

```bash
bun run dev                     # 5173
# /lab?variant=d1&state=dense   ← composición y estado
bun --bun playwright test       # el banco no añade e2e propios: se mide con capturas
```

Las diez capturas de `docs/ux-board-2.0/` se generaron con Chromium real sobre
esa ruta; no hay maquetas ni ilustraciones inventadas.

## 8. Estado de CI de esta entrega

| Run | Commit | Resultado |
| --- | --- | --- |
| `47244230964` | `9bc6fdc` | rojo: `browser (1)`, `Chromium global gate`, `Required CI gate` |
| — | `a7a55b3` (sólo documentación) | **rojo, mismo conjunto de fallos** |

Los siete fallos están todos en `tests/e2e/ux-combat-resolution.spec.ts`
(líneas 476 · 498 · 526 · 603 · 648 · 680 · 709) y se repiten **de forma
determinista** en un commit que sólo toca documentación, así que no los introdujo
el banco `/lab`.

Evidencia anotada por el propio spec (`classification: engine`):

```json
{"classification":"engine","waitingBefore":"AssignBlockerDamage","waitingAfter":"AssignBlockerDamage",
 "actionsApplied":[2,2],"readyRemaining":0,"readyIssues":[],"confirmDisabled":false,
 "clickError":null,"rejection":null,"distribution":[["1",3],["2",0]]}
```

Lectura: el borrador llega a estado válido (`readyIssues: []`, confirmación
habilitada), se pulsa confirmar y **la revisión no avanza** (`actionsApplied`
igual antes y después), de modo que la ventana sigue abierta. La aserción que
cae es `expect(evidence.actionsApplied[1]).toBeGreaterThan(appliedBefore)`.

En local esas siete pruebas se **saltan** (`la fixture no abre la ventana en este
entorno`) porque el escenario real exige el motor WASM que compila CI. Es decir:
la suite de RESOLUTION tiene siete pruebas que **nunca se han ejecutado fuera de
CI** y fallan allí desde estos commits.

Consecuencias declaradas:

- `main` **no puede certificarse** con este árbol: `#101` sigue en Draft y no se
  fusiona nada.
- Es un bloqueante de la etapa 1, no del tablero: el editor produce un reparto
  válido para Mesa y el motor no lo acepta (o el envío no sale). Primer paso
  para arreglarlo: reproducir con el motor compilado (artefacto de CI, hoy no
  descargable desde este entorno) y comparar la forma del payload de
  `AssignBlockerDamage` con la que publica la ventana.
