import { actsMs, INTRO_MS } from './clock.ts';
import { isLegend, slotBlock, teamIssues, type Dex } from './legality.ts';
import type { OnProgress, Runner } from './search.ts';
import { NATURES, raises, sameNature } from './natures.ts';
import { gemsToMax } from './save.ts';
import type { Member, Nature, RunStats } from './types.ts';

/** `safe`: el que gana más veces. `fast`: el que menos tiempo cuesta por victoria, contando los combates perdidos. */
export type Goal = 'safe' | 'fast';
export interface MyTeam { team: Member[]; run: RunStats }
export const MY_TEAM_BUDGET = {
  starts: 2, steps: 12, doubles: 2500, fresh: 2000,
  jump: [[8, 200], [40, 40], [200, 4]], single: [[24, 200], [120, 40], [800, 4]], pair: [[12, 250], [60, 40], [400, 4]],
  blocks: 20, block: 400, final: 10000,
};
type Rounds = number[][];
/**
 * Contra un jefe fácil sobra algún hueco, y como cada acción dura lo mismo, uno flojo que cae pronto ahorra un par de
 * segundos. Es menos de lo que se equivoca el cálculo del tiempo: si uno decente tarda casi igual, entra él.
 * `flimsy`: es flojo quien no llega a esta parte de la fuerza típica de su equipo. `sameTime`: cuánto más se puede tardar.
 * `sameWins`: cuánto menos se puede ganar.
 */
export const FLIMSY = 0.75, SAME_TIME = 0.04, SAME_WINS = 0.005;

const natureKey = ({ nature: n }: Member) => (n ? [n.up, n.down, ...Object.entries(n.levels ?? {})].join('-') : '');
/** Lo que comparten las dos búsquedas: eliminatorias con las mismas tiradas para todos y comprobación en tiradas nuevas. */
function arena(run: Runner, budget: { blocks: number; block: number }, aim: Goal = 'safe') {
  // El tiempo por victoria es un cociente. `pace` son las victorias por milisegundo del equipo actual, y puntúa mejor
  // el que en el mismo tiempo gana más de lo que daría ese ritmo.
  let pace = 0;
  const lost = (r: RunStats) => (aim === 'fast' ? (pace * msOf(r)) / r.trials : 0);
  const value = (r: RunStats) => (aim === 'fast' ? (r.wins + 0.1 * r.damage) / r.trials - lost(r) : safeValue(r));
  const goal = (r: RunStats) => (aim === 'fast' ? (r.wins + 0.02 * r.damage) / r.trials - lost(r) : safeGoal(r));
  async function keepPace(t: Member[] | null) {
    if (aim !== 'fast') return;
    if (!t) { pace = 0; return; }
    const [r] = await run([t], 3000, cursor, () => {});
    cursor += 3000;
    // Mientras el equipo pierde casi siempre, lo que más tiempo ahorra es ganar: hasta el 30 % solo cuentan las victorias.
    if (pace || r.wins > 0.3 * r.trials) pace = r.wins / msOf(r);
  }
  let cursor = 7_000_000;
  let tried = 0;
  const keyOf = (t: Member[]) => t.map(m => `${m.id}/${m.rank}/${m.level ?? 100}/${m.shiny && m.bonus}/${natureKey(m)}/${m.ban}`).join();
  async function race(list: Member[][], rounds: Rounds, onRound: (alive: { team: Member[]; mean: number }[]) => void = () => {}): Promise<Member[][]> {
    const seen = new Set<string>();
    let alive = list.filter(t => { const k = keyOf(t); return !seen.has(k) && !!seen.add(k); }).map(team => ({ team, sum: 0, n: 0, mean: 0 }));
    tried += alive.length;
    for (const [n, keep] of rounds) {
      const runs = await run(alive.map(x => x.team), n, cursor, () => {});
      cursor += n;
      alive.forEach((x, i) => { x.sum += value(runs[i]) * n; x.n += n; x.mean = x.sum / x.n; });
      alive.sort((a, b) => b.mean - a.mean);
      onRound(alive);
      alive = alive.slice(0, keep);
    }
    return alive.map(x => x.team);
  }
  /** El primero que gana al actual con claridad en tiradas nuevas. */
  async function firstBetter(t: Member[], options: Member[][]): Promise<Member[] | null> {
    const { blocks, block } = budget;
    const at = cursor;
    cursor += blocks * block;
    const runs = await Promise.all(Array.from({ length: blocks }, (_, b) => run([t, ...options], block, at + b * block, () => {})));
    for (let i = 1; i <= options.length; i++) {
      const d = runs.map(r => goal(r[i]) - goal(r[0]));
      const mean = d.reduce((a, b) => a + b, 0) / blocks;
      const error = Math.sqrt(d.reduce((a, x) => a + (x - mean) ** 2, 0) / (blocks - 1) / blocks);
      if (mean > 0 && mean > 2.2 * error) return options[i - 1];
    }
    return null;
  }
  return { race, firstBetter, keepPace, tried: () => tried };
}
/** Lo que duran esos combates a ×3. El motor de reserva no cuenta las acciones: ahí se estima por las rondas. */
const msOf = (r: RunStats) => r.trials * INTRO_MS + (r.acts ? actsMs(r.acts[0], 3) + actsMs(r.acts[1], 3) : r.rounds * ROUND_MS);
const ROUND_MS = 2500;
/** Victorias primero. El daño ordena a los que aún pierden y las rondas a los que ya ganan siempre. */
const safeValue = (r: RunStats) => (r.wins + 0.5 * r.damage) / r.trials - (r.rounds / r.trials) * 2e-4;
const safeGoal = (r: RunStats) => (r.wins + 0.02 * r.damage) / r.trials - (r.rounds / r.trials) * 1e-5;
/** Con `i` igual al número de miembros, lo añade al final. */
const put = (t: Member[], i: number, m: Member) => (i === t.length ? [...t, m] : t.map((x, k) => (k === i ? m : x)));
/** Huecos que se pueden tocar: los de cada miembro y, si cabe alguien más, uno nuevo. */
const slotsOf = (t: Member[]) => Array.from({ length: Math.min(6, t.length + 1) }, (_, i) => i);

