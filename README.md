# Calculadora PokéCatch

Monta un equipo de seis, elige jefe y mira cuántas veces gana. Simula el combate entero miles de veces en tu navegador, sin cuentas ni servidor.

**https://ayerdi.github.io/pokecatch-calculator/**

![Tarjeta de resultado contra Groudon primal](docs/tarjeta.png)

## Qué hace

- **60 jefes:** los 52 de Élite (etapas I a VI ✦) y las 8 incursiones Mega, con sus PS, daño, clima y furia reales.
- **Equipo a tu medida:** shiny y Shinydex (0 a 20 %) por Pokémon, rango, naturaleza y movimientos vetados. Avisa si el equipo no es legal.
- **Resultado:** porcentaje de victorias con IC95 de Wilson, daño medio, rondas y lo que aporta cada Pokémon. 200, 2.000 o 10.000 combates, con progreso y cancelación.
- **Qué cambio te ayuda más:** prueba todas las sustituciones legales de un Pokémon y te da las ocho mejores.
- **Comparar:** fija un equipo como referencia y mide la diferencia con las mismas tiradas.
- **Mejores equipos:** el mejor conocido contra cada jefe, marcado como auditoría definitiva o provisional.
- **Compartir:** tarjeta PNG de 1800 × 2250, clara u oscura, y un enlace que lleva dentro el equipo y las condiciones.

## Cómo calcula

El motor juega la pelea turno a turno con las reglas del juego. La tirada `i` usa siempre la semilla `1 + i × 104729`, así que el mismo equipo da la misma cifra y dos equipos se comparan con los mismos dados.

Contra Groudon primal, de día y con sol:

| Equipo | Referencia | Este motor, 100.000 combates |
|---|---:|---:|
| Kyogre sin shiny, Slowbro, Mantine, Ludicolo, Jellicent, Walrein | 6,07 % (3.000 con el código del juego) | 6,10 % |
| Kyogre, Mantine, Ludicolo, Pelipper, Lapras, Mega Slowbro | 90,40 % (300.000 en el Lab) | 90,30 % |

La búsqueda de cambios va en tres rondas: 16 combates por candidato, 200 para los 48 mejores y 2.000 para los 8 finalistas. Las dos primeras usan semillas distintas de la final para no premiar la suerte. Puede escaparse un cambio muy parecido a los que salen.

### Límites

- Hace falta el equipo completo. Con menos de seis, el juego cambia el ritmo de la furia y eso no está modelado.
- El Shinydex lo pones tú. No se deduce de nada.
- El intervalo cubre el azar, no un posible fallo o cambio en las reglas.
- El juego distingue mañana, día y noche. Mañana y día pelean igual.
- El clima de cada zona es fijo. Cambiarlo es una hipótesis.

## Procedencia

El motor (`src/engine/`) es copia literal del de PokéCatch Lab, y los datos (`public/data/`) salen del código público del juego. `public/data/meta.json` guarda la versión del juego y el SHA-256 del motor.

Las cifras grandes de «Mejores equipos» están medidas con este motor, a 10.000 combates por equipo. La cifra «Publicado» viene de la campaña original, hecha antes de incorporar la regla por la que un Pokémon que falla acierta el siguiente ataque. Los equipos se eligieron con aquel motor, así que alguno puede haber dejado de ser el mejor.

Las ilustraciones se cargan desde [PokeAPI](https://github.com/PokeAPI/sprites) y los sprites desde el juego. No están en el repositorio.

## Desarrollo

Necesitas Node 24 o posterior.

```bash
npm install
npm run dev
npm test            # motor, cifras conocidas, legalidad, enlaces y datos
npm run build
npm run test:e2e    # recorrido completo en Chromium; capturas en .tmp/
```

`test:e2e` usa `/usr/bin/chromium`. Cambia la ruta con `CHROMIUM=…`, o prueba la web publicada con `URL=https://ayerdi.github.io/pokecatch-calculator/`.

Cada push a `main` pasa los tests y publica en GitHub Pages.

### Actualizar los datos

```bash
npm run data:import -- /ruta/a/pokecacth --version=v0.6.311 --build=3d4b31f6fd
npm run data:measure -- 10000 4   # combates por equipo e hilos
npm test
```

La importación se detiene sin tocar nada si el motor de origen no incluye la regla de precisión. Con `--engine=/otra/ruta` puedes coger el motor de otra copia del Lab. Si el motor cambia, las mediciones anteriores se descartan y hay que repetirlas.

## Licencia

El código es MIT. Pokémon y sus personajes son de Nintendo, Game Freak y The Pokémon Company. Es un proyecto de aficionados, sin relación con ellos ni con PokéCatch.
