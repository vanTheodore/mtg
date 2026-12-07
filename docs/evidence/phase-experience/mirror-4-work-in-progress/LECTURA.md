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

## Definición de las mediciones diferenciales

La distancia visual global es el **error absoluto medio por canal RGB**, normalizado al rango de color de ImageMagick: para cada píxel y canal se calcula `|Phase − Mesa|`, se suman esas diferencias y se dividen por el número de componentes y por el máximo del canal. El resultado está entre 0 y 1. Se calculan pares completos del mismo tamaño, posición, pin, navegador, binario WASM y configuración; el comparador rechaza tamaños faltantes o capturas incompletas. El tema claro u oscuro registrado es el de Mesa: Phase se ejecuta con su apariencia upstream predeterminada, no se afirma que disponga de un tema claro equivalente. Cada captura de Phase es independiente y puede variar por tiempo de carga y renderizado.

Además, el comparador divide cada imagen en una cuadrícula fija de 3×3, calcula el MAE RGB de 8 bits de cada celda y registra la **peor celda**, así como el peor viewport y el mayor empeoramiento entre viewports. No promediar las escenas antes de comprobar cada una: una reducción global puede ocultar una regresión local. Las cuadrículas son solo un detector de diferencias concentradas, no modelos perceptuales: sus cortes pueden dividir componentes y el fondo común o las ilustraciones ausentes dominan ambas métricas. Los originales, superposiciones y diferencias completas deben inspeccionarse visualmente, además de revisar por separado la geometría normalizada, errores por ID (media, percentil 95 y máximo), visibilidad, hit testing, accesibilidad y las acciones y consecuencias del motor. Ninguna de esas señales individualmente acredita equivalencia. No se debe eliminar contenido, cambiar contraste, ocultar controles ni debilitar una interacción para mejorar el número.

Los archivos originales y reportes de ejecución pueden contener información privada de la posición y se mantienen fuera de Git. El capturador registra la huella del diff y de archivos no seguidos y descarta la ejecución si el código cambia durante las capturas; la procedencia del fixture y del servidor Mesa debe verificarse por separado. El comparador no inventa resultados para capturas fallidas ni promedia pares incompletos.

## Estado de la reconstrucción posterior

Se portaron la geometría de las zonas de esquina y el tamaño de criaturas y se reubicaron las pilas propias en la fila de mano. La biblioteca sólo solicita arte para una carta que el motor proyecta como visible; una biblioteca oculta sigue pudiendo abrirse en Mesa para consultar su cuenta, mientras que Phase no la abre salvo que haya una carta superior visible o una acción. Esta diferencia interactiva sigue pendiente de reconciliarse con la accesibilidad y las acciones legales de biblioteca.

En una captura de trabajo de la partida genuina de cinco atacantes, con arte remoto bloqueado y el binario WASM anterior verificado, el MAE global antes → después fue 0,080128 → 0,044641 a 1440×900; 0,180025 → 0,093208 a 390×844; y 0,214316 → 0,101114 a 320×844. El peor valor de la cuadrícula pasó respectivamente de 0,133810 → 0,081989; 0,262466 → 0,143663; y 0,291597 → 0,147529. Las 29 identidades visibles coincidieron en esa captura, sin diferencias públicas ni discrepancias de hit testing por centro registradas. Son mediciones de una sola posición y tema, no de la versión final: después se incorporó el manejo accesible del desbordamiento. La matriz completa de dos posiciones y dos temas no terminó: la referencia agotó reintentos al cargar el modo local en 1440. No se extrapolan esos números a otras decisiones ni a la versión posterior.

Para el desbordamiento se conserva el cálculo de Phase y su tamaño mínimo, pero se ofrece una región desplazable y enfocable cuando el contenido no cabe; es una adaptación de accesibilidad deliberada, no comportamiento idéntico al upstream. Se reserva también la envolvente geométrica de la rotación de criaturas giradas. En una prueba de presentación fabricada, las 60 fichas pudieron alcanzarse por centro táctil, se desplazó la región por teclado y se volvió a contraer. No es una partida genuina ni sustituye pruebas de reglas. El binario empleado en las pruebas de navegador sigue siendo el anterior, no valida los cambios Rust del bridge; sigue pendiente ejecutar el WASM actual y repetir mediciones y regresiones completas antes de cualquier afirmación de paridad.
