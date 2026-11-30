# UX-STACK 1.0 — auditoría y entrega

**Estado:** **cerrada y certificada en `main`.** PR #81 se fusionó con merge commit `ed5a534b90b4c8ed3413df342e4d2d857062e389` (padres `6df2f17ba44c803ad2e8fe02758f5ca6aea80bfd` + `f679a2c5992d30aac273d99feba8b6d3cc36cada`), la Mesa CI de push `46498986520` está en verde (14/14 jobs) y la instalación real de WASM en Windows se verificó desde el nuevo HEAD. Ver §7 «Cierre definitivo» al final.
**Base aprobada:** `6df2f17ba44c803ad2e8fe02758f5ca6aea80bfd` (`main` con TECH-CI 1.0.1 y UP-137). Historia UX-STACK previa: `1c4e6dcb7154a4f78a559b0b8c6248685675beac`.  
**Phase:** `0.137.0`, pin inmutable `66849f22df02f3d954f82344953726793e6c6680`.  
**Regla de arquitectura:** Phase sigue siendo la única autoridad. Mesa proyecta el DTO filtrado, envía sólo acciones legales y no predice resultados.

## Preflight

- #79 (`UX-PRIORITY`) está integrado en `77e5cc8933355cd43de79345d4f509ec9861dced`.
- #80 (`UP-136`) está integrado en la base aprobada `1c4e6dcb7154a4f78a559b0b8c6248685675beac`.
- La CI de la PR #80 pasó: `Mesa CI` y `Phase source regressions`, run `46187473044` / `46187473050`. Sus pruebas relevantes incluyeron WASM, regresiones originales Phase, Chromium, UX-PRIORITY y UX-DECISION.
- La corrida de push posterior al merge, `46192348587` (HEAD `1c4e6dc`), estaba **in_progress** al redactar esta auditoría; no se da por aprobada.
- `bun run engine:verify` verificó los cinco árboles vendor contra sus SHA-256 registrados y dio `ok: true`; el pin, origen, versión y digest del tarball se leen de `docs/PHASE-UPSTREAM-PIN.json`. No se actualizó Phase.
- No se encontró `AGENTS.md`. Se revisaron `docs/UX-PRIORITY.md`, `docs/PHASE-STUDY.md`, el contrato `client/src/adapter/types.ts`, `src/lib/engine/types.ts`, las proyecciones originales `crates/phase-engine/src/game/{stack,derived_views}.rs`, `src/lib/ui/board-lines.ts` y el puente/worker.
- El checkout de Arena ya era una rama independiente (`arena/eb90889f-mtg`) apuntada a la base aprobada. Se conserva esa rama de sesión; no se cambia ni se crea otra rama. No se despliega.

## Contratos observados en Phase 0.136.0

| Capacidad | Clasificación | Evidencia/uso en Mesa |
| --- | --- | --- |
| Hechizos | Disponible actualmente | `StackEntryKind::Spell`, identidad del objeto, detalles de presentación y etiquetas derivadas por Phase. |
| Habilidades activadas | Disponible actualmente | Variante `ActivatedAbility`, `ability_kind`, etiqueta y descripción derivadas. |
| Habilidades disparadas | Disponible actualmente | Variante `TriggeredAbility`, contexto de disparo público y procedencia opcional. |
| Identidad estable | Disponible actualmente | `StackEntry.id` es el `ObjectId` del objeto de pila. Se usa para keyed each, selección y relaciones. No se deriva de la posición del arreglo. |
| Controlador | Disponible actualmente | `StackEntry.controller` más `StackEntryDisplay.controller` (controlador vivo para presentación). Fallback únicamente al campo de contrato, nunca al asiento 0 por defecto. |
| Objetivos y origen | Disponible actualmente | `StackEntryDisplay.targets[]` publica un `TargetRef` (`Object`/`Player`) y una etiqueta Phase; entrada incluye `source_id`. `StackTargetArcs`/las anclas del tablero dibujan la relación. |
| Copias | Ambigua/insuficiente | El objeto fuente puede exponer `is_copy`, pero el DTO de pila no publica un discriminante general de copia/procedencia de hechizo. `provenance` cubre formas tipadas concretas (p. ej. Storm), no todas las copias. Mesa no infiere una copia a partir del nombre o el texto. |
| Orden de resolución | Disponible actualmente | La pila de Phase conserva el orden de motor; los objetos nuevos se añaden al final (`push_back`) y el superior es el último elemento. Mesa lo presenta al revés: próximo primero. |
| Contrarrestado | Disponible, pero sólo para la forma explícita | `SpellCountered { object_id, countered_by }` permite confirmar un contrahechizo de hechizo. No se interpreta una mera desaparición como contrarresto ni se generaliza a toda clase de objeto. |
| Prioridad/pases | Disponible actualmente | `waiting_for` discriminado (`Priority` con jugador), `priority_player`, acciones legales y `auto_pass_recommended` del snapshot. Mesa usa UX-PRIORITY existente; no añade política, automatización ni resolución local. |
| Decisiones pendientes | Disponible actualmente, relación a objeto variable | `WaitingFor` publicado determina quién debe contestar; algunas decisiones durante resolución traen su contexto propio. No hay un identificador universal que una cualquier prompt con el objeto que la causó. La pila sólo anuncia la decisión de Phase; no atribuye una decisión a un objeto por heurística. |
| Eventos/historial | Disponible actualmente | El puente publica eventos filtrados, entre ellos `StackPushed`, `StackResolved`, `SpellCast` y `SpellCountered`. `StackResolved` confirma salida de resolución, no que el efecto haya tenido un resultado previsto. |
| Historial de desapariciones | Disponible, causa no siempre explícita | Un cambio de snapshot puede confirmar que un id ya no está en `state.stack`; la causa sólo se etiqueta cuando Phase entrega el evento correspondiente. No se incorpora un temporizador de desaparición ni una causa inventada. |
| Persistencia/reconexión | Estado actual disponible; semántica de hidratación de UI no añadida | El snapshot re-sincronizado conserva ids, orden y detalles si Phase los devuelve. La selección visual se elimina si el id desaparece o al empezar/terminar una partida. |

