# Mirror en bdfb902 — evidencia parcial

Run [47935196622](https://github.com/vanTheodore/mtg/actions/runs/47935196622),
Phase `ed241e9a2f79e0483a4bd0963d1d3a247ce59d69`, Mesa
`bdfb90265f5da3944f300ad19eabf8c4c0711ce6`. Resumen original recuperado del
árbol Git `92d435a4ee952dc2c7153a0449fdfec92078f15e`, bundle SHA-256
`0ea3faa2d78ed721759c30d617dd0c91b195e0b29b477a26dc9d015438396c22`.
El bundle temporal contiene las 24 capturas redactadas; no se repiten aquí.

Los 12 pares se capturaron, sin diferencias en las observaciones públicas
comparadas. Desarrollado: 40/40 permanentes presentes; sacrificio: 6/6. Las
pruebas de centro difieren en desarrollado móvil: 9 a 390 px y 16 a 320 px en
cada tema. No hay mismatches de visibilidad. MAE medio 0.09813549, mediana
0.08203825 y p95/máximo 0.158855; métricas calculadas sobre las imágenes
originales sin redactar, no reconstruibles desde las vistas redactadas. El tema
Phase es el predeterminado upstream, las ilustraciones remotas se bloquean y
sólo se observa el asiento 0. Esto no certifica paridad.

El run [47935196660](https://github.com/vanTheodore/mtg/actions/runs/47935196660)
terminó con éxito en las regresiones originales Phase incluidas en ese workflow.
CI [47935196630](https://github.com/vanTheodore/mtg/actions/runs/47935196630)
registró 6 incumplimientos en la comparación UX-DECISION (79→85 interacciones
agregadas; 55 pares); varias pruebas de navegador también fallaron. Véase el
run para detalles. Ni esa comparación ni la puerta de paridad están aprobadas.
