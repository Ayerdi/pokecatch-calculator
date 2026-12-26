# Calculadora PokéCatch

Monta un equipo de hasta seis, elige jefe y mira cuántas veces gana. Simula el combate entero miles de veces en tu navegador, sin cuentas ni servidor.

**https://ayerdi.github.io/pokecatch-calculator/**

![Tarjeta de resultado contra Groudon primal](docs/tarjeta.png)

## Qué hace

- **75 jefes:** los 60 de Élite (etapas I a VI ✦), con Deoxys en sus cuatro formas, los 4 Genesect con módulo (solo VI ✦) y las 8 incursiones Mega, con sus PS, daño, clima y furia reales.
- **Equipo a tu medida:** shiny y Shinydex (0 a 20 %) por Pokémon, rango, naturaleza y movimientos vetados. Avisa si el equipo no es legal.
- **Resultado:** porcentaje de victorias con IC95 de Wilson, daño medio, rondas, tiempo medio en ganar y lo que aporta cada Pokémon. 1.000, 10.000 o 100.000 combates, con progreso y cancelación.
- **Qué cambio te ayuda más:** prueba todas las sustituciones legales de un Pokémon y te da las ocho mejores, con la naturaleza que mejor le va al que entra. «Recomiéndame un cambio», junto al resultado, mira los seis huecos y te dice a quién quitar, a quién meter y cuánto subes.
- **Qué naturaleza le va a cada uno:** ajusta las del equipo entero y puede respetar las que ya hayas puesto.
- **Comparar:** fija un equipo como referencia y mide la diferencia con las mismas tiradas.
- **Mejores equipos:** el mejor que ha encontrado la calculadora contra cada jefe, con las naturalezas incluidas. «¿Te falta alguno?» dice con quién sustituir a cada uno y cuánto pierdes.
- **Mis Pokémon:** trae tu partida con un botón de marcadores o pegándola. Los tuyos salen primero al elegir, los cambios pueden buscarse solo entre ellos, ves qué te falta de cada equipo recomendado busca los seis que mejor te van contra un jefe y te dice a quién subir de rango para ganar más.
- **Compartir:** tarjeta PNG de 1800 × 2250, clara u oscura, y un enlace que lleva dentro el equipo y las condiciones.

## Cómo calcula

El motor juega la pelea turno a turno con las reglas del juego. La tirada `i` usa siempre la semilla `1 + i × 104729`, así que el mismo equipo da la misma cifra y dos equipos se comparan con los mismos dados.

Comparaciones históricas con las reglas anteriores a v0.6.332. Los resultados de Groudon primal corresponden al equilibrado anterior.

| Equipo | Referencia | Este motor, 100.000 combates |
|---|---:|---:|
| Kyogre sin shiny, Slowbro, Mantine, Ludicolo, Jellicent, Walrein | 6,07 % (3.000 con el código del juego) | 6,10 % |
| Kyogre, Mantine, Ludicolo, Pelipper, Lapras, Mega Slowbro | 90,40 % (300.000 en el Lab) | 90,30 % |

Con 27 equipos más contra 17 jefes, el código del juego ganó el 48,7 % de 7.856 combates y este motor da el 48,5 %. Ninguno se desvía más de lo que permite el azar. Quince de esos equipos están en `test/fixtures/juego.json`, y `test/rules.test.ts` repite la comparación en cada cambio.

Con menos de seis se probaron ocho equipos de tres, cuatro y cinco: 27,0 % en 11.829 combates con el código del juego y 26,7 % aquí. También están en ese archivo. Contra los 12 jefes que merodean o llevan módulo, 41,2 % en 8.087 combates y 41,4 % aquí.

### Examen contra el juego

`npm run data:exam` abre el código público de PokéCatch en Chromium y lo compara con la calculadora. Se pasa en cada versión del juego, después de importar los datos:

