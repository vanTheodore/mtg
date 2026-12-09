# Seguimiento local, pendiente de CI exacto

Sobre los cambios locales posteriores a `20908ce`, con los mismos fixtures y
WASM E2E verificados para ambas variantes, UX-DECISION ejecutó 7/7 pruebas y
55 pares de ocho escenarios: 79→79 interacciones, sin fallos del comparador.
La baseline es `dd531f46d20b6136cb2b7a40962a210fad6a4de0`. Esto no sustituye
el resultado del CI sobre el commit resultante ni prueba paridad con Phase.

Una suite local de 93 casos terminó con 88 aprobados, dos omitidos y tres
fallidos. Se corrigió el recorte de la pila móvil; las otras dos pruebas
usaban rutas antiguas de menú y mano y se actualizaron para operar los controles
reales. Las tres regresiones se volvieron a ejecutar satisfactoriamente, incluida
la matriz de pila de ocho tamaños y la selección táctil del objetivo. Las
pruebas de mano rival pasan en 390 y 1440: el estado inicial procede del motor,
pero los campos adversariales de visibilidad son una proyección sintética y no
se presentan como una revelación real generada por el motor.

Las capturas completas comparadas localmente en 390 y 1440 con arte remoto
bloqueado muestran MAE de 0.140413→0.136077 y 0.0754979→0.0706673,
respectivamente, antes del último ajuste del HUD y de la pila. No alcanzan la
meta de reducir a la mitad la divergencia. En el caso desarrollado de 390 px
persisten nueve discrepancias de hit-testing: los centros de permanentes
solapados quedan bloqueados en Phase y alcanzables en Mesa. Son diferencias
observadas, no se falsean bloqueando controles para mejorar el contador.

La matriz `arena-viewport-matrix.spec.ts` se volvió a ejecutar después de los
cambios: 1/4 pasó, tres fallaron. El fixture de tamaños mantiene el fallo de
legibilidad en landscape (844×390). En tablet y escritorio, el test exige el
centro de cada carta aun en grupos Phase visualmente apilados: en la captura
algunos centros están cubiertos por miembros del mismo grupo. Falta auditar la
expansión e interacción real de cada identidad y resolver cualquier bloqueo;
no se ha debilitado esa prueba ni se declara aprobada la puerta.
