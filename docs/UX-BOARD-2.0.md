# UX-BOARD 2.0 · El tablero como sistema

Propuesta de dirección visual para Mesa, derivada de MESA-VISUAL-REVIEW 1.0/1.1. **No implementa nada**: fija
una dirección, un vocabulario y unos criterios de aceptación medibles para decidir antes de tocar producción.

- Evidencia: `evidence/visual-review/` (69 capturas, 6 composiciones, informe y galería).
- Esquemas de esta propuesta: `evidence/visual-review/board-2.0.html` y `board-2.0/*.svg|png`.
- Reglas de la misión que esta propuesta respeta: contratos y autoridad del motor intactos, Phase sin parchear,
  PR #101 sin fusionar, nada desplegado.

---

## 1 · Diagnóstico en ocho sistemas

| Sistema | Síntoma medido en 1.0/1.1 | Causa de fondo | Palanca |
| --- | --- | --- | --- |
| Campo de batalla | Dos cajas vacías de 200 px al inicio; a 1440×900 el campo del jugador 1 se corta por abajo en el laboratorio; los permanentes se amontonan en una fila que crece | La mesa es un contenedor que crece, no un sistema de filas con desbordamiento | Filas por clase + desbordamiento agrupado + tamaño de carta por densidad |
| Mano | Etiquetas «Disponible para jugar» superpuestas entre cartas; nombres partidos en dos líneas; mensaje de red dentro de cada carta | Cada carta dibuja sus propias etiquetas absolutas y no hay carril con escala mínima | Carril/bandeja con solape controlado, nombre completo y estado por elevación |
| Zonas | Cementerio de una carta en un modal de 970×250 px con velo casi opaco | Ancho fijo y velo pensado para diálogos grandes | Cajón lateral con ancho al contenido y velo suave |
| Carta e inspección | «Ampliar» de 25×25 px con `pointer-events: none` hasta el *hover*; su centro lo cubre el chip de coste; sin arte, la carta es una caja con un mensaje de error | La carta no tiene sistema de tamaños ni ficha de degradación; la inspección depende del ratón | 4 tamaños, marco siempre presente, ficha de degradación, inspección 44 px sin *hover* |
| Pila | Se lee bien, pero un estado con 10 objetos activa un relevo de asiento por cada auto-paso | Política de privacidad por cambio de asiento automático + auto-paso | Relevo agrupado y progreso de resolución dirigido por el motor |
| Decisiones | El texto se trunca justo donde explica; la ayuda se solapa con la lista nueva | El host no reserva altura ni limita líneas | Host con ranuras fijas y altura elástica, sin truncado |
| Fases | Barra vacía «Controles avanzados · paradas de fase» | El rail se colapsó sin dejar información visible | Rail con fase actual siempre visible y paradas en dos toques |
| Geometría y densidad | 390 y 320: el panel de decisión tapa el campo; 844×390: la mesa no se ve; 3840: franja de ~1550 px con texto de 16 px | Composición de escritorio fija (1440×900) con apilado para móvil | Breakpoints por tarea (mesa primero), tokens y escala por viewport |

---

## 2 · Principios

1. **Mesa primero.** El campo de batalla es el contenido; los paneles son instrumentos. Ningún panel puede tapar
   una zona de juego cuando hay espacio para ambos, y en pantallas pequeñas se pliegan antes que la mesa.
2. **La carta siempre es una carta.** Con arte o sin él: marco por color, coste, línea de tipo, texto y P/T. El
   estado sin red no puede degradar la carta a un rectángulo con un mensaje de error.
3. **Una decisión, un lugar.** Todas las ventanas de decisión comparten un host con ranuras fijas (verbo, título,
   por qué, acción primaria, secundarias, opciones). Añadir una decisión nueva no inventa contenedor.
4. **Lo temporal se ve.** Fase, turno, pila y prioridad son información permanente, no plegada.
5. **44 px y sin *hover* obligatorio.** Toda acción tiene superficie táctil ≥44×44 px y se puede ejecutar con
   puntero, dedo o teclado. El *hover* acelera; nunca habilita lo único que hay.
6. **Densidad por viewport.** Cuatro escalas de carta y tres densidades; nada de una columna fija de 1440 px.
7. **El relevo no interrumpe.** Cuando el asiento cambia por una acción automática, la interfaz informa y sigue;
   sólo pide confirmación cuando hay información privada nueva que mostrar.
