import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { kernelModule } from '../scripts/kernel-file.ts';
import { ownedBox } from '../src/core/owned.ts';
import { isMaxed, MY_TEAM_BUDGET, searchMyTeam, searchUpgrades } from '../src/core/my-team.ts';
import { boostAt, likelyNatures } from '../src/core/natures.ts';
import { fightTime } from '../src/core/clock.ts';
import { bookmarklet, gemsToMax, natureFrom, readSave } from '../src/core/save.ts';
import { searchSwaps } from '../src/core/search.ts';
import { bestTeamMembers, decodeState, encodeState, newMember } from '../src/core/share.ts';
import { createSimulator, tasteOf } from '../src/core/simulator.ts';
import { legalSwaps } from '../src/core/swaps.ts';
import { teamIssues } from '../src/core/legality.ts';
import type { BoostStat, BestTeam, Conditions, Game, Member } from '../src/core/types.ts';
import { createStats } from '../src/engine/stats.mjs';

const read = (f: string) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
const game: Game = read('../public/data/game.json');
const best: BestTeam[] = read('../public/data/best-teams.json').teams;
const dex = new Map(game.species.map(s => [s.id, s]));
// Partida inventada, pasada por el código del juego: él la comprime y dice qué estadísticas tiene cada uno.
const real = read('fixtures/partida.json');
const box = readSave(JSON.stringify(real.packed), game);
const mine = (id: number) => box.members.find(m => m.id === id)!;
const c: Conditions = { bossId: 383, stage: 6, phase: 'day', weather: 'zone' };

test('el Shinydex sale igual que en el juego', () => {
  assert.deepEqual(Object.fromEntries(box.regions.map(r => [r.key, [r.got, r.total, Number(r.bonus.toFixed(4))]])),
    Object.fromEntries(Object.entries<number[]>(real.regions).map(([k, [got, total, bonus]]) => [k, [got, total, Number(bonus.toFixed(4))]])));
});

test('nivel, rango, brillo y naturaleza dan las estadísticas del juego', () => {
  const { statsOf } = createStats(game);
  let compared = 0;
  for (const m of real.mons) {
    const own = mine(m.id);
    if (own.rank !== m.rank || (own.level ?? 100) !== m.level) continue; // la copia floja de un repetido
    const { hp, ...stats } = statsOf({ id: own.id, level: own.level, shiny: own.shiny, shinyBonus: own.bonus, rank: own.rank, taste: tasteOf(own) }) as Record<string, number>;
    const { hp: _, ...want } = m.stats;
    assert.deepEqual(stats, want, dex.get(m.id)!.name);
    compared++;
  }
  assert.equal(compared, box.members.length);
});

test('partida comprimida, sin comprimir y copiada como texto dan lo mismo', () => {
  const plain = readSave(JSON.stringify(real.plain), game);
  assert.deepEqual({ ...plain, importedAt: '' }, { ...box, importedAt: '' });
  assert.deepEqual(readSave(JSON.stringify(JSON.stringify(real.plain)), game).members, box.members);
});

test('cuentan los de la Pensión y las expediciones, no los prestados, y gana la copia más fuerte', () => {
  assert.ok(mine(94) && mine(59));
  assert.equal(mine(150), undefined);
  assert.deepEqual([mine(382).rank, mine(382).nature], [5, { up: 'spa', down: 'atk' }]);
  assert.deepEqual([mine(272).rank, mine(272).level, mine(272).shiny], [4, undefined, false]);
  assert.deepEqual(mine(80).nature, { up: 'spa', down: 'spe', levels: { spa: 9.04, def: 3.5 } });
  assert.deepEqual(mine(80).ban, dex.get(80)!.battleMoves.filter(k => ['confusion', 'surf'].includes(k)));
});

