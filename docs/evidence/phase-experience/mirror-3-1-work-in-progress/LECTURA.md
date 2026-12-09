# Phase Mirror 3.1 — comparación provisional

**Fotografía histórica:** el estado actual y sus límites posteriores están en [Mirror 4.0](../mirror-4-work-in-progress/LECTURA.md). La mano ha sido opacada en estas copias; la evidencia sigue sin certificar paridad.

**No es una certificación de paridad ni una entrega terminada.** Las imágenes muestran una misma posición generada mediante acciones aceptadas por Phase, turno 35 y 35 permanentes. Es la perspectiva del asiento 0; el estado completo con las zonas privadas permanece fuera del repositorio. El arte remoto estaba bloqueado, por lo que se comparan los sustitutos de imágenes. Mesa usó el WASM E2E de una línea base verificada, no un WASM recompilado con los cambios locales del bridge.

## Capturas examinadas

- 1440 × 900: [Phase](1440x900-phase.png) · [Mesa](1440x900-mesa.png)
- 390 × 844: [Phase](390x844-phase.png) · [Mesa](390x844-mesa.png)
- 320 × 844: [Phase](320x844-phase.png) · [Mesa](320x844-mesa.png)

Las capturas son anteriores al último ajuste de partición por tipo; la posición mostrada solo contiene criaturas y tierras. En los tres tamaños, la nueva agrupación y los marcos de los permanentes se acercan visiblemente a Phase; la corrección del área de arte restaura el nombre sobre el sustituto oscuro. No obstante, las composiciones no coinciden: hay diferencias claras en la posición de filas y HUD, reversos y zonas de biblioteca, abanico de mano, prioridad y controles de combate. En móvil, las tierras rivales se distribuyen de manera distinta y la mano de Mesa sigue presentando superficies diferentes. Estas discrepancias no quedan justificadas como equivalencia.

## Cobertura y límites

La comparación generativa contra el módulo original del pin `4aafdda3` coincidió en 100 casos, con ambas preferencias de impresión y cuatro combinaciones de modo de render. Esto no cubre todas las combinaciones posibles ni certifica legalidad. Las pruebas locales también verificaron selección individual de un atacante escalonado en la posición genuina, y elección y confirmación de permanentes en 320, 390 y 1440 px.

Faltan el selector de miembros de pilas colapsadas equivalente al de Phase, otras variaciones de combate y legalidad real, evidencia visual de drawer/inspección/companion, y compilación del bridge modificado. Una regresión de evidencia de decisiones sigue fallando en el flujo de pago manual móvil. El CI del último commit publicado tampoco está íntegramente verde. No publicar esta comparación como resultado final ni fusionar el PR.