8. **Nada sagrado, contratos intactos.** Se puede tirar cualquier componente, clase o distribución; no se toca lo
   que el motor garantiza (§6).

---

## 3 · Sistema por sistema

### 3.1 Campo de batalla

- **Tres filas por asiento**: criaturas · otros (planeswalkers, encantamientos, artefactos, batallas) · tierras.
  Cada fila es un carril con scroll horizontal propio y **desbordamiento agrupado**: al pasar de N visibles
  aparece una ficha «+6 tierras» del mismo tamaño que una carta, que abre el carril completo.
- **Agrupación**: fichas idénticas (Soldier ×12) se muestran como una carta con contador; un toque las despliega.
- **Tamaños**: carta de mesa `s` (88×123) en densidad compacta, `m` (120×168) en normal, `l` en presentación.
  El tamaño se deriva de la densidad y del alto del viewport, no de un ancho fijo.
- **Estado legible sin texto flotante**: girada = rotación de 15° + velo; atacando = desplazamiento + línea al
  destino; bloqueando = línea al atacante; adjuntos = abanico bajo la carta con contador.
- **Etiquetas fuera de la carta** (banda inferior del carril) y nunca repetidas por carta: «disponible» se indica
  con elevación y aro, no con una etiqueta que invade a la vecina.
- **Inspección y acciones** desde la propia carta con un control de 44 px siempre presente (no depende de *hover*).

### 3.2 Mano

- **Escritorio**: carril inferior fijo con cartas de 120×168 y solape sólo a partir de 7 cartas (ancho visible
  mínimo 72 px). Nombre completo en una línea (elipsis + tooltip), sin etiquetas superpuestas.
- **Móvil**: bandeja con 3 cartas visibles y paginador («1 · 2 · … · 7»); el toque abre la bandeja completa en
  hoja; el toque en una carta abre inspección con acciones de 44 px.
- **Estado**: disponible = elevación + aro; no disponible = opacidad reducida sin texto.
- La mano del oponente se resume en un chip («mano 7») que abre un *peek* sólo si el motor lo permite.

### 3.3 Zonas

- **Fichas de 44 px** con contador en el borde de cada asiento: cementerio, exilio, biblioteca.
- **Cajón lateral** (derecha en escritorio, inferior en móvil) con ancho al contenido, alto máximo 60 % del
  viewport, velo suave (la mesa sigue legible), búsqueda y orden, y acciones legales dentro del cajón.
- La biblioteca muestra el dorso del motor o un contador; nunca una carta revelada por error.

### 3.4 Carta e inspección

- **Cuatro tamaños**: `xs` 56×78 (fichas de desbordamiento), `s` 88×123, `m` 120×168, `l` 220×308 (inspección).
- **Anatomía fija**: marco por color, coste arriba a la derecha *fuera* del área de hit de las herramientas,
  nombre a una o dos líneas, línea de tipo, texto (o resumen), P/T en la esquina inferior derecha.
- **Ficha de degradación**: sin imagen se muestra la misma carta con nombre, tipo, texto (impresión en español
  cuando exista) y borde por color; el aviso de red pasa a un icono discreto con reintento. Concepto tomado de
  `CardArtFallback` de Phase (`artCrop`, `fullCard`, `preview`, `peek`), no de una maqueta.
- **Inspección**: tap/Enter/click abre el visor `l` con acciones legales, siempre disponible, control ≥44 px.
  El *hover* puede adelantar la vista previa, pero nunca es el único camino.
- **Herramientas**: inspeccionar, menú de acciones y (si aplica) girar/enderezar, en una banda de 44 px en el
  borde inferior de la carta, fuera del marco de arte.

### 3.5 Pila

- Columna persistente con **origen → destino** por objeto y controlador; «Ver los N objetos» cuando se recorta.
- **Progreso dirigido por el motor**: «3 de 10 resueltos», sin denominadores inventados por la interfaz.
- **Resolver todo** con consentimiento explícito y opción de detener en el siguiente objeto relevante.
- El historial de resoluciones vive en el mismo bloque, plegado por defecto.

### 3.6 Decisiones

- **Un host, seis ranuras**: verbo (`ATACAR`, `BLOQUEAR`, `DECIDIR`…), título (máx. 2 líneas), por qué (sin
  truncar, con despliegue si hace falta), acción primaria (44 px), secundarias (máx. 2 visibles), opciones
  plegadas con contador.