test('de los repetidos, pelea el más fuerte ahora y se sube el shiny', () => {
  const mons = [{ id: 382, level: 100, rank: 5 }, { id: 382, level: 100, rank: 0, shiny: true }, { id: 272, level: 5, rank: 2, shiny: true }, { id: 272, level: 100, rank: 0, shiny: true }, { id: 279, level: 100, rank: 0 }, { id: 279, level: 90, rank: 0 }];
  const dexIds = Object.fromEntries(game.species.filter(s => s.id >= 252 && s.id <= 386).map(s => [s.id, { shiny: 1 }]));
  const got = readSave(JSON.stringify({ mons, dex: dexIds }), game);
  assert.deepEqual(got.members.map(m => [m.id, m.rank, m.level ?? 100]), [[382, 5, 100], [272, 0, 100], [279, 0, 100]]);
  assert.deepEqual(got.raise!.map(m => [m.id, m.rank, m.shiny, m.bonus]), [[382, 0, true, 0.2], [272, 2, true, 0.2]]);
  assert.deepEqual([0, 2, 4, 5].map(rank => gemsToMax({ ...newMember(1), rank })), [15, 12, 5, 0]);
});

test('lo que no es una partida se rechaza con un motivo', () => {
  for (const [text, why] of [['{"v":2,"mons":[', /completa/], ['hola', /completa/], ['null', /vacía/], ['[1]', /no es una partida/], ['{"mons":[]}', /No hay Pokémon/], ['{"mons":[{"id":"x"},null,7]}', /No hay Pokémon/]] as const) {
    assert.throws(() => readSave(text, game), why);
  }
  const odd = readSave('{"mons":[{"id":25,"level":9e9,"rank":-4,"shiny":1,"taste":{"h":"atk","up":{"atk":25,"zzz":9}},"ban":"x"}],"dex":[]}', game).members[0];
  assert.deepEqual(odd, { id: 25, shiny: true, bonus: 0, rank: 0, nature: { up: 'def', down: 'atk', levels: {} }, ban: [] });
  assert.equal(natureFrom({ h: 'hp', up: { atk: 25 } }), null);
  assert.equal(boostAt(25), 0.2);
});

test('un equipo importado viaja entero en el enlace', () => {
  const state = { conditions: c, team: [382, 80, 226, 272, 143, 365].map(mine) };
  const back = decodeState(encodeState(state, game), game, ['zone'])!;
  // El Shinydex de uno que no es shiny no se usa, así que no se escribe.
  const plain = (m: Member | null) => ({ level: undefined, ...m!, bonus: m!.shiny ? m!.bonus : 0 });
  assert.deepEqual(back.team.map(plain), state.team.map(plain));
});

test('con niveles y naturalezas a medias, los dos motores juegan lo mismo', () => {
  const team = [382, 80, 226, 272, 143, 365].map(mine);
  const [slow, fast] = [createSimulator(game), createSimulator(game, kernelModule())].map(s => s.run(team, c, 0, 300));
  assert.deepEqual({ ...fast, acts: null }, slow);
});

test('«Solo mis Pokémon» propone copias tuyas tal como están', async () => {
  const own = ownedBox(box, game, dex);
  const team = [226, 272, 279, 131, 80, 382].map(id => newMember(id));
  const swaps = legalSwaps(team, c.bossId, dex, { slots: [2], allowMega: true, allowLegend: true, bonus: 0.1, mine: own.fighters });
  assert.ok(swaps.length > 3 && swaps.every(s => own.fighters.includes(s.team[2]) && !teamIssues(s.team, c.bossId, dex).length));
  const sim = createSimulator(game, kernelModule());
  const { rows } = await searchSwaps({
    team, swaps, conditions: c, sim, natures: false, run: async (teams, n, from) => teams.map(t => sim.run(t, c, from, n, false)),
  });
  for (const r of rows) assert.deepEqual(r.swap.team[2], own.exact(r.swap.species.id));
});

