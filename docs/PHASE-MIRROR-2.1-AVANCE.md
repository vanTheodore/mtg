# Phase Mirror 2.1 — avance y límites

El objetivo es reconstruir Phase en Svelte, no certificar una interfaz compatible por número de pruebas. Este documento registra trabajo parcial; el PR sigue Draft.

## Drawer de mano

**Fuente:** `client/src/components/hand/{PlayerHand,MobileHandDrawer,HandBadge}.tsx`, `viewmodel/cardActionChoice.ts`, `useCardOrganizer` del pin Phase `4aafdda3`. El abanico original ordena exilio, mano, cementerio y companion; el drawer muestra únicamente la mano de la perspectiva activa, en grid, con ordenar/filtrar. Un toque móvil sobre el abanico abre el drawer; una acción única permitida se despacha salvo que requiera confirmación; múltiples ofertas y costes que consumen la fuente exigen elegir. Cierra ante ventanas de objetivos/X/pago, utiliza foco modal y gestos de cierre; la inspección y el selector de habilidad cooperan con él.

**Svelte:** `Hand.svelte` mantiene el mismo conjunto de objetos y la legalidad proyectada; `MobileHandDrawer.svelte` recibe la mano de la perspectiva, usa `sheetActions` y la misma bandera de consumo del motor que `decisionProjection`, y no implementa reglas de juego. El diálogo nativo mantiene la modalidad y devuelve el foco; revalida la oferta al confirmar, cierra ante cambios de asiento/handoff/resultado o las ventanas relevantes, y descarta el selector cuando se retira la oferta o la prioridad. Al estar cerrado no monta cartas adicionales que alteren el árbol de accesibilidad o selectores. El gesto de cierre en cabecera no sustituye el botón accesible.

**Brechas explícitas:** el badge está integrado en el flujo del HUD Svelte, pero todavía no reproduce toda la composición del `HandBadge` y las placas originales. En móvil tocar la carta del abanico todavía usa los controles heredados en vez de abrir el drawer; falta unificar los dos caminos sin perder las interacciones de decisiones, pago y pruebas de accesibilidad. El organizador sólo implementa orden original/nombre y filtro jugables: faltan ejes y persistencia de Phase. La inspección abre el diálogo existente en vez de la preview pegajosa/long-press de Phase; faltan animación spring y swipe sobre toda la superficie con arbitraje de scroll, preferencia `confirmActivations`, companion, confirmación idéntica en todas las superficies y una prueba diferencial visual. No se afirma paridad del drawer.

**Pruebas:** `phase-mobile-hand-drawer.spec.ts` usa un snapshot de presentación construido para comprobar lista, orden, filtro, foco, Escape, elección de varias ofertas, no autodispatch de `consumes_source` y transición de prioridad/objetivos. `phase-drawer-engine.spec.ts` usa el fixture `target-cast` con el WASM real para lanzar y elegir objetivo a 390/1440: el estado inicial es fixture, no partida gemela genuina. Ninguna es comparación de los dos clientes.

## Presupuesto de CI y causa de cancelación