**Cambios en el puente/Phase:** ninguno. `StackEntry`, `StackEntryDisplay`, `StackTargetDisplay`, grupos, eventos y decisiones están expuestos en el contrato existente; los espejos de contratos no se modifican.

## Decisiones de implementación

- `src/lib/game/stackView.ts` es una proyección pura del snapshot. Consume `stack_display_groups` de Phase (no reimplementa su regla), los detalles autorizados y los ids reales. La fila superior se identifica como «PRIMERO».
- `StackPanel.svelte` ocupa la zona central existente. Vacía se reduce a una cabecera y contador accesible. Con objetos, presenta tres filas superiores por defecto y expande la lista a demanda. Los botones de fila tienen foco nativo, teclado, click y áreas táctiles de al menos 40 px.
- La selección es presentación sólo; usa `selectedStackEntryId` (ObjectId Phase), no despacha acciones. El detalle muestra tipo, controlador, origen, descripción/modos/objetivos que Phase publicó. El acceso al objetivo sólo abre inspección y se omite para objetos que Phase marque no visibles.
- `BoardOverlay` filtra las líneas de pila al objeto seleccionado; el arco termina en el objetivo y añade un anillo. Al deseleccionar, se restauran las relaciones habituales. El SVG sigue siendo `pointer-events: none`.
- La cabecera distingue prioridad propia, prioridad rival y decisión obligatoria mediante `seatStatus` y el `WaitingFor` actual. La explicación recuerda que pasar da oportunidad de responder y Phase determina la resolución; no duplica el sistema UX-PRIORITY.
- El flag `StackEntryDisplay.is_pending` de Phase describe el anuncio del hechizo aún en curso, no una decisión durante resolución; por eso la interfaz lo etiqueta «Anuncio aún en curso».
- `StackPushed` agrega feedback confirmado para pushes que no tengan el `SpellCast` correlacionado en el mismo lote. Así se evita duplicar el historial de un hechizo. `StackResolved` y `SpellCountered` conservan sus eventos independientes.
- No se añadió dependencia ni animación. La ausencia de animaciones evita bloquear interacciones y respeta automáticamente `prefers-reduced-motion`.

## Antes / después

| Antes | Después |
| --- | --- |
| Un panel genérico repetía nombre, controlador, tipo, pagos y objetivos de cada fila; pila vacía ocupaba panel y copy propio. | Vacía casi invisible; contador visible/legible; superior destacado y orden de resolución expresado. |
| Las filas no eran inspeccionables y no había selección retenida. | Selección con botón accesible y `aria-pressed`, con detalles bajo demanda y tecla Enter/Espacio. |
| Las relaciones objetivo estaban dibujadas, pero no enfocadas al elemento inspeccionado. | Arcos/ring limitados al id seleccionado y objetivos Phase; botón de inspección no despacha una acción. |
| Sin expansión específica para una pila larga. | Tres filas compactas y expansión/cierre nativos. Cada fila se keyed por el id estable Phase. |
| El historial registraba resolución/contrahechizo, pero no el push confirmado. | Push no redundante para triggers/otros objetos; cast confirmado no se repite como «entra a la pila». |

## Métricas y pruebas

### Ejecutadas en este entorno

- `bun test src/lib`: **878 aprobadas, 0 fallidas**, 4.736 expectativas, 117 archivos. Incluye proyección de 24 ids, orden, agrupación DTO, selección compacta/expandida, no identidad posicional, fuentes ocultas, privacidad de anclas y eventos sin causa inventada.
- Pruebas enfocadas de eventos + pila + líneas: **27 aprobadas, 0 fallidas**, 61 expectativas.
- `bun run check`: **0 errores**, 3 advertencias preexistentes en `Hand.svelte`, `DecisionTiers.svelte` e `HistoryPanel.svelte`.
- `bun run build`: **aprobado** (build estático SvelteKit, 397 módulos SSR / 446 de cliente); muestra la advertencia existente de `adapter_fallback_overwrites`. No se añadieron dependencias.
- Comparación de assets del build base `1c4e6dc` y HEAD de trabajo, con el mismo `node_modules`, contando la suma gzip por archivo emitido: JS **795.159 → 800.815 B** (+5.656 B raw; gzip **231.353 → 233.097 B**, +1.744 B); CSS **194.210 → 198.521 B** (+4.311 B raw; gzip **28.008 → 28.914 B**, +906 B). Incremento total gzip: **2.650 B**.
- `bun scripts/stack-projection-benchmark.ts`: siete medianas calentadas, sólo proyección (no browser/Svelte). Base reproduce la proyección inline original del panel en `1c4e6dc`; actual proyecta el DTO nuevo. Medianas por estado (ejecución aislada): 0 objetos **0,169 → 0,046 μs**; 1 **0,386 → 0,343 μs**; 8 **0,967 → 1,569 μs**; 24 **4,087 → 5,945 μs**; 100 **16,145 → 20,917 μs**; 500 **138,566 → 164,274 μs**. Para 24 objetos son +1,86 μs absolutos; para 500, +0,026 ms. El nuevo proyector añade campos/grupos de Phase; la medida no equivale a latencia de interacción ni a coste de render.
- `bun run engine:verify`: **aprobado**, todos los cinco hashes de árbol coinciden con el pin Phase `35a7946e`.
- `git diff --check`: aprobado.
- Chromium E2E, test de interacción, accesibilidad automatizada y regresiones de combate/decisión **no ejecutados localmente**: el entorno no tiene Rust/Cargo, fixture WASM E2E ni Chromium. CI de PR #81 sí construyó Phase WASM y ejecutó la regresión UX-PRIORITY con Chromium; falló en la sincronización de la respuesta Counterspell (detalle abajo), así que no se considera integración aceptada.