- **Altura elástica**: crece con el contenido hasta un máximo del 45 % del viewport; nunca corta una frase.
- **Cola de decisiones**: si hay más de una pendiente se muestra «2 pendientes» y se resuelven en orden.
- **Relevo**: barra dentro del host («Jugador 2 decide · pasar el dispositivo») cuando la decisión es del otro
  asiento; sólo es modal cuando hay que ocultar una mano. Las cesiones automáticas no lo disparan.

### 3.7 Fases

- **Rail** (escritorio ancho) o **línea** (escritorio compacto y móvil) con la fase actual resaltada y el turno.
- **Paradas**: dos toques (toque en la fase → marcar/desmarcar), visibles como punto en la fase y contador
  («Paradas 2»).
- **Auto-paso y control** siempre visibles con su estado, nunca en un menú de ajustes.
- El rail informa incluso colapsado: al menos fase actual + turno + paradas.

### 3.8 Geometría y densidad

| Rango | Composición | Campo | Mano | Decisiones |
| --- | --- | --- | --- | --- |
| < 600 px ancho | Mesa 46 % de alto, bandas por asiento | 2 filas visibles + desbordamiento | Bandeja paginada | Hoja inferior |
| 600–899 | Mesa + bandeja; rail de fases como línea | 2–3 filas | Carril plegable | Hoja inferior o lateral |
| 900–1439 | Mesa + raíl de estado (D1) | 3 filas | Carril fijo | Raíl derecho |
| 1440–1999 | D1 o D2 | 3 filas, cartas `m` | Carril fijo | Raíl derecho |
| ≥ 2000 | D3: mesa a sangre, HUD en esquinas | Cartas `l` por `clamp()` | Abanico inferior | Banda inferior |

- Tokens: `--card-xs|s|m|l`, `--gap-1..4`, `--rail-w: 320|360`, `--sheet-h: 40vh`, `--touch: 44px`.
- Reglas: sin `max-width` en el tablero; el escalado usa `clamp()` sobre `vmin` y la densidad elegida.
- Verificación obligatoria en los 8 viewports de la revisión (320×844, 390×844, 844×390, 768×1024, 1440×900,
  1920×1080, 2560×1440, 3840×2160) y en claro/oscuro.

---

## 4 · Cinco composiciones

Esquemas en `evidence/visual-review/board-2.0/`.

### D1 · Mesa ancha con raíl de estado (escritorio 1440–1920)
Mesa central con tres filas por asiento; fases verticales a la izquierda; raíl derecho de 344 px con decisión
elástica, pila y progreso; mano como carril inferior de 176 px. **Cambia**: desaparece el panel flotante y la
mesa deja de ser dos cajas. **Preserva**: una única acción primaria por decisión y la lectura de pila/historial.

### D2 · Dos columnas con informe de partida (escritorio 1280–1680)
Mesa 2/3 + columna redimensionable; fases como línea superior con paradas; historial de partida y pila en la
columna; mano fijable. **Cambia**: el estado deja de ser un panel emergente y pasa a ser un informe permanente.
**Riesgo**: en 1280 la mesa pierde 290 px; mitigación: columna plegable a 64 px.

### D3 · Mesa limpia para 2560/4K
Mesa a sangre, cartas proporcionales al viewport, HUD en esquinas, pila flotante sólo cuando existe, decisión
como banda inferior y mano como abanico. **Cambia**: no hay raíles fijos; el espacio es de la mesa.
**Riesgo**: menos información permanente; mitigación: fase y turno en la línea superior y contadores en las HUD.

### M1 · Móvil vertical
Mesa 46 %, decisión como hoja, mano en bandeja paginada, zonas en una línea, todo control de 44 px.
**Cambia**: la decisión deja de vivir en medio de la mesa. **Preserva**: mano como bandeja (idea ya existente).

### M2 · Móvil horizontal (max-height 500 px)
Dos bandas de mesa completas; fases, pila y ajustes como franjas de 44 px; decisión en la franja inferior derecha.
**Cambia**: se abandona el apilado vertical que hoy deja la mesa fuera del viewport.

---

## 5 · Qué se conserva por contrato

- **Estados de espera del motor** (`data-waiting`: prioridad, mulligan, atacantes, bloqueadores, reparto de daño,
  decisiones de permanentes, efectos opcionales…) y los componentes de decisión ya construidos: se **hospedan**,
  no se reescriben.
- **Despacho y revisiones**: acciones con `revision`, rechazo visible que conserva el borrador, anclaje del
  borrador al envío (UX-COMBAT-RESOLUTION 1.1).
