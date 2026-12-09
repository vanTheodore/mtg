# Mirror 5.1 — integración en curso

**Puerta 0 abierta.** Pin productivo `ed241e9a2f79e0483a4bd0963d1d3a247ce59d69`; candidato `7799bb6fca248b98a1ae7812edbf4e9d77c203aa`. El registro [phase-contracts.json](phase-contracts.json) es una selección explícita de contratos abiertos, no un catálogo exhaustivo ni un certificado.

## `blocker_incarnations`: identidad y consecuencias

En `crates/engine/src/game/combat.rs` de 7799, la declaración legítima crea `GameEvent::BlockersDeclared` con `assignments` `(blocker, attacker)` y un `Vec<Option<u64>>` de encarnaciones, **en el mismo orden y cardinalidad**; la identidad se lee de cada objeto en el instante de declarar. El evento se agrega a la cola de declaraciones y al lote de eventos. `types/events.rs` usa `serde(default)` y omite el vector vacío al serializar: eventos y saves antiguos/sintéticos pueden carecer de esta información. Un `None` o entrada ausente no debe inventar una encarnación.

`trigger_matchers::matching_block_events` filtra por bloqueador y atacante, deduplica las ocurrencias no calificadas por bloqueador y construye eventos estrechados con la encarnación del índice original. Los disparos calificados pueden conservar varias asignaciones; no se puede ordenar o agrupar el vector de identidades independientemente de sus pares. `targeting::blocker_incarnation_from_event` reconoce un único bloqueador de un evento estrechado, y `event_referent_controller` pide al motor el controlador de **esa encarnación**. Al faltar metadatos se usa el fallback histórico. La distinción es necesaria porque un cambio de zona puede devolver otro objeto al mismo `ObjectId` de almacenamiento (CR 400.7); resolver contra el objeto vivo por ID o su controlador actual sustituye el referente original.

Consecuencia verificable en upstream: `delayed_trigger_occurrence_fanout::mage_hunters_onslaught_uses_blocker_incarnation_after_blink` coloca el disparo en pila, hace blink al bloqueador y cambia su controlador: pierde vida el controlador anterior, no el del objeto devuelto. `possessive_controller_object_anaphor::a_blocker_that_blinked_back_is_a_new_object_and_is_not_sacrificed` comprueba una obligación posterior que no debe aplicarse a la nueva encarnación. `target_block_history` también comprueba persistencia de historias y declaraciones. Los dos primeros escenarios no son intercambiables: uno examina el controlador histórico de un evento estrechado, el otro una referencia bloqueada de efecto retrasado. La compilación del bridge **no ejecuta** estas garantías ni demuestra su equivalencia por WASM.

En Mesa, `scenarios.rs` cuenta la existencia de bloqueos para una métrica y no interpreta la identidad, por eso `{ assignments, .. }` conserva esa métrica; no implementa la semántica de encarnación. El bridge `snapshot_reply` filtra estado y eventos por perspectiva con Phase y serializa `events`, `derived` y acciones legales, sin reconstruir ni ordenar ese vector. El historial Svelte no decide reglas: si el evento trae sello numérico, solo muestra el nombre del bloqueador si el objeto visible conserva esa encarnación; ante sello no comparable o cambiado usa una etiqueta genérica. `None`/ausencia conserva la vía legacy. Se cubren con datos sintéticos cambio de encarnación, ocultación, ausencia y valores no seguros para JavaScript; no se afirma que esas unitarias reproduzcan el resultado del motor. El tipo TS del adaptador upstream no declara aún el campo adicional. La conservación exacta, privacidad, serialización de roundtrip y la secuencia blink → disparo → consecuencia por WASM siguen **sin verificar**.

## CI y fuente candidata

