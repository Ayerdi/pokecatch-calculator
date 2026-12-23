// El núcleo en WebAssembly tiene que dar lo mismo que el motor en JS en cada tirada: victoria, rondas, daño y reparto.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { kernelModule } from '../scripts/kernel-file.ts';
import { teamIssues } from '../src/core/legality.ts';
import { ALL_NATURES } from '../src/core/natures.ts';
import { bestTeamMembers, newMember } from '../src/core/share.ts';
import { createSimulator } from '../src/core/simulator.ts';
import { withSub } from '../src/core/subs.ts';
import type { BestTeam, Conditions, Game, Member } from '../src/core/types.ts';

const game: Game = JSON.parse(fs.readFileSync(new URL('../public/data/game.json', import.meta.url), 'utf8'));
const best: BestTeam[] = JSON.parse(fs.readFileSync(new URL('../public/data/best-teams.json', import.meta.url), 'utf8')).teams;
const dex = new Map(game.species.map(s => [s.id, s]));
const slow = createSimulator(game);
const fast = createSimulator(game, kernelModule());

const useful = (g: Game, move: string, types: string[]) =>
  g.moves[move]?.power > 0 && types.every(t => (g.typeChart as unknown as Record<string, Record<string, number>>)[g.moves[move].type]?.[t] !== 0);

test('mismos resultados que el motor en JS contra los 60 jefes', t => {
  let seed = Number(process.env.SEED ?? 7);
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
  const each = Number(process.env.TEAMS ?? 4);
  // Uno de cada diez se queda sin ataques que hagan efecto: ahí el juego usa Forcejeo.
  const vetoes = (s: Game['species'][number], bossId: number) => {
    const x = rnd();
    if (x < 0.1) return s.battleMoves.filter(k => useful(game, k, dex.get(bossId)!.types));
    return x < 0.3 ? [pick(s.battleMoves)] : [];
  };
  let battles = 0;
  let wins = 0;
  for (const boss of game.bosses) for (let k = 0; k < each; k++) {
    const c: Conditions = {
      bossId: boss.id, stage: k % 2 ? 6 : 1 + Math.floor(rnd() * 6), phase: rnd() < 0.3 ? 'night' : 'day',
      weather: rnd() < 0.7 ? 'zone' : pick(['none', 'rain', 'storm', 'sun', 'fog', 'blizzard', 'gale']),
    } as Conditions;
    let team: Member[];
    do {
      team = Array.from({ length: 6 }, () => {
        const s = pick(game.species);
        return { ...newMember(s.id, pick([0, 0.1, 0.2])), shiny: rnd() < 0.8, rank: rnd() < 0.7 ? 5 : Math.floor(rnd() * 6), nature: pick(ALL_NATURES), ban: vetoes(s, c.bossId) };
      });
    } while (teamIssues(team, boss.id, dex).length);
    // Al azar casi siempre se pierde: uno de cada cuatro es el equipo publicado, para comparar también victorias.
    if (k % 4 === 1) team = bestTeamMembers(best.find(t => t.bossId === boss.id)!);
    const from = Math.floor(rnd() * 5e7);
    const a = slow.run(team, c, from, 25);
    const b = fast.run(team, c, from, 25);
    battles += 25;
    wins += a.wins;
    assert.deepEqual(b, a, `${boss.id} ${JSON.stringify(c)} ${JSON.stringify(team)} desde ${from}`);
  }
  t.diagnostic(`${battles} combates idénticos, ${wins} ganados`);
});

test('las cifras publicadas de equipos y sustitutos salen iguales al simularlas', () => {
  const c = (bossId: number): Conditions => ({ bossId, stage: 6, phase: 'day', weather: 'zone' });
  best.filter((_, i) => i % 4 === 0).forEach((t, i) => {
    const slot = i % 6;
    const [sub] = t.subs!.slots[slot].options;
    assert.equal(fast.run(bestTeamMembers(t), c(t.bossId), 0, t.measured!.trials, false).wins, t.measured!.wins, `${t.bossId}`);
    assert.equal(fast.run(withSub(t, slot, sub), c(t.bossId), 0, t.subs!.trials, false).wins, sub.wins, `${t.bossId}: ${sub.id}`);
  });
});

test('sin ataques que hagan efecto, usa Forcejeo y antes que eso el estado', () => {
  // Medido con el código del juego (75de28d93c): Yveltal, Élite VI, Hypno solo con ataques psíquicos.
  const team = [64602, 71811, 369, 409, 464, 97].map(id => newMember(id, 0.1));
  team[5].ban = ['headbutt', 'pound', 'wake-up-slap'];
  const r = fast.run(team, { bossId: 717, stage: 6, phase: 'day', weather: 'zone' }, 0, 2000);
  const hypno = r.members[5];
  assert.ok(hypno.physical > 0, 'Forcejeo hace daño');
  assert.equal(hypno.special, 0);
  assert.ok(hypno.dot / r.trials > 7000, `veneno: ${hypno.dot / r.trials}`);
});