1. **Reglas nuevas.** Compara los campos, los valores y el código de combate del juego con la última foto revisada (`scripts/official/rules.json`). Si algo ha cambiado, se para, dice qué y deja las funciones en `.official/cambios.txt`. Cuando esté revisado y pasado al motor, `-- --accept` guarda la foto nueva.
2. **Tablas.** Especies, movimientos, tipos, inmunidades, fichas y los 75 jefes en todas sus etapas, con su clima, tienen que ser iguales.
3. **Combates.** Dos equipos por jefe en Élite VI, elegidos para ganar entre el 30 y el 70 %, con 120 combates cada uno jugados con el juego y 4.000 con el nuestro. Compara victorias, vida que le queda al jefe y lo que pega, recibe y cae cada Pokémon. Lo que se sale se repite con 240 combates nuevos y suspende si vuelve a salirse. También mira la suma de todos, por si hay un fallo pequeño en muchos jefes.

El resultado va a `public/data/exam.json` y `test/exam.test.ts` lo exige: si falta un jefe, suspende o ha cambiado el motor, los datos o la versión, no se publica. Si una versión nueva no cambia nada del combate, no hay que volver a jugar. Con 120 combates por equipo, una diferencia de dos o tres puntos en un solo jefe puede escaparse.

El código del juego se guarda en `.official/`, que no está en el repositorio. No se publica ni se usa en la web.

### Dos motores, el mismo combate

Las reglas están en `src/engine/`, en JavaScript. Los combates se juegan con `native/src/lib.rs`, una copia en Rust compilada a WebAssembly (15 KB) que va unas 30 veces más rápida: unos 37.000 combates por segundo y núcleo frente a 1.200. `src/core/kernel.ts` le prepara las tablas de daño con las reglas de JavaScript, así que tipos, naturalezas o Shinydex no están escritos dos veces.

`test/kernel.test.ts` juega miles de combates al azar contra los 75 jefes con los dos y exige que coincidan en todo: victorias, rondas, daño y reparto por Pokémon. Con `SEED=… TEAMS=…` se amplía. Si el navegador no puede con WebAssembly, la web usa el de JavaScript.

Hay un detalle con los empates de velocidad: el juego los desempata al azar dentro de `sort`, y cada versión del navegador ordena a su manera. El núcleo sigue la de Chromium y Node actuales, y con él todos los navegadores dan la misma cifra.

### Naturalezas

Cada naturaleza sube una estadística un 20 % y baja otra un 20 %. Son 20, más la neutra, y los PS no cambian. El motor las aplica con su propio `taste`, el mismo que usa el juego.

La búsqueda de cambios va por rondas:

1. 24 combates por candidato con dos naturalezas probables: la que sube el ataque que usa contra ese jefe y la que sube la defensa por la que más recibe. Las dos bajan el ataque que no usa.
2. 200 combates para los 48 mejores con cinco opciones, neutra incluida.
3. 200 combates con las 21 opciones en los 8 finalistas, y 1.000 más para las 6 mejores de cada uno. Las rondas se acumulan.
4. 3.000 combates nuevos de la elegida contra la neutra. Si el intervalo de la diferencia no queda por encima de cero, se propone la neutra.
5. 10.000 combates por finalista, con las mismas semillas que el botón «Simular 10.000». Solo se recomienda el cambio si la diferencia pasa de tres errores típicos, para que la suerte no cuele una mejora entre tantos candidatos.

Cada ronda usa semillas propias. Con «Con naturalezas» desmarcado son tres rondas: 40 combates, 800 para los 64 mejores y 10.000 para los 8 finalistas.

La búsqueda para el equipo entero ajusta los miembros por turnos, con 500 combates por naturaleza en la primera vuelta y 2.000 para las cinco mejores en la segunda. Después compara el equipo ajustado con el original en 10.000 combates nuevos y mide qué pasa al quitar cada ajuste. Si el conjunto gana con claridad, solo se quita el ajuste que resta. Si no, solo quedan los que demuestran su mejora por separado. Al final repite la comparación en otros 10.000, y si no se confirma deja el equipo como estaba.

