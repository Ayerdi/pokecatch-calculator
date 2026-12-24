import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { slotBlock, teamIssues } from '../src/core/legality.ts';
import { ACTS, actsMs, clock, fightTime, INTRO_MS, teamTime } from '../src/core/clock.ts';
import { bestTeamMembers, decodeState, encodeState, newMember, type AppState } from '../src/core/share.ts';
import { pairedDiff, rate, wilson } from '../src/core/stats.ts';
import { CLOSE, fastOf, variantOf, withSub } from '../src/core/subs.ts';
import { legalSwaps } from '../src/core/swaps.ts';
import type { BestTeam, Game } from '../src/core/types.ts';

const read = (f: string) => JSON.parse(fs.readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8'));
const game: Game = read('game.json');
const dex = new Map(game.species.map(s => [s.id, s]));
const team = (...ids: number[]) => ids.map(id => newMember(id));
const CHAMPION = [382, 226, 272, 279, 131, 70801];

test('legalidad del equipo', () => {
  assert.deepEqual(teamIssues(team(...CHAMPION), 73831, dex), []);
  // Con menos de seis se puede entrar. Sin nadie, no.
  assert.deepEqual(teamIssues([null, ...team(382), null, null, null, null], 73831, dex), []);
  assert.match(teamIssues([null, null, null, null, null, null], 73831, dex)[0], /al menos un/);
  assert.match(teamIssues(team(382, 226, 272, 279, 80, 70801), 73831, dex)[0], /misma especie/);
  assert.match(teamIssues(team(94, 226, 272, 279, 72821, 70801), 73831, dex)[0], /una Mega/);
  assert.match(teamIssues(team(382, 226, 272, 483, 131, 70801), 73831, dex)[0], /un legendario/);
  assert.match(teamIssues(team(73831, 226, 272, 279, 131, 80), 73831, dex)[0], /es el jefe/);
  // La forma normal sí puede pelear contra la primigenia.
  assert.deepEqual(teamIssues(team(383, 226, 272, 279, 131, 80), 73831, dex), []);
});

test('un hueco solo admite sustitutos legales', () => {
  const t = team(...CHAMPION);
  assert.equal(slotBlock(dex.get(94)!, 1, t, 73831, dex), null);
  assert.match(slotBlock(dex.get(483)!, 1, t, 73831, dex)!, /legendario/);
  assert.equal(slotBlock(dex.get(483)!, 0, t, 73831, dex), null);
  const swaps = legalSwaps(t, 73831, dex, { slots: [1], allowMega: true, allowLegend: true, bonus: 0.1 });
  assert.ok(swaps.length > 200);
  for (const s of swaps) assert.deepEqual(teamIssues(s.team, 73831, dex), []);
  // Si queda un hueco libre, también se puede añadir a alguien sin quitar a nadie.
  const four = team(...CHAMPION.slice(0, 4));
  const added = legalSwaps(four, 73831, dex, { slots: [4], allowMega: true, allowLegend: true, bonus: 0.1 });
  assert.ok(added.length > 100 && added.every(s => s.team.length === 5 && !teamIssues(s.team, 73831, dex).length));
});

test('el enlace conserva el estado completo', () => {
  const state: AppState = { conditions: { bossId: 717, stage: 4, phase: 'night', weather: 'rain' }, team: [...team(382, 80, 226, 272, 593), null] };
  state.team[0]!.shiny = false;
  Object.assign(state.team[1]!, { bonus: 0.14, rank: 3, nature: { up: 'def', down: 'atk' }, ban: [dex.get(80)!.battleMoves[2]] });
  assert.deepEqual(decodeState(encodeState(state, game), game, ['zone', 'rain']), state);
});

test('están los que merodean y las formas de Genesect, que solo se pelean en la VI', () => {
  const ids = new Set(game.bosses.map(b => b.id));
  for (const id of [243, 244, 245, 380, 381, 481, 641, 642, 64901, 64902, 64903, 64904]) assert.ok(ids.has(id), String(id));
  const stage = (id: number) => decodeState(`jefe=${id}&etapa=2`, game, ['zone'])!.conditions.stage;
  assert.deepEqual([stage(244), stage(64901), stage(73831)], [2, 6, 6]);
});

test('un enlace roto no rompe nada', () => {
  assert.equal(decodeState('jefe=1&equipo=1', game, []), null);
  const s = decodeState('jefe=73831&equipo=999999,80.s99.r9.gaa.xabc&etapa=2&clima=lava', game, ['zone'])!;
  assert.equal(s.team[0], null);
  assert.deepEqual(s.team[1], { ...newMember(80), bonus: 0.2 });
  assert.deepEqual(s.conditions, { bossId: 73831, stage: 6, phase: 'day', weather: 'zone' });
});

test('Wilson y diferencia pareada', () => {
  const ci = wilson(3023, 50000);
  assert.ok(Math.abs(ci.low - 0.0584) < 1e-4 && Math.abs(ci.high - 0.0625) < 2e-4);
  assert.equal(wilson(0, 200).low, 0);
  const d = pairedDiff(Uint8Array.from([0, 0, 1, 1]), Uint8Array.from([1, 0, 1, 1]));
  assert.equal(d.mean, 0.25);
  assert.equal(rate(0.99999), '>99,99 %');
  assert.equal(rate(0.9998), '99,98 %');
  assert.equal(rate(1), '100 %');
});

test('tiempo medio en ganar', () => {
  assert.deepEqual([44_600, 60_000, 125_400, 3_600_000, 4_800_000].map(clock), ['45 s', '1 min', '2 min 5 s', '1 h', '1 h 20 min']);
  const won = ACTS.map(k => (k === 'hit' ? 40 : 0));
  const run = { trials: 4, wins: 2, acts: [won, won] as [number[], number[]] };
  const t = fightTime(run, 3)!;
  assert.equal(t.win, INTRO_MS + actsMs(won, 3) / 2);
  // Con la mitad de derrotas igual de largas, cada victoria cuesta el doble.
  assert.equal(t.perWin, 2 * t.win);
  assert.ok(fightTime(run, 1)!.win > t.win);
  assert.equal(fightTime({ ...run, wins: 0 }, 3), null);
  assert.equal(fightTime({ ...run, acts: null }, 3), null);
});

test('los equipos publicados son legales y están medidos con este motor', () => {
  const { teams, engineSha256 } = read('best-teams.json') as { teams: BestTeam[]; engineSha256: string };
  assert.equal(engineSha256, read('meta.json').engineSha256);
  assert.equal(teams.length, 75);
  for (const t of teams) {
    assert.deepEqual(teamIssues(team(...t.team), t.bossId, dex), [], String(t.bossId));
    assert.ok(t.measured && t.measured.trials >= 10000, `sin medir: ${t.bossId}`);
    assert.ok(t.search && t.search.trials >= 20000, `sin buscar: ${t.bossId}`);
    assert.equal(t.measured.acts?.win.length, ACTS.length, `sin tiempo: ${t.bossId}`);
    // El rápido, si lo hay, es legal, está medido y ahorra tiempo.
    if (t.fast) {
      const f = fastOf(t);
      assert.deepEqual(teamIssues(bestTeamMembers(f), t.bossId, dex), [], `rápido: ${t.bossId}`);
      assert.equal(f.measured!.trials, t.measured.trials);
      // Con menos de seis basta con no tardar más. El segundo y pico de margen es el azar de 10.000 combates.
      const [quick, safe] = [f, t].map(x => teamTime(x.measured!, 3)!.perWin);
      assert.ok(f.team.length < 6 ? quick < safe * 1.01 : quick < safe * 0.94, `no es más rápido: ${t.bossId}`);
      assert.ok(f.team.length >= 4 && f.team.length <= 6);
    }
    // Sustitutos: legales, medidos con las tiradas de la web y a menos de medio punto si se dice «casi igual».
    assert.equal(t.subs?.slots.length, 6, `sin sustitutos: ${t.bossId}`);
    assert.equal(t.subs!.trials, t.measured.trials);
    t.subs!.slots.forEach(({ close, options }, slot) => {
      assert.ok(options.length >= 1 && options.length <= (close ? 3 : 1));
      for (const sub of options) {
        const members = withSub(t, slot, sub);
        assert.deepEqual(teamIssues(members, t.bossId, dex), [], `${t.bossId}: ${sub.id}`);
        if (close) assert.ok((t.measured!.wins - sub.wins) / t.measured!.trials < CLOSE, `${t.bossId}: ${sub.id}`);
        assert.deepEqual(variantOf(t, members), { slot, sub });
      }
    });
    assert.equal(variantOf(t, bestTeamMembers(t)), null);
    // La cifra de la web y la de validación usan tiradas distintas: tienen que coincidir salvo el azar.
    assert.ok(Math.abs(t.measured.wins / t.measured.trials - t.search.wins / t.search.trials) < 0.02, `no cuadra: ${t.bossId}`);
  }
});

test('la versión de package.json es la última del changelog', () => {
  const root = (f: string) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const releases = [...root('CHANGELOG.md').matchAll(/^## (\d+\.\d+) · \d+ de [a-z]+ de \d{4}$/gm)].map(m => m[1]);
  assert.equal(JSON.parse(root('package.json')).version, `${releases[0]}.0`);
  assert.equal(releases.length, root('CHANGELOG.md').match(/^## /gm)!.length);
});
