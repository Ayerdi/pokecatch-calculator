// Reglas del juego que han faltado alguna vez en el motor. `scripts/import-lab.ts` se niega a importar uno sin ellas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createEngine } from '../src/engine/engine-core.mjs';
import { kernelModule } from '../scripts/kernel-file.ts';
import { createSimulator } from '../src/core/simulator.ts';
import { newMember } from '../src/core/share.ts';
import { formOfWeek, isOut } from '../src/core/week.ts';
import type { Conditions, Game, Member } from '../src/core/types.ts';

const read = (f: string) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
const game: Game = read('../public/data/game.json');
const fast = createSimulator(game, kernelModule());
const slow = createSimulator(game);
/** Motor de un solo turno y sin descongelarse por suerte, para mirar una regla cada vez. */
const E = createEngine({ ...game, config: { ...game.config, maxRounds: 1, thaw: 0 } });
const SNORLAX = 143, DITTO = 132;
const foe = (over: object = {}) => Object.assign(E.unit(SNORLAX, { moves: ['splash'] }), { rageMax: 8 }, over);
const turn = (allies: any[], boss: any, opts: object = {}) => E.battle(allies, [boss], { kind: 'elite', slots: 6, rng: E.mulberry32(5), ...opts });
const day = (bossId: number, stage = 6): Conditions => ({ bossId, stage, phase: 'day', weather: 'zone' });

test('un ataque de Fuego descongela y uno de Agua no', () => {
  for (const [move, thaws] of [['flame-wheel', true], ['aqua-tail', false]] as const) {
    const boss = foe({ status: 'freeze', st: { ...foe().st, spe: 1 } });
    turn([E.unit(6, { moves: [move] })], boss);
    assert.ok(boss.hp < boss.max, move);
    assert.equal(boss.status !== 'freeze', thaws, move);
    // Al descongelarse no puede volver a dormirse ni congelarse durante unos turnos.
    assert.equal(boss.lockCd > 0, thaws, move);
  }
});

test('el jefe elige el estallido contando el clima', () => {
  const pick = (weather: string | null) => {
    const boss = Object.assign(E.unit(SNORLAX, { moves: ['flamethrower', 'surf'] }), { rageMax: 8, rage: 7 });
    const events = E.bossRage(boss, [E.unit(SNORLAX)], { weather, rng: E.mulberry32(1) });
    return events.find((e: any) => e.type === 'attack').move;
  };
  assert.equal(pick('sun'), 'flamethrower');
  assert.equal(pick('rain'), 'surf');
});

test('si cae todo el equipo, el veneno del jefe ya no puede ganar', () => {
  const ally = Object.assign(E.unit(SNORLAX, { moves: ['splash'] }), { hp: 1 });
  const boss = Object.assign(E.unit(SNORLAX, { moves: ['earthquake'] }), { rageMax: 8, hp: 1, status: 'poison' });
  const r = turn([ally], boss);
  assert.equal(ally.hp, 0);
  assert.equal(boss.hp, 1);
  assert.equal(r.win, false);
});

test('el veneno del que ataca actúa antes que la furia del jefe', () => {
  const weak = Object.assign(E.unit(SNORLAX, { moves: ['earthquake'] }), { hp: 1, status: 'poison' });
  const boss = foe({ st: { ...foe().st, spe: 1 } });
  turn([weak], boss);
  assert.ok(boss.hp < boss.max);
  assert.equal(weak.hp, 0);
  assert.equal(boss.rage, 0, 'el equipo ya ha caído: no hay furia');
});

test('Ditto ataca como el rival y aguanta como Ditto', () => {
  const ditto = E.unit(DITTO, { rank: 5, shiny: true, shinyBonus: 0.1, taste: { up: { spa: 25 }, h: 'atk' } });
  const mewtwo = E.unit(150, { rank: 5, shiny: true, shinyBonus: 0.1, taste: { up: { spa: 25 }, h: 'atk' } });
  const copy = E.mimic(ditto, E.unit(150));
  assert.deepEqual([copy.st.atk, copy.st.spa, copy.moves, copy.types], [mewtwo.st.atk, mewtwo.st.spa, mewtwo.moves, mewtwo.types]);
  assert.equal(copy.hp, ditto.hp);
  assert.equal(E.mimic(mewtwo, ditto), mewtwo);
  const team = [DITTO, 64602, 71811, 369, 409, 464].map(id => newMember(id, 0.1));
  for (const b of game.bosses.filter((_, i) => i % 3 === 0)) {
    const r = fast.run(team, day(b.id), 0, 60);
    assert.ok(r.members[0].dealt > 0, `${b.id}`);
    assert.deepEqual({ ...r, acts: null }, slow.run(team, day(b.id), 0, 60), `${b.id}`);
  }
});

test('con menos de seis, el jefe se enfurece antes', () => {
  // Lo que cuenta es con cuántos se entra, no cuántos quedan en pie.
  const hit = (n: number, fallen = 0) => {
    const boss = foe();
    E.bossRage(boss, Array.from({ length: n }, (_, i) => Object.assign(E.unit(SNORLAX), i < fallen ? { hp: 0 } : {})), { rng: E.mulberry32(1) });
    return boss.rage;
  };
  assert.deepEqual([6, 5, 4, 3, 2, 1].map(n => hit(n)), [1, 1.2, 1.5, 2, 3, 6]);
  assert.equal(hit(6, 4), 1);
});

test('Deoxys sale con una forma cada semana', () => {
  const forms = game.bosses.filter(b => b.weekly);
  assert.deepEqual(forms.map(b => b.id), [386, 38601, 38602, 38603]);
  // Calculado con el código del juego: los lunes a las 00:00 UTC.
  const on = (d: string) => formOfWeek(forms[0].weekly!, Date.parse(d));
  assert.deepEqual(['2026-12-14', '2026-12-20T23:59:59Z', '2026-12-21', '2026-12-28'].map(on), [38603, 38603, 386, 38601]);
  assert.equal(forms.filter(b => isOut(b)).length, 1);
  assert.equal(isOut(game.bosses.find(b => b.id === 150)!), null);
  assert.equal(new Set(forms.map(b => fast.bossSheet(day(b.id)).hp)).size, 4);
});

test('gana lo mismo que el código del juego en combates reales', t => {
  // Jugados con la build e2057e16bb (`npm run data:real-fights`), sin Shinydex. Ningún equipo se ha usado para ajustar el motor.
  const cases = read('fixtures/juego.json') as { boss: number; stage: number; hp: number; wins: number; n: number; team: Member[] }[];
  let sum = 0;
  for (const c of cases) {
    const at = day(c.boss, c.stage);
    assert.equal(fast.bossSheet(at).hp, c.hp);
    const p = fast.run(c.team, at, 0, 20_000, false).wins / 20_000;
    const z = (c.wins / c.n - p) / Math.sqrt(Math.max(p * (1 - p), 1 / c.n) / c.n);
    assert.ok(Math.abs(z) < 3.5, `${c.boss}: ${c.wins} de ${c.n} en el juego, ${(p * 100).toFixed(1)} % aquí`);
    sum += z * z;
  }
  t.diagnostic(`${cases.reduce((a, c) => a + c.n, 0)} combates reales, desviación ${sum.toFixed(1)} en ${cases.length} equipos`);
  assert.ok(sum < 2 * cases.length);
});
