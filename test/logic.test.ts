import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { slotBlock, teamIssues } from '../src/core/legality.ts';
import { bestTeamMembers, decodeState, encodeState, newMember, type AppState } from '../src/core/share.ts';
import { pairedDiff, rate, wilson } from '../src/core/stats.ts';
import { CLOSE, variantOf, withSub } from '../src/core/subs.ts';
import { legalSwaps } from '../src/core/swaps.ts';
import type { BestTeam, Game } from '../src/core/types.ts';

const read = (f: string) => JSON.parse(fs.readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8'));
const game: Game = read('game.json');
const dex = new Map(game.species.map(s => [s.id, s]));
const team = (...ids: number[]) => ids.map(id => newMember(id));
const CHAMPION = [382, 226, 272, 279, 131, 70801];

test('legalidad del equipo', () => {
  assert.deepEqual(teamIssues(team(...CHAMPION), 73831, dex), []);
  assert.match(teamIssues([...team(382), null, null, null, null, null], 73831, dex)[0], /Faltan 5/);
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
});

test('el enlace conserva el estado completo', () => {
  const state: AppState = { conditions: { bossId: 717, stage: 4, phase: 'night', weather: 'rain' }, team: [...team(382, 80, 226, 272, 593), null] };
  state.team[0]!.shiny = false;
  Object.assign(state.team[1]!, { bonus: 0.14, rank: 3, nature: { up: 'def', down: 'atk' }, ban: [dex.get(80)!.battleMoves[2]] });
  assert.deepEqual(decodeState(encodeState(state, game), game, ['zone', 'rain']), state);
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

test('los equipos publicados son legales y están medidos con este motor', () => {
  const { teams, engineSha256 } = read('best-teams.json') as { teams: BestTeam[]; engineSha256: string };
  assert.equal(engineSha256, read('meta.json').engineSha256);
  assert.equal(teams.length, 60);
  for (const t of teams) {
    assert.deepEqual(teamIssues(team(...t.team), t.bossId, dex), [], String(t.bossId));
    assert.ok(t.measured && t.measured.trials >= 10000, `sin medir: ${t.bossId}`);
    assert.ok(t.search && t.search.trials >= 20000, `sin buscar: ${t.bossId}`);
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
