import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSimulator } from '../src/core/simulator.ts';
import { newMember } from '../src/core/share.ts';
import type { Conditions, Game } from '../src/core/types.ts';

const game: Game = JSON.parse(fs.readFileSync(new URL('../public/data/game.json', import.meta.url), 'utf8'));
const sim = createSimulator(game);
const groudon: Conditions = { bossId: 73831, stage: 6, phase: 'day', weather: 'zone' };

test('la ficha de Groudon primal coincide con la del juego', () => {
  const sheet = sim.bossSheet(groudon);
  assert.equal(sheet.hp, 34678);
  assert.deepEqual(sheet.stats, { hp: 685, atk: 807, def: 719, spa: 674, spd: 409, spe: 409 });
  assert.equal(sheet.power, 0.79);
  assert.equal(sheet.weather, 'sun');
});

test('el desglose no cambia el resultado y sus sumas cuadran', () => {
  const team = [382, 226, 272, 279, 131, 70801].map(id => newMember(id));
  const plain = sim.run(team, groudon, 0, 300, false);
  const detail = sim.run(team, groudon, 0, 300, true);
  assert.equal(detail.wins, plain.wins);
  assert.equal(detail.rounds, plain.rounds);
  assert.equal(detail.lossBins.reduce((a, b) => a + b, 0), 300 - detail.wins);
  const dealt = detail.members.reduce((a, m) => a + m.dealt, 0) / 34678 / 300;
  assert.ok(Math.abs(dealt - detail.damage / 300) < 0.01, `${dealt} frente a ${detail.damage / 300}`);
});

test('partir las tiradas en tramos da lo mismo que hacerlas seguidas', () => {
  const team = [382, 226, 272, 279, 131, 70801].map(id => newMember(id));
  const whole = sim.run(team, groudon, 0, 200, false);
  const a = sim.run(team, groudon, 0, 120, false);
  const b = sim.run(team, groudon, 120, 80, false);
  assert.deepEqual([...whole.winBits], [...a.winBits, ...b.winBits]);
});

test('los 75 jefes arrancan y pelean', () => {
  assert.equal(game.bosses.length, 75);
  assert.equal(game.bosses.filter(b => b.set === 'mega').length, 8);
  const team = [226, 272, 279, 131, 80, 593].map(id => newMember(id));
  for (const boss of game.bosses) {
    const r = sim.run(team, { ...groudon, bossId: boss.id }, 0, 3, false);
    assert.ok(r.damage > 0, String(boss.id));
  }
});

test('noche, clima, naturaleza y vetos llegan al motor', () => {
  const team = [382, 226, 272, 279, 131, 70801].map(id => newMember(id));
  const rounds = (t: typeof team, c = groudon) => sim.run(t, c, 0, 100, false).rounds;
  const base = rounds(team);
  assert.notEqual(rounds(team, { ...groudon, weather: 'rain' }), base);
  assert.notEqual(rounds([{ ...team[0], ban: ['origin-pulse', 'hydro-pump', 'water-spout'] }, ...team.slice(1)]), base);
  const kyogre = sim.memberSheet(team[0], groudon).stats;
  const modest = sim.memberSheet({ ...team[0], nature: { up: 'spa', down: 'atk' } }, groudon).stats;
  assert.ok(Math.abs(modest.spa / kyogre.spa - 1.2) < 0.01);
  assert.ok(Math.abs(modest.atk / kyogre.atk - 0.8) < 0.01);
  const dark = [...team.slice(0, 5), newMember(94)];
  const gengar = (phase: 'day' | 'night') => sim.run(dark, { ...groudon, bossId: 150, phase }, 0, 100).members[5].dealt;
  assert.ok(gengar('night') > gengar('day'));
});
