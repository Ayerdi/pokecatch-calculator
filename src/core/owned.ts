import type { Dex } from './legality.ts';
import { strength } from './save.ts';
import { looks } from './swaps.ts';
import type { Game, Member, Species } from './types.ts';

/** Tus Pokémon, listos para buscar. Las formas que solo cambian de aspecto valen unas por otras. */
export interface Owned {
  /** Uno por forma que pelea distinto, el más fuerte. De más a menos fuerte. */
  fighters: Member[];
  /** Fuerza bruta: estadísticas base por nivel, rango y brillo. */
  power: (m: Member) => number;
  /** A quién se puede subir: los de arriba y las copias que darían más a tope. */
  raisable: Member[];
  /** Tu copia que más daría a tope. */
  promise: (s: Species) => Member | undefined;
  exact: (id: number) => Member | undefined;
  /** Tus copias de esa forma: la más fuerte y, si es otra, la que conviene subir. */
  copies: (id: number) => Member[];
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
  const later = new Map(raise.map(m => [m.id, m]));
  const find = (s: Species) => exact.get(s.id) ?? byLook.get(looks(s));
  return {
    power, fighters: [...byLook.values()], raisable: [...byLook.values(), ...raise], exact: id => exact.get(id), copies: id => [exact.get(id), later.get(id)].filter(m => !!m), find, promise: s => { const m = find(s); return m && (later.get(m.id) ?? m); },
  };
}
