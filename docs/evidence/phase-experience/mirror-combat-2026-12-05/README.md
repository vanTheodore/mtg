# Phase Mirror · declaración de atacantes: primer ciclo diferencial

**Trabajo parcial, no certificación visual ni funcional completa.** Esta galería
registra un ciclo real contra los dos clientes: estado publicado equivalente,
selección de la primera criatura, cancelación y declaración. Se muestra la
selección; cada imagen enlaza a su tamaño original. Los JPG son conversiones
con pérdida de los PNG capturados, no sirven para comparación de píxeles; sus
huellas y las de los PNG de origen están en [SHA256.json](SHA256.json).

## Procedencia y alcance

- Phase intacto: `4aafdda3b33db2d34685cfcd9cb644b54f57f8d2` (0.140.0).
  El WASM original se compiló en el job `original` de
  [CI 47575566943](https://github.com/vanTheodore/mtg/actions/runs/47575566943),
  SHA-256 `0f79f90759d4cb85676788d06385776b3bde7b7c87d6c358031dc014ee31a974`.
- Mesa usa WASM E2E del mismo pin, validado por manifiesto CI y entradas, SHA-256
  `64304f0c1abbfd2bd1d0f31aad8214a0355e49fb06fc3a413b0bdb7d993ebfb9`;
  fixtures CI verificadas (`6a8095172b73f8c5…`). Chromium local 153.0.8010.0.
- Antes: `3debbb0`, árbol limpio, manifiesto [antes.json](antes.json). El
  segundo toque no cancelaba el borrador y a 320×720 el panel cubría la carta.
- Después: capturas de un árbol **sucio sobre `3debbb0`**, con la corrección
  luego incluida en `60e3407`; manifiesto [despues.json](despues.json). No son
  prueba de un HEAD limpio. Una ejecución independiente en CI con el HEAD
  `60e3407` completó los tres jobs, incluido `observe`:
  [CI 47578764816](https://github.com/vanTheodore/mtg/actions/runs/47578764816).
  El artefacto de esa ejecución contiene sus propias capturas y manifiesto.
- Datos: fixture `declare-attackers`, SHA-256
  `75f568045991978f87ea270c89bd4e35463f4f69ac96de25a8e08e3e92e1734c`, actor
  y espectador 0; Phase en modo IA, Mesa local; arte remoto bloqueado.
  Después se fijó el fondo blanco de Phase para igualar el tablero de Mesa;
  **antes el fondo de Phase variaba**, por lo que no debe atribuirse esa
  diferencia a la corrección. El idioma de Phase es inglés y Mesa español.
- En seis tamaños, después, ambos seleccionaron y cancelaron el mismo atacante;
  cada UI envió una única declaración aceptada y coincidieron acción normalizada
  (bandas ausentes o vacías) y resultado público inmediato. Esto no comprueba
  la continuación de la IA ni aleatoriedad; byte-diferencia entre capturas no
  certifica animación significativa.

## 320 × 720

| Phase antes | Mesa antes |
|---|---|
| [![Phase antes](antes-320x720-phase.jpg)](antes-320x720-phase.jpg) | [![Mesa antes](antes-320x720-mesa.jpg)](antes-320x720-mesa.jpg) |

| Phase después | Mesa después |
|---|---|
| [![Phase después](despues-320x720-phase.jpg)](despues-320x720-phase.jpg) | [![Mesa después](despues-320x720-mesa.jpg)](despues-320x720-mesa.jpg) |

## 390 × 844

| Phase antes | Mesa antes |
|---|---|
| [![Phase antes](antes-390x844-phase.jpg)](antes-390x844-phase.jpg) | [![Mesa antes](antes-390x844-mesa.jpg)](antes-390x844-mesa.jpg) |

| Phase después | Mesa después |
|---|---|
| [![Phase después](despues-390x844-phase.jpg)](despues-390x844-phase.jpg) | [![Mesa después](despues-390x844-mesa.jpg)](despues-390x844-mesa.jpg) |

## 1440 × 900

| Phase antes | Mesa antes |
|---|---|
| [![Phase antes](antes-1440x900-phase.jpg)](antes-1440x900-phase.jpg) | [![Mesa antes](antes-1440x900-mesa.jpg)](antes-1440x900-mesa.jpg) |

| Phase después | Mesa después |
|---|---|
| [![Phase después](despues-1440x900-phase.jpg)](despues-1440x900-phase.jpg) | [![Mesa después](despues-1440x900-mesa.jpg)](despues-1440x900-mesa.jpg) |

## Inspección y trabajo pendiente

La geometría relacional mantiene el campo propio debajo del rival, pero la
inspección muestra diferencias grandes que ese test no mide: Phase usa fichas
mucho mayores, retratos centrados y un rail de dos botones compacto; Mesa usa
HUD horizontal, fichas pequeñas, flecha de ataque y panel más denso. Deben
corregirse composición, proporciones, jerarquía, mano y feedback, y examinar
más estados, asientos, temas y acciones. Las siete mutaciones del comparador
son pruebas unitarias sintéticas, aún no demostración integrada contra clientes
mutados. La comparación de privacidad aquí no prueba secretos en esta fixture
(`secretsTested: 0`); `priority-empty` sí examina una identidad de mano oculta.
Las imágenes muestran una única fase de la secuencia, no el resultado visual
posterior a resolver combate. No se ha establecido paridad 1.0.
