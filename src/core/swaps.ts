import { slotBlock, isLegend, type Dex } from './legality.ts';
import { newMember } from './share.ts';
import type { Member, Species } from './types.ts';

export interface SwapOptions { slots: number[]; allowMega: boolean; allowLegend: boolean; bonus: number }
export interface Swap { slot: number; species: Species; team: Member[] }

/** Formas que solo cambian de aspecto pelean igual: se prueba una por grupo. */
export function distinctFighters(species: Species[]): Species[] {
  const seen = new Set<string>();
  return species.filter(s => {
    if (s.baby || !s.lastEvo) return false;
    const key = `${s.num}|${s.types}|${Object.values(s.stats)}|${s.battleMoves}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function legalSwaps(team: Member[], bossId: number, dex: Dex, options: SwapOptions): Swap[] {
  const pool = distinctFighters([...dex.values()])
    .filter(s => (options.allowMega || !s.mega) && (options.allowLegend || !isLegend(s)));
  const out: Swap[] = [];
  for (const slot of options.slots) {
    for (const species of pool) {
      if (species.id === team[slot].id || slotBlock(species, slot, team, bossId, dex)) continue;
      const next = [...team];
      next[slot] = newMember(species.id, options.bonus);
      out.push({ slot, species, team: next });
    }
  }
  return out;
}
