// Busca el mejor equipo de seis contra cada jefe, con naturalezas, usando el motor de la calculadora.
// Uso: npm run data:search -- --workers=6 [--bosses=73831,717] [--seeds=equipos.json] [--force]
// Guarda un resultado por jefe en .search/ y se puede cortar y reanudar.
// Con --goal=fast busca el más rápido (menos tiempo por victoria, contando las derrotas) y guarda en .search-fast/.
// Con --goal=short busca lo mismo con cinco y con cuatro, partiendo de los publicados, y guarda en .search-short/.
//
// Desde cada punto de partida prueba todos los cambios legales de un hueco (con sus naturalezas), las 20
// naturalezas de cada miembro y los cambios de orden, y acepta el mejor si gana con claridad. Cuando ninguno
// mejora, prueba miles de cambios de dos huecos a la vez. Repite desde otros equipos muy distintos.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { actsMs, INTRO_MS } from '../src/core/clock.ts';
import { isLegend, teamIssues } from '../src/core/legality.ts';
import { likelyNatures, NATURES } from '../src/core/natures.ts';
import { newMember } from '../src/core/share.ts';
import { kernelModule } from './kernel-file.ts';
import { createSimulator } from '../src/core/simulator.ts';
import { distinctFighters } from '../src/core/swaps.ts';
import type { Conditions, Game, Member, Nature, RunStats, Species } from '../src/core/types.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'public/data');
export const SEARCH_METHOD = 'search-v2';
const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
interface Gene { id: number; nature: Nature | null }
type Team = Gene[];
/** Un punto de partida: solo los Pokémon, o también con sus naturalezas. */
type Seed = number[] | { team: number[]; natures: (Nature | null)[] };
const args = process.argv.slice(2);
export type Goal = 'safe' | 'fast' | 'short';
export const outDir = (goal: Goal) => path.join(ROOT, goal === 'safe' ? '.search' : `.search-${goal}`);
const opt = (name: string) => args.find(a => a.startsWith(`--${name}=`))?.split('=')[1];

export interface Found {
  method: string; engineSha256: string; bossId: number; team: number[]; natures: (Nature | null)[];
  validation: { trials: number; wins: number; damage: number; rounds: number; ms: number };
  starts: { from: string; team: number[]; wins: number; trials: number; rounds: number }[];
  battles: number; candidates: number; seconds: number;
}

