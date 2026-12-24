import { slotBlock, isLegend, type Dex } from './legality.ts';
import { newMember } from './share.ts';
import type { Member, Species } from './types.ts';

export interface SwapOptions { slots: number[]; allowMega: boolean; allowLegend: boolean; bonus: number;
  /** Con esto, solo entran estos Pokémon, tal como están. */
  mine?: Member[];
}
export interface Swap { slot: number; species: Species; team: Member[] }

/** Dos formas con el mismo valor pelean exactamente igual. */
export const looks = (s: Species) => `${s.num}|${s.types}|${Object.values(s.stats)}|${s.battleMoves}`;

/** Formas que solo cambian de aspecto pelean igual: se prueba una por grupo. */
export function distinctFighters(species: Species[]): Species[] {
  const seen = new Set<string>();
  return species.filter(s => {
    if (s.baby || !s.lastEvo) return false;
    const key = looks(s);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function legalSwaps(team: Member[], bossId: number, dex: Dex, options: SwapOptions): Swap[] {
  const pool = (options.mine
    ? options.mine.map(member => ({ species: dex.get(member.id)!, member }))
    : distinctFighters([...dex.values()]).map(species => ({ species, member: newMember(species.id, options.bonus) })))
    .filter(({ species: s }) => (options.allowMega || !s.mega) && (options.allowLegend || !isLegend(s)));
  const out: Swap[] = [];
  // Un hueco más allá del último miembro es uno libre: ahí el que entra no quita a nadie.
  for (const slot of options.slots) {
    for (const { species, member } of pool) {
      if (species.id === team[slot]?.id || slotBlock(species, slot, team, bossId, dex)) continue;
      const next = [...team];
      next[slot] = member;
      out.push({ slot, species, team: next });
    }
  }
  return out;
}
