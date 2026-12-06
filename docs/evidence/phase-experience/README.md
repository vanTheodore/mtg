# Laboratorio de experiencia: avance y límites

**[Abrir la galería diferencial autónoma](differential-gallery.html)** · [Índice de revisión visual anterior](REVISION-VISUAL.md)

## Mirror 1.2–1.3: comparación y límites

La galería abre directamente desde el archivo HTML, sin servidor ni servicios externos. Incluye pares originales a resolución completa, lado a lado, superposición y diferencia; identifica fixtures, momentos no disponibles y divergencias. La comparación de [lanzamiento y objetivo genuinos](mirror-1.2-live-cast/manifest.json) y la de [sacrificio genuino](mirror-1.3-field-7965f82/manifest.json) usan el motor real. Las imágenes de sacrificio recogen el commit limpio `7965f82` y también el [anterior](mirror-1.3-sacrifice/manifest.json), antes de los cambios de giro, orientación y señalización. Los manifiestos conservan condiciones, límites y hashes. Las capturas no certifican paridad visual.

En sacrificio se compara el gesto y respuesta del asiento 0. Con Control total para ambos asientos, la proyección filtrada posterior coincide para el asiento 1, pero Phase local mantiene visible el asiento 0 y Mesa cambia de asiento; por ello no se presenta un par visual posterior como equivalente. En Standard, Mesa emite un pase automático adicional. Las preferencias se preparan de forma distinta en cada cliente. El fondo se fija, arte remoto se bloquea y las barajas sintéticas no representan una partida privada real.

El nuevo `scripts/phase-mirror/mutations.mjs` carga el mismo estado de partida genuina en Phase y Mesa y aplica siete mutaciones independientes a módulos reales servidos de Mesa: candidato ausente, confirmación indebida, objeto o actor incorrectos, falta de envío, indicación ausente y tierras desplazadas. [Control sin mutar y siete detecciones](mirror-1.3-field-7965f82/mutations-manifest.json) pasaron localmente con árbol limpio; se observa el gesto y el Worker real, sin editar la respuesta del motor ni las observaciones. Esta prueba cubre una decisión a 1440×900, no demuestra la sensibilidad de todo el oráculo ni sustituye la auditoría de las 152 variantes. El manifiesto local identifica sus imágenes, que no se incorporaron al repositorio; al ejecutarse en CI se cargan junto al manifiesto como artefacto del workflow Phase Mirror.

Las pruebas de estrés de tierras en `tests/e2e/phase-field-dense.spec.ts` verifican centro alcanzable y foco a 390 y 1440; son estados sintéticos, no una comparación visual con Phase, ni cubren todas las combinaciones densas de tierras, apoyos y adjuntos. Quedan diferencias notorias de HUD, mano, paneles y layout; falta auditoría semántica completa, comparación genuina de decisiones complejas y evaluación visual del usuario. El PR permanece Draft.

## Evidencia histórica

