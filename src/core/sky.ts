/**
 * Zonas al aire libre sin clima propio: el juego les pone uno distinto cada hora, según la región por la que va cada jugador.
 * Lo normal es que esté despejado, y así se miden los equipos. `npm run data:exam` comprueba que la lista es la del juego.
 */
const OPEN_AIR = new Set([151, 250, 251, 384, 386, 38601, 38602, 38603, 483, 484, 492, 49201, 494, 640, 643, 644, 645, 64101, 64201, 64501]);
export const openAir = (bossId: number) => OPEN_AIR.has(bossId);