En el [run 47713763140](https://github.com/vanTheodore/mtg/actions/runs/47713763140), para `06fa0e8`, los jobs browser 1 y 4 publicaron la anotación **“The job has exceeded the maximum execution time of 20m0s”** mientras ejecutaban Playwright. La matriz tiene `fail-fast: false`; no fue fail-fast. Sin sus informes el Chromium global gate y Required CI gate fallaron. El run anterior `4b36ade` también tuvo un fallo real del shard 2 por el selector de HUD retirado (corregido y probado por separado), además de cancelaciones de shards: no deben atribuirse todas a una sola causa sin anotaciones. La concurrencia de workflow cancela ejecuciones PR sustituidas, pero los avisos de timeout identifican la causa inmediata de estos dos jobs de `06fa0e8`; no atribuirlas a infraestructura sin evidencia. En el run `5d7715e`, el badge inicial además interceptó los accesos a cementerio/exilio y su nombre accesible no coincidía con su texto: se reprodujeron los dos fallos y se integró el badge en el flujo del HUD en vez de superponerlo sobre el campo. Se exige repetir las pruebas y el CI. El timeout de job sube a 40 minutos; no cambian las pruebas, los timeouts individuales ni los gates. Se requiere un run nuevo completo para saber si basta.

## Tamaño del PR en 06fa0e8

Comparación reproducible `git diff --numstat 82f6ac0c6116a56245d8b17d39317c9f4bbdd972...06fa0e8`; clasificación excluyente por ruta, binarios no cuentan líneas (no por contenido semántico). Son **801 rutas, 182.464 líneas añadidas y 20.465 eliminadas**, con 220 binarios reportados sin líneas. El desglose es un inventario por ruta, no revisión exhaustiva de autoría ni código ejecutable:

| Categoría | Rutas | Añadidas | Eliminadas | Binarios |
|---|---:|---:|---:|---:|
| Phase vendorizado: `crates/phase-engine`, `phase-parser`, `phase-ast` (incluye pruebas y fixtures upstream) | 364 | 94.743 | 13.665 | 2 |
| Evidencia visual y datos en `docs/evidence` | 278 | 76.211 | 0 | 218 |
| Producción y puente en `src`, `crates/mtg-engine-wasm`, `client` excluyendo pruebas y generados identificados | 56 | 5.447 | 4.488 | 0 |
| Pruebas fuera de upstream y evidencia | 64 | 2.267 | 2.297 | 0 |
| Fixtures/procedencia fuera de evidencia | 6 | 1.119 | 0 | 0 |
| Generados/datos fuera de upstream y evidencia identificados por ruta | 1 | 137 | 0 | 0 |
| Scripts y herramientas | 20 | 1.793 | 3 | 0 |
| Configuración y documentación restante | 12 | 747 | 12 | 0 |

La categoría de evidencia incluye 39 JSON con 75.351 líneas y 218 imágenes binarias; estas líneas no son código de producción. Las categorías no separan fixtures o generados *dentro* del upstream o de los informes; las cifras de producción son límite por ruta, no una auditoría línea por línea. Capturas, manifests y procedencia se conservan por revisión; evaluar por separado políticas de almacenamiento antes de añadir lotes mayores.

## Prioridades pendientes

Partidas gemelas de extremo a extremo con primer desvío minimizado; ambos asientos y ventanas Standard sucesivas; composición espacial compartida de HUD/zonas/stack/elección y mano; companion; combate múltiple, pila y estados terminales; transiciones reales 390/1440 y revisión humana; familias de las 152 variantes con legalidad/privacidad/consecuencia; eliminación de representaciones redundantes. Las capturas previas en `mirror-4b36ade` y su matriz son evidencia parcial, no un pase de UX o equivalencia visual. Véanse también `PHASE-MIRROR-ARQUITECTURA.md`, la matriz semántica y `UP-144-AUDITORIA.md`.

## Revisión visual directa — sacrificio, 390 y 1440

Se inspeccionaron directamente los cuatro PNG originales de `mirror-4b36ade/sacrifice` (Phase y Mesa, antes de elegir); no es una evaluación humana externa ni mide transiciones. Ambos usan el mismo escenario generado y fondo fijado, con arte remoto bloqueado y fallbacks distintos; además, la instrucción original aparece en inglés y la de Mesa en español. Esto limita las conclusiones sobre legibilidad de imágenes e idioma.

- **Jerarquía y composición:** el banner de elección central superior se parece en ubicación y énfasis, pero el HUD Mesa es un par compacto de vida y disclosure; Phase integra indicadores y accesos alrededor de una placa. Las tierras rivales de Mesa se ven mucho más pequeñas a 390; en 1440 las tierras están desplazadas respecto de Phase. Las dos criaturas y su tamaño son comparables en el centro, pero sus posiciones verticales no coinciden.
- **Uso del espacio y densidad:** a 390 Phase dispone mano, estado de fase, badge y control/prioridad en dos columnas inferiores; Mesa muestra mano parcialmente recortada y un rótulo de fase inferior izquierdo, sin esa composición de controles. En 1440 Phase mantiene acceso a zonas, prioridad y mano alrededor del HUD y en esquinas, mientras Mesa deja esas áreas vacías y agrupa zonas en disclosure. No se puede decir que la experiencia sea la misma.
- **Legibilidad y proporciones:** ambas representan la decisión con identificadores visibles sobre las cartas, pero la presentación fallback de la mano difiere mucho y no permite juzgar arte real; las tierras pequeñas de Mesa en móvil son difíciles de leer. La localización distinta no debe confundirse con un cambio de reglas.
- **Continuidad y tacto:** una imagen fija no prueba foco, apertura del drawer, hit targets, transiciones ni coordinación al cambiar de prioridad. Hace falta capturar una secuencia real de ambos clientes, revisar el gesto y la jerarquía junto con los cambios de fase y pila. No hay aquí evaluación humana de sensación de partida completa.

### Resultado real del run 5d7715e

El [run 47734648094](https://github.com/vanTheodore/mtg/actions/runs/47734648094) terminó **failure**, no verde: los shards 2 y 4 fallaron, el 3 pasó y el 1 fue cancelado por superar **40 minutos** (anotación explícita); Chromium global y Required CI gate fallaron. El aumento de presupuesto por sí solo no resuelve el problema. Las tres campañas, UX-PRIORITY y las compilaciones pasaron; UX-DECISION falló por `label-content-name-mismatch` del badge y se reprodujo/corrigió sin desactivar axe. Shard 2 detectó la obstrucción de los accesos a cementerio y exilio, reproducida localmente y corregida moviendo el badge al flujo del HUD; ambos casos se volvieron a ejecutar contra el motor. Shard 4 contiene además fallos de contratos anteriores como `arena-hand-sheet.spec.ts`, fases, controles y campaña UI: no se han investigado ni corregido todos. En reproducciones locales, `arena-ui` espera una barra dentro de un `details` cerrado, `ui-game` busca un checkbox que la composición actual ya no expone, y `ui-deck-10e` no encontró el estado de carga esperado; cada contrato requiere revisión antes de decidir si corresponde implementación o migración de prueba. No se debe eliminar ni marcar como exitoso ese coverage. El shard 1 sin informe sigue sin certificación.