### Resultado CI y medición pendiente (no reportar como aprobada)

- CI Mesa `46193514106` (commit inicial `b978626`) y `46195353478` (`2ed1229`) pasó typecheck/unit/build, WASM y escenarios nativos, pero falló UX-PRIORITY evidence, el focused UX-PRIORITY y el gate obligatorio. En `46195353478`, UX-DECISION, UX-HAND y doble activación pasaron; otros jobs dependientes quedaron omitidos.
- CI `46196990189` (código en `5676d35`) repitió los fallos UX-PRIORITY; pasaron typecheck/unit/build, WASM, escenarios nativos, UX-DECISION, UX-HAND y doble activación. La anotación del focused test fue `Resolve All propio no solicita consentimiento compartido`, línea 181, con checkpoints hasta «seleccionada la carta del rival» pero sin que aparezca la acción de lanzar Counterspell. El objetivo causal exacto sigue sin determinarse.
- Se añadieron checkpoints de diagnóstico y se compactó el contexto del panel. CI `46197097906` (código de prueba `90e888c`) volvió a fallar UX-PRIORITY evidence y el focused UX-PRIORITY; typecheck/unit/build, WASM, escenarios nativos, UX-DECISION, UX-HAND y doble activación pasaron. Sus checkpoints llegan hasta la selección de Counterspell pero no a «Phase publica Lanzar Counterspell». La inferencia es que el timeout está antes de enviar la acción, pero no se obtuvo estado DOM/trace para conocer por qué. `gh run download` del artefacto `failed-ux-priority-regressions` devolvió EOF; no se debe presentar la causa como conocida.
- `46198664610`, sobre el mismo contenido de E2E que `90e888c` más documentación, estaba en curso al actualizar este informe; typecheck/unit/build pasó y WASM/native seguían en curso. No hay todavía resultado final para este SHA.
- La medición de render/acción, renders, toque y composición sigue pendiente; el bundle/projection benchmark no la sustituye. No se afirma evidencia visual de `stack-panel.spec.ts` ni se cuentan los jobs omitidos como aprobados.

## Escenarios cubiertos y límites

- **Fixture/proyección:** vacía, pila de 24 entradas, ids únicos, orden inverso, selección objetivo, etiquetas y grupo publicados por Phase, ausencia de arco sin ancla, evento de resolución no inferido por desaparición. Es cobertura de presentación, no partida real.
- **Contrato:** tipos/referencias del pin Phase, hashes vendor y pruebas frontend de DTO. Sin cambios del puente.
- **Integración Phase E2E en CI:** UX-PRIORITY se ejecutó con fixtures/WASM generados en el mismo run, pero falló antes de aceptar la respuesta Counterspell. `stack-panel.spec.ts` y matriz completa Chromium no figuran como evidencia aprobada; donde CI los omitió, se mantienen como no ejecutados.
- **Partida real / Chromium local:** no ejecutada.
- No hay escenario integrado de pila larga, copia explícita, habilidad activada/disparada, objetivo que pierde legalidad, decisión durante resolución, contrarresto real, resincronización pendiente ni toque real. No contar esos casos como aprobados.
- La pila no presenta resultados predictivos. La selección del objetivo no los modifica. El historial confirma sólo lo que Phase publica.

## Riesgos residuales y misión siguiente

1. Diagnosticar por qué el botón de acción legal de Counterspell no aparece tras el handoff y selección de la carta. Obtener trace/reporte Playwright del artifact o añadir una aserción diagnóstica acotada (estado `waiting`, `viewer`, etiqueta de superficie y conteo de acción), sin incluir datos rivales ocultos ni inferir legalidad desde la UI; después corregir y repetir el focused E2E.
2. Verificar el resultado final del run `46198664610` y del último SHA del Draft; todos los gates obligatorios deben pasar, sin tratar omisiones como aprobaciones.
3. Descargar y revisar capturas de los cuatro anchos; corregir clipping, overlap o tablero/mano desplazados si se demuestra en navegador.
4. Medir renders/latencias reales en Chromium contra `1c4e6dc`; el bundle incremental ya se midió localmente (2.650 B gzip agregado).
5. Añadir fixtures/integración real para contrahechizo, habilidad, copia, objetivo que deja de ser válido, decisión durante resolución, pila extensa y reconexión. Para cualquier semántica de copia genérica, abrir primero una misión de contrato: el dato actual es insuficiente para etiquetarla con certeza.
6. Riesgo actual: el inspector de objetivos usa la vista de inspección de carta ya existente (sólo abre la vista, nunca dispara la acción automáticamente); separar una vista de objetivo estrictamente read-only podría reducir confusión si las pruebas de usabilidad lo requieren.

