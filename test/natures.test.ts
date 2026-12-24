import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ALL_NATURES, likelyNatures, NATURES } from '../src/core/natures.ts';
import { searchNature, searchNatures, searchSwaps, type Runner } from '../src/core/search.ts';
import { bestTeamMembers, decodeState, encodeState, newMember } from '../src/core/share.ts';
import { kernelModule } from '../scripts/kernel-file.ts';
import { createSimulator } from '../src/core/simulator.ts';
import { pairedDiff, pp, rate } from '../src/core/stats.ts';
import { legalSwaps } from '../src/core/swaps.ts';
import type { BestTeam, Conditions, Game } from '../src/core/types.ts';

const read = (f: string) => JSON.parse(fs.readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8'));
const game: Game = read('game.json');
const dex = new Map(game.species.map(s => [s.id, s]));
const sim = createSimulator(game, kernelModule());
const groudon: Conditions = { bossId: 73831, stage: 6, phase: 'day', weather: 'zone' };
const run: Runner = async (teams, trials, from, onDone) => teams.map((team, i) => {
  const stats = sim.run(team, groudon, from, trials, false);
  onDone((i + 1) * trials);
  return stats;
});
const base = () => {
  const team = [382, 80, 226, 272, 593, 365].map(id => newMember(id));
  team[0].shiny = false;
  return team;
};

test('hay 20 naturalezas legales y ninguna sube y baja lo mismo', () => {
  assert.equal(NATURES.length, 20);
  assert.equal(new Set(NATURES.map(n => `${n.up}${n.down}`)).size, 20);
  assert.ok(NATURES.every(n => n.up !== n.down));
  assert.equal(ALL_NATURES.length, 21);
  for (const nature of NATURES) {
    const plain = sim.memberSheet(newMember(382), groudon);
    const tuned = sim.memberSheet({ ...newMember(382), nature }, groudon);
    assert.equal(tuned.hp, plain.hp);
    for (const k of ['atk', 'def', 'spa', 'spd', 'spe'] as const) {
      const want = k === nature.up ? 1.2 : k === nature.down ? 0.8 : 1;
      assert.ok(Math.abs(tuned.stats[k] / plain.stats[k] - want) < 0.01, `${nature.up}/${nature.down} ${k}`);
    }
  }
});

test('subir el ataque que usa aumenta el daño frente a neutra, y bajarlo lo reduce', () => {
  assert.equal(sim.leanings(382, groudon).attack, 'spa');
  assert.deepEqual(likelyNatures(sim, 382, groudon)[0], { up: 'spa', down: 'atk' });
  const dealt = (nature: (typeof ALL_NATURES)[number]) => {
    const team = base();
    team[0].nature = nature;
    return sim.run(team, groudon, 0, 300).members[0].dealt;
  };
  const neutral = dealt(null);
  assert.ok(dealt({ up: 'spa', down: 'atk' }) > neutral * 1.05);
  assert.ok(dealt({ up: 'atk', down: 'spa' }) < neutral * 0.95);
});

test('la búsqueda de cambios encuentra una naturaleza mejor que el mismo cambio en neutra', async t => {
  const team = base();
  team[0] = newMember(131);
  const swaps = legalSwaps(team, 73831, dex, { slots: [0], allowMega: false, allowLegend: true, bonus: 0.1 })
    .filter(s => [382, 186, 94].includes(s.species.id));
  assert.equal(swaps.length, 3);
  const budget = { screen: 10, plainScreen: 10, confirm: 60, plainConfirm: 60, refine: 60, shortlist: 300, shortlisted: 6, decide: 600, final: 600, confirmed: 2, plainConfirmed: 2, finalists: 1 };
  const seen: number[] = [];
  const { rows } = await searchSwaps({ team, swaps, conditions: groudon, sim, natures: true, run, budget, onProgress: v => seen.push(v) });
  const [top] = rows;
  assert.equal(top.swap.species.id, 382);
  assert.ok(top.nature && top.gain && top.gain.low > 0);
  assert.deepEqual(top.swap.team[0].nature, top.nature);
  assert.deepEqual(top.swap.team.filter((_, i) => i !== 0), team.filter((_, i) => i !== 0));
  const neutral = top.swap.team.map((m, i) => (i === 0 ? { ...m, nature: null } : m));
  const plain = sim.run(neutral, groudon, 0, 600, false);
  assert.ok(top.run.wins > plain.wins, `${top.run.wins} frente a ${plain.wins}`);
  t.diagnostic(`${top.swap.species.name} ${top.nature.up}/${top.nature.down}: ${rate(top.run.wins / 600)}, neutra ${rate(plain.wins / 600)}, ${pp(top.gain.mean)}`);
  assert.ok(seen.every((v, i) => v >= 0 && v <= 1 && (!i || v >= seen[i - 1])));

  const off = await searchSwaps({ team, swaps, conditions: groudon, sim, natures: false, run, budget });
  assert.ok(off.rows.every(r => r.nature === null && r.gain === null));
});

test('ajustar el equipo mejora la tasa y respeta las naturalezas fijadas', async t => {
  const team = base();
  team[1].nature = { up: 'spe', down: 'spa' };
  const budget = { first: 40, second: 80, keep: 3, decide: 500, final: 500 };
  const r = await searchNatures({ team, locked: [1, 3, 4, 5], run, budget });
  assert.deepEqual(r.team[1].nature, team[1].nature);
  assert.equal(r.rows[1].status, 'locked');
  assert.ok(r.rows.some(x => x.status === 'better'));
  assert.ok(r.run.wins > r.base.wins);
  t.diagnostic(`${rate(r.base.wins / 500)} a ${rate(r.run.wins / 500)}`);
});

test('en un equipo que ya gana mucho, los ajustes no se descartan por taparse unos a otros', async t => {
  // El antiguo campeón contra Groudon primal, en neutra: cerca del 90 %.
  const best = [382, 226, 272, 279, 131, 70801].map(id => newMember(id));
  const budget = { first: 40, second: 80, keep: 2, decide: 400, final: 400 };
  const r = await searchNatures({ team: best, locked: [2, 3, 4, 5], run, budget });
  t.diagnostic(`${rate(r.base.wins / 400)} a ${rate(r.run.wins / 400)}: ${r.rows.map(x => x.status).join(', ')}`);
  assert.ok(r.rows.some(x => x.after));
  assert.ok(pairedDiff(r.base.winBits, r.run.winBits).low > 0);
});

test('el enlace conserva las 20 naturalezas y los equipos publicados no se inventan ninguna', () => {
  for (const nature of NATURES) {
    const state = { conditions: groudon, team: base().map(m => ({ ...m, nature })) };
    assert.deepEqual(decodeState(encodeState(state, game), game, ['zone']), state);
  }
  const { teams } = read('best-teams.json') as { teams: BestTeam[] };
  for (const t of teams) if (!t.natures) assert.ok(bestTeamMembers(t).every(m => m.nature === null));
  assert.deepEqual(bestTeamMembers({ ...teams[0], natures: [NATURES[3], null, null, null, null, null] })[0].nature, NATURES[3]);
});

test('la mejor naturaleza de uno solo: gana a la neutra, no toca a los demás y no cambia al ponerla', async t => {
  const team = [382, 226, 272, 279, 131, 70801].map(id => newMember(id));
  const budget = { first: 60, second: 300, keep: 4, shown: 2, final: 1000 };
  const played: string[] = [];
  const spy: Runner = (teams, ...rest) => { for (const x of teams) played.push(JSON.stringify(x.slice(1))); return run(teams, ...rest); };
  const options = await searchNature({ team, slot: 0, run: spy, budget });
  assert.deepEqual([...new Set(played)], [JSON.stringify(team.slice(1))]);
  const [top] = options;
  const neutral = options.find(o => !o.nature)!;
  assert.ok(top.nature && pairedDiff(neutral.run.winBits, top.run.winBits, 3).low > 0);
  const applied = team.map((m, i) => (i ? m : { ...m, nature: top.nature }));
  assert.equal(sim.run(applied, groudon, 0, 1000, false).wins, top.run.wins);
  assert.deepEqual((await searchNature({ team: applied, slot: 0, run, budget }))[0].nature, top.nature);
  const half = team.map((m, i) => (i ? m : { ...m, nature: { ...top.nature!, levels: { [top.nature!.up]: 10 } } }));
  const own = await searchNature({ team: half, slot: 0, run, budget });
  assert.ok(own.some(o => o.nature?.levels) && own.some(o => !o.nature));
  t.diagnostic(`${top.nature.up}/${top.nature.down}: ${rate(top.run.wins / 1000)}, neutra ${rate(neutral.run.wins / 1000)}`);
});