function searchBoss(game: Game, bossId: number, seeds: Seed[], goalName: Goal, say: (s: string) => void): Omit<Found, 'engineSha256'> {
  const short = goalName === 'short';
  const aim = short ? 'fast' : goalName;
  const sim = createSimulator(game, kernelModule());
  const dex = new Map(game.species.map(s => [s.id, s]));
  const c: Conditions = { bossId, stage: 6, phase: 'day', weather: 'zone' };
  const began = Date.now();
  let battles = 0;
  let cursor = 1_000_000;
  let candidates = 0;
  let random = 20261223 + bossId;
  const rnd = () => { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random / 2 ** 32; };
  const pick = <T>(list: T[]) => list[Math.floor(rnd() * list.length)];

  const pool = distinctFighters(game.species).filter(s => s.id !== bossId);
  const likely = new Map<number, Nature[]>();
  const naturesOf = (id: number) => {
    if (!likely.has(id)) likely.set(id, likelyNatures(sim, id, c));
    return likely.get(id)!;
  };
  const members = (t: Team): Member[] => t.map(g => ({ ...newMember(g.id), nature: g.nature }));
  const legal = (t: Team) => teamIssues(members(t), bossId, dex).length === 0;
  const play = (t: Team, from: number, n: number) => {
    battles += n;
    return sim.run(members(t), c, from, n, false);
  };
  /** Tiempo total a ×3 de unas tiradas, con las presentaciones y las derrotas. */
  const msOf = (r: RunStats) => r.trials * INTRO_MS + actsMs(r.acts![0], 3) + actsMs(r.acts![1], 3);
  // Más rápido es menos tiempo por victoria. Es un cociente, así que se compara contra el ritmo del equipo actual:
  // `pace` son sus victorias por milisegundo, y suma puntos el que gana más de lo que ese ritmo daría en el mismo tiempo.
  let pace = 0;
  const keepPace = (t: Team) => {
    if (aim !== 'fast') return;
    const r = play(t, cursor, 4000);
    cursor += 4000;
    pace = r.wins / msOf(r);
  };
  /** Victorias primero; el daño ordena a los que pierden y las rondas a los que ya ganan siempre. */
  const value = (r: RunStats, n: number) => (aim === 'fast'
    ? (r.wins + 0.1 * r.damage - pace * msOf(r)) / n
    : (r.wins + 0.5 * r.damage) / n - (r.rounds / n) * 2e-4);
  /** Lo que decide: victorias. El daño y las rondas solo cuentan cuando los dos ganan lo mismo. */
  const goal = (r: RunStats, n: number) => (aim === 'fast'
    ? (r.wins - pace * msOf(r)) / n
    : (r.wins + 0.02 * r.damage) / n - (r.rounds / n) * 1e-5);
  const keyOf = (t: Team) => t.map(g => `${g.id}${g.nature ? g.nature.up + g.nature.down : ''}`).join();

  /** Eliminatoria: todos juegan las mismas tiradas y en cada ronda quedan menos. */
  function race(list: Team[], rounds: [trials: number, keep: number][]) {
    const seen = new Set<string>();
    let alive = list.filter(t => { const k = keyOf(t); return !seen.has(k) && !!seen.add(k); })
      .map(team => ({ team, sum: 0, n: 0 }));
    candidates += alive.length;
    for (const [n, keep] of rounds) {
      // Con muchas tiradas ya no hace falta el daño para distinguir: a partir de ahí manda ganar.
      if (n >= 1000) for (const x of alive) x.sum = x.n = 0;
      for (const x of alive) {
        x.sum += (n < 1000 ? value : goal)(play(x.team, cursor, n), n) * n;
        x.n += n;
      }
      cursor += n;
      alive.sort((a, b) => b.sum / b.n - a.sum / a.n);
      note(alive);
      alive = alive.slice(0, keep);
    }
    return alive.map(x => x.team);
  }
  // Lo mejor que ha dado cada especie, para elegir con quién combinar.
  const merit = new Map<number, number>();
  let tracking: Team | null = null;
  const note = (alive: { team: Team; sum: number; n: number }[]) => {
    if (!tracking) return;
    for (const x of alive) for (let i = 0; i < x.team.length; i++) {
      if (x.team[i].id !== tracking[i].id) merit.set(x.team[i].id, Math.max(merit.get(x.team[i].id) ?? -9, x.sum / x.n - (x.n < 20 ? 0.03 : 0)));
    }
  };
  /** Diferencia emparejada por bloques en tiradas nuevas. */
  function better(a: Team, b: Team, blocks = 40, size = 300) {
    const d: number[] = [];
    for (let i = 0; i < blocks; i++, cursor += size) d.push(goal(play(b, cursor, size), size) - goal(play(a, cursor, size), size));
    const mean = d.reduce((x, y) => x + y, 0) / blocks;
    const se = Math.sqrt(d.reduce((x, y) => x + (y - mean) ** 2, 0) / (blocks - 1) / blocks);
    return mean > 0 && mean > 2.2 * se;
  }
  const put = (t: Team, i: number, g: Gene) => t.map((x, k) => (k === i ? g : x));

  function singles(t: Team, depth = 2): Team[] {
    const out: Team[] = [];
    for (let i = 0; i < t.length; i++) {
      for (const s of pool) {
        if (s.id === t[i].id || !legal(put(t, i, { id: s.id, nature: null }))) continue;
        for (const nature of naturesOf(s.id).slice(0, depth)) out.push(put(t, i, { id: s.id, nature }));
      }
      for (const nature of NATURES) out.push(put(t, i, { ...t[i], nature }));
      for (let j = i + 1; j < t.length; j++) { const x = [...t]; [x[i], x[j]] = [x[j], x[i]]; out.push(x); }
    }
    return out;
  }
  const ranked = (filter: (s: Species) => boolean, n: number) =>
    pool.filter(s => merit.has(s.id) && filter(s)).sort((a, b) => merit.get(b.id)! - merit.get(a.id)!).slice(0, n);
  function mix() {
    return [...new Set([...ranked(() => true, 45), ...ranked(s => s.mega, 14), ...ranked(isLegend, 12)])];
  }
  function doubles(t: Team, n: number): Team[] {
    const from = mix();
    const out: Team[] = [];
    for (let tries = 0; out.length < n && tries < n * 30; tries++) {
      const i = Math.floor(rnd() * t.length);
      const j = Math.floor(rnd() * t.length);
      if (i === j) continue;
      const [a, b] = [pick(from), pick(from)];
      const x = put(put(t, i, { id: a.id, nature: pick(naturesOf(a.id).slice(0, 2)) }), j, { id: b.id, nature: pick(naturesOf(b.id).slice(0, 2)) });
      if (legal(x)) out.push(x);
    }
    return out;
  }
  /** Los mejores cambios de un hueco, ahora con las 20 naturalezas del que entra. */
  function dressed(t: Team, options: Team[]): Team[] {
    const seen = new Set<string>();
    const out: Team[] = [];
    for (const x of options) {
      const i = x.findIndex((g, k) => g.id !== t[k].id);
      if (i < 0 || x.filter((g, k) => g.id !== t[k].id).length > 1 || seen.has(`${i} ${x[i].id}`) || seen.size === 24) continue;
      seen.add(`${i} ${x[i].id}`);
      for (const nature of NATURES) out.push(put(t, i, { id: x[i].id, nature }));
    }
    return out;
  }
  /** Dos naturalezas a la vez: hay ajustes que por separado no se notan. */
  function pairs(t: Team, n: number): Team[] {
    return Array.from({ length: n }, () => {
      const i = Math.floor(rnd() * t.length);
      const j = (i + 1 + Math.floor(rnd() * (t.length - 1))) % t.length;
      return put(put(t, i, { ...t[i], nature: pick(NATURES) }), j, { ...t[j], nature: pick(NATURES) });
    });
  }
  /** `late`: si al acabar los saltos sigue claramente por detrás, no merece la pena afinar. */
  function climb(t: Team, late: (t: Team) => boolean = () => false): Team {
    keepPace(t);
    // Primero a saltos, con cribas cortas; cuando ya no avanza, con la criba completa.
    for (let step = 0; step < 14; step++) {
      tracking = t;
      const next = race(singles(t, 1), [[6, 300], [24, 50], [120, 6], [600, 2]]).find(x => better(t, x, 25, 80));
      tracking = null;
      if (!next) break;
      t = next;
      keepPace(t);
    }
    if (late(t)) return t;
    for (let step = 0; step < 25; step++) {
      const test = (list: Team[]) => list.find(x => better(t, x));
      tracking = t;
      const short = race(singles(t), [[16, 600], [48, 150], [240, 40]]);
      tracking = null;
      const next = test(race(short, [[1500, 4]]))
        ?? test(race(dressed(t, short), [[60, 80], [240, 16], [1500, 4]]))
        ?? test(race([...doubles(t, 9000), ...pairs(t, 2000)], [[12, 900], [40, 180], [200, 24], [1500, 4]]));
      if (!next) break;
      t = next;
      keepPace(t);
    }
    return t;
  }
  const dress = (ids: number[]): Team => ids.map(id => ({ id, nature: naturesOf(id)[0] }));
  /** Un equipo nuevo con las mejores piezas, sin la Mega ni el legendario que ya se han explorado. */
  function fresh(ban: Set<number>): Team {
    const from = mix().filter(s => !ban.has(s.id));
    const list: Team[] = [];
    for (let tries = 0; list.length < 5000 && tries < 60000; tries++) {
      const t: Team = [];
      for (let k = 0; k < 6; k++) { const s = pick(from); t.push({ id: s.id, nature: pick(naturesOf(s.id).slice(0, 2)) }); }
      if (legal(t)) list.push(t);
    }
    return race(list, [[8, 500], [32, 80], [200, 1]])[0];
  }

  const known = seeds.flatMap((s): Team[] => (Array.isArray(s)
    ? [dress(s), s.map(id => ({ id, nature: null }))]
    : [s.team.map((id, i) => ({ id, nature: s.natures[i] }))])).filter(legal);
  if (short) {
    const FINAL = 100_000, from = 50_000_000;
    const perWin = (r: RunStats) => msOf(r) / Math.max(0.1, r.wins);
    // Con quién se compara: el más rápido que ya hay, de seis.
    const six = known.map(t => play(t, from, FINAL)).sort((a, b) => perWin(a) - perWin(b))[0];
    const fits = (x: { r: RunStats }, n = FINAL) => x.r.wins / n >= six.wins / FINAL - 0.005;
    const results: { from: string; team: Team; r: RunStats }[] = [];
    let start = known;
    for (const size of [5, 4]) {
      const smaller = start.flatMap(t => t.map((_, i) => t.filter((_, k) => k !== i)));
      keepPace(known[0]);
      const team = climb(race(smaller, [[200, 8], [4000, 1]])[0], t => { const r = play(t, cursor, 4000); return perWin(r) > 1.06 * perWin(six); });
      const r = play(team, from, FINAL);
      results.push({ from: `${size}`, team, r });
      // Quitar a uno sin más pierde menos victorias que buscar solo tiempo.
      const near = smaller.map(x => ({ x, r: play(x, cursor, 4000) })).sort((a, b) => Number(fits(b, 4000)) - Number(fits(a, 4000)) || perWin(a.r) - perWin(b.r)).slice(0, 3);
      cursor += 4000;
      for (const { x } of near) results.push({ from: `${size}, quitando`, team: x, r: play(x, from, FINAL) });
      say(`${size}: ${(r.wins / FINAL * 100).toFixed(2)} %, ${(perWin(r) / 1000).toFixed(1)} s (con seis ${(six.wins / FINAL * 100).toFixed(2)} %, ${(perWin(six) / 1000).toFixed(1)} s)`);
      if (perWin(r) > 1.03 * perWin(six)) break;
      start = [team, ...smaller.slice(0, 6)];
    }
    // Manda el tiempo, sin perder más de medio punto. Si ninguno vale, queda el que más se acerca.
    results.sort((a, b) => Number(fits(b)) - Number(fits(a)) || perWin(a.r) - perWin(b.r));
    const [top] = results;
    return {
      method: SEARCH_METHOD, bossId, team: top.team.map(g => g.id), natures: top.team.map(g => g.nature),
      validation: { trials: FINAL, wins: top.r.wins, damage: top.r.damage / FINAL, rounds: top.r.rounds / FINAL, ms: Math.round(perWin(top.r)) },
      starts: results.map(x => ({ from: x.from, team: x.team.map(g => g.id), wins: x.r.wins, trials: FINAL, rounds: x.r.rounds / FINAL })),
      battles, candidates, seconds: Math.round((Date.now() - began) / 1000),
    };
  }
  const locals: { from: string; team: Team }[] = [];
  const ban = new Set<number>();
  let level = 0;
  keepPace(known[0]);
  for (let k = 0; k < (aim === 'fast' ? 4 : level >= 0.9995 ? 2 : 6); k++) {
    const start = k === 0 ? race(known, [[200, 12], [4000, 1]])[0] : fresh(ban);
    const team = climb(start);
    for (const g of team) if (dex.get(g.id)!.mega || isLegend(dex.get(g.id)!)) ban.add(g.id);
    locals.push({ from: k === 0 ? 'conocido' : `nuevo ${k}`, team });
    const r = play(team, cursor, 4000);
    level = Math.max(level, r.wins / 4000);
    say(`salida ${k + 1}: ${(r.wins / 40).toFixed(2)} %, ${Math.round(msOf(r) / Math.max(1, r.wins) / 1000)} s por victoria (${Math.round((Date.now() - began) / 1000)} s)`);
  }
  // Los finalistas se miden en tiradas que no ha visto nadie.
  const FINAL = 100_000;
  const from = 50_000_000;
  keepPace(locals[0].team);
  const results = locals.map(l => ({ ...l, r: play(l.team, from, FINAL) })).sort((a, b) => goal(b.r, FINAL) - goal(a.r, FINAL));
  // Una última subida desde el ganador, por si la mezcla de piezas nuevas abre algo.
  const last = climb(results[0].team);
  if (keyOf(last) !== keyOf(results[0].team)) results.unshift({ from: 'repaso', team: last, r: play(last, from, FINAL) });
  if (aim === 'fast') results.sort((a, b) => msOf(a.r) / (a.r.wins || 0.1) - msOf(b.r) / (b.r.wins || 0.1));
  else results.sort((a, b) => goal(b.r, FINAL) - goal(a.r, FINAL));
  const top = results[0];
  return {
    method: SEARCH_METHOD, bossId, team: top.team.map(g => g.id), natures: top.team.map(g => g.nature),
    validation: { trials: FINAL, wins: top.r.wins, damage: top.r.damage / FINAL, rounds: top.r.rounds / FINAL, ms: Math.round(msOf(top.r) / Math.max(1, top.r.wins)) },
    starts: results.map(x => ({ from: x.from, team: x.team.map(g => g.id), wins: x.r.wins, trials: FINAL, rounds: x.r.rounds / FINAL })),
    battles, candidates, seconds: Math.round((Date.now() - began) / 1000),
  };
}

