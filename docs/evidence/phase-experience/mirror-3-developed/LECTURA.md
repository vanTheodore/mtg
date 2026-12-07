# Mesa desarrollada: revisión visual parcial

Capturas tomadas con el código Svelte modificado sobre `98f2ea1`, antes de publicar estos cambios. El estado es una partida Limited sintética generada por el WASM original de Phase `4aafdda3…`: turno 35, 35 permanentes, siete cartas en la mano local y declaración de atacantes, tras 569 acciones aceptadas. El estado completo y su traza permanecen fuera del repositorio porque contienen las zonas ocultas. `generate-developed.mjs` puede generar otra partida; la semilla del sobre de escenario Mesa es metadato de prueba, no la semilla aleatoria interna de Phase. La posición se carga en ambos motores, no se fabrica un campo de batalla.

`report.json` identifica el navegador, hash del estado y binario; las proyecciones públicas comparadas en ambos tamaños coinciden. **Esto no demuestra paridad visual ni igualdad de todas las reglas.** El WASM E2E Mesa es el de CI verificado contra el árbol limpio `98f2ea1`, por lo que no contiene los cambios Rust locales del companion. Arte remoto bloqueado; solo asiento 0. Se oculta la mano sintética en estas copias para no publicar información privada. Las versiones anteriores de estas capturas permanecen en el historial Git.

## Comparación revisada

- [Phase escritorio](1440x900-phase.png) · [Mesa escritorio](1440x900-mesa.png)
- [Phase móvil](390x844-phase.png) · [Mesa móvil](390x844-mesa.png)

Phase apila las cuatro criaturas idénticas con varios bordes visibles, mientras Mesa las muestra individualmente: en móvil ocupan dos filas por asiento y dejan menos espacio. Phase separa las tierras en dos grupos; Mesa enseña una sola pila. La mano y la bandeja de decisión también difieren en forma y ocupación. Los HUD y zonas de Phase son más pequeños y están colocados de otra manera. Estos son defectos visuales pendientes, no se solucionan colapsando indiscriminadamente: Mesa actualmente mantiene identidades seleccionables por combate y evita ocultar diferencias de indicadores. Hay que reconstruir la agrupación y selección individual del original sin perder acceso a cada permanente.

Esta muestra cubre mesa densa, mano y ventana de combate, no drawer abierto, companion real, pila múltiple ni inspección. Esas capturas y su revisión siguen pendientes.
