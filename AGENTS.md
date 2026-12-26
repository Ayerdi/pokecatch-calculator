# AGENTS.md

Calculadora de combate de PokéCatch. Web estática en React y TypeScript, sin servidor: todo se calcula en el navegador, en Web Workers. Cada push a `main` publica en https://ayerdi.github.io/pokecatch-calculator/.

El método y el proceso de búsqueda están en `README.md`. Aquí va lo que hay que saber para tocar el código sin romperlo.

## Reglas que no se saltan

1. **`src/engine/` sale de PokéCatch Lab, y el Lab se abre solo para leer.** `engine-core.mjs` va por delante: estas reglas se añadieron aquí porque el Lab no las tiene, y están comprobadas con el código del juego:
   - Forcejeo (`struggle`).
   - Un golpe de Fuego descongela a quien lo recibe. Si es el jefe, no se puede volver a dormir ni congelar durante unos turnos.
   - El jefe cuenta el clima al elegir el estallido y el contraataque.
   - El combate acaba en cuanto cae un bando: el veneno ya no puede darle la vuelta.
   - El veneno o la quemadura del que ataca actúa antes que la furia del jefe.
   - Un aliado que despierta puede hacerse daño por la confusión en ese mismo turno.
   - Ditto ataca como el rival (`mimic`).
   - Con menos de seis, cada golpe sube la furia del jefe 6 entre los que entraron (`RAGE_TEAM` en el juego).

   `npm run data:import` se niega a copiar un motor sin ellas. Con `--keep-engine` trae solo los datos. `test/rules.test.ts` prueba cada una.
   Al Lab también le faltan 12 jefes: los que merodean (`LegendZones.ROAM_ZONES` en el juego) y las formas de Genesect con módulo (`chromaOf`, solo Élite VI). Están en `scripts/more-bosses.json` y `import-lab.ts` los añade. Si el juego cambia su `ELITE_ADJ` o `ELITE_CHROMA`, hay que cambiarlos ahí a mano.
2. **Los dos motores dan lo mismo, tirada a tirada.** `native/src/lib.rs` replica el combate de JavaScript, incluido cuántos números al azar gasta y en qué orden. Si cambia una regla, cambian los dos, y se compila con `npm run build:kernel`. `kernel.wasm` va en el repositorio porque CI no lo compila.
3. **No cambies las semillas** (`1 + i × 104729`). Las cifras publicadas, los enlaces y los tests dependen de ellas.
4. **No escribas a mano `public/data/*.json`.** Salen de los scripts `data:*`. Si cambian el motor o `game.json`, las mediciones y búsquedas anteriores ya no valen.
5. **La partida del jugador es privada.** No se envía a ningún sitio ni se escribe en ella. Solo se guardan especie, nivel, brillo, rango, naturaleza, vetos y Shinydex. No subas partidas reales: `test/fixtures/partida.json` es inventada.
6. **No inventes cifras.** Si un equipo no se ha medido, no lleva porcentaje. «El mejor» es el mejor encontrado, y la web lo dice así.
7. **Sin examen no se publica.** Tras importar datos o tocar el motor, `npm run data:exam` juega contra los 75 jefes con el código del juego. `test/exam.test.ts` bloquea la publicación si no está al día. No edites `exam.json` ni `rules.json` a mano. Si se para por reglas nuevas, lee `.official/cambios.txt`, pásalas a los dos motores y solo entonces usa `--accept`.
8. **El código del juego no sale de `.official/`.** Ni al repositorio ni a la web.

## Dónde está cada cosa

| Qué | Dónde |
|---|---|
| Simular un equipo, elegir motor | `src/core/simulator.ts`, `src/core/kernel.ts` |
| Tiempo de los combates (milisegundos por acción, cronometrados en el juego) | `src/core/clock.ts` |
| Reparto entre workers y cancelación | `src/core/pool.ts`, `src/core/worker.ts` |
| Cambios y naturalezas recomendados | `src/core/search.ts`, `src/core/swaps.ts`, `src/core/natures.ts` |
| Mejor equipo con los tuyos y a quién subir | `src/core/my-team.ts`, `src/core/owned.ts` |
| Leer la partida, Shinydex y botón de marcadores | `src/core/save.ts` |
| Qué equipos son legales | `src/core/legality.ts` |
| Enlaces para compartir | `src/core/share.ts` |
| Estado, rutas y lo que se guarda en el navegador (`pcc.*`) | `src/App.tsx` |
| Examen contra el código del juego | `scripts/official/`, `test/exam.test.ts` |
| Zonas donde el clima cambia cada hora | `src/core/sky.ts` |
| Pantallas y nombres visibles | `src/ui/`, `src/ui/labels.ts` |
| Colores, tipografía y tema oscuro | variables al principio de `src/styles.css` |