/**
 * El mejor equipo de hasta seis que sale de tus Pokémon, cada uno con el nivel, el rango y la naturaleza que tiene.
 * Parte de varios equipos distintos, prueba todos los cambios de un hueco y el orden, y cuando nada mejora prueba
 * cambios de dos en dos. Devuelve hasta dos, el que mejor cumple `aim` primero.
 * Para el más rápido prueba también a dejar gente en casa.
 */
export async function searchMyTeam({ fighters, power, seeds, bossId, dex, run, aim = 'safe', onProgress = () => {}, budget = MY_TEAM_BUDGET }: {
  /** De más a menos fuerte: con ese orden se completan los equipos de partida. */
  fighters: Member[]; power?: (m: Member) => number; seeds: Member[][]; bossId: number; dex: Dex; run: Runner; aim?: Goal; onProgress?: OnProgress; budget?: typeof MY_TEAM_BUDGET;
}): Promise<{ teams: MyTeam[]; tried: number }> {
  const { race, firstBetter, keepPace, tried } = arena(run, budget, aim);
  let random = 20261223 + bossId;
  const rnd = () => { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random / 2 ** 32; };
  const pick = <T>(list: T[]) => list[Math.floor(rnd() * list.length)];
  const setOf = (t: Member[]) => t.map(m => m.id).sort((a, b) => a - b).join();
  /** Con cero victorias no hay tiempo que comparar: manda el que más cerca se queda. */
  const order = (a: RunStats, b: RunStats) => (aim === 'fast' && a.wins && b.wins ? msOf(a) / a.wins - msOf(b) / b.wins : safeGoal(b) - safeGoal(a));
  const legal = (t: Member[]) => !teamIssues(t, bossId, dex).length;

  // Lo mejor que ha dado cada Pokémon al entrar en algún equipo.
  const merit = new Map<Member, number>();
  const learn = (from: Member[]) => (alive: { team: Member[]; mean: number }[]) => {
    for (const x of alive) for (const m of x.team) if (!from.includes(m)) merit.set(m, Math.max(merit.get(m) ?? -9, x.mean));
  };
  function singles(t: Member[]): Member[][] {
    const out: Member[][] = [];
    for (const i of slotsOf(t)) {
      for (const m of fighters) if (!t.includes(m) && !slotBlock(dex.get(m.id)!, i, t, bossId, dex)) out.push(put(t, i, m));
      for (let j = i + 1; j < t.length; j++) { const x = [...t]; [x[i], x[j]] = [x[j], x[i]]; out.push(x); }
    }
    return out;
  }
  const ranked = (ok: (m: Member) => boolean, n: number) => [...merit.keys()].filter(ok).sort((a, b) => merit.get(b)! - merit.get(a)!).slice(0, n);
  const isMega = (m: Member) => dex.get(m.id)!.mega;
  const isBig = (m: Member) => isLegend(dex.get(m.id)!);
  const mix = () => [...new Set([...ranked(() => true, 45), ...ranked(isMega, 10), ...ranked(isBig, 10)])];
  function some(n: number, make: () => Member[]): Member[][] {
    const out: Member[][] = [];
    for (let k = 0; out.length < n && k < n * 15; k++) { const t = make(); if (legal(t)) out.push(t); }
    return out;
  }
  function doubles(t: Member[]): Member[][] {
    const from = mix();
    if (from.length < 2 || t.length < 2) return [];
    return some(budget.doubles, () => {
      const i = Math.floor(rnd() * t.length);
      return put(put(t, i, pick(from)), (i + 1 + Math.floor(rnd() * (t.length - 1))) % t.length, pick(from));
    });
  }
  async function climb(t: Member[], say: (step: number) => void): Promise<Member[]> {
    let quick = true;
    for (let step = 0; step < budget.steps; step++) {
      say(step);
      await keepPace(t);
      let next = await firstBetter(t, await race(singles(t), quick ? budget.jump : budget.single, learn(t)));
      if (!next && quick) { quick = false; next = await firstBetter(t, await race(singles(t), budget.single, learn(t))); }
      if (!next) { const pairs = doubles(t); if (pairs.length) next = await firstBetter(t, await race(pairs, budget.pair)); }
      if (!next) break;
      t = next;
    }
    return t;
  }
  /** Completa hasta seis con los más fuertes que quepan. */
  function fill(some: Member[]): Member[] {
    const t = some.filter((m, i) => !slotBlock(dex.get(m.id)!, i, some.slice(0, i), bossId, dex));
    for (const m of fighters) if (t.length < 6 && !slotBlock(dex.get(m.id)!, t.length, t, bossId, dex)) t.push(m);
    return t;
  }

  /** Por tiempo y no por victorias: si no, el más seguro taparía al más rápido de los de partida. */
  async function quickest(list: Member[][]): Promise<Member[]> {
    const runs = await run(list, 2000, 6_000_000, () => {});
    const at = runs.map((r, i) => ({ r, t: list[i] })).sort((a, b) => order(a.r, b.r));
    return at[0].t;
  }
  /** Cambia a los flojos por alguien decente cuando el equipo tarda casi lo mismo y no gana menos. */
  async function firm(t: Member[]): Promise<Member[]> {
    if (!power) return t;
    const floor = FLIMSY * t.map(power).sort((a, b) => a - b)[t.length >> 1];
    const weak = t.filter(m => power(m) < floor);
    if (!weak.length) return t;
    await keepPace(t);
    const [base] = await run([t], budget.final, 0, () => {});
    if (!base.wins) return t;
    for (const m of weak) {
      const i = t.indexOf(m);
      const options = fighters.filter(x => power(x) >= floor && !t.includes(x) && !slotBlock(dex.get(x.id)!, i, t, bossId, dex)).map(x => put(t, i, x));
      if (!options.length) continue;
      const short = await race(options, [[40, 60], [200, 12], [1000, 4]]);
      const runs = await run(short, budget.final, 0, () => {});
      const ok = short.map((x, k) => ({ x, r: runs[k] }))
        .filter(({ r }) => r.wins > base.wins - SAME_WINS * budget.final && msOf(r) / r.wins < (1 + SAME_TIME) * msOf(base) / base.wins)
        .sort((a, b) => order(a.r, b.r));
      if (ok.length) t = ok[0].x;
    }
    return t;
  }
  /** Deja en casa a quien sobra: sin él se gana igual y no se tarda más. */
  async function trim(t: Member[]): Promise<Member[]> {
    const [base] = await run([t], budget.final, 0, () => {});
    let best = base;
    while (best.wins && t.length > 1) {
      const options = t.map((_, i) => t.filter((_, k) => k !== i));
      const runs = await run(options, budget.final, 0, () => {});
      const [next] = options.map((x, k) => ({ x, r: runs[k] }))
        .filter(({ r }) => r.wins > base.wins - SAME_WINS * budget.final && order(r, best) <= 0).sort((a, b) => order(a.r, b.r));
      if (!next) break;
      [t, best] = [next.x, next.r];
    }
    return t;
  }
  const first = [...seeds, []].map(fill).filter(t => t.length && legal(t));
  if (!first.length) return { teams: [], tried: 0 };
  const locals: Member[][] = [];
  const ban = new Set<Member>();
  for (let k = 0; k < budget.starts; k++) {
    const say = (step: number) => onProgress((k + 1 - 0.75 ** step) / budget.starts * 0.95, `Equipo de partida ${k + 1} de ${budget.starts}, mejora ${step + 1}`);
    say(0);
    // Los siguientes salen de otras piezas, sin la Mega ni el legendario ya usados, por si hay otro camino.
    const from = mix().filter(m => !ban.has(m));
    const options = k === 0 ? first : from.length < 6 ? [] : some(budget.fresh, () => Array.from({ length: 6 }, () => pick(from)));
    if (!options.length) break;
    await keepPace(null);
    const start = k === 0 && aim === 'fast' ? await quickest(options) : (await race(options, [[8, 200], [40, 30], [300, 1]]))[0];
    const t = await climb(start, say);
    for (const m of t) if (isMega(m) || isBig(m)) ban.add(m);
    locals.push(t);
  }
  onProgress(0.97, 'Midiendo los finalistas');
  if (aim === 'fast') for (let i = 0; i < locals.length; i++) locals[i] = await firm(await trim(locals[i]));
  const seen = new Set<string>();
  // Los de partida también se miden: buscar el más rápido nunca puede acabar en uno más lento que los que ya tenías.
  const finalists = [...locals, ...(aim === 'fast' ? first : [])].filter(t => !seen.has(setOf(t)) && !!seen.add(setOf(t)));
  const runs = await run(finalists, budget.final, 0, () => {});
  const teams = finalists.map((team, i) => ({ team, run: runs[i] })).sort((a, b) => order(a.run, b.run)).slice(0, budget.starts);
  // Como segunda opción rápida no vale uno mucho más lento.
  const slow = (r: RunStats) => aim === 'fast' && teams[0].run.wins > 0 && (!r.wins || msOf(r) / r.wins > 1.5 * msOf(teams[0].run) / teams[0].run.wins);
  return { teams: teams.filter(t => !slow(t.run)), tried: tried() };
}