Lo que no hace:

- La búsqueda de cambios solo ajusta al que entra. Los demás pelean con la naturaleza que tengan, y el resultado dice cuáles van en neutra.
- No prueba todas las combinaciones del equipo (21⁶, unos 85 millones). Puede quedarse en una buena que no sea la mejor.
- La primera criba es corta y puede escaparse un cambio parecido a los que salen.

### Mejores equipos

`npm run data:search` busca un equipo para cada uno de los 75 jefes, siempre shiny +10 %, rango 5, con el clima y la hora de la zona:

1. Sale del mejor equipo conocido y prueba todos los cambios legales de un hueco, cada uno con sus dos naturalezas más probables. También las 20 naturalezas de cada miembro y los cambios de orden. Es una eliminatoria: los que van peor caen pronto y los buenos juegan más combates.
2. Acepta el mejor si gana con claridad en 12.000 combates nuevos, y vuelve a empezar desde él.
3. Cuando ninguno mejora, prueba las 20 naturalezas en los 24 mejores cambios, y después unas 9.000 parejas de cambios y 2.000 parejas de naturalezas.
4. Repite desde equipos nuevos sin la Mega ni el legendario ya explorados: una vez más si ya gana casi siempre, cinco si el jefe es difícil.
5. Mide los finalistas en 100.000 combates que no se han usado para elegir.
6. `npm run data:check-best` pulsa los botones de la calculadora en los 75 equipos. Si alguno propone algo mejor, ese equipo vuelve a la búsqueda desde ahí.

Con el equipo elegido, `npm run data:subs` busca sustitutos para cada miembro: todos los cambios legales de ese hueco en tres cribas (150, 400 y 800 combates, la última con las 20 naturalezas en 16 especies) 3.000 más para las diez mejores naturalezas de los 6 finalistas, 20.000 para las cuatro mejores de los 5 primeros y 50.000 combates nuevos con la elegida. Es «casi igual» si el equipo pierde menos de 0,5 puntos, tanto en esos 50.000 como en los 10.000 que enseña la web. Se publican hasta tres por hueco, una sola forma por especie; si no hay ninguno, el que menos pierde. Cada uno está medido cambiando solo ese Pokémon.

Manda el porcentaje de victorias. A igualdad, gana el que acaba antes. No es una demostración: hay demasiadas combinaciones de seis para probarlas todas. Donde el equipo ya gana casi el 100 %, no queda margen para otro mejor.

### Mis Pokémon

El juego guarda la partida en el `localStorage` de su web, así que ninguna otra página puede leerla. El botón de marcadores se pulsa con el juego abierto: abre la calculadora y se la pasa con `postMessage`, de pestaña a pestaña. La calculadora solo acepta el mensaje si viene de la web del juego y de la pestaña que la ha abierto. No hay servidor y la partida no se toca.

`src/core/save.ts` lee los dos formatos, normal y comprimido, y guarda solo especie, nivel, brillo, rango, naturaleza y vetos, más el Shinydex por región. Una naturaleza a medio entrenar se respeta tal cual (`levels`). `test/save.test.ts` lo compara con lo que devuelve el código del juego para una partida inventada: Shinydex por región y estadísticas de cada Pokémon.

`src/core/my-team.ts` busca el mejor equipo con ellos, unos 2 millones de combates con 700 Pokémon. Si gana menos del 99 %, `searchUpgrades` dice a quién subir a nivel 100 y rango 5 y con qué naturaleza, de uno en uno y en orden, y a cuánto llega con cada subida. Con `aim: 'fast'` busca el que menos tiempo cuesta por victoria: `pace` son las victorias por milisegundo del equipo actual, y se acepta el cambio que en el mismo tiempo gana más de lo que daría ese ritmo. Al acabar, `trim` deja en casa a quien sobra (sin él no se tarda más ni se pierde medio punto) y `firm` cambia a los flojos (menos del 75 % de la fuerza típica del equipo) por alguien decente si el equipo tarda como mucho un 4 % más: contra jefes fáciles, un Pokémon que cae pronto ahorra acciones, pero menos de lo que se equivoca el tiempo.

