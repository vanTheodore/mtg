# Phase Mirror 3.0 — investigación inicial, no certificación

## Candidato oficial f55f627

`f55f6277211ea556b359d83d97b883ad557bbc71` es hijo directo de la release `064a52081793ded906278ee51ffecb4c02e35818`, con versión real 0.141.0. Elimina los dos tripwires que impedían compilar esa release y sus lectores legacy; **no se ha cambiado el pin de Mesa**. La ejecución oficial [merge_group 47576887886](https://github.com/phase-rs/phase/actions/runs/47576887886) del SHA exacto pasó, incluyendo ambos WASM, build del cliente, navegador y cinco shards Rust. La ejecución [push 47580927156](https://github.com/phase-rs/phase/actions/runs/47580927156) del mismo SHA falló el shard Rust 5/4 (pasos de preparación correctos, paso `Run tests` exit 100); el resto de shards y WASM/navegador pasaron. Sus anotaciones no identifican la prueba y el endpoint de logs devolvió EOF. Por tanto la causa sigue **desconocida**; el run verde upstream no es compilación nuestra ni prueba de compatibilidad de Mesa.

### Alcance del diff y persistencia

Además de los tests/documentación, el diff entre release y candidato cambia `phase-ast/src/types/ability.rs`, `phase-ast/src/types/statics.rs` y 21 fixtures JSON (18 retenidos por Mesa, 3 de phase-ai). No altera directamente el protocolo del puente ni las declaraciones del cliente, pero sí **cambia el contrato de deserialización**:

- `SpellsCastThisTurn` → `SpellsCast`, y `LifeLostThisTurn` → `LifeLost`; sin `window`, se utiliza `ThisTurn`.
- `SpellsCastLastTurn` → `SpellsCast` con `scope: All`, sin filtro y `window: LastTurn` en las posiciones anteriormente compatibles. Su semántica debe validarse en cada ubicación; no basta una sustitución textual genérica.
- `ControlledCreatureDealtDamage` → `{ "ControlledCreature": { "event": "DealtDamage" } }` en el campo `cause` tipado.
- Sigue rechazándose el contador histórico global `spells_cast_last_turn` no nulo si no se puede recuperar el reparto por jugador. No inventar datos.

Se descomprimieron y parsearon los 21 fixtures oficiales cambiados, se aplicaron esas transformaciones estructurales sobre el árbol JSON antiguo y se comparó con el árbol nuevo: **21/21 idénticos**. Se encontraron 389 etiquetas `SpellsCastThisTurn`, 64 `LifeLostThisTurn` y cuatro `ControlledCreatureDealtDamage`, y ninguna `SpellsCastLastTurn` en esos archivos. Esto comprueba los fixtures cambiados, no todos los posibles estados o exports de usuarios. Sustituciones globales sin respetar contexto tipado no son una migración segura.

El puente de producción `crates/mtg-engine-wasm/src/lib.rs` recibe `InitRequest`/`ActionRequest` y crea `GameState`; la restauración de escenarios es solo E2E. El `localStorage` inspeccionado en `session.svelte.ts` conserva preferencias, no demuestra que todas las rutas de importación/exportación ajenas al puente estén ausentes. Antes de adoptar el pin hay que inventariar todos los persistidos y exports, demostrar migración o rechazo explícito sin pérdida de datos, probar fixtures antiguos en las posiciones tipadas y ejecutar regresiones de motor/cliente y diferenciales. No se ha implementado migración productiva.

### Experimento reproducible sin tocar Phase

`.github/workflows/phase-upstream-candidate.yml` ensaya en jobs separados el checkout oficial exacto, su toolchain 2026-11-19, ambos WASM, cliente y navegador; y un checkout **desechable** de Mesa con el delta retenido oficial, manifiestos/lock a la versión auténtica 0.141.0, puente, WASM y pruebas seleccionadas. `scripts/phase-candidate-prepare.py` comprueba SHA, padre, fuente limpia, versión y bytes de referencia antes de cualquier escritura, y exige activación explícita. No modifica el checkout Phase ni el pin. La preparación pasó localmente: 23 archivos upstream retenidos; una segunda aplicación rechazó la entrada sin escribir. La compilación local offline no se pudo ejecutar: falta `flate2` en el índice/dependencias locales. La prueba en Actions debe completar y examinarse; aunque pase no cubre toda la migración, partidas gemelas ni pruebas históricas.

## CI navegador: diagnóstico inicial

En [Mesa 47739441839](https://github.com/vanTheodore/mtg/actions/runs/47739441839), el shard 1 agotó 40 minutos sin JSON; se publicaron anotaciones de matrices UX durante su ejecución, pero no permiten establecer qué prueba quedó activa ni cuantificar tiempos acumulados. Shard 2 falló geometría de HUD a 320 px pese a pasar una ejecución dirigida local. Shard 4 falló nueve pruebas; algunas apuntan a controles cambiados, pero no se han clasificado todas como expectativas obsoletas, producto o infraestructura. Shard 3 pasó. Las descargas de logs/artefactos de Actions desde este sandbox devolvieron EOF; las anotaciones no contienen suficiente información para concluir causa raíz.

El reporter `scripts/e2e-timeline-reporter.ts` añade JSONL incremental con comienzo/fin de pruebas e intentos, worker, límites, pasos Playwright y duración, además de muestras de memoria del host, carga y procesos Chromium. Los comienzos/finales de prueba también se imprimen en vivo, por si se cancela todo el job. La ejecución tiene un límite de paso de 32 minutos dentro del límite de job existente de 40, para intentar reservar tiempo para subir la cronología y el plan: si se alcanza sigue siendo **fallo**, no skip, y el gate JSON completo sigue fallando cerrado. Si la preparación consume la reserva o se cancela el job completo, el artefacto puede no subirse; sobreviven únicamente las líneas ya emitidas en el log. No se ha eliminado cobertura. Este límite no es una corrección del tiempo ni una garantía de terminación.

Validación acotada: test unitario de eventos/intentos/paso en curso, seis pruebas reales del drawer con reporter, y SIGTERM durante un paso real: el JSONL conservó el inicio del paso y el log conservó el inicio de la prueba. Esto no prueba la subida en Actions. Los pasos son tiempos transcurridos, frecuentemente anidados: no deben sumarse como trabajo útil. Las muestras de procesos Chromium son agregadas por nombre del host, no identifican todavía contextos, instancias por worker ni coste WASM; tampoco distinguen CPU productiva de espera. Faltan telemetría de inicialización WASM, asociación de procesos/contextos, comparación aislado/acumulativo, cuantificación fiable, correcciones y un run completo en CI.

## Estado de convergencia

Sin cambios de comportamiento de producto en esta investigación. Drawer/companion/gestos, composición y ausencia general de solapamientos, interacciones, partidas gemelas completas, 152 variantes y evidencia visual del HEAD definitivo siguen pendientes según `docs/PHASE-MIRROR-2.1-AVANCE.md`. Mantener el PR Draft y no inferir paridad de estos diagnósticos.
