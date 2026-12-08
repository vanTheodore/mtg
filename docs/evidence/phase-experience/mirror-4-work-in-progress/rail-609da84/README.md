# Rail y alcance de mano: checkpoint, no paridad

Comparación completa del viewport: Phase `ed241e9a2f79e0483a4bd0963d1d3a247ce59d69` intacto frente a Mesa `609da8487023580441b2ffea2bb33c9b0ee24a47`, árbol limpio en la captura. Partida genuina de prueba `tests/e2e/fixtures/mirror-developed.json` (40 permanentes, procedencia en `mirror-developed-provenance.json`); no contiene datos de usuarios. Las imágenes son completas y no están recortadas. `overlay` mezcla los dos fotogramas al 50%; `difference` es la diferencia visual de ImageMagick. La captura usa locale es-419, movimiento reducido, recursos de cartas remotos bloqueados y tema Phase predeterminado; el informe contiene hashes, versiones, geometría y proyección pública. El WASM E2E verificado es `587e7b91f824ebf612c516613a2d0919be7d2fecda20a744f6c59bbae859b2e1`, inputKey `7bc3e7e39b3239dea22c97bc08d65e520198ca8660dee7e2147cb618a69e6eab`.

| Viewport | MAE previo `90c7b0c` | MAE `609da84` | hit-test centros discrepantes | diferencias públicas / visibilidad |
|---|---:|---:|---:|---:|
| 390×844 | 0.137208 | 0.122413 | 9 | 0 / 0 |
| 844×390 | 0.113601 | 0.125722 | 13 | 0 / 0 |
| 1440×900 | 0.070667 | 0.071527 | 0 | 0 / 0 |

MAE normalizado, sin corrección de color; no equivale a fidelidad ni a accesibilidad. Las discrepancias de centro incluyen grupos solapados en ambas implementaciones, no son automáticamente fallos de Mesa. Vertical mejora, pero horizontal y escritorio empeoran; no se ha demostrado la reducción general solicitada. Las capturas muestran diferencias estructurales persistentes: rail de decisiones/combat, acceso a fases/zonas y tratamiento visual de tarjetas. También se observa recorte de insignias de criaturas: el scrollport de Mesa recorta contenido que sobresale por arriba; no está corregido en este checkpoint.

Las trazas `rail-*-trace.zip` corresponden a Playwright `phase-action-rail.spec.ts`, capturadas con el mismo código y fixture de prueba; contienen respuestas de pruebas locales y deben tratarse como datos de prueba, no como demostración de que un cliente no recibe zonas ocultas. Se abren con `bunx playwright show-trace <archivo>`. La prueba conserva el prompt de combate y verifica en la traza wire que cambiar los modos no despacha `DeclareAttackers` ni `PassPriority`.

Verificación local: 19/19 rail/campo/mano/HUD y estabilidad frame a frame; 15/16 campaña de navegador/privacidad (el timeout de hover restante se corrigió expandiendo el grupo antes de probar la misma tarjeta, su hit-test central y teclado); las dos pruebas de escena pasaron tras corregirla. Objetivos: 6 escenarios en los seis viewports pasaron; el séptimo sufrió `ENOSPC` y posteriormente pasó en los seis viewports tras liberar espacio. Esto no es una ejecución única 7/7. `bun run check` 0 errores/advertencias, 1111/1111 unitarias y audit Phase correcto. Los tests adaptados usan el drawer real de Phase, conservan identificación, dimensiones, hit-test, alternativas, axe y aceptación real de acción/objetivos; el hover de escritorio utiliza el control real de expansión antes de verificar el mismo contrato.

Pendientes: overflow literal de Phase, recorte de insignias y restitución de espacio con/sin rail, revelación parcial mediante motor y decisiones encadenadas, campaña completa y CI del HEAD exacto. Telepathy solo demuestra revelación total, no parcial. No se declara paridad ni cierre de Puerta 0.
