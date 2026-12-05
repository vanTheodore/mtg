# Laboratorio de experiencia: avance y límites

Este directorio es evidencia parcial, **no una certificación de Phase ni de una partida completa**. Phase upstream permanece intacto, fijado en `48da1400ea8227b9412c7802c510a741d216e0f7`. La comparación ejecutada comprende Mesa de la base `82f6ac0c6116a56245d8b17d39317c9f4bbdd972` y la presentación Svelte de esta rama; no incluye el cliente original de Phase. Su adaptador WASM es distinto y no se pudo obtener aquí el artefacto upstream construido. No se sustituyó por una maqueta.

## Bloqueo: comparación y partida natural

[`captures/manifest.json`](captures/manifest.json) y las imágenes acompañantes registran una única situación: `declare-blockers`, semilla 42. Cada combinación de cliente, 1920×1080, 1024×768 o 390×844, y valor solicitado `light` o `dark`, tiene captura inicial, selección provisional y resultado. Se inyectó **el mismo** WASM E2E y fixture en ambos clientes; se bloqueó Scryfall. El estado inicial completo observado (estado, legales, derivado y asiento) tuvo SHA-256 `6d8c8e17fda48a2d322e136708d73880f0fd4b0d3701447020387dd6b04f4f42`. En las 12 combinaciones se seleccionó la bloqueadora 2 y el atacante 1 con ratón o toque real, se confirmó y el motor publicó `blocker_to_attacker["2"] = [1]` y `Priority`.

Esto no compara todo el estado posterior a cada decisión, ni demuestra que ambos valores produzcan temas visuales efectivos distintos: `colorScheme` y localStorage son solicitudes, no una comprobación del tema aplicado. Las cartas sin arte remoto muestran la presentación de respaldo. Las capturas no establecen equivalencia con Phase original ni cobertura de todas las decisiones.

Por separado, `ui-deck-10e.spec.ts` llegó a bloqueo mediante una partida natural con la UI, 132 acciones, y verificó confirmación, evento y estado de combate del motor. El timeout anterior se debió a que el driver buscaba el selector retirado «Disponible para jugar» y pasaba prioridad repetidamente; se actualizó al DOM efectivo. [Captura](arena-live-block-1440x900.png) y [geometría](arena-live-block-1440x900.json). La partida se detuvo después de esa verificación, no llegó al final.

## Interacción y legibilidad

El campo denso ahora conserva tamaños útiles y desplaza filas, en vez de encogerlas hasta hacerlas inalcanzables; en escritorio sube el límite de tamaño de cartas cuando hay espacio. El HUD rival dejó de quedar detrás de la cabecera móvil; el banner de objetivos se apartó de ese asiento y el título de combate se compactó. Las pruebas finales verificaron en Chromium: 60 fichas alcanzables por scroll y toque a 320 px, carta grande a 1920 px, cabecera a 320/390, selección y confirmación de ataque y bloqueo, manos de 7/30 cartas, lanzamiento con objetivo y objetivo directo en el asiento. La matriz de nueve tamaños pasó sin overflow horizontal, con carta de campo de 75 px de ancho a 320 y 390. La suite completa `ux-targeting.spec.ts` también pasó 12/12: incluye pila, cementerio, exilio, objetivo opcional, dos objetivos restringidos y privacidad. Persisten desplazamientos verticales, especialmente en horizontal de poca altura: esto no prueba que todos los elementos sean simultáneamente visibles, ni que paneles abiertos jamás oculten otras cartas.

## Matriz semántica

[`semantic-matrix.json`](semantic-matrix.json) se genera con `scripts/phase-semantic-matrix.ts` desde el [reporte Playwright](semantic-playwright.json), cuyo hash se incluye. Hay 152 variantes registradas; solo 3 tienen ejemplos observados de renderizado, opciones e interacción, y solo 1 tiene un resultado de motor explícitamente comprobado en los casos mapeados. Las 152 carecen de equivalencia Phase verificada. `observed-example` significa exactamente un caso parcial, no que todas las opciones de la variante funcionen. Los tests ausentes, fallidos, omitidos o no mapeados quedan `unverified`. Todavía faltan exploración automática de variantes y contraejemplos mínimos, múltiples decisiones y evaluación con cliente Phase original.