`src/core/` no importa nada de React. Los tests y los scripts lo ejecutan directamente con Node, así que los imports llevan la extensión `.ts` y no se usan `enum` ni otra sintaxis de TypeScript que genere código.

## Detalles que ya han dado guerra

- **Node 26 en local y en CI.** Los empates de velocidad se resuelven dentro de `sort`, y Node 24 gasta otros números al azar: las cifras no coinciden.
- **Elegir entre muchos candidatos premia la suerte.** Se criba con unas tiradas y se confirma con otras nuevas. Para recomendar un cambio se piden 3 errores típicos (`clearDiff`), no el 95 % habitual.
- **La cifra que se promete es la que sale al aplicar.** La ronda final de cada búsqueda usa las mismas 10.000 tiradas que «Simular 10.000».
- **Las naturalezas pueden estar a medias.** `Nature.levels` solo existe si no están al máximo. Compáralas con `sameNature`.
- **Un `Member` sin `level` es de nivel 100.** Diez niveles de menos en uno solo pueden bajar un equipo del 54 % al 12 %: no pierdas ese campo al copiar equipos.
- **Un jefe sin `weather` no siempre está sin clima.** Si la zona es al aire libre, el juego le pone el de esa hora. Medimos con tiempo despejado.
- **Las fichas del juego cambian fuera de la zona de un jefe:** ahí suma un 10 % de PS (`HP_BOOST`). Compáralas como en combate.
- **Deoxys son cuatro jefes** (`Boss.weekly`), y `src/core/week.ts` dice cuál toca. El juego cuenta las semanas desde el lunes a las 00:00 UTC.
- **Hay formas que solo cambian de aspecto.** `looks()` dice si dos pelean igual.
- **Los enlaces antiguos tienen que seguir abriendo.** Si amplías el formato, añade; no cambies lo que ya significa algo.
- **Nunca compares Pokémon por subir con naturaleza neutra.** Contra Groudon primal, el mismo equipo pasa del 77 % al 99,9 % con las suyas, y cambia quién conviene.
- **Un mismo Pokémon puede tener dos copias que importan:** la más fuerte ahora (`Box.members`) y la que conviene subir (`Box.raise`).
- **Subir un rango devuelve el nivel a 5** y cuesta tantas gemas como el número del rango.
- **El juego no expone su estado.** Solo se puede leer `localStorage`, en formato normal o comprimido (`fmt: 2`).
- **React bloquea los enlaces `javascript:`.** Por eso el botón de marcadores pone su `href` desde un efecto.

## Comprobar un cambio

```bash
npm run typecheck
npm test
npm run build && npm run test:e2e                 # Chromium contra la build
ONLY=pc,mobile npm run test:e2e                   # solo esos recorridos
SEED=7 TEAMS=40 node --test test/kernel.test.ts   # más combates JS contra WASM
```

`test:e2e` usa `dist/`: compila antes o probarás la versión anterior. Deja capturas en `.tmp/`; míralas si has tocado la interfaz, también en móvil (390 px).

Después de publicar, repite los recorridos afectados contra la web:

```bash
URL=https://ayerdi.github.io/pokecatch-calculator/ ONLY=pc npm run test:e2e
```

Si cambian los equipos recomendados, `npm run data:check-best` tiene que pasar: ningún botón de la web puede proponer algo mejor que lo publicado.

## Textos y versiones

- Español de España, de tú y al grano, con datos concretos. Lo mismo en la web, el README y los commits.
- Los nombres de Pokémon salen de `game.json`. No los escribas a mano.
- Si cambia algo que nota quien usa la web, añádelo arriba en `CHANGELOG.md` y sube la versión en `package.json`. Un test comprueba que coinciden. La web lee ese archivo, así que usa el mismo formato: `## versión · fecha` y puntos con `- **Título:** texto`.
- Si cambia cómo se calcula algo, actualiza también `src/ui/Method.tsx` y el README.
