import type { BestTeam, Member, Sub } from './types.ts';
import { sameNature } from './natures.ts';
import { bestTeamMembers, newMember } from './share.ts';

/** Perder menos de medio punto de victorias es «casi igual». */
export const CLOSE = 0.005;

export const withSub = (t: BestTeam, slot: number, sub: Sub): Member[] =>
  bestTeamMembers(t).map((m, i) => (i === slot ? { ...newMember(sub.id), nature: sub.nature } : m));

/** El equipo más rápido contra ese jefe, o el más seguro si no hay otro que ahorre tiempo. */
export const fastOf = (t: BestTeam): BestTeam => (t.fast ? { bossId: t.bossId, ...t.fast, subs: null } : t);

/** Si el equipo es el recomendado con uno de sus sustitutos, dice cuál. */
export function variantOf(t: BestTeam | undefined, team: (Member | null)[]): { slot: number; sub: Sub } | null {
  if (!t?.subs) return null;
  const same = (a: Member | null, b: Member) => !!a && a.id === b.id && a.shiny === b.shiny && Math.abs(a.bonus - b.bonus) < 1e-9 && a.rank === b.rank && (a.level ?? 100) === (b.level ?? 100) && !a.ban.length && sameNature(a.nature, b.nature);
  const own = bestTeamMembers(t);
  const changed = own.map((_, i) => i).filter(i => !same(team[i], own[i]));
  if (changed.length !== 1) return null;
  const [slot] = changed;
  const sub = t.subs.slots[slot].options.find(o => same(team[slot], { ...newMember(o.id), nature: o.nature }));
  return sub ? { slot, sub } : null;
}