### Límites

- Sin importar la partida, el Shinydex lo pones tú.
- El intervalo cubre el azar, no un posible fallo o cambio en las reglas.
- El bono de noche para Fantasma y Siniestro depende de la zona o de la luna. El Campo Psíquico potencia un 10 % los ataques de tipo Psíquico.
- Si la zona tiene clima propio, es fijo. En 20 jefes al aire libre cambia cada hora (`src/core/sky.ts`) y los equipos se miden con tiempo despejado, que es lo normal.
- Deoxys cambia de forma cada lunes a las 00:00 UTC. La web marca la que toca con la fecha de tu equipo.

## Procedencia

El motor (`src/engine/`) sale del de PokéCatch Lab, con las mismas reglas de daño, estados, clima y furia. Los datos (`public/data/`) salen del código público del juego. `public/data/meta.json` guarda la versión del juego y el SHA-256 del motor.

Las cifras grandes de «Mejores equipos» son 10.000 combates con este motor. Los equipos salen de la búsqueda descrita arriba, que parte de los que publicó PokéCatch Lab.

Las ilustraciones se cargan desde [PokeAPI](https://github.com/PokeAPI/sprites) y los sprites desde el juego. No están en el repositorio.

## Desarrollo

Necesitas Node 26 o posterior.

```bash
npm install
npm run dev
npm test            # motor, cifras conocidas, legalidad, enlaces y datos
npm run build
npm run build:kernel # solo si tocas native/; necesita Rust con wasm32-unknown-unknown
npm run test:e2e    # recorrido completo en Chromium; capturas en .tmp/
```

`test:e2e` usa `/usr/bin/chromium`. Cambia la ruta con `CHROMIUM=…`, o prueba la web publicada con `URL=https://ayerdi.github.io/pokecatch-calculator/`.

Cada push a `main` pasa los tests y publica en GitHub Pages.

### Actualizar los datos

La web lee la versión que sirve el juego y avisa si va por delante de `meta.json`. Si solo cambian números (estadísticas, movimientos, jefes, probabilidades), basta con importar y repetir la búsqueda. Si cambia una regla del combate, hay que tocar `src/engine/` y `native/src/lib.rs`; `test/kernel.test.ts` falla mientras no coincidan.

```bash
npm run data:import -- /ruta/a/pokecacth --version=v0.6.311 --build=3d4b31f6fd
npm run data:exam                    # combates contra el código del juego; se puede cortar y reanudar
npm run data:search -- --workers=6   # busca los equipos; se puede cortar y reanudar
npm run data:search -- --goal=fast --workers=6   # lo mismo, pero el que menos tiempo cuesta por victoria
npm run data:search -- --goal=short --workers=6  # el más rápido con cinco o cuatro, si pierde menos de medio punto
npm run data:publish-best             # con -- --goal=short publica solo esa búsqueda
npm run data:measure -- 10000 4      # combates por equipo e hilos
npm run data:subs -- --workers=6     # sustitutos de cada Pokémon; se puede cortar y reanudar
npm run data:check-best -- --workers=6 # comprueba que ningún botón los mejora
npm test
```

La importación se detiene sin tocar nada si el motor de origen no incluye la regla de precisión. Con `--engine=/otra/ruta` puedes coger el motor de otra copia del Lab. Si cambian el motor o los datos, las mediciones y las búsquedas anteriores no valen y hay que repetirlas.

Qué ha cambiado en cada versión: [CHANGELOG.md](CHANGELOG.md). Para tocar el código, lee antes [AGENTS.md](AGENTS.md).

## Licencia

El código es MIT. Pokémon y sus personajes son de Nintendo, Game Freak y The Pokémon Company. Es un proyecto de aficionados, sin relación con ellos ni con PokéCatch.