export const isMaxed = (m: Member) => m.rank === 5 && (m.level ?? 100) === 100;
/** A tope: nivel 100, rango 5 y la naturaleza al máximo. */
export const invest = (m: Member, nature: Nature | null): Member => { const { level: _, ...rest } = m; return { ...rest, rank: 5, nature }; };

export interface Upgrade {
  from: Member; to: Member; team: Member[]; run: RunStats;
  /** Otros que en ese paso también sirven, y cuánto menos (o más) ganas con ellos. */
  also: { from: Member; diff: number }[];
}
/**
 * `gem`: lo que tiene que ganar de más quien pida una gema más. `retrain`: lo mismo para cambiar una naturaleza que ya está
 * entrenada. `also`: hasta cuánto menos se enseña como alternativa.
 */
export const UPGRADE_BUDGET = {
  steps: 6, enough: 0.99, entry: [[12, 300], [60, 60], [400, 24]], finalists: 8, also: 0.04, gem: 0.003, retrain: 0.01,
  nature: [[300, 8], [1500, 3]], refit: [[12, 150], [60, 30], [400, 3]], refits: 3, blocks: 20, block: 400, final: 10000,
};
/**
 * En quién invertir, de uno en uno: nivel 100, rango 5 y la naturaleza que mejor le va contra ese jefe. En cada paso prueba
 * a cualquiera de los tuyos, se queda con el que más ayuda y recoloca a los demás. Entre los que ayudan casi igual, el que
 * menos gemas pide. Quien ya está a rango 5 solo necesita la naturaleza. En quien has invertido ya no sale del equipo.
 */