En [47973992170](https://github.com/vanTheodore/mtg/actions/runs/47973992170) sobre `979a42f`, Phase original compiló y el bridge aislado pasó `cargo check` y ambos builds WASM; no ejecutó partidas con esos binarios ni certificó el pin. El workflow extendido verifica identidad de los cinco árboles copiados, registra hashes, regenera escenarios en el motor candidato y ejecuta pruebas focales del cliente contra el WASM generado. Es una prueba desechable, no producción; el resultado debe consultarse en el HEAD concreto y no presupone éxito.

El CI completo de `979a42f` falló: browser (1) en HUD desarrollado 320 y browser (4) en 19 pruebas de mano; los otros dos shards, tres campañas, bridge de privacidad y paridad nativa pasaron sobre el pin antiguo. Se reprodujo la aserción del ancho de mano (63,34 px frente a ≥70 px) y un test de proyección que aún busca la bandeja antigua; el diagnóstico del resto del shard 4 no está completo, y no se ha cambiado ni desactivado esa cobertura. La ejecución de dos Playwright simultáneos compartiendo `test-results` produjo errores ENOENT de trazas: no se contabilizan como fallos de producto ni éxitos. No se ha declarado CI verde ni que la campaña previa pruebe 7799.

## Accesibilidad localizada

En el estado restaurado `mirror-developed`, 320×844, se reprodujo que el rail tapaba la vida del HUD propio. La corrección mueve solo el HUD que realmente interseca el rail al lado viable más cercano, conserva el ancla si no hay intersección y calcula desde la posición sin transformar para evitar realimentación. El selector de lado de Manual se calcula después del desplazamiento. Se mantienen las garantías de Manual ya existentes; ambas son correcciones deliberadas de accesibilidad, no equivalencia visual literal. Las pruebas se limitan a escenas específicas y el rail: no demuestran ausencia de colisiones con todas las superficies. Con el WASM anterior verificado, 10/10 pruebas focales finales de HUD, rotación y pago pasaron, incluidas mediciones de hit y estabilidad en el estado desarrollado; 1117 unitarias, `svelte-check` y auditoría del pin pasaron. Una ejecución intermedia mientras cambiaban fuentes observó una posición diferente en la mutación del rail; la repetición aislada pasó. No se descarta una carrera general sin pruebas adicionales.

## Registro de contratos

Con el checkout original de Phase:

```sh
node scripts/phase-contracts.mjs /ruta/phase <commit-objetivo>
node scripts/phase-contracts.mjs /ruta/phase <commit-objetivo> --fail-on-change
```

El script valida que existan rutas de origen y Mesa, compara árboles Git comprometidos sin detectar renombres como una sola ruta y señala cada contrato afectado por sus rutas vigiladas. `--fail-on-change` devuelve 2 cuando hay contratos a reevaluar; errores de entrada devuelven 1. Una dependencia no listada, cambios semánticos indirectos, archivos no comprometidos y contratos ausentes no se detectan automáticamente. Cambiar un estado a `verified` requiere evidencia específica, no solamente que no aparezcan cambios.

## Trabajo pendiente

La pila sigue siendo lista/inspector anterior, sin abanico y callouts de 7799. Como corrección localizada de una presentación engañosa se retiró el contador de grupo de las filas individuales: la lista anterior dibujaba cada miembro y simultáneamente le atribuyó el tamaño de todo el grupo. Se conservan todos los IDs y el orden de resolución; esto **no implementa la compactación por representante de Phase**. Las unitarias y dos pruebas de navegador usan once entradas generadas por el motor y metadatos de grupo sintéticos (4/4 navegador incluyendo la suite existente); no demuestran agrupación genuina, targeting agrupado ni el nuevo diseño.

También siguen abiertos revelación parcial genuina, escenarios cruzados de prioridad y combate, mutaciones de identidad/orden/autoridad/privacidad, overflow literal y estabilidad global. El registro no suple la implementación ni una auditoría exhaustiva. El pin no se promueve hasta verificar el candidato y su campaña con artefactos y cliente correspondientes.