test('el mejor equipo con los tuyos es legal, usa tus copias y encuentra el que hay', async () => {
  const sim = createSimulator(game, kernelModule());
  const run = async (teams: Member[][], n: number, from: number) => teams.map(t => sim.run(t, c, from, n, false));
  const own = ownedBox(box, game, dex);
  const budget = { ...MY_TEAM_BUDGET, starts: 2, doubles: 200, fresh: 200, blocks: 10, block: 300 };
  const { teams: [best] } = await searchMyTeam({ fighters: own.fighters, seeds: [], bossId: c.bossId, dex, run, budget });
  assert.deepEqual(teamIssues(best.team, c.bossId, dex), []);
  assert.ok(best.team.every(m => own.fighters.includes(m)));
  // Con tan pocos se pueden medir todas las combinaciones: ninguna le saca una ventaja clara.
  const all: Member[][] = [];
  const grow = (from: number, t: Member[]) => {
    if (t.length === 6) { if (!teamIssues(t, c.bossId, dex).length) all.push(t); return; }
    for (let i = from; i < own.fighters.length; i++) grow(i + 1, [...t, own.fighters[i]]);
  };
  grow(0, []);
  const value = (r: { wins: number; damage: number; trials: number }) => (r.wins + 0.5 * r.damage) / r.trials;
  const short = all.map(t => ({ t, v: value(sim.run(t, c, 9_000_000, 12, false)) })).sort((a, b) => b.v - a.v).slice(0, 40);
  const top = Math.max(...short.map(x => sim.run(x.t, c, 0, 4000, false).wins / 4000));
  assert.ok(best.run.wins / best.run.trials > top - 0.03, `${best.run.wins / best.run.trials} frente a ${top}`);
  // El más rápido: ninguna combinación tarda claramente menos, y partiendo del seguro nunca acaba en uno más lento.
  const { teams: [quick] } = await searchMyTeam({ fighters: own.fighters, seeds: [best.team], aim: 'fast', bossId: c.bossId, dex, run, budget });
  assert.deepEqual(teamIssues(quick.team, c.bossId, dex), []);
  const time = (t: Member[], n: number, from: number) => fightTime(sim.run(t, c, from, n, false), 3)?.perWin ?? Infinity;
  const quickest = all.map(t => ({ t, v: time(t, 60, 9_000_000) })).sort((a, b) => a.v - b.v).slice(0, 40);
  const least = Math.min(...quickest.map(x => time(x.t, 4000, 0)));
  const got = fightTime(quick.run, 3)!.perWin;
  assert.ok(got < least * 1.05, `${got} frente a ${least}`);
  assert.ok(got <= fightTime(best.run, 3)!.perWin);
  // Con cuatro, van los cuatro. Sin nadie, no hay equipo.
  const { teams: [few] } = await searchMyTeam({ fighters: own.fighters.slice(0, 4), seeds: [], bossId: c.bossId, dex, run, budget });
  assert.ok(few.team.length >= 1 && few.team.length <= 4 && !teamIssues(few.team, c.bossId, dex).length);
  assert.deepEqual((await searchMyTeam({ fighters: [], seeds: [], bossId: c.bossId, dex, run, budget })).teams, []);
});

test('a quién subir: cada paso sube a uno de los tuyos y gana más', async () => {
  const boss: Conditions = { ...c, bossId: 73831 };
  const sim = createSimulator(game, kernelModule());
  const run = async (teams: Member[][], n: number, from: number) => teams.map(t => sim.run(t, boss, from, n, false));
  const weak = box.members.map(m => (m.id === 382 || m.id === 226 ? { ...m, rank: 0, level: 80 } : m));
  const { fighters, raisable } = ownedBox({ members: weak }, game, dex);
  const team = [143, 59, 9, 131, 248, 94].map(id => fighters.find(m => m.id === id)!);
  const steps = await searchUpgrades({ team, fighters, raisable, likely: id => likelyNatures(sim, id, boss), bossId: 73831, dex, run });
  assert.ok(steps.length >= 2);
  assert.ok(steps.some(s => s.from.id === 382));
  const [start] = await run([team], 10000, 0);
  let last = start.wins + start.damage;
  for (const [i, s] of steps.entries()) {
    assert.ok(fighters.includes(s.from) && isMaxed(s.to) && s.to.shiny === s.from.shiny);
    assert.deepEqual(teamIssues(s.team, 73831, dex), []);
    // Los subidos se quedan y los demás van como los tienes.
    for (const old of steps.slice(0, i + 1)) assert.ok(s.team.includes(old.to));
    assert.equal(s.team.filter(m => !fighters.includes(m)).length, i + 1);
    // Mientras no gana ninguna, avanzar es quitarle más vida al jefe.
    const progress = s.run.wins + s.run.damage;
    assert.ok(progress > last);
    last = progress;
  }
});

