# Motor de combate

Los módulos JavaScript de este directorio salen de `tools/sim/` de PokéCatch Lab. `npm run data:import` copia los cinco archivos y guarda su huella SHA-256 en los metadatos de la web. El núcleo WebAssembly recibe de JavaScript las tablas de daño, la condición nocturna de la zona y el incremento de furia según el tamaño inicial del equipo.

Para comprobar ambos motores, ejecuta `npm run build:kernel` y `node --test test/kernel.test.ts`.
