import type { Dex } from './legality.ts';
import { strength } from './save.ts';
import { looks } from './swaps.ts';
import type { Game, Member, Species } from './types.ts';

/** Tus Pokémon, listos para buscar. Las formas que solo cambian de aspecto valen unas por otras. */
export interface Owned {
  /** Uno por forma que pelea distinto, el más fuerte. De más a menos fuerte. */
  fighters: Member[];
  /** A quién se puede subir: los de arriba y las copias que darían más a tope. */
  raisable: Member[];
  exact: (id: number) => Member | undefined;
  find: (s: Species) => Member | undefined;
}
export function ownedBox({ members, raise = [] }: { members: Member[]; raise?: Member[] }, game: Game, dex: Dex): Owned {
  const exact = new Map(members.map(m => [m.id, m]));
  const power = (m: Member) => strength(m, game) * dex.get(m.id)!.bst;
  const byLook = new Map<string, Member>();
  for (const m of [...members].sort((a, b) => power(b) - power(a))) {
    const key = looks(dex.get(m.id)!);
    if (!byLook.has(key)) byLook.set(key, m);
  }
  return {
    fighters: [...byLook.values()], raisable: [...byLook.values(), ...raise], exact: id => exact.get(id), find: s => exact.get(s.id) ?? byLook.get(looks(s)),
  };
}
