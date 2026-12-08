# Campo denso: checkpoint de Puerta 0, no paridad

Comparaciones completas de Phase `ed241e9a2f79e0483a4bd0963d1d3a247ce59d69` y Mesa `90c7b0cab138aba9dc3acf1c40e9c05b246dab0a` (árbol limpio durante la captura). Cada par es una captura completa del viewport, sin recorte; `report.json` conserva los datos y las diferencias observadas. Los nombres de cartas en las manos proceden de partidas/escenarios de prueba, no de usuarios.

- `genuine-40`: partida genuina desarrollada `tests/e2e/fixtures/mirror-developed.json` (40 permanentes). Su procedencia está en `mirror-developed-provenance.json`.
- `adversarial-140`: fixture **sintético**, derivado de la partida desarrollada con grupos heterogéneos, contadores y anexos, 140 permanentes totales. `fixture.json` es el snapshot normalizado mediante restauración y exportación de Phase (SHA-256 `1e1610f5c6f2e17728b24198bf3b76521b0b4c58f4ad39b2787432485a2cb4a8`); esta normalización recalcula la lista de atacantes. Phase no tiene imágenes de los nombres sintéticos y los representa negros, mientras Mesa muestra nombres: el MAE incluye esa diferencia no representativa. El archivo `390x844-mesa-before-row-budget.png` captura Mesa antes de reservar espacio a filas múltiples, con el mismo estado normalizado; no sustituye el par final.

| escenario | viewport | MAE normalizado | discrepancias de centro hit-test | diferencias públicas |
|---|---|---:|---:|---:|
| genuino | 390×844 | 0.137208 | 9 | 0 |
| genuino | 844×390 | 0.113601 | 13 | 0 |
| genuino | 1440×900 | 0.070667 | 0 | 0 |
| sintético | 390×844 | 0.216808 | 15 | 0 |
| sintético | 844×390 | 0.196016 | 6 | 0 |
| sintético | 1440×900 | 0.109196 | 0 | 0 |

El hit-test compara centros visibles y no implica necesariamente un fallo Mesa: por ejemplo, centros en grupos solapados de Phase pueden quedar interceptados. El fixture sintético original sin normalizar registró 53 diferencias de atacantes porque Phase reconstruye el prompt al restaurarlo y el inicializador de pruebas de Mesa conserva el prompt obsoleto; no es evidencia de equivalencia de gameplay. Normalizado, la proyección pública coincide en los tres tamaños.

En el sintético vertical, el cambio de reserva de espacio redujo MAE 0.237844 → 0.216808 y discrepancias de centros 54 → 15. No demuestra reducción visual sustancial general: el genuino permanece 0.137208 / 0.113601 / 0.070667. Phase dispone de composición de overflow que Mesa aún no reconstruye; quedan pendientes comparación adicional, revelación parcial genuina, cobertura de decisiones encadenadas y CI verde del candidato exacto. No interpretar este checkpoint como cierre de Puerta 0.
