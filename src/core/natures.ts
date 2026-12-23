import type { Simulator } from './simulator.ts';
import type { BoostStat, Conditions, Nature } from './types.ts';

export const BOOST: BoostStat[] = ['atk', 'def', 'spa', 'spd', 'spe'];
/** Las 20 legales: una sube un 20 % y otra distinta baja un 20 %. Los PS no se tocan. */
export const NATURES: Nature[] = BOOST.flatMap(up => BOOST.filter(down => down !== up).map(down => ({ up, down })));
export const ALL_NATURES: (Nature | null)[] = [null, ...NATURES];
export const sameNature = (a: Nature | null, b: Nature | null) =>
  a?.up === b?.up && a?.down === b?.down && BOOST.every(k => a?.levels?.[k] === b?.levels?.[k]) && !a?.levels === !b?.levels;

/** Lo que sube una estadística según lo entrenada que esté, de 0 a 0,2. La misma curva que el juego. */
export function boostAt(level: number): number {
  const v = Math.min(25, Math.max(0, level)) / 25;
  return 0.2 * (0.6 * (1 - (1 - v) ** 2) + 0.4 * v);
}
/** Qué sube y cuánto, de más a menos. */
export const raises = (n: Nature): [BoostStat, number][] => (n.levels
  ? BOOST.filter(k => n.levels![k]).map((k): [BoostStat, number] => [k, boostAt(n.levels![k]!)]).sort((a, b) => b[1] - a[1])
  : [[n.up, 0.2]]);

/**
 * Naturalezas razonables para una primera criba, de más a menos probable: bajan siempre el ataque que
 * ese Pokémon no usa contra este jefe. La primera pega más y la segunda aguanta más.
 */
export function likelyNatures(sim: Simulator, id: number, c: Conditions): Nature[] {
  const { attack, defense } = sim.leanings(id, c);
  const down: BoostStat = attack === 'atk' ? 'spa' : 'atk';
  const other: BoostStat = defense === 'def' ? 'spd' : 'def';
  return [attack, defense, other, 'spe' as const].map(up => ({ up, down }));
}