test('el botón de marcadores solo habla con la calculadora', () => {
  const href = bookmarklet('https://ejemplo.test/calc/');
  assert.ok(href.startsWith('javascript:'));
  const code = decodeURIComponent(href.slice(11));
  assert.doesNotThrow(() => new Function(code));
  assert.ok(!/fetch|XMLHttp|setItem|removeItem|'\*'/.test(code));
});

test('el más rápido no lleva a un flojo si uno decente tarda casi lo mismo', async () => {
  // Contra Regirock en etapa III, uno sin subir que cae pronto ahorra una décima de segundo.
  const at: Conditions = { ...c, bossId: 377, stage: 3 };
  const sim = createSimulator(game, kernelModule());
  const run = async (teams: Member[][], n: number, from: number) => teams.map(t => sim.run(t, at, from, n, false));
  // Equipo fijo: si saliera de los publicados, cada búsqueda cambiaría el caso.
  const good = ([[448, 'spa', 'atk'], [73821, 'spa', 'atk'], [103, 'spa', 'atk'], [465, 'spa', 'atk'], [45, 'spa', 'atk']] as [number, BoostStat, BoostStat][]).map(([id, up, down]): Member => ({ ...newMember(id), nature: { up, down } }));
  const others = [143, 376, 445].map(id => newMember(id)).filter(m => !good.some(x => x.id === m.id));
  const weak = [88, 132, 92, 32].map(id => ({ ...newMember(id), shiny: false, rank: 0 }));
  const own = ownedBox({ members: [...good, ...others, ...weak] }, game, dex);
  const budget = { ...MY_TEAM_BUDGET, starts: 1, doubles: 200, fresh: 200, blocks: 10, block: 300 };
  const search = (power?: (m: Member) => number) => searchMyTeam({ fighters: own.fighters, power, seeds: [good], aim: 'fast', bossId: 377, dex, run, budget });
  const [{ teams: [raw] }, { teams: [firm] }] = [await search(), await search(own.power)];
  assert.ok(raw.team.some(m => !m.rank), 'sin la regla sale uno sin subir');
  assert.ok(firm.team.every(m => m.rank));
  assert.ok(fightTime(firm.run, 3)!.perWin < 1.04 * fightTime(raw.run, 3)!.perWin);
});

test('el más rápido deja en casa a quien sobra', async () => {
  // Contra Volcanion en etapa II con cuatro se gana igual y antes.
  const at: Conditions = { ...c, bossId: 721, stage: 2 };
  const sim = createSimulator(game, kernelModule());
  const run = async (teams: Member[][], n: number, from: number) => teams.map(t => sim.run(t, at, from, n, false));
  const six = bestTeamMembers(best.find(t => t.bossId === 721)!);
  const budget = { ...MY_TEAM_BUDGET, starts: 1, doubles: 200, fresh: 200, blocks: 10, block: 300 };
  const own = ownedBox({ members: six }, game, dex);
  const { teams: [quick] } = await searchMyTeam({ fighters: own.fighters, power: own.power, seeds: [six], aim: 'fast', bossId: 721, dex, run, budget });
  const [full] = await run([six], 10_000, 0);
  assert.ok(quick.team.length < 6);
  assert.ok(quick.run.wins > full.wins - 50);
  assert.ok(fightTime(quick.run, 3)!.perWin <= fightTime(full, 3)!.perWin);
});
