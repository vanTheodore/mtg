# Mirror en 20908ce — evidencia parcial

La campaña [47938216811](https://github.com/vanTheodore/mtg/actions/runs/47938216811)
comparó Phase `ed241e9a2f79e0483a4bd0963d1d3a247ce59d69` con Mesa
`20908ce5dd64f15e1cc784619b67ced8800ebed9`. El resumen y las capturas
redactadas se recuperaron y verificaron desde el árbol temporal
`fd0a99c98573c2470b03d23fd67e3db36559a689`. La campaña consta de 12 pares
(desarrollado y sacrificio, dos temas y 320/390/1440 px), con MAE media
0.09802556, mediana 0.08203825 y p95/máximo 0.161396. El cálculo usa imágenes
originales sin redactar; las copias recuperadas tienen el 45 % inferior
redactado y no permiten reconstruir la métrica. No constituye certificación de
paridad; véanse las limitaciones en el resumen recuperado.

CI [47938216817](https://github.com/vanTheodore/mtg/actions/runs/47938216817)
terminó con fallos en UX y navegador. Los cambios posteriores corrigen varios
problemas reproducidos, pero este run no es evidencia de esos cambios ni se
considera aprobado.

La cobertura por carta procede del run
[47933805297](https://github.com/vanTheodore/mtg/actions/runs/47933805297),
HEAD `244686806f19de4cdf82f14ee541c41c6cc2fd6f`, no de este candidato. El
índice actual tiene SHA-256 `ea7149794cbf53ba58d045ce96916cd9168f7019152cc116fc65d5324eb91c95`,
el registrado por ese run. En el checkout de esta campaña no hay diferencias
desde ese HEAD en fuentes Phase, bridge, generador de cobertura ni paquetes e
índice; esto verifica esos insumos, pero no convierte el run histórico en un
run del candidato actual. El workflow de cobertura ahora vuelve a ejecutarse
cuando cambian esas entradas.
