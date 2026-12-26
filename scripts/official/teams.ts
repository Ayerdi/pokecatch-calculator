// Los equipos con los que se examina a cada jefe. Siempre los mismos para el mismo motor y los mismos datos.
import { teamIssues } from '../../src/core/legality.ts';
import { ALL_NATURES } from '../../src/core/natures.ts';
import type { Simulator } from '../../src/core/simulator.ts';
import type { BestTeam, Boss, Game, Member } from '../../src/core/types.ts';
import { at } from './seal.ts';

const TEAMS = 2;

/** Números al azar repetibles. */
export function dice(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Dos equipos que ganan más o menos la mitad: ahí es donde un fallo del motor mueve más el resultado.
 * Salen del mejor equipo conocido: se le van cambiando Pokémon, rangos y naturalezas al azar hasta que baja a la mitad.
 */
export function examTeams(game: Game, sim: Simulator, boss: Boss, best: BestTeam): Member[][] {
  const dex = new Map(game.species.map(s => [s.id, s]));
  const next = dice(boss.id), pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
  const able = game.species.filter(s => s.bst >= 400 && s.battleMoves.length > 1 && s.id !== boss.id);
  const won = (t: Member[]) => sim.run(t, at(boss.id), 1e6, 200, false).wins / 200;
  return Array.from({ length: TEAMS }, () => {
    // Con brillo pero sin Shinydex, que depende de la partida: así no se mezcla con lo que se examina.
    let team = best.team.map((id, i): Member => ({ id, shiny: true, bonus: 0, rank: 5, nature: best.natures?.[i] ?? null, ban: [] }));
    let now = won(team);
    for (let i = 0; i < 400 && (now > 0.6 || (i < 100 && team.filter(m => best.team.includes(m.id)).length > 3)); i++) {
      const slot = Math.floor(next() * 6);
      const t = team.with(slot, next() < 0.75
        ? { id: pick(able).id, shiny: next() < 0.5, bonus: 0, rank: 3 + Math.floor(next() * 3), nature: pick(ALL_NATURES), ban: [] }
        : { ...team[slot], shiny: next() < 0.5, rank: 1 + Math.floor(next() * 5), nature: pick(ALL_NATURES) });
      if (teamIssues(t, boss.id, dex).length) continue;
      const then = won(t);
      if (then >= 0.35) { team = t; now = then; }
    }
    return team;
  });
}