**Recomendación:** misión `UX-STACK-QA` sobre este Draft: resolver y validar la respuesta Counterspell primero, después cerrar gates Chromium y métricas, revisar capturas reales a 320/390/768/1440, y ampliar fixtures Phase para los escenarios no cubiertos sin tocar el motor ni su pin.

## Seguimiento UX-STACK 1.0.2 — 2026-11-29

La nueva auditoría del run `46206032597` sobre `77253a4adf4cb72e2c2a80cb7730b40f1e2dbcb8` confirma que el problema de lanzamiento investigado anteriormente ya no es el bloqueo: la respuesta Counterspell se ofrece, se despacha, Phase autoelige Lightning Bolt y publica dos objetos en la pila. No atribuir ese recorrido a un defecto de Phase.

- En el focused UX-PRIORITY, la repetición de respuesta real pasó; la inspección por teclado alcanzó `aria-pressed="true"` y falló por comparar texto visible con el antiguo nombre accesible «Objetivos publicados por Phase». La interfaz presenta «Objetivos: Lightning Bolt». Se cambió la comprobación a la región con ese `aria-label`, anidada bajo los detalles de Counterspell, y al control exacto de Lightning Bolt; no se busca el nombre en el panel entero.
- UX-PRIORITY evidence falló en el clic de la fila superior de Counterspell durante actionability en los tres modos. El clic normal no se sustituyó por Enter ni `force`. Se añadieron snapshots de rectángulo, estilos y ancestros, estabilidad de cuatro `requestAnimationFrame`, `elementFromPoint` y pila de hit-test; `click({ trial: true, timeout: 2500 })` deja su razón acotada en logs. El clic de producto continúa siendo normal y acotado.
- Revisión estática del repositorio: el único `MutationObserver` de la aplicación de prueba está en el harness E2E y apunta a `document.documentElement`; el resto de las observaciones UI encontradas son `ResizeObserver` sobre elementos. Eso hace plausible que el mensaje anterior perteneciera al harness, pero no demuestra todavía la excepción ni su relación causal con el hit-test. El harness ahora valida y captura cualquier excepción/error de observer; la causalidad queda pendiente del Chromium diagnosticado.
- Se adjuntó `data-target-object-id` al botón de inspección de objetivo (el id Phase ya visible para este jugador) para comparar el objeto señalado con `data-card-id` dentro del diálogo abierto. Los checks de fila y objetivo están restringidos a los detalles del mismo objeto Counterspell.
- El run `46209765838` sobre `2c1c7c4c5183d1a1a410858d94f01f849fbcc070` terminó **failure**. Typecheck/unit/build, WASM, native scenarios, UX-DECISION, UX-HAND y doble activación pasaron. UX-PRIORITY evidence falló en los tres modos tras despachar Counterspell; focused falló al hacer click en el botón de inspección del objetivo después de que la selección por teclado funcionara. La descarga de logs/artifact volvió a `EOF`, así que la medición anterior no publicó snapshots computados. La causa del hit-test sigue sin probarse; no se atribuye a Phase.
- La cobertura preparada para el siguiente SHA añade interacción de ratón, teclado y toque real (`hasTouch` en Chromium a 390×844), inspección del objetivo y cierre de ambos detalles sin alterar `actions-applied`/prioridad. Veinte pruebas independientes cubren cada una lanzamiento, inspección por ratón, cierre, resolución publicada por Phase y acción posterior; se añade inspección de pila activa en 320/390/768/1440 px. Discovery sólo confirma que Playwright encuentra las pruebas, no que se ejecutaron.
- Se actualizó el runner para repetir en el log un tail textual acotado de los resultados, además de conservar trazas/screenshots en artefactos. El acceso EOF a los ZIP deja de ser el único camino de diagnóstico.
- Validación local en este checkout posterior: `bun run check` (0 errores; 3 warnings preexistentes), `bun test src/lib` (878/0; 4.736 assertions), `bun run build`, `bun run engine:verify` y `git diff --check` pasaron. Playwright discovery enumeró 28 pruebas en `ux-priority.spec.ts` y 7 en evidence; no se ejecutó Chromium local. Pin `0.136.0` intacto.

**Pendiente obligatorio:** obtener la salida actionability del run, demostrar el elemento que intercepta/no permite click, aplicar corrección en la capa apropiada (si es Mesa) o dejar causa externa reproducible; ejecutar focussed/evidence/20 repeticiones/responsive y todo el gate en el SHA final. Esta actualización no aprueba UX-STACK ni autoriza salir de Draft.

## Seguimiento UX-STACK 1.0.5 — 2026-11-30 (reconciliación, recuperación y certificación)

### 1. Reconciliación con `main`