La evidencia histórica es parcial, **no una certificación de equivalencia con Phase**. En esa medición Phase upstream permaneció intacto, fijado en `48da1400ea8227b9412c7802c510a741d216e0f7`; el pin actual provisional es `4aafdda3b33db2d34685cfcd9cb644f57f8d2`. El [run 47475179876](https://github.com/vanTheodore/mtg/actions/runs/47475179876) compiló su WASM con nightly y wasm-bindgen fijados, construyó su cliente original y abrió por su propia UI el estado `declare-blockers` en Chromium a tres tamaños. Las capturas, el manifiesto y hashes están en el artefacto `phase-original-observations` de ese run (retención 14 días). Reutilizar el artefacto upstream no funcionó con el token CI; se construyó desde fuente. La descarga directa terminó en EOF; las imágenes se recuperaron posteriormente mediante GitHub Actions y están disponibles en `original-reference/` y el índice de revisión visual. La importación usó una base mínima para dos fichas y no comprueba igualdad del estado restaurado, decisiones ni arte; **no es todavía una comparación diferencial de tres vías**. No se sustituyó Phase por una maqueta.

## Bloqueo: comparación y partida natural

[`captures/manifest.json`](captures/manifest.json) y las imágenes acompañantes registran una única situación: `declare-blockers`, semilla 42. Cada combinación de cliente, 1920×1080, 1024×768 o 390×844, y valor solicitado `light` o `dark`, tiene captura inicial, selección provisional y resultado. Se inyectó **el mismo** WASM E2E y fixture en ambos clientes; se bloqueó Scryfall. El estado inicial completo observado (estado, legales, derivado y asiento) tuvo SHA-256 `6d8c8e17fda48a2d322e136708d73880f0fd4b0d3701447020387dd6b04f4f42`. En las 12 combinaciones se seleccionó la bloqueadora 2 y el atacante 1 con ratón o toque real, se confirmó y el motor publicó `blocker_to_attacker["2"] = [1]` y `Priority`.

Esto no compara todo el estado posterior a cada decisión, ni demuestra que ambos valores produzcan temas visuales efectivos distintos: `colorScheme` y localStorage son solicitudes, no una comprobación del tema aplicado. Las cartas sin arte remoto muestran la presentación de respaldo. Las capturas no establecen equivalencia con Phase original ni cobertura de todas las decisiones.

Por separado, `ui-deck-10e.spec.ts` llegó a bloqueo mediante una partida natural con la UI, 132 acciones, y verificó confirmación, evento y estado de combate del motor. El timeout anterior se debió a que el driver buscaba el selector retirado «Disponible para jugar» y pasaba prioridad repetidamente; se actualizó al DOM efectivo. [Captura](arena-live-block-1440x900.png) y [geometría](arena-live-block-1440x900.json). La partida se detuvo después de esa verificación, no llegó al final.

## Interacción y legibilidad

El campo denso ahora conserva tamaños útiles y desplaza filas, en vez de encogerlas hasta hacerlas inalcanzables; en escritorio sube el límite de tamaño de cartas cuando hay espacio. El HUD rival dejó de quedar detrás de la cabecera móvil; el banner de objetivos se apartó de ese asiento y el título de combate se compactó. Las pruebas finales verificaron en Chromium: 60 fichas alcanzables por scroll y toque a 320 px, carta grande a 1920 px, cabecera a 320/390, selección y confirmación de ataque y bloqueo, manos de 7/30 cartas, lanzamiento con objetivo y objetivo directo en el asiento. La matriz de nueve tamaños pasó sin overflow horizontal, con carta de campo de 75 px de ancho a 320 y 390. La suite completa `ux-targeting.spec.ts` también pasó 12/12: incluye pila, cementerio, exilio, objetivo opcional, dos objetivos restringidos y privacidad. Persisten desplazamientos verticales, especialmente en horizontal de poca altura: esto no prueba que todos los elementos sean simultáneamente visibles, ni que paneles abiertos jamás oculten otras cartas.

## Partidas completas y matriz semántica

El controlador jugó tres partidas **hasta GameOver** en el build de producción, con auto-paso recomendado, eligiendo por controles reales para ambos asientos. Las trazas del worker son solo observación del motor: registran solicitudes emitidas por la UI y respuestas, nunca fabrican acciones. `practice-42` terminó en turno 9 (ganador J1, 213 acciones aplicadas); `practice-19` en turno 20 (J2, 427 acciones, siete bloqueos con asignaciones); `sparks-7` en turno 21 (J1, 336 acciones, siete elecciones de objetivo). Ninguna reportó errores de página ni respuestas de acción rechazadas. Son dos enfrentamientos predefinidos, no una muestra general de Magic; el controlador conserva manos, juega la primera carta disponible y usa una política sencilla de combate. [Trazas y capturas](campaigns/).

Las tres campañas se repitieron 3/3 con el worker definitivo (construcción directa reconocida por Vite); las trazas y capturas publicadas corresponden a esa ejecución. El smoke de producción también inicializó el WASM y aceptó la respuesta de mulligan, y los escenarios de combate de desarrollo pasaron 2/2.

La inspección de la pantalla final mostró un modal de «siguiente decisión» duplicado y engañoso sobre el resultado: se eliminó cuando existe `GameOver` con resultado, conservando el banner y Revancha. La prueba comprueba ambos. Las primeras pruebas en producción encontraron además que Vite copiaba el worker TypeScript sin compilar: se corrigió la entrada y se añadió un smoke que inicia el WASM real y conserva la mano en el build de producción.

[`semantic-matrix.json`](semantic-matrix.json) combina el [reporte Playwright](semantic-playwright.json) con [observaciones extraídas de las campañas](campaigns/coverage.json), verificando el hash de cada fuente. El analizador solo agrupa por `WaitingFor` exacto y tipo de acción; requiere una decisión asentada, clic confiable, revisión y asiento iguales y respuesta aceptada. Hay 152 variantes registradas, 5 con ejemplos observados de renderizado/opción/acción y 1 con resultado explícito de motor en los casos mapeados; 152 siguen sin equivalencia Phase verificada. Un ejemplo no demuestra todas las opciones ni una familia semántica completa. Falta explorar estados, generar contraejemplos mínimos y comparar el resultado con Phase original.

## Rendimiento: indicios, no un presupuesto certificado

[`tabletop-metrics.json`](tabletop-metrics.json) mide `/stress`, Vite dev, 30 cartas en mano y dos grupos de 60 fichas, 12 expansiones. Se aborta Scryfall y no interviene el motor. El tiempo desde `button.click()` programático hasta el segundo frame incluye planificación y **no es latencia real de entrada**; CDP mide duraciones del renderer completo y el heap es solo V8 sin GC forzado, no memoria total/WASM/GPU.

| Vista | DOM colapsado / expandido | p50 / p95 ms | mediana layout / estilo / script ms | V8 usado antes / después |
|---|---:|---:|---:|---:|
| 320×800 | 1016 / 1958 | 41,8 / 71,3 | 9,93 / 5,77 / 18,15 | 11,87 / 16,34 MB |
| 1440×900 | 1016 / 1958 | 47,9 / 68,3 | 9,49 / 5,62 / 20,02 | 11,82 / 16,28 MB |

El paso de 52 a 111 elementos con `data-card-id` ocurre al expandir un grupo. En un segundo [experimento de producción](production-input-metrics.json), con 20 clics confiables de Playwright en el control de expansión, el tiempo desde el evento de clic hasta el segundo frame fue p50/p95: base 31,5/37,0 ms y actual 39,3/54,5 ms a 320×800; base 36,7/42,5 ms y actual 38,8/69,5 ms a 1440×900. El heap V8 usado en escritorio fue 5,60→8,32 MB base y 6,75→9,99 MB actual. Las 50/50 tarjetas de la base y 52/52 actuales existentes antes de expandir conservaron sus nodos en la primera expansión. Son muestras pequeñas de un fixture sintético, sin motor ni arte, y las representaciones de ambos clientes difieren; el intervalo desde clic no incluye el retraso previo de entrada y no es INP. CDP muestra más tiempo mediano de layout/script en la versión actual en esta operación; es una oportunidad de perfilado, no prueba causal ni justificación para optimizaciones especulativas. No se midió Phase original ni memoria total.

## Reproducción

Requiere Bun, dependencias instaladas, Chromium Playwright y fixtures/WASM E2E generados por el proyecto o por el artefacto CI. El manifiesto incluye hashes para detectar archivos distintos. Servir la base en el puerto 5174 y esta rama en 5173; se puede extraer la base sin cambiar de rama con `git archive 82f6ac0c6116a56245d8b17d39317c9f4bbdd972 | tar -x -C /tmp/mesa-anterior`, instalar sus dependencias y ejecutar `bun run dev --host 0.0.0.0 --port 5174`. Ejecutar aquí `bun run dev --host 0.0.0.0 --port 5173`. Se necesitan también los módulos JS del adaptador E2E disponibles en ambos servidores; el arnés intercepta el binario y fixture, no esos módulos. Después:

```sh
MESA_LAB_INTERACT=1 MESA_LAB_OUTPUT=docs/evidence/phase-experience/captures node scripts/phase-experience-lab.mjs
PLAYWRIGHT_JSON_OUTPUT_NAME=docs/evidence/phase-experience/semantic-playwright.json bunx playwright test tests/e2e/phase-combat-hit.spec.ts tests/e2e/ux-decision.spec.ts tests/e2e/ui-deck-10e.spec.ts -g 'atacar: seleccionar|bloquear: elegir|prioridad con pila vacía|bloqueo real:' --reporter=json --workers=1
# Con un servidor de producción ya iniciado en 4176:
MESA_E2E_BASE_URL=http://127.0.0.1:4176 MESA_CAMPAIGN_OUTPUT=docs/evidence/phase-experience/campaigns bunx playwright test -c tests/campaign/playwright.config.ts --workers=1
node scripts/analyze-campaign-coverage.mjs docs/evidence/phase-experience/campaigns/coverage.json docs/evidence/phase-experience/campaigns/{practice-42,practice-19,sparks-7}/campaign.json
bun scripts/phase-semantic-matrix.ts docs/evidence/phase-experience/semantic-playwright.json docs/evidence/phase-experience/semantic-matrix.json docs/evidence/phase-experience/campaigns/coverage.json
node scripts/benchmark-tabletop.mjs http://127.0.0.1:5173 docs/evidence/phase-experience/tabletop-metrics.json
# Previews de producción: base en 4175 y actual en 4176.
node scripts/benchmark-production-input.mjs docs/evidence/phase-experience/production-input-metrics.json
```

`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` permite elegir Chromium local; algunos entornos también requieren `LD_LIBRARY_PATH`. El arnés comparativo falla si el hash inicial no coincide o si la interacción solicitada falla. Las tres campañas no cubren exhaustivamente mulligan, maná, pila, objetivos complejos, modos, zonas y prioridad.

## Estado de CI

En `a9ffbec` Phase source (`47475186908`) y Windows (`47475186938`) pasaron; Mesa CI (`47475186971`) falló en shards 1–3, gate Chromium y UX-DECISION (12 incumplimientos). Entre los fallos hay expectativas del cajón de mano eliminado, geometría histórica y controles móviles; deben revisarse individualmente sin descartar regresiones reales. El fallo UX-DECISION se reprodujo: el botón «Ver mesa» medía 26 px en doce casos. Con 44 px mínimos, la comparación local completa pasó 7/7 y el gate pasó con 55 pares y cero controles visibles inferiores a 44 px ([comparación](ux-decision-comparison.md), [datos](ux-decision-comparison.json)); seis pruebas independientes verifican geometría y pulsación. Un intento concurrente agotó el timeout de la matriz y se repitió sin carga paralela. El gate UX-DECISION sigue siendo obligatorio. Estas observaciones corresponden al commit anterior a la corrección del worker y no equivalen a un CI verde del commit nuevo.
