// Prepara las tablas de un combate y lo juega en WebAssembly (`native/src/lib.rs`).
// Las reglas salen del motor en JS: aquí solo se calcula por adelantado lo que no cambia durante la pelea.
import { cappedMoveChance, cappedSecondaryChance, immuneTo } from '../engine/status-rules.mjs';
import { weatherDamageMult } from '../engine/weather-rules.mjs';
import { ACTS } from './clock.ts';
import { emptyRun } from './stats.ts';
import type { Game, RunStats } from './types.ts';

interface Exports {
  memory: WebAssembly.Memory;
  input(): number; output(): number; bits(): number; table_size(): number;
  run(from: number, trials: number, reset: number): void;
}
/** Lo que hace falta de una unidad del motor en JS. */
export interface Fighter { id: number; types: string[]; level: number; st: Record<string, number>; max: number; moves: string[]; pkey: string }
export interface Scene { boss: Fighter; power: number; tier: number; weather: string | null; weatherDamage?: Record<string, number>; night: boolean; burst?: string; counter?: string; key: string }
type Move = Game['moves'][string];

const MOVES = 34, STS = 12, KOS = 32, BITS = 4096, MOVE = 35;
// Mismo orden que `Table` en `native/src/lib.rs`: nueve casillas por estado del que pega y del que recibe.
const KO_MOVE = 24 + 9 * KOS, BEST = KO_MOVE + 9 * KOS;
const AT = { sts: 3, koN: 15, koDamage: 24, koMove: KO_MOVE, best: BEST, counter: BEST + 9, burst: BEST + 18, group: BEST + 27, moves: BEST + 27 + 9 * MOVES };
const TABLE = AT.moves + MOVES * MOVE;
const RULES = 35, STEP = 18, BODY = 5;
const STATUS = ['', 'burn', 'poison', 'paralysis', 'sleep', 'freeze', 'confusion', 'tri'];
// Los tres estados que cambian el ataque del que pega y los tres que cambian la defensa del que recibe.
const HITTER = ['none', 'burn', 'poison'], TARGET = ['none', 'sleep', 'freeze'];