- Rama de sesión `arena/eb90889f-mtg`, HEAD previo `4ef03cf4051e8269829e8e4dc65731184b4171bd`, fusionada con `origin/main` en `6df2f17ba44c803ad2e8fe02758f5ca6aea80bfd` (TECH-CI 1.0.1 + UP-137). El clon de Arena era `shallow`, así que `git merge` respondía «unrelated histories»; `git fetch --unshallow origin` reveló el merge-base real `1c4e6dc`. Historia UX-STACK y main certificado se conservan: la fusión es un commit de merge, no un reemplazo de archivos.
- Único conflicto: `.github/workflows/ci.yml` (3 hunks). Resolución auditada: se conserva el grafo optimizado de main (needs directos, `heavy`, `Required CI gate`), **no** se restauran los jobs `target_*` duplicados de UX-STACK, y se integra el diagnóstico acotado de UX-PRIORITY (`tee` + `pipefail` + cola de 160 líneas) que sí aporta. YAML validado: 11 jobs.
- Se conservaron sin tocar: los cinco árboles vendored de Phase 0.137.0, `docs/PHASE-UPSTREAM-PIN.json`, las 32 regresiones Rust nuevas y las 39 retenidas, la prueba real CR 508.7 (`tests/e2e/up137-reselect.spec.ts` + fixture `reselect-attack-target`), TECH-CI 1.0.1, el instalador Windows, las cuatro identidades de artefactos, 4 shards LPT × 2 workers y el gate fail-closed.
- Fixtures y artefactos: `priority-long-stack` ya lo produce el generador (`e2e_scenarios.rs`, auto-mergeado) y ahora está en `REQUIRED_SCENARIO_FIXTURES`; `reselect-attack-target` sigue en la lista. `bun run engine:verify` → 6 comprobaciones `ok:true`, pin `66849f22` / `0.137.0`, sin recompilar nada por CSS/TS (las identidades sólo cambian con Rust, `Cargo.lock`, pin o generador).

### 2. Bloqueos recuperados: causa raíz y corrección

Se auditaron los siete bloqueos pendientes sobre Phase 0.137.0 real (no se dieron por buenos los resultados de 0.136.0). Todos se reprodujeron primero en local, con Chromium 158 y el motor WASM de este mismo commit.

| Bloqueo | Divergencia medida | Corrección |
| --- | --- | --- |
| Nombre accesible de la fila de pila | axe `label-content-name-mismatch` (serious) en `/ux?scene=targets`, `retarget` y `retargetSingle`: el `aria-label` decía «…controlador Jugador 1» y el texto visible «…· Jugador 1», y `PRIMERO` no aparecía en el nombre. Rompía `ux-lab.spec.ts` (3 pruebas). | `stackRowLabel()` / `stackRowVisibleText()` en `stackView.ts`: el nombre accesible empieza con el texto visible exacto; probado en `stackView.test.ts`. |
| Contraste en tema claro | axe `color-contrast` (serious) 2.21:1: `.top .rank` usaba el oro de tema oscuro `#d8a35d` sobre `#fffdf8`. Rompía `ux-themes.spec.ts` (lotes 1/8 y 2/8 en claro). | `.rank`/`.pending`/borde superior usan `var(--accent)` (claro `#9a5b24`, oscuro `#d8a35d`); 4 lotes de temas vuelven a pasar. |
| Inspección táctil | `elementFromPoint` devolvía `p.consequence`: la hoja fija de decisión medía 716 de 844 px con «Más opciones» desplegado y tapaba la pila entera. | Hoja acotada a `min(100dvh - 8rem, 62dvh)` con scroll propio (`overflow-y:auto`): siempre queda banda de mesa hittable. |
| Solapamiento de controles en móvil | El panel de ajustes (`z-index: 20`) quedaba bajo la hoja fija (`z-index: 30`) y su «Cerrar» no era clicable a 375 px (timeout en la matriz). | Panel de ajustes a `z-index: 60`, por encima de hoja (30) y botón de mano (40). |
| Intercepción por superficie sticky | En 768×1024 el HUD `sticky` crecía más que la pantalla: la fila de Counterspell quedaba en `y=-51` y `elementFromPoint` devolvía `null`. | Rail del HUD en tablet acotado (`max-height: calc(100dvh - 6rem)`) con scroll propio, igual que el rail de escritorio. |
| Pase manual vs avance automático legítimo | Tras el pase de P1, el asiento 0 vuelve a su preferencia persistida (Estándar) y Phase puede pasar su ventana solo; la prueba exigía un «Pasar» manual y un `data-viewer` concreto. | `resolveCounterspellAndContinue` acepta el pase manual **o** el avance que Phase publica (`auto_passes`/`actions_applied`), confirma los handoffs por cambio real de asiento y nunca pulsa un control ausente (clic acotado a 5 s). |
| Identidad y duplicados en la inspección | El selector contaba la sección de detalles como tercera fila (`["2","1","2"]`), porque también lleva `data-stack-entry-id`. | Se cuentan sólo `ol li > button[data-stack-entry-id]`; las dos identidades Phase siguen siendo distintas. |
| Expectativa de DTO en `stack-panel` | La prueba esperaba «Jugador 2»; Phase publica `Player 1` (índice 0-based de su asiento) porque Mesa no fija `log_player_names`. | La prueba afirma el DTO real (`Player 1`) y documenta el mapeo; no se inventa traducción ni procedencia. |

No se tocó Phase, ni el pin, ni los árboles vendored. Todos los cambios son de Mesa (componente, tokens CSS, proyección y pruebas) o de la expectativa cuando el DTO real decía otra cosa.

### 3. Evidencia funcional con Phase 0.137.0

