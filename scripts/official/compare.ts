// Compara combates del juego con los nuestros. Sin navegador ni red, para poder probarlo aparte.
import type { RunStats } from '../../src/core/types.ts';
import type { Fight } from './game.ts';

export interface Gap { what: string; game: number; ours: number; z: number }

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs: number[], m = mean(xs)) => xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1);

/** Cada medida, de más a menos separada. Todo en tanto por uno. */
export function gaps(fights: Fight[], ours: RunStats, bossHp: number, names: string[]): Gap[] {
  const n = fights.length, out: Gap[] = [];
  const add = (what: string, xs: number[], expected: number, binary = false) => {
    const m = mean(xs);
    // Con pocos combates iguales la varianza sale 0: se pone un suelo para no suspender por un caso raro.
    const v = binary ? Math.max(expected * (1 - expected), 1 / n) : Math.max(variance(xs, m), 1e-5);
    out.push({ what, game: m, ours: expected, z: (m - expected) / Math.sqrt(v / n + v / ours.trials) });
  };
  add('victorias', fights.map(f => +f.won), ours.wins / ours.trials, true);
  add('vida que le queda al jefe', fights.map(f => f.left), 1 - ours.damage / ours.trials);
  names.forEach((name, i) => {
    const mine = ours.members[i], per = (x: number, by: number) => x / ours.trials / by;
    add(`${name}: daño físico`, fights.map(f => f.rows[i].ph / bossHp), per(mine.physical, bossHp));
    add(`${name}: daño especial`, fights.map(f => f.rows[i].sp / bossHp), per(mine.special, bossHp));
    add(`${name}: daño por estados`, fights.map(f => f.rows[i].dot / bossHp), per(mine.dot, bossHp));
    // El daño recibido no se compara: el juego apunta entero el golpe que tumba y nosotros, solo la vida que quedaba.
    add(`${name}: veces que cae`, fights.map(f => +f.rows[i].ko), 1 - mine.survived / ours.trials, true);
  });
  return out.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
}

/** Una diferencia cuenta si no parece azar y además se nota. */
export const suspicious = (g: Gap, z = 4) => Math.abs(g.z) > z && Math.abs(g.game - g.ours) >= 0.01;
