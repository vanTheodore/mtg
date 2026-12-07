# Phase Mirror 4.0 — checkpoint parcial, no paridad

**El PR debe seguir en Draft.** Esta es evidencia de progreso y de defectos, no una certificación de la experiencia completa.

## Posición y privacidad

La misma partida sintética se generó con Phase `4aafdda3b33db2d34685cfcd9cb644b54f57f8d2`, mediante 569 acciones aceptadas: turno 35, 35 permanentes y declaración de atacantes. Su estado completo y traza no se publican: incluyen zonas ocultas. SHA-256 de la posición: `9eaa94c3a2409295d22429126150f0f39d2718f24561347acbb2088678f02578`. Las bandas inferiores de **todas** las imágenes de esta carpeta están opacadas para no mostrar la mano local, aunque la partida es sintética. También se opacaron las copias de carpetas 3 y 3.1 en el árbol actual. **Las imágenes originales de 3 siguen en el historial Git ya publicado y mostraban esa mano sintética**; no se ha reescrito el historial.

El navegador fue Chromium `153.0.8010.0`, arte remoto bloqueado y tema oscuro. El binario Mesa E2E es el de CI verificado en `98f2ea1`, SHA-256 `64304f0c1abbfd2bd1d0f31aad8214a0355e49fb06fc3a413b0bdb7d993ebfb9`, **sin los cambios locales Rust**. Referencia Phase y sus fuentes permanecieron intocadas.

Las capturas anteriores se tomaron sobre `98f2ea1` con cambios locales y las posteriores sobre `b8edd17` con cambios locales; ninguno de esos árboles dirty quedó identificado íntegramente, por lo que **no son reproducibles a partir de esos commits solamente**. Los datos y scripts publicados permiten generar una nueva posición equivalente y tomar otra comparación, no reconstruir exactamente esas dos capturas. Las capturas y mediciones son previas al commit de este checkpoint y pueden no reflejar cada ajuste posterior.

## Antes / después

| Tamaño | Antes: Phase · Mesa · superposición · diferencia | Después: Phase · Mesa · superposición · diferencia | MAE RGB global antes → después |
|---|---|---|---|
| 1440×900 | [Phase](1440x900-before-phase.png) · [Mesa](1440x900-before-mesa.png) · [overlay](1440x900-before-overlay.png) · [diferencia](1440x900-before-difference.png) | [Phase](1440x900-after-phase.png) · [Mesa](1440x900-after-mesa.png) · [overlay](1440x900-after-overlay.png) · [diferencia](1440x900-after-difference.png) | 0.167049 → 0.0957986 |
| 390×844 | [Phase](390x844-before-phase.png) · [Mesa](390x844-before-mesa.png) · [overlay](390x844-before-overlay.png) · [diferencia](390x844-before-difference.png) | [Phase](390x844-after-phase.png) · [Mesa](390x844-after-mesa.png) · [overlay](390x844-after-overlay.png) · [diferencia](390x844-after-difference.png) | 0.238931 → 0.216505 |
| 320×844 | Sin captura comparable | [Phase](320x844-after-phase.png) · [Mesa](320x844-after-mesa.png) | Sin comparación |

[Datos de distancia](distance.json). MAE es promedio absoluto por canal en imagen completa **antes de opacar la mano**, afectado por fondo, arte ausente, animación y capturas separadas de Phase; las imágenes aquí opacadas no permiten recalcular exactamente ese valor. Un número menor no prueba paridad visual ni semántica. La captura anterior a 320 falló por Chromium; la nueva sí se completó, pero no existe par antes/después válido.

El agrupamiento se acerca al original; siguen diferencias visibles de posición vertical, tierras, HUD, mano y decisiones. El botón `Elegir` de una pila en una elección móvil puede quedar cubierto por la confirmación; la carta aún abre el selector, pero es **defecto pendiente**, no divergencia autorizada. No se ha validado el picker en todos los contextos ni su geometría frente a Phase.

## Geometría y comportamiento

[Resumen geométrico](geometry-summary.json): en esta posición se emparejaron 35/35 IDs públicos por tamaño, sin diferencias de proyección pública en el comparador usado. El error absoluto medio normalizado de centros (x, y) fue `(0.00865, 0.05558)` a 1440, `(0.06229, 0.08150)` a 390 y `(0.03224, 0.09205)` a 320. El chequeo de impacto central detectó 0, 0 y 7 discrepancias respectivamente. Estos promedios asignan a todos los miembros colapsados el rectángulo de su representante; visibilidad comprueba el rectángulo dentro del viewport e impacto solo el centro, no son pruebas completas de oclusión ni accesibilidad.

Una segunda partida natural con cinco atacantes, generada con 327 acciones aceptadas, verificó en 390 y 1440 la selección de dos IDs exactos y la aceptación de la declaración en motor. Una prueba adicional **construida**, no partida natural, verifica que una elección restringida a tres miembros de cinco limita la cantidad a dos, envía los IDs correctos y recibe respuesta exitosa del motor. Las pruebas dependen del WASM de línea base mencionado; las partidas completas privadas son externas y las pruebas genuinas se omiten si no se suministran explícitamente.

En la revisión local más reciente pasaron `bun run check`, `bun run test`, `bun run build`, 21 pruebas focales de elección, pila, drawer, HUD, pago manual y experiencia, y la prueba construida adicional. Esto no equivale a toda la suite E2E ni compila el bridge modificado. El CI del commit publicado anterior `b8edd17` terminó con los cuatro shards browser fallidos; el candidato upstream pasó su compilación/AST y suite original, pero corresponde a otra revisión y no valida este checkpoint.

## Pendiente antes de cerrar

Compilar y probar bridge y WASM del árbol actual; corregir y verificar CI completo; comparar explícitamente interacciones y consecuencias Phase/Svelte para costes, objetivos, bloqueo y autoridad; cubrir mano, companion, inspección, pila, prioridad, táctil, temas y responsive en partidas genuinas; resolver la oclusión y demás discrepancias de composición; generar evidencias con árboles identificables y sin zonas privadas. No fusionar ni presentar estas métricas como paridad.
