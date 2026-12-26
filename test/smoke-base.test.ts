import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSimulator } from '../src/core/simulator.ts';
import { newMember } from '../src/core/share.ts';
import { rate, wilson } from '../src/core/stats.ts';

const TRIALS = 10000;
test('Kyogre sin shiny y sin Megas contra Groudon primal: 1,16 % con las semillas de referencia', t => {
  const game = JSON.parse(fs.readFileSync(new URL('../public/data/game.json', import.meta.url), 'utf8'));
  const team = [382, 80, 226, 272, 593, 365].map(id => newMember(id));
  team[0].shiny = false;
  const r = createSimulator(game).run(team, { bossId: 73831, stage: 6, phase: 'day', weather: 'zone' }, 0, TRIALS, false);
  const ci = wilson(r.wins, TRIALS);
  t.diagnostic(`${rate(r.wins / TRIALS, 2)} (IC95 ${rate(ci.low, 2)} a ${rate(ci.high, 2)})`);
  // Regresión de v0.6.332 con clima de la zona. La referencia de 10.000 tiradas
  // se obtuvo por separado en WASM. Aquí se ejecuta el motor JavaScript.
  assert.equal(r.wins, 116);
});