export function createKernel(module: WebAssembly.Module, game: Game, E: any) {
  const wasm = new WebAssembly.Instance(module).exports as unknown as Exports;
  if (wasm.table_size() !== TABLE) throw new Error('El núcleo y sus tablas no coinciden');
  const cfg = game.config as any;
  const power = E.movePower as (k: string) => number;
  const typesOf = new Map(game.species.map(s => [s.id, s.types]));
  const raw = (type: string, types: string[]) => types.reduce((m, t) => m * ((game.typeChart as any)[type]?.[t] ?? 1), 1);
  const cache = new Map<string, Float64Array>();
  let current: string[] = [];

  function table(own: Fighter, d: Fighter, mult: number, scene: Scene, isBoss: boolean): Float64Array {
    // Ditto ataca como si fuera el rival; los movimientos de estado siguen siendo los suyos.
    const a: Fighter = E.mimic(own, d);
    const moveOf = (k: string): Move => E.MOVES[k];
    const scale = (status: string, stat: string) => { const x = cfg.statusFx?.STAT?.[status]; return x && x[0] === stat ? x[1] : 1; };
    const stat = (k: string, h: string, t: string) => {
      const phys = moveOf(k).cat === 'phys';
      return phys
        ? [a.st.atk * scale(h, 'atk'), d.st.def * scale(t, 'def')]
        : [a.st.spa * scale(h, 'spa'), d.st.spd * scale(t, 'spd')];
    };
    const eff = (k: string) => E.effectiveness(moveOf(k).type, d.types) as number;
    const typed = (k: string) => {
      const type = moveOf(k).type;
      const stab = typesOf.get(a.id)!.includes(type) ? 1.5 : 1;
      const wx = weatherDamageMult(scene.weather, type, scene.night, scene.weatherDamage);
      return wx === 1 ? stab : stab * wx;
    };
    const base = (P: number, atk: number, def: number) => (2 * a.level / 5 + 2) * P * atk / Math.max(1, def) / 50 + 2;
    /** Daño antes del crítico y del azar. El orden de las operaciones es el del motor: cambia el redondeo. */
    const before = (k: string, P: number, h: string, t: string) => {
      const [atk, def] = stat(k, h, t);
      return base(P, atk, def) * typed(k) * eff(k) * cfg.levelGap ** (a.level - d.level);
    };
    const expected = (k: string, h: string, t: string) => {
      const [atk, def] = stat(k, h, t);
      return base(power(k), atk, def) * typed(k) * eff(k) * E.moveAcc(k) / 100;
    };
    // El motor multiplica la precisión en otro sitio al elegir: se respeta para que los empates caigan igual.
    const worth = (k: string, h: string, t: string) => {
      const [atk, def] = stat(k, h, t);
      return base(power(k), atk, def) * E.moveAcc(k) / 100 * typed(k) * eff(k);
    };
    const damaging = a.moves.filter(k => moveOf(k) && power(k) > 0);
    const best = (h: string, t: string) => {
      let top: string | null = null;
      let v = 0;
      for (const k of damaging) if (eff(k) > 0 && worth(k, h, t) > v) { v = worth(k, h, t); top = k; }
      return top ?? (damaging.length ? 'struggle' : null);
    };
    const list: string[] = isBoss ? [...damaging] : [];
    const index = (k: string | null) => {
      if (!k) return -1;
      if (!list.includes(k)) list.push(k);
      return list.indexOf(k);
    };
    const out = new Float64Array(TABLE);
    const sts = own.moves.filter(k => moveOf(k) && power(k) <= 0 && moveOf(k).status && (!moveOf(k).type || eff(k) !== 0));
    if (sts.length > STS) throw new Error('Demasiados movimientos de estado');
    out[0] = sts.length;
    const kos = damaging.map((k, i) => ({ k, i })).filter(({ k }) => eff(k) !== 0)
      .sort((x, y) => E.moveAcc(y.k) - E.moveAcc(x.k) || power(y.k) - power(x.k) || x.i - y.i);
    // Reacción sin guion: el movimiento propio de potencia media y, si no hay, uno flojo de otro tipo.
    const stab = [...new Set(damaging.filter(k => a.types.includes(moveOf(k).type) && raw(moveOf(k).type, d.types) !== 0))].sort((x, y) => power(x) - power(y));
    const weakest = (h: string, t: string) => {
      const top = best(h, t);
      const rest = damaging.filter(k => k !== top && raw(moveOf(k).type, d.types) !== 0);
      const off = rest.filter(k => !a.types.includes(moveOf(k).type));
      return (off.length ? off : rest).slice().sort((x, y) => power(x) - power(y))[0] ?? top;
    };
    const scripted = (k: string | undefined) => (k && moveOf(k) && raw(moveOf(k).type, d.types) !== 0 ? k : null);
    HITTER.forEach((h, hi) => TARGET.forEach((t, ti) => {
      const c = hi * 3 + ti;
      out[AT.best + c] = index(best(h, t));
      let n = 0;
      let top = 0;
      for (const { k } of kos) {
        const x = Math.max(1, Math.floor(before(k, E.minPower(k), h, t) * 1 * 0.85));
        const damage = mult === 1 ? x : Math.max(1, Math.round(x * mult));
        // Un movimiento posterior solo se elige si remata donde los anteriores no llegan.
        if (damage <= top) continue;
        if (n === KOS) throw new Error('Demasiados remates');
        top = damage;
        out[AT.koDamage + c * KOS + n] = damage;
        out[AT.koMove + c * KOS + n++] = index(k);
      }
      out[AT.koN + c] = n;
      if (!isBoss) return;
      const { burst, counter } = scene;
      out[AT.counter + c] = index(counter ? scripted(counter) ?? weakest(h, t) : stab.length ? stab[(stab.length - 1) >> 1] : weakest(h, t));
      if (!burst) out[AT.burst + c] = -2;
      else if (!moveOf(burst)) { const k = weakest(h, t); out[AT.burst + c] = k ? index(k) : -2; } else {
        const k = scripted(burst) ?? best(h, t);
        out[AT.burst + c] = k ? index(k) : -2;
      }
      damaging.forEach((k, i) => { out[AT.group + c * MOVES + i] = eff(k) > 0 ? expected(k, h, t) : 0; });
    }));
    sts.forEach((k, i) => { out[AT.sts + i] = index(k); });
    out[1] = isBoss ? damaging.length : 0;
    out[2] = damaging.length && !kos.length ? 1 : 0;
    if (list.length > MOVES) throw new Error('Demasiados movimientos');
    list.forEach((k, i) => {
      const M = moveOf(k);
      const multi = (cfg.multiHit ?? {})[k];
      const at = AT.moves + i * MOVE;
      const powers: number[] = multi == null ? [power(k)] : Array.isArray(multi) ? multi : [M.power || 0];
      const P = power(k);
      out[at] = P <= 0 ? 0 : multi == null ? 1 : multi === '2-5' ? 3 : 2;
      out[at + 1] = E.moveAcc(k);
      out[at + 2] = P <= 0 ? cappedMoveChance(k, M as any, P) : cappedSecondaryChance(k, M as any, P) / 100;
      out[at + 3] = Math.max(0, STATUS.indexOf(M.status ?? ''));
      out[at + 4] = multi == null ? 1 : Array.isArray(multi) ? multi.length : Number(multi) || 2;
      out[at + 5] = M.cat === 'spec' ? 1 : 0;
      out[at + 6] = Array.isArray(multi) ? 1 : 0;
      out[at + 7] = M.type === 'fire' ? 1 : 0;
      if (powers.length > 3) throw new Error('Demasiados golpes');
      if (P > 0) powers.forEach((p, j) => HITTER.forEach((h, hi) => TARGET.forEach((t, ti) => { out[at + 8 + j * 9 + hi * 3 + ti] = before(k, p, h, t); })));
    });
    return out.slice(0, AT.moves + list.length * MOVE);
  }

  function rules(s: Scene): number[] {
    const { bossStatus: B, legendZone: Z, elite, statusFx: S } = cfg;
    const fade = ['sleep', 'freeze', 'paralysis'].map(k => { const f = B.FADE?.[k] ?? []; return [f.length, f[0] ?? 0, f[1] ?? 0, f[2] ?? 0]; });
    return [
      s.power, Z.BURST ?? 1, Z.COUNTER ?? 0.3, elite.resist[s.tier] ?? 1, Z.RAGE, cfg.critChance, cfg.critMult, cfg.statusMoveChance ?? 0.3,
      cfg.fullPara, cfg.thaw, cfg.confusionSelfHit, B.PARA_BLOCK ?? 0, S?.PARA_TURNS ?? 3, S?.DOT_TURNS || 5, B.DOT_TURNS || 4,
      B.LOCK_MAX ?? 2, B.LOCK_CD ?? 2, cfg.maxRounds, 1, ...(cfg.multiHitOdds ?? [0.35, 0.35, 0.15, 0.15]), ...fade.flat(),
    ];
  }
  const body = (u: Fighter, boss: boolean, tier: number) => {
    const hurt = boss ? cfg.elite.hurt?.[tier] : 0;
    return [
      u.max, u.st.spe, Math.max(1, Math.floor((2 * u.level / 5 + 2) * 40 * u.st.atk / Math.max(1, u.st.def) / 50 + 2)),
      Math.max(1, Math.floor(u.max / (hurt || 8))),
      STATUS.reduce((mask, s, i) => (s && s !== 'tri' && s !== 'confusion' && immuneTo(s, u.types) ? mask | (1 << i) : mask), 0),
    ];
  };

  function run(units: Fighter[], scene: Scene, from: number, trials: number, detail: boolean): RunStats {
    const at = wasm.input() / 8;
    const memory = new Float64Array(wasm.memory.buffer);
    if (current[6] !== scene.key) {
      const all = rules(scene);
      if (all.length !== RULES) throw new Error('Reglas incompletas');
      memory.set(all, at);
      memory.set(body(scene.boss, true, scene.tier), at + RULES + 6 * BODY);
      current = [];
      current[6] = scene.key;
    }
    memory[at + STEP] = cfg.legendZone.RAGE_TEAM ? cfg.teamSize / units.length : 1;
    // Un hueco vacío es alguien sin vida: ni actúa ni lo elige nadie.
    for (let i = units.length; i < 6; i++) { memory.fill(0, at + RULES + i * BODY, at + RULES + (i + 1) * BODY); current[i] = ''; }
    units.forEach((u, i) => {
      if (current[i] === u.pkey) return;
      const both = [`${scene.key}>${u.pkey}`, `${scene.key}<${u.pkey}`].map((key, back) => {
        let t = cache.get(key);
        if (!t) {
          t = back ? table(scene.boss, u, scene.power, scene, true) : table(u, scene.boss, 1, scene, false);
          if (cache.size > 6000) cache.clear();
          cache.set(key, t);
        }
        return t;
      });
      memory.set(body(u, false, scene.tier), at + RULES + i * BODY);
      memory.set(both[0], at + RULES + 7 * BODY + i * TABLE);
      memory.set(both[1], at + RULES + 7 * BODY + (6 + i) * TABLE);
      current[i] = u.pkey;
    });
    const out = emptyRun(trials, detail ? units.length : 0);
    for (let done = 0; done < trials; done += BITS) {
      const n = Math.min(BITS, trials - done);
      wasm.run(from + done, n, done ? 0 : 1);
      out.winBits.set(new Uint8Array(wasm.memory.buffer, wasm.bits(), n), done);
    }
    const o = new Float64Array(wasm.memory.buffer, wasm.output(), 13 + 6 * 7 + 2 * ACTS.length);
    out.trials = trials;
    [out.wins, out.damage, out.rounds] = o;
    out.lossBins = [...o.subarray(3, 13)];
    out.members.forEach((m, i) => {
      const [physical, special, dot, confusion, taken, blocked, survived] = o.subarray(13 + i * 7);
      Object.assign(m, { physical, special, dot, confusion, taken, blocked, survived, dealt: physical + special + dot + confusion });
    });
    const acts = 13 + 6 * 7;
    out.acts = [[...o.subarray(acts, acts + ACTS.length)], [...o.subarray(acts + ACTS.length, acts + 2 * ACTS.length)]];
    return out;
  }
  return { run };
}
export type Kernel = ReturnType<typeof createKernel>;