- 20/20 repeticiones completas del recorrido Counterspell contra Lightning Bolt, sin `retries` y sin duplicados: tres corridas independientes de `--grep "repetición"` con 2 workers dieron 20/20 cada una. Cada repetición lanza Lightning Bolt, pasa la prioridad con «Resolver mis ventanas», revela la mano del asiento 1 con handoff, cambia a Control total, lanza Counterspell con objetivo publicado por Phase, inspecciona la fila y el objetivo (ratón; toque en la variante `hasTouch`), cierra ambos detalles sin despachar, y Phase resuelve y registra «Lightning Bolt fue contrarrestado.».
- Matriz responsive 320×844, 375×812, 390×844, 768×1024, 1024×768, 1280×720, 1440×900 y 1920×1080: pila con 2 objetos, sin desbordamiento horizontal del layout, hit-testing real del centro de la fila y del objetivo en cada tamaño, temas claro/oscuro alternados y captura por tamaño (`stack-counterspell-*.png`).
- Pila larga real (11 objetos, fixture `priority-long-stack` generado por el motor): expansión a 11 filas, scroll del carril, última fila y «Swords to Plowshares» hittables, inspección sin despacho y `data-waiting` intacto.
- Pila vacía, `CancelAutoPass`, handoff estricto, modos por asiento y sincronización de prioridad: verdes en la misma corrida.
- Puente de evidencia: `wasm-handoff.yml` publica además del motor de producción el motor E2E y los fixtures reales del generador nativo (`ci/wasm-artifacts`, run `46361253713`), y `fetch-handoff-wasm.ts` los instala verificando SHA-256. Así el Chromium local corre el motor real; no se fabricó ninguna captura ni estado.

### 4. Estado de los gates

- Reconciliación y correcciones: listas y verificadas en local.
- Gate completo (Mesa CI + Phase regressions + Required CI gate) sobre el HEAD final: ver la PR #81; no se declara aprobado antes de que la CI lo publique.
- La PR #81 permanece en **Draft**. No se fusiona ni se despliega sin autorización.

### 5. Capturas reales (Chromium, motor Phase 0.137.0)

Las capturas de esta misión salen de la matriz responsive del propio recorrido, sin mockups ni estados sintéticos. Versiones ligeras en `docs/evidence/ux-stack-1.0.5/`; los PNG originales (y las trazas) viajan en los artefactos de la CI:

| Estado | Archivo |
| --- | --- |
| Counterspell en la pila + inspección del objetivo publicado, 320×844 (tema claro) | `docs/evidence/ux-stack-1.0.5/counterspell-inspeccion-320x844.jpg` |
| El mismo estado, 390×844 (tema oscuro) | `docs/evidence/ux-stack-1.0.5/counterspell-inspeccion-390x844.jpg` |
| El mismo estado, 768×1024 | `docs/evidence/ux-stack-1.0.5/counterspell-inspeccion-768x1024.jpg` |
| El mismo estado, 1440×900 | `docs/evidence/ux-stack-1.0.5/counterspell-inspeccion-1440x900.jpg` |
| Pila larga real de 11 objetos con la inspección abierta | `docs/evidence/ux-stack-1.0.5/pila-larga-expandida-1440x900.jpg` |

Reproducibles con `bun run test:e2e tests/e2e/ux-priority.spec.ts --grep "matriz responsive"` (una captura por tamaño) y `--grep "repetición"` (recorrido completo). La pila vacía, la decisión activa junto a la pila y la resolución quedan cubiertas por `ux-priority.spec.ts`, `stack-panel.spec.ts` y `ux-decision-evidence.spec.ts`, que suben sus propias capturas a los artefactos `ux-priority-evidence` / `ux-decision-evidence`.

### 6. Inestabilidad heredada de `main` (y su corrección)

La certificación exige cero fallos y cero retries, así que se auditó una inestabilidad que no era de UX-STACK sino del arnés de `main`, reproducida también en un worktree limpio de `origin/main` (`6df2f17`, 1 de 6 corridas):

- `arena-touch-play.spec.ts` pasó de 150 s a ~15 s estables tras dos cambios honestos: el driver confirma el handoff pendiente **antes** de que el jugador pulse (el modal de privacidad deja la mesa detrás y el motor rechaza la acción como obsoleta) y el paso de teclado usa `locator.press('Enter')`, que re-resuelve el control, en vez de `focus()` + `keyboard.press()`. Si Phase rechaza la acción, la prueba exige que la hoja muestre su motivo (`role="alert"`) y cierra con el control propio: nunca se acepta un teclado tragado en silencio. 12/12 corridas verdes después del cambio (6/12 fallidas antes).
- `board-driver.waitForSettledSurface` refresca su plazo de asentamiento al confirmar cada handoff (con un tope duro de 120 s): una cadena legítima de handoffs de Phase ya no se confunde con una superficie bloqueada. Se conserva el fallo cerrado con mensaje explícito cuando de verdad no llega ninguna decisión.

- La causa raíz del resto de la inestabilidad era la propia aserción: tras una jugada aceptada, Phase puede abrir un handoff de asiento y el modal de privacidad **no renderiza el disparador de la mano** (la mesa detrás queda inerte). `toHaveAttribute('aria-expanded', 'false')` sobre un localizador que ya no existe espera hasta agotar su plazo, y el respaldo interpretaba ese silencio como «la hoja no se cerró». Ahora se afirma el contrato real —la hoja se desmonta (`toHaveCount(0)`) o Phase explica el rechazo en la hoja— y el estado cerrado del disparador se lee con `expect.poll` **después** de que el driver resuelva el handoff. 16/16 corridas verdes y ~14 s por corrida (antes: 2/16 fallos y corridas de 30 s o más).

Ninguno de los cambios relaja una aserción de producto: el primero elimina una carrera del arnés, el segundo distingue «Phase sigue avanzando» de «no hay panel» y el tercero comprueba el mismo contrato (hoja cerrada) por el nodo que sí es estable en lugar de por el que se desmonta.

