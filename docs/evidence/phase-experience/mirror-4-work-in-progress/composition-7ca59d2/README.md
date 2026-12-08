# Composición y accesibilidad: checkpoint, Puerta 0 abierta

Comparación completa del viewport con Phase `ed241e9a2f79e0483a4bd0963d1d3a247ce59d69` intacto y Svelte `7ca59d2b909c1c6c37bb80ea98976a2eff6483d1`, árbol limpio al capturar. Informe y gramática/dependencias: [`docs/PHASE-COMPOSITION-AUDIT.md`](../../../../PHASE-COMPOSITION-AUDIT.md). Phase WASM y Mesa WASM E2E están identificados en cada `report.json`; Mesa SHA `587e7b91f824ebf612c516613a2d0919be7d2fecda20a744f6c59bbae859b2e1`, inputKey `7bc3e7e39b3239dea22c97bc08d65e520198ca8660dee7e2147cb618a69e6eab`. Capturas con arte remoto bloqueado, es-419, movimiento reducido. La superposición mezcla ambos al 50%; la diferencia es ImageMagick. Ninguna imagen está recortada.

- `genuine-40`: partida de prueba genuina desarrollada por acciones del motor, restaurada en ambos clientes (`mirror-developed.json`; SHA `2b7db18d5d08e5ef82c11a87fc7c8eed5b6a83ef2a111e67397098aad831e1c5`). Muestra `DeclareAttackers` y cinco criaturas agrupadas por lado.
- `manual-fixture`: fixture de motor `static/e2e-scenarios/manual-payment.json`, no trayectoria de partida natural. Ambos restauran el estado Priority; la captura original incluye un aviso de primera ejecución. El botón Manual de Mesa está cubierto por el rail; el test de pago manual lo reproduce. La imagen Phase no prueba la alcanzabilidad de su control Manual.
- `traces`: seis trazas Playwright del código `7ca59d2`, una por viewport y test; contienen nombres y respuestas de fixtures de prueba, no datos de usuarios. Se abren con `bunx playwright show-trace <archivo>`. La traza `manual-occlusion-before-checkpoint.zip` es una reproducción anterior, con árbol sucio, de la misma oclusión; **no** es traza del HEAD de captura.

| viewport | MAE `609da84` | MAE `7ca59d2` | discrepancias hit-test por centro | diferencias públicas / visibilidad |
|---|---:|---:|---:|---:|
| 390×844 | .122413 | .122174 | 9 | 0 / 0 |
| 844×390 | .125722 | .124684 | 13 | 0 / 0 |
| 1440×900 | .071527 | .071707 | 0 | 0 / 0 |

El MAE es complementario y las variaciones pequeñas no demuestran mejora general. Los centros discrepantes incluyen grupos solapados; no son por sí solos errores de Svelte. Las capturas muestran que las insignias de criaturas ordinarias ya no son recortadas por el scroller universal en estos tres viewports. El scroller provisional de filas densas/expandidas sigue sin ser el overflow original; no se afirma que todos los adornos sean alcanzables en toda configuración.

**Sensibilidad de las pruebas:** las trazas de insignias restablecen el clipping universal y detectan una pérdida de hit-test en cinco puntos. Las del rail cambian el anclaje de la fila, ocultan el control y sustituyen su nodo por un clon; los observables respectivos detectan las mutaciones. También se comprueba foco, identidad, posición de una carta y ausencia de `DeclareAttackers`/`PassPriority` al alternar modos. No cubren todas las fases ni prueban sensibilidad a mutaciones de autoridad u orden de decisiones del motor.

**Verificación local:** check 0/0, 1111 unitarias y auditoría Phase correcta. El conjunto de insignias/rail con mutaciones pasó 6/6; densidad adversarial 3/3 tras repetir sin recarga HMR (una ejecución se interrumpió por edición del componente); selección genuina 3/3, estabilidad 2/2 y mano 4/4. Test de pago manual 1/2, con fallo real de oclusión aún abierto. El CI anterior `d20164c` terminó cancelado tras fallar browser (1); el del código capturado estaba en curso al publicar. No se declara equivalencia, ni se cierra Puerta 0.