## Rendimiento: indicios, no un presupuesto certificado

[`tabletop-metrics.json`](tabletop-metrics.json) mide `/stress`, Vite dev, 30 cartas en mano y dos grupos de 60 fichas, 12 expansiones. Se aborta Scryfall y no interviene el motor. El tiempo desde `button.click()` programático hasta el segundo frame incluye planificación y **no es latencia real de entrada**; CDP mide duraciones del renderer completo y el heap es solo V8 sin GC forzado, no memoria total/WASM/GPU.

| Vista | DOM colapsado / expandido | p50 / p95 ms | mediana layout / estilo / script ms | V8 usado antes / después |
|---|---:|---:|---:|---:|
| 320×800 | 1016 / 1958 | 41,8 / 71,3 | 9,93 / 5,77 / 18,15 | 11,87 / 16,34 MB |
| 1440×900 | 1016 / 1958 | 47,9 / 68,3 | 9,49 / 5,62 / 20,02 | 11,82 / 16,28 MB |

El paso de 52 a 111 elementos con `data-card-id` ocurre al expandir un grupo. Los resultados fluctúan; no sustentan una mejora radical frente al baseline ni una arquitectura alternativa. Falta perfilado de producción, latencia de entrada real, memoria total, estabilidad de identidad y juegos largos.

## Reproducción

Requiere Bun, dependencias instaladas, Chromium Playwright y fixtures/WASM E2E generados por el proyecto o por el artefacto CI. El manifiesto incluye hashes para detectar archivos distintos. Servir la base en el puerto 5174 y esta rama en 5173; se puede extraer la base sin cambiar de rama con `git archive 82f6ac0c6116a56245d8b17d39317c9f4bbdd972 | tar -x -C /tmp/mesa-anterior`, instalar sus dependencias y ejecutar `bun run dev --host 0.0.0.0 --port 5174`. Ejecutar aquí `bun run dev --host 0.0.0.0 --port 5173`. Se necesitan también los módulos JS del adaptador E2E disponibles en ambos servidores; el arnés intercepta el binario y fixture, no esos módulos. Después:

```sh
MESA_LAB_INTERACT=1 MESA_LAB_OUTPUT=docs/evidence/phase-experience/captures node scripts/phase-experience-lab.mjs
PLAYWRIGHT_JSON_OUTPUT_NAME=docs/evidence/phase-experience/semantic-playwright.json bunx playwright test tests/e2e/phase-combat-hit.spec.ts tests/e2e/ux-decision.spec.ts tests/e2e/ui-deck-10e.spec.ts -g 'atacar: seleccionar|bloquear: elegir|prioridad con pila vacía|bloqueo real:' --reporter=json --workers=1
bun scripts/phase-semantic-matrix.ts docs/evidence/phase-experience/semantic-playwright.json docs/evidence/phase-experience/semantic-matrix.json
node scripts/benchmark-tabletop.mjs http://127.0.0.1:5173 docs/evidence/phase-experience/tabletop-metrics.json
```

`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` permite elegir Chromium local; algunos entornos también requieren `LD_LIBRARY_PATH`. El arnés falla si el hash inicial no coincide o si la interacción solicitada falla. Las pruebas no sustituyen las campañas autónomas hasta el final de partidas, ni cubren exhaustivamente mulligan, maná, pila, objetivos complejos, modos, zonas y prioridad.

## Estado de CI

Para el último commit previo a este trabajo, los workflows Phase source (`47470981425`) y Windows (`47470981413`) terminaron correctamente. Mesa CI (`47470981423`) falló en el check estático y en el gate Chromium global; las anotaciones remotas solo detallan códigos de salida y ausencia del reporte global. Localmente se corrigieron tipos de un test y pasaron `check`, unitarias, `engine:verify`, `build`, `phase:audit` y el descubrimiento Playwright, pero esto **no equivale** a un CI remoto verde ni a ejecutar todas las shards. Hay que revisar los resultados del nuevo commit y las pruebas históricas restantes antes de certificar.
