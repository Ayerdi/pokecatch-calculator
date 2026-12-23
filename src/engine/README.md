# Motor vendorizado

Estos `.mjs` son copia literal de PokéCatch Lab (`tools/sim/`), con un cambio que el Lab aún no tiene: Forcejeo. Si ningún ataque de un Pokémon hace efecto al rival, el juego usa Forcejeo (potencia 50, físico, sin tipo ni clima) y, antes que eso, siempre un movimiento de estado si puede. Está comprobado con el código de la build `75de28d93c`. Reproducen las reglas de combate del bundle público del juego, incluida la de que un Pokémon que falla un ataque acierta el siguiente sin tirar precisión (`missPity`).

No los edites aquí. `npm run data:import` los vuelve a copiar junto con los datos, y `public/data/meta.json` guarda el SHA-256 de la versión importada, sin ese cambio. Ninguno de los equipos ni sustitutos publicados llega a usar Forcejeo, así que sus cifras valen.