- **Privacidad de mano** entre asientos: sigue existiendo; cambia cuándo se pide confirmación (§3.6).
- **Autoridad de Phase**: la interfaz nunca decide legalidad, nunca inventa reglas, nunca oculta estados legales.
- **Accesibilidad ya ganada**: foco gestionado, `aria` de zonas y diálogos, teclado, anuncios de rechazo.
- **Superficies de prueba**: `/ux` y `/stress` siguen siendo el laboratorio; toda composición nueva debe poder
  capturarse con las escenas existentes.

---

## 6 · Plan de migración en cuatro cortes verticales

No es el ranking de 1.0 aplicado en orden: son cortes que se pueden entregar y verificar por separado.

| Corte | Contenido | Criterios de aceptación |
| --- | --- | --- |
| **C1 · Host y fases** | Host de decisión con ranuras y altura elástica; rail de fases con paradas; relevo como barra; 44 px en herramientas de carta | Ningún texto truncado en 8 viewports; fase activa visible siempre; confirmar un relevo deja la mesa operable; *hit-test* sobre el propio botón |
| **C2 · Carta y mano** | Marco y ficha de degradación; cuatro tamaños; carril/bandeja de mano; estados sin etiquetas flotantes | Carta legible sin arte (nombre, coste, tipo, texto, P/T); con 3 y 15 cartas no se solapa ninguna etiqueta; control de inspección ≥44 px y sin hover |
| **C3 · Geometría** | Breakpoints por rango, tokens, escala por viewport, D1/D2/D3 y M1/M2 | En 390, 320 y 844×390 el campo es visible sin desplazarse y sin quedar tapado; en 2560/4K las cartas crecen y no hay vacío central |
| **C4 · Campo y zonas** | Filas por clase, desbordamiento agrupado, agrupación de fichas, líneas de combate; cajón de zonas | 12 permanentes caben sin amontonarse; el cementerio de 1 carta no abre un modal de 970 px; combate legible con 3 atacantes y 2 bloqueadores |

Cada corte incluye: escenas nuevas en `/ux`, pruebas e2e de geometría y alcanzabilidad, capturas en los 8
viewports y actualización de `evidence/visual-review/`. Los tests actuales que fijan geometría
(`arena-quality-gate`, alcanzabilidad) se actualizan **después** del contrato nuevo, no antes.

---

## 7 · Cómo se verifica (medible, no opinable)

1. **Solapamiento**: intersección de `getBoundingClientRect()` entre etiquetas de mano y cartas = 0.
2. **Truncado**: `scrollHeight <= clientHeight + 1` en el host de decisión y en los textos de carta.
3. **Objetivos táctiles**: todo control interactivo ≥44×44 px; `elementFromPoint` en el centro devuelve el propio
   control.
4. **Mesa visible**: al menos una carta de cada asiento dentro del viewport en los 8 tamaños, sin scroll.
5. **Escalado**: ancho de carta monótono creciente con el viewport en ≥1440; sin `max-width` en el tablero.
6. **Privacidad**: la mano del otro asiento nunca aparece sin confirmación.
7. **Sin regresiones de motor**: las suites de 1012 pruebas y los escenarios del pin siguen verdes.

---

## 8 · Decisiones que necesito de ti

1. **Composición base de escritorio**: D1 (raíl), D2 (dos columnas con informe) o D3 (mesa limpia) como predeterminada.
2. **4K**: ¿mesa a sangre con cartas grandes (D3) o columna centrada con tipografía escalada?
3. **Mano**: ¿siempre visible (carril) o bandeja plegable también en escritorio?
4. **Relevo de asiento**: ¿barra dentro del host de decisión (propuesta) o modal a pantalla completa sólo cuando
   haya mano privada que ocultar?
5. **Orden de los cortes**: ¿C1+C2 antes de geometría, o geometría primero porque el móvil es hoy el caso más roto?

Con esas cinco respuestas se puede convertir esta propuesta en un plan de implementación con escenas y capturas,
sin tocar producción hasta que lo decidas.

---

## 9 · No objetivos

- Cambiar el motor, el contrato del pin ni actualizar Phase.
- Convertir Mesa en el cliente de Phase: se toman conceptos (ficha de degradación, filas con desbordamiento,
  modo compacto), no su estética.
- Rediseñar el flujo de entrada o el constructor de mazos en este corte (quedan como deuda declarada).
- Introducir arte propio, ilustraciones generadas o maquetas que sustituyan a la aplicación.
