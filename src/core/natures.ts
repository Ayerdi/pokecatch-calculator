import type { Simulator } from './simulator.ts';
import type { BoostStat, Conditions, Nature } from './types.ts';

export const BOOST: BoostStat[] = ['atk', 'def', 'spa', 'spd', 'spe'];
/** Las 20 legales: una sube un 20 % y otra distinta baja un 20 %. Los PS no se tocan. */
export const NATURES: Nature[] = BOOST.flatMap(up => BOOST.filter(down => down !== up).map(down => ({ up, down })));
export const ALL_NATURES: (Nature | null)[] = [null, ...NATURES];
export const sameNature = (a: Nature | null, b: Nature | null) => a?.up === b?.up && a?.down === b?.down;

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
