# HUD, maná manual y rail: checkpoint parcial

Código medido: `927f18e6d23d4d17e607bf69b54ff7bd9b6a30ea`, árbol limpio; Phase original `ed241e9a2f79e0483a4bd0963d1d3a247ce59d69`, intacto. Fixture `manual-payment.json` es un estado genuino del motor restaurado, **no** una partida natural seguida hasta él. `mirror-developed.json` procede de acciones genuinas en una partida de prueba. Ambas muestran únicamente el asiento 0. Sin arte remoto; es-419 y movimiento reducido. Detalles, hashes y condiciones en cada informe.

## Hallazgo en Phase

`phase-reference/observations.json` recoge geometría, cinco hit-tests y resultado del clic real en el botón identificado por su texto Manual, con el aviso de primera ejecución descartado. En 320×844 y 390×844 los cinco puntos son interceptados por «Tu prioridad» y el clic expira; en 844×390 y 1440×900 el clic cambia `aria-pressed` a true. Las capturas completas `phase-reference/phase55-reference-*` se tomaron **después** de intentar el clic; en horizontal y escritorio el control ya está activado. Esto revela un defecto también en la referencia y no demuestra el comportamiento de todos los estados.

`manual/` compara el mismo estado restaurado en ambos clientes, pero la captura Phase de esta herramienta incluye un aviso de primera ejecución; no sirve para inferir hit-test de Manual. En Mesa el control se mueve al otro lado del HUD cuando el rail oculta su anclaje por defecto. El archivo de auditoría explica por qué es una divergencia explícita, no una regla original.

## Antes/después: partida desarrollada

`developed/` contiene pantallas completas y observaciones; el checkpoint anterior `7ca59d2` y sus imágenes están en `../composition-7ca59d2/genuine-40/`. `distance/` contiene superposiciones/diferencias completas y matriz 3×3. Las capturas Phase también son ejecuciones separadas y pueden variar; MAE no es una medida de accesibilidad ni prueba de paridad.

| viewport | MAE anterior → candidato | discrepancias de hit-test por centro antes → después | diferencias públicas / visibilidad |
|---|---|---|---|
| 390×844 | .122174 → .121549 | 9 → 9 | 0 / 0 |
| 844×390 | .124684 → .124684 | 13 → 13 | 0 / 0 |
| 1440×900 | .071707 → .071707 | 0 → 0 | 0 / 0 |

La celda inferior izquierda de 390 empeora ligeramente (.193773 → .194149) mientras la inferior central mejora (.173648 → .167657). La mejora agregada no demuestra una mejora global; los 9/13 centros discrepantes incluyen grupos solapados y no establecen por sí solos errores de interacción. La zona de mano y HUD aún se solapa visualmente en la captura portrait. El candidato supera al anterior en el recorrido observado de pago, pero no se ha demostrado que supere al anterior en todos los estados ni que constituya la reconstrucción integral solicitada.

## Pruebas

- `traces/`: siete trazas Playwright del código indicado, con fixture de prueba y sin datos de usuario. Abrir con `bunx playwright show-trace <archivo>`: cuatro viewports, mutación del anclaje cubierto, giro ida/vuelta y ambos caminos de pago. Los tests pasan 7/7; el recorrido de pago activa el maná, lanza, elige objetivo, gira tierra y confirma contra el WASM real.
- 24/24 pruebas focales de rail, clipping, densidad adversarial, grupos, mano, pago y HUD antes de añadir el test de giro; con giro el archivo HUD pasa 5/5. `bun run test`: 1114/1114; `bun run check`: cero errores y avisos. `bun test` sin limitar a `src/lib` no es el comando unitario del proyecto: intentó cargar suites Playwright en Bun y generó 70 errores de carga; no se contabiliza como una suite aprobada. Una primera ejecución concurrente del test HUD tuvo timeout de carga en 844 y pasó aislada y en la ejecución focal posterior.
- La mutación controlada devuelve Manual al lado cubierto y el test detecta que no recibe el punto central; no prueba sensibilidad a todas las mutaciones ni acceso de todos los controles en todos los estados.

CI del checkpoint `e185f47`: campaña de juego de tres semillas pasó; browser (2) y el job de bridge frente a candidato upstream fallaron, por lo que no fue verde. CI de `927f18e` estaba en curso al documentar; el job de bridge frente a candidato upstream ya había fallado. El CI de este commit de evidencias requiere comprobación propia. Puerta 0 sigue abierta: faltan reconstrucción integral, overflow literal, revelación parcial genuina, decisiones encadenadas, mutaciones de autoridad y orden, estabilidad/acceso general y CI verde del HEAD exacto.