Verificación: `arena-touch-play.spec.ts` 16/16 corridas verdes en local, las 9 specs que usan `board-driver` 80/80 (`arena-viewport-matrix`, `game`, `stack-panel`, `ui-deck-10e`, `ui-game`, `ux-decision`, `ux-priority`, `arena-hand-sheet`, `arena-hand-fan`) y el run `46489074732` —14 jobs, `Required CI gate` incluido— en verde sobre `cfa29ce`, sin retries.

## 7. Cierre definitivo — merge autorizado (2026-11-30)

### 7.1 Preflight

| Comprobación | Resultado |
|---|---|
| HEAD local y remoto | `f679a2c5992d30aac273d99feba8b6d3cc36cada` en ambos (`git rev-parse HEAD` = `git ls-remote origin refs/heads/arena/eb90889f-mtg`) |
| Árbol de trabajo | limpio (`git status --porcelain` vacío) |
| `main` remoto | `6df2f17ba44c803ad2e8fe02758f5ca6aea80bfd`; ancestro de HEAD, 0 commits detrás |
| PR #81 | `MERGEABLE` / `CLEAN`, sin conflictos, `headRefOid` = HEAD aprobado |
| Mesa CI del HEAD | run `46490970229`, **14/14 jobs en verde**, `Required CI gate` incluido |
| Chromium | **359 descubiertas · 358 aprobadas · 1 omitida autorizada · 0 fallidas · 0 con reintentos · 0 inestables · 0 duplicadas entre shards · 0 descubiertas sin ejecutar** |
| Omisión autorizada | `images-live.spec.ts` (opt-in por `MESA_SCRYFALL_LIVE`, presente en `OPT_IN_SKIP_FILES` de `scripts/e2e-summary.ts`) |
| UX-PRIORITY evidence | **7/7** (`ux-priority-evidence.spec.ts` aporta los 7 tests del job) |
| UX-DECISION evidence | 7/7 (`ux-decision-evidence.spec.ts`) |
| TECH-CI y UP-137 | preservados: `6df2f17` es padre del merge, `docs/TECH-CI-1.0.md` y `tests/e2e/up137-reselect.spec.ts` intactos en el árbol integrado |

La cifra de 359 sale del catálogo real: `--list --grep-invert 'MESA_EVIDENCE_UX_(DECISION|PRIORITY)'` (el mismo filtro que usa `ci.yml`) descubre 359 pruebas sobre 373 totales; las 14 restantes son las 7 de cada spec de evidencia visual, que corren en sus propios jobs. El gate falla si aparece un fallo, un reintento, un inestable, un duplicado entre shards, una omitida no autorizada o una descubierta sin ejecutar, así que su verde equivale a la tabla anterior.

No se abrió otra ronda de refactorización ni se amplió el alcance.

### 7.2 Merge

- PR #81 salió de Draft y se fusionó con **merge commit** `ed5a534b90b4c8ed3413df342e4d2d857062e389`, verificando antes que `headRefOid` seguía siendo `f679a2c`.
- Padres comprobados: `6df2f17ba44c803ad2e8fe02758f5ca6aea80bfd` y `f679a2c5992d30aac273d99feba8b6d3cc36cada`, en ese orden.
- Integridad del árbol: el árbol del merge (`c1c7e16e74c1a3a8f266058f6508664be3533880`) es **idéntico** al que produce un `git merge-tree --write-tree` independiente de los dos padres, y `git diff ed5a534 f679a2c` está vacío (no hubo deriva de contenido).
- Diferencia integrada frente a la base: **416 archivos, +1685 / −110**.
- Pin de Phase intacto: `docs/PHASE-UPSTREAM-PIN.json` en el merge sigue en `0.137.0` / `66849f22df02f3d954f82344953726793e6c6680`, `sourceSha256` sin cambios. No se actualizó Phase y no se desplegó.

### 7.3 Certificación post-merge (Mesa CI sobre el nuevo `main`)

`main` quedó en `ed5a534b90b4c8ed3413df342e4d2d857062e389` con la fusión de UX-STACK; después, este mismo registro de cierre entró como merge commit `a005db5715c9100544cf752f8948ce51d0f5fcc4` (padres `ed5a534` + `6be0a2e`, sólo `docs/UX-STACK.md`), sin tocar código ni el pin. La certificación de producto es la del run siguiente.


Run `46498986520` sobre `ed5a534`, 19:47:01 → 20:04:37 UTC (**17m36s**), **14/14 jobs en verde**.

| Job | Duración | Resultado |
|---|---:|---|
| `scope` | 14s | success |
| `static` | 45s | success |
| `Production WASM (content-addressed)` | 21s | success — **reutilizado** |
| `E2E WASM (content-addressed)` | 20s | success — **reutilizado** |
| `GameScenario fixtures (content-addressed)` | 8m36s | success — **reconstruido** |
| `Native parity and explicit mechanics scenarios` | 46s | success — binarios reutilizados, paridad **ejecutada en fresco** |
| `browser (1)` | 5m29s | success |
| `browser (2)` | 5m36s | success |
| `browser (3)` | 6m10s | success |
| `browser (4)` | 7m40s | success |
| `UX-DECISION baseline and result evidence` | 4m25s | success |
| `UX-PRIORITY evidence (three Phase modes and live responses)` | 59s | success |
| `Chromium global gate` | 51s | success |
| `Required CI gate` | 3s | success |

