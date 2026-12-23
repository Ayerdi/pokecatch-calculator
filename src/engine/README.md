# Motor vendorizado

Estos `.mjs` son copia literal de PokéCatch Lab (`tools/sim/`), sin cambios. Reproducen las reglas de combate del bundle público del juego, incluida la de que un Pokémon que falla un ataque acierta el siguiente sin tirar precisión (`missPity`).

No los edites aquí. `npm run data:import` los vuelve a copiar junto con los datos, y `public/data/meta.json` guarda el SHA-256 de la versión en uso.
