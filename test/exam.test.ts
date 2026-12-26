import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gaps, suspicious } from '../scripts/official/compare.ts';
import { changes, combatRules } from '../scripts/official/rules.ts';
import { at, examIssues, fastSimulator, loadGame, readExam, type Exam } from '../scripts/official/seal.ts';
import { newMember } from '../src/core/share.ts';

const game = loadGame(), sim = fastSimulator(game);
const meta = JSON.parse(fs.readFileSync(new URL('../public/data/meta.json', import.meta.url), 'utf8'));

// Si esto falla, no se publica: pasa `npm run data:exam`.
test('los 75 jefes han aprobado el examen contra el juego con este motor y estos datos', () => {
  assert.deepEqual(examIssues(readExam(), game, meta.gameBuild, sim), []);
});

test('el examen caduca si cambia la versión, falta un jefe, suspende o el motor da otra cosa', () => {
  const exam = readExam()!, copy = (change: (e: Exam) => void) => { const e = structuredClone(exam); change(e); return examIssues(e, game, meta.gameBuild, sim).length; };
  assert.equal(examIssues(null, game, meta.gameBuild, sim).length, 1);
  assert.equal(copy(e => { e.build = 'otra'; }), 1);
  assert.equal(copy(e => { e.data = ''; }), 1);
  assert.equal(copy(e => { e.photo = ''; }), 1);
  assert.equal(copy(e => { e.bosses.pop(); }), 1);
  assert.equal(copy(e => { e.bosses[0].ok = false; }), 1);
  assert.equal(copy(e => { e.bosses[0].trials[0].replay[1]++; }), 1);
});

test('la comparación aprueba al mismo motor y suspende si falta la tabla de clima de la incursión', () => {
  const team = [382, 226, 272, 279, 131, 70801].map(id => newMember(id)), c = at(73831), names = team.map(m => String(m.id));
  const boss = sim.bossSheet(c).hp;
  // Combates sueltos de nuestro motor, con el formato de los del juego.
  const fights = (conditions: typeof c) => Array.from({ length: 120 }, (_, i) => {
    const r = sim.run(team, conditions, 50_000 + i, 1);
    return { won: r.wins === 1, left: 1 - r.damage, rows: r.members.map(m => ({ dealt: m.dealt, dot: m.dot, ph: m.physical, sp: m.special, taken: m.taken, ko: !m.survived })) };
  });
  const ours = sim.run(team, c, 0, 4000);
  assert.deepEqual(gaps(fights(c), ours, boss, names).filter(g => suspicious(g)), []);
  assert.ok(gaps(fights({ ...c, weather: 'sun' }), ours, boss, names).some(g => suspicious(g)));
});

test('las reglas nuevas se ven aunque el minificador cambie los nombres', () => {
  const a = combatRules('const x={hit:function(a,b){return a.power*T.WEATHER.damageMult(a,b.type)}}')[0].hash;
  const renamed = combatRules('const q={hit:function(k,z){return k.power*W.WEATHER.damageMult(k,z.type)}}')[0].hash;
  const changed = combatRules('const x={hit:function(a,b){return a.power*T.WEATHER.damageMult(a,b.type)*1.2}}')[0].hash;
  assert.equal(a, renamed);
  assert.notEqual(a, changed);
  assert.deepEqual(changes({ zona: ['hp'] }, { zona: ['hp', 'weatherDamage'] }), ['zona: nuevo «weatherDamage»']);
  assert.deepEqual(changes({ CRIT: 1 }, { CRIT: 2 }), ['CRIT: 1 → 2']);
});