export const dataSha = () => {
  const hash = crypto.createHash('sha256');
  for (const name of ['engine-core', 'stats', 'status-rules', 'weather-rules', 'elite-knobs']) hash.update(fs.readFileSync(path.join(ROOT, `src/engine/${name}.mjs`)));
  hash.update(fs.readFileSync(path.join(DATA, 'game.json')));
  return hash.digest('hex');
};

if (!isMainThread && workerData?.search) {
  const game: Game = read(path.join(DATA, 'game.json'));
  parentPort!.on('message', ({ bossId, seeds, aim }) => {
    parentPort!.postMessage({ done: searchBoss(game, bossId, seeds, aim, text => parentPort!.postMessage({ bossId, text })) });
  });
} else if (import.meta.main) {
  const aim: Goal = opt('goal') === 'fast' ? 'fast' : opt('goal') === 'short' ? 'short' : 'safe';
  const OUT = outDir(aim);
  fs.mkdirSync(OUT, { recursive: true });
  const sha = dataSha();
  const game: Game = read(path.join(DATA, 'game.json'));
  const best = read(path.join(DATA, 'best-teams.json'));
  const fileOf = (id: number) => path.join(OUT, `${id}.json`);
  const load = (id: number): Found | null => {
    try { const f = read(fileOf(id)); return f.engineSha256 === sha && f.method === SEARCH_METHOD ? f : null; } catch { return null; }
  };
  const name = (id: number) => game.species.find(s => s.id === id)!.name;
  const extra: Record<string, Seed[]> = opt('seeds') ? read(path.resolve(opt('seeds')!)) : {};
  const wanted = opt('bosses')?.split(',').map(Number) ?? game.bosses.map(b => b.id);
  // Los más difíciles primero.
  const rateOf = (id: number) => { const m = best.teams.find((t: any) => t.bossId === id).measured; return m ? m.wins / m.trials : 0; };
  const queue = wanted.filter(id => args.includes('--force') || !load(id)).sort((a, b) => rateOf(a) - rateOf(b));
  console.log(`${queue.length} jefes por buscar, ${wanted.length - queue.length} ya hechos`);
  const total = queue.length;
  let done = 0;
  await Promise.all(Array.from({ length: Math.min(Number(opt('workers') ?? 4), queue.length) }, () => new Promise<void>((ok, no) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { search: true } });
    const next = () => {
      const bossId = queue.shift();
      if (bossId === undefined) { void worker.terminate(); ok(); return; }
      const t = best.teams.find((x: any) => x.bossId === bossId);
      const last = fs.existsSync(fileOf(bossId)) ? read(fileOf(bossId)) as Found : null;
      const own = [t, aim !== 'safe' && t.fast, aim !== 'short' && last].filter(Boolean).map(x => (x.natures ? { team: x.team, natures: x.natures } : x.team));
      worker.postMessage({ bossId, aim, seeds: [...own, ...(extra[bossId] ?? [])] });
    };
    worker.on('error', no);
    worker.on('message', m => {
      if (m.text) { console.log(`  ${name(m.bossId)}: ${m.text}`); return; }
      const f: Found = { ...m.done, engineSha256: sha };
      fs.writeFileSync(fileOf(f.bossId), JSON.stringify(f, null, 1));
      console.log(`[${++done}/${total}] ${name(f.bossId)}: ${(f.validation.wins / f.validation.trials * 100).toFixed(2)} % en ${f.validation.rounds.toFixed(1)} rondas, ${(f.validation.ms / 1000).toFixed(1)} s por victoria (antes ${(rateOf(f.bossId) * 100).toFixed(2)} %), ${f.team.map(name).join(', ')} · ${f.battles} combates, ${f.seconds} s`);
      next();
    });
    next();
  })));
}
