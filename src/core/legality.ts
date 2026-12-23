import type { Slot, Species } from './types.ts';

export type Dex = Map<number, Species>;
export const isLegend = (s: Species) => s.legendary || s.mythical;

/** Motivos por los que un equipo no puede entrar. Lista vacía = equipo legal. */
export function teamIssues(team: readonly Slot[], bossId: number, dex: Dex): string[] {
  const issues: string[] = [];
  const members = team.filter(m => m !== null).map(m => dex.get(m.id)).filter(s => s !== undefined);
  if (members.length < 6) {
    const missing = 6 - members.length;
    issues.push(missing === 1 ? 'Falta 1 Pokémon.' : `Faltan ${missing} Pokémon.`);
  }
  const seen = new Map<number, Species>();
  for (const s of members) {
    const twin = seen.get(s.num);
    if (twin) issues.push(twin.id === s.id ? `${s.name} está repetido.` : `${twin.name} y ${s.name} son la misma especie.`);
    seen.set(s.num, s);
  }
  const megas = members.filter(s => s.mega);
  if (megas.length > 1) issues.push(`Solo cabe una Mega o primigenio: llevas ${list(megas)}.`);
  const legends = members.filter(isLegend);
  if (legends.length > 1) issues.push(`Solo cabe un legendario o mítico: llevas ${list(legends)}.`);
  const self = members.find(s => s.id === bossId);
  if (self) issues.push(`${self.name} es el jefe: no puede pelear contra sí mismo.`);
  return issues;
}
const list = (species: Species[]) => species.map(s => s.name).join(' y ');

/** ¿Por qué no puede ocupar este hueco? null = sí puede. */
export function slotBlock(candidate: Species, slot: number, team: readonly Slot[], bossId: number, dex: Dex): string | null {
  if (candidate.id === bossId) return 'Es el jefe';
  for (let i = 0; i < team.length; i++) {
    const member = team[i];
    if (i === slot || !member) continue;
    const other = dex.get(member.id);
    if (!other) continue;
    if (other.num === candidate.num) return 'Ya está en el equipo';
    if (other.mega && candidate.mega) return `Ya llevas Mega: ${other.name}`;
    if (isLegend(other) && isLegend(candidate)) return `Ya llevas legendario: ${other.name}`;
  }
  return null;
}
