# Observaciones Mirror 5

No certifican paridad: ambos estados se restauran de fixtures anteriores en motores de versiones distintas. Ver [inventario y límites](../../../PHASE-MIRROR-5-UPSTREAM.md).

- `manual-old`, `manual-new`, `manual-mesa`: informes y capturas **antes** del clic; `comparisons/` contiene overlays/diferencias; `traces/` contiene dos trazas de pruebas focales de Mesa. `oracle-provenance.json` identifica la recuperación de los WASM genuinos de 7799.
- `developed/dark` y `developed/light`: escena de ataque restaurada. Cada directorio contiene captura Phase anterior (`old`), Phase 7799 (`new`) y Mesa; overlays/diferencias nuevo–Mesa y diferencias anterior–nuevo, más informes completos. El tema se aplica a Mesa, no demuestra un segundo tema de Phase.

Para repetir se necesitan checkouts exactos de Phase con sus WASM y `client/src/wasm/mirror-provenance.json`, servidores de Phase y Mesa, el WASM E2E de Mesa verificado y Chromium. Desde la raíz de Mesa, por ejemplo, ajustando rutas y puertos:

```sh
export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/ruta/a/chromium
export PHASE_CHECKOUT=/ruta/a/phase-7799 PHASE_ORIGINAL_URL=http://127.0.0.1:5192
export MESA_MIRROR_URL=http://127.0.0.1:5186
PHASE_MIRROR_OUTPUT=/tmp/manual-new bun scripts/phase-mirror/observe-manual.mjs
PHASE_MIRROR_OUTPUT=/tmp/manual-mesa bun scripts/phase-mirror/observe-mesa-manual.mjs
PHASE_MIRROR_ORACLE_COMMIT=7799bb6fca248b98a1ae7812edbf4e9d77c203aa \
PHASE_DEVELOPED_FIXTURE=tests/e2e/fixtures/mirror-developed.json \
PHASE_MIRROR_VIEWPORTS='[{"width":390,"height":844},{"width":844,"height":390},{"width":1440,"height":900}]' \
PHASE_MIRROR_THEME=dark PHASE_MIRROR_OUTPUT=/tmp/developed-new \
  bun scripts/phase-mirror/developed-visual.mjs
```

Para Phase anterior se apunta `PHASE_CHECKOUT` y `PHASE_ORIGINAL_URL` al checkout/servidor del pin productivo y se omite `PHASE_MIRROR_ORACLE_COMMIT`. Para tema claro, repetir con `PHASE_MIRROR_THEME=light`. Los reportes incluyen hashes de fixture, WASM y árbol, y límites de la medición; comprobar que los servidores sirven esos mismos árboles y binarios. Las capturas contienen información visible del asiento 0 de fixtures de prueba; no se debe usar el script para publicar manos privadas de partidas reales.