**Reutilización frente a reconstrucción** (lo que dicen los pasos, no una suposición):

- Producción y E2E **reutilizan** sus WASM desde la caché direccionada por contenido: los pasos `Install Rust toolchain`, `Compile & pack … (on cache miss)` y `Save … cache` quedaron **skipped**; sólo corrieron `Restore`, `Check & verify restored …` y la verificación certificada de op5. Las identidades ya se habían compilado y guardado en el run de la PR (`46490970229`), y el contenido del motor no cambió en el merge.
- Los dos artefactos siguen **separados**: `mtg-engine-wasm` (15.407.014 B) y `mtg-engine-wasm-e2e` (15.473.454 B), cada uno verificado con su propia comprobación de separación/capacidad.
- Los **fixtures sí se reconstruyeron**: `GameScenario fixtures` fue el único job con *cache miss* (8m36s frente a 14s en el run de la PR) — instaló Rust, generó, empaquetó y guardó una caché nueva. Es el artefacto que realmente cambió en la entrega.
- Los binarios de validación nativa se reutilizaron (compilación *skipped*), pero `Execute fresh native parity & rules scenarios (never cached)` se ejecutó siempre: la paridad nunca se certifica desde caché.
- Artefactos subidos por el run: `e2e-scenario-fixtures`, `mtg-engine-wasm`, `mtg-engine-wasm-e2e`, `engine-reports`, `playwright-shard-1..4`, `playwright-results`, `ux-decision-evidence` (56,9 MB), `ux-priority-evidence` (9,7 MB).
- Fixtures exigidos presentes en el árbol certificado: `static/e2e-scenarios/priority-long-stack.json` y `static/e2e-scenarios/reselect-attack-target.json`, declarados en el conjunto certificado de `scripts/engine-cache.ts` y verificados por el paso `Verify certified GameScenario fixtures`.

### 7.4 Windows: instalación real de WASM desde el nuevo HEAD

El workflow `windows-install-smoke.yml` se dispara solo tras una CI verde en `main`, pero su job de Windows queda omitido si el commit no toca el contrato del instalador. Aquí no lo toca: el run automático `46502161730` marcó `Hosted Windows runner: CLI and installer contracts` como **skipped** (sin contarlo como aprobación), así que se ejecutó de forma explícita.

Run `46502228635` (`workflow_dispatch` sobre `main`, `ed5a534`): **success**, job `Hosted Windows runner: CLI and installer contracts` completo, incluidos `Installer test cases (selection, SHA256 and rejection)`, `Bundled catalog and backgrounds are in checkout` y `Download and hash-verify the real motor from the same main HEAD` (descarga real del WASM, comprobación de que no está versionado y de tamaño > 1 MB).

### 7.5 Evidencia visual disponible

- `docs/evidence/ux-stack-1.0.5/` — cinco JPEG reales de Chromium con Phase 0.137.0: Counterspell e inspección a 320, 390, 768 y 1440 px, más la pila larga.
- Artefactos de CI de cada run: `ux-decision-evidence` (baseline + resultado y comparación cuantitativa) y `ux-priority-evidence` (tres modos de Phase y respuestas vivas), regenerados en el run post-merge `46498986520`.

### 7.6 Limitaciones residuales

**Del DTO de Phase, no defectos de Mesa.** Mesa proyecta lo que Phase publica y no calcula reglas; estas brechas se cierran en Phase o con una operación nueva del puente, no con UI:

1. **No existe `previewManaPayment` en el ABI.** Mesa ofrece el modo del DTO (`CastPaymentMode::AutoExceptSacrificialMana`) pero no puede mostrar fuentes previstas ni «maná sacrificial evitado» como resultado. Cerrarlo requiere una operación nueva del puente WASM (fuera de esta entrega).
2. **`combat_damage_suggestion` está disponible y no se consume.** Se detecta su presencia para no construir un predictor paralelo; mostrarla con garantías es trabajo futuro.
3. **Semántica de copia genérica insuficiente para etiquetar con certeza.** Cualquier etiqueta de copia más rica exige primero una misión de contrato sobre el DTO.
4. **`Blight.count` con `{type:"AnnouncedX", maximum}`.** La UI dice X y **no** evalúa el máximo; energía y giro se leen como `AbilityCost`, no se convierten en maná.
5. **Reducciones y legalidad vienen fijadas por Phase** en la zona de anuncio; Mesa no calcula descuentos, asequibilidad ni rutas de pago, así que no puede adelantar un coste antes de que Phase publique la ventana.

**De Mesa, y ninguna abierta sobre la superficie certificada:**

- La inestabilidad de `arena-touch-play.spec.ts` era del arnés, no del producto, y quedó corregida y medida (§6); reproducía también en `origin/main` limpio. No hay defecto de producto conocido en la superficie entregada.
- `docs/screenshots/*.png` los reescriben las corridas de evidencia: hay que restaurarlos antes de commitear (`git checkout -- docs/screenshots`). Es higiene del repositorio, no un fallo de la app.
- El job de Windows sólo verifica si el instalador cambió; para certificar instalaciones fuera de ese caso hay que dispararlo a mano, como se hizo aquí.

**UX-STACK 1.0 queda cerrada definitivamente.** La integración está certificada por el run `46498986520` sobre `ed5a534` y por la verificación real en Windows `46502228635`. No se inicia UX-TARGETING en esta rama, no se actualiza Phase y no se despliega.
