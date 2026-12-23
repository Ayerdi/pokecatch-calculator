import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSimulator } from '../src/core/simulator.ts';
import { newMember } from '../src/core/share.ts';
import { rate, wilson } from '../src/core/stats.ts';

const TRIALS = 10000;
test('equipo campeón contra Groudon primal: unos 90,39 %', t => {
  const game = JSON.parse(fs.readFileSync(new URL('../public/data/game.json', import.meta.url), 'utf8'));
  const team = [382, 226, 272, 279, 131, 70801].map(id => newMember(id));
  const r = createSimulator(game).run(team, { bossId: 73831, stage: 6, phase: 'day', weather: 'zone' }, 0, TRIALS, false);
  const ci = wilson(r.wins, TRIALS);
  t.diagnostic(`${rate(r.wins / TRIALS, 2)} (IC95 ${rate(ci.low, 2)} a ${rate(ci.high, 2)})`);
  // Referencia del Lab con 300.000 tiradas. El margen son unas 4 desviaciones típicas.
  assert.ok(Math.abs(r.wins / TRIALS - 0.9039) < 0.012);
});
