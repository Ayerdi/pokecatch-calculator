import { zoneNight, weatherKey } from '../engine/weather-rules.mjs';
import { createEngine } from '../engine/engine-core.mjs';
import { eliteBossProfile } from '../engine/elite-knobs.mjs';
import { createKernel, type Fighter, type Kernel, type Scene } from './kernel.ts';
import { emptyRun } from './stats.ts';
import type { Conditions, Game, Member, RunStats } from './types.ts';

/** Mismo paso de semilla que el motor original: la tirada i siempre es la misma batalla. */
const SEED_STEP = 104729;

export function tasteOf(member: Member) {
  return member.nature ? { up: member.nature.levels ?? { [member.nature.up]: 25 }, h: member.nature.down } : undefined;
}

/** Con `module` (el núcleo en WebAssembly) `run` va mucho más rápido y da lo mismo, tirada a tirada. */
export function createSimulator(game: Game, module?: WebAssembly.Module) {
  const E = createEngine(game);
  const kernel: Kernel | null = module ? createKernel(module, game, E) : null;
  let scene: Scene | null = null;
  const bosses = new Map(game.bosses.map(b => [b.id, b]));

  function scenario(c: Conditions) {
    const boss = bosses.get(c.bossId);
    if (!boss) throw new Error(`Jefe desconocido: ${c.bossId}`);
    const { rank, power, options } = eliteBossProfile(boss.zone, c.stage, game.config);
    const weather = c.weather === 'zone' ? boss.zone.weather : c.weather === 'none' ? null : c.weather;
    const make = () => {
      const unit = E.unit(boss.id, options);
      unit.rageMax = game.config.legendZone.RAGE;
      return unit;
    };
    return {
      make, power, rank,
      opts: {
        kind: 'elite', slots: 6, enemyPower: power, eliteTier: rank,
        burstMove: boss.zone.burst, counterMove: boss.zone.counter,
        weather, night: zoneNight(boss.zone),
        weatherDamage: c.weather === 'zone' ? boss.zone.weatherDamage : undefined,
      },
    };
  }

  function unitOptions(member: Member, eliteTier: number) {
    return {
      level: member.level ?? 100, shiny: member.shiny, shinyBonus: member.bonus,
      rank: E.combatRank(member.rank, { kind: 'elite', eliteTier }), zone: true,
      taste: tasteOf(member), ban: member.ban.length ? member.ban : undefined,
    };
  }

  function run(team: Member[], c: Conditions, from: number, trials: number, detail = true): RunStats {
    const sc = scenario(c);
    const options = team.map(m => unitOptions(m, sc.rank));
    if (kernel && team.length) {
      const { weather, weatherDamage, night, burstMove, counterMove } = sc.opts;
      const key = [c.bossId, c.stage, weatherKey(sc.opts)].join();
      if (scene?.key !== key) scene = { key, boss: sc.make() as unknown as Fighter, power: sc.power, tier: sc.rank, weather, weatherDamage, night, burst: burstMove, counter: counterMove };
      return kernel.run(team.map((m, k) => E.unit(m.id, options[k]) as unknown as Fighter), scene, from, trials, detail);
    }
    const out = emptyRun(trials, detail ? team.length : 0);
    for (let i = 0; i < trials; i++) {
      const boss = sc.make();
      const units = team.map((m, k) => E.unit(m.id, options[k]));
      const result = E.battle(units, [boss], {
        ...sc.opts, trackRoles: detail, rng: E.mulberry32(1 + (from + i) * SEED_STEP),
      });
      const left = Math.max(0, boss.hp) / boss.max;
      out.trials++;
      out.damage += 1 - left;
      out.rounds += result.rounds;
      if (result.win) {
        out.wins++;
        out.winBits[i] = 1;
      } else {
        out.lossBins[Math.min(9, Math.floor(left * 10))]++;
      }
      if (!detail) continue;
      for (let k = 0; k < units.length; k++) {
        const role = result.roles[k];
        const row = out.members[k];
        const dot = role.poisonDot + role.burnDot;
        row.physical += role.physical;
        row.special += role.special;
        row.dot += dot;
        row.confusion += role.confusion;
        row.dealt += role.physical + role.special + dot + role.confusion;
        row.taken += role.absorbed;
        row.blocked += role.blockedTurns;
        if (units[k].hp > 0) row.survived++;
      }
    }
    return out;
  }

  function bossSheet(c: Conditions) {
    const sc = scenario(c);
    const unit = sc.make();
    return { hp: unit.max as number, stats: unit.st as Record<string, number>, power: sc.power, weather: sc.opts.weather as string | null, weatherDamage: sc.opts.weatherDamage, night: sc.opts.night };
  }
  function memberSheet(member: Member, c: Conditions) {
    const unit = E.unit(member.id, unitOptions(member, scenario(c).rank));
    return { hp: unit.max as number, stats: unit.st as Record<string, number> };
  }
  /** Con qué ataque pega más a este jefe y por dónde recibe más. Sirve para acotar naturalezas. */
  function leanings(id: number, c: Conditions): { attack: 'atk' | 'spa'; defense: 'def' | 'spd' } {
    const sc = scenario(c);
    const boss = sc.make();
    const unit = E.unit(id, { level: 100, rank: sc.rank, zone: true });
    const hitter = E.mimic(unit, boss);
    const ctx = { weather: sc.opts.weather, weatherDamage: sc.opts.weatherDamage, night: sc.opts.night };
    const top = (a: any, d: any, cat: string, extra: string[] = []) =>
      Math.max(0, ...[...a.moves, ...extra].filter(k => game.moves[k]?.cat === cat).map(k => E.expectedDamage(a, d, k, ctx) as number));
    const scripted = [sc.opts.burstMove, sc.opts.counterMove].filter(Boolean);
    return {
      attack: top(hitter, boss, 'phys') >= top(hitter, boss, 'spec') ? 'atk' : 'spa',
      defense: top(boss, unit, 'phys', scripted) >= top(boss, unit, 'spec', scripted) ? 'def' : 'spd',
    };
  }
  return { run, bossSheet, memberSheet, leanings, movePower: E.movePower as (k: string) => number, moveAcc: E.moveAcc as (k: string) => number };
}
export type Simulator = ReturnType<typeof createSimulator>;