export async function searchUpgrades({ team, fighters, raisable, likely, bossId, dex, run, onProgress = () => {}, budget = UPGRADE_BUDGET }: {
  team: Member[]; fighters: Member[]; raisable: Member[];
  /** Naturalezas con más sentido para ese Pokémon contra este jefe, de más a menos. */
  likely: (id: number) => Nature[];
  bossId: number; dex: Dex; run: Runner; onProgress?: OnProgress; budget?: typeof UPGRADE_BUDGET;
}): Promise<Upgrade[]> {
  const { race, firstBetter } = arena(run, budget);
  /** La que tiene, terminada de entrenar. */
  const own = (m: Member): Nature | null => (m.nature && raises(m.nature).length ? { up: m.nature.up, down: m.nature.down } : null);
  const origin = new Map<Member, Member>();
  const option = (from: Member, nature: Nature | null) => { const to = invest(from, nature); origin.set(to, from); return to; };
  const options = raisable.flatMap(from => {
    const natures = [own(from), ...likely(from.id).slice(0, 2)].filter((n, i, all) => n && all.findIndex(x => sameNature(x, n)) === i);
    return natures.filter(n => !isMaxed(from) || !sameNature(n, from.nature)).map(n => option(from, n));
  });
  const cost = (to: Member) => {
    const from = origin.get(to)!;
    return budget.gem * gemsToMax(from) + (own(from) && !sameNature(own(from), to.nature) ? budget.retrain : 0);
  };
  const steps: Upgrade[] = [];
  let current = team;
  const swapsWith = (list: Member[]) => {
    const out: Member[][] = [];
    for (const m of list) for (const i of slotsOf(current)) {
      if (!origin.has(current[i]) && !current.includes(m) && !slotBlock(dex.get(m.id)!, i, current, bossId, dex)) out.push(put(current, i, m));
    }
    return out;
  };
  for (let step = 0; step < budget.steps; step++) {
    onProgress(step / budget.steps, `Buscando a quién subir, paso ${step + 1}`);
    const list = swapsWith(options);
    if (!list.length) break;
    // De cada Pokémon, su mejor hueco y naturaleza. La última comparación va en tiradas nuevas.
    const entrant = (t: Member[]) => t.find(m => !current.includes(m))!;
    const seen = new Set<Member>();
    const short = (await race(list, budget.entry)).filter(t => {
      const from = origin.get(entrant(t))!;
      return !seen.has(from) && !!seen.add(from);
    }).slice(0, budget.finalists);
    const tests = await run(short, budget.final, 8_000_000 + step * budget.final, () => {});
    const scored = short.map((t, i) => {
      const to = entrant(t);
      return { t, to, wins: tests[i].wins / budget.final, v: safeGoal(tests[i]) - cost(to) };
    }).sort((a, b) => b.v - a.v);
    const next = await firstBetter(current, scored.map(x => x.t));
    if (!next) break;
    const { to: first, wins } = scored.find(x => x.t === next)!;
    const from = origin.get(first)!;
    const also = scored.filter(x => dex.get(x.to.id)!.num !== dex.get(from.id)!.num && x.wins > wins - budget.also && x.wins > wins / 2)
      .slice(0, 3).map(x => ({ from: origin.get(x.to)!, diff: x.wins - wins }));
    // Ya elegido, se le prueban las 20 naturalezas. Se cambia solo si gana con claridad.
    const slot = next.indexOf(first);
    const natures = NATURES.filter(n => !sameNature(n, first.nature)).map(n => put(next, slot, option(from, n)));
    current = await firstBetter(next, await race(natures, budget.nature)) ?? next;
    const to = current[slot];
    for (let k = 0; k < budget.refits; k++) {
      const better = await firstBetter(current, await race(swapsWith(fighters), budget.refit));
      if (!better) break;
      current = better;
    }
    const [result] = await run([current], budget.final, 0, () => {});
    steps.push({ from, to, team: current, run: result, also });
    if (result.wins / result.trials >= budget.enough) break;
  }
  return steps;
}
