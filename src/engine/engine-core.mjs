// PokéCatch Lab — shared battle core (browser + Node).
// Rules transcribed from the game's public bundle. No Node APIs: the caller passes GAME.
import { createStats } from './stats.mjs';
import {
  canApplyStatus, cappedMoveChance, cappedSecondaryChance, resolveTri,
  resistApplies, resistMultiplier,
} from './status-rules.mjs';
import { weatherDamageMult, weatherKey } from './weather-rules.mjs';

export function createEngine(GAME) {
const C = GAME.config;
const STATS = createStats(GAME);
const { statsOf, maxHp, tasteBonus, tasteMult, tasteKey, shinyBonusOf } = STATS;
const DEX = new Map(GAME.species.map(s => [s.id, s]));
// Bundle `Wa`: with damaging moves but none able to touch the target, the unit
// uses struggle. `typeless`: no STAB, no weather and never resisted.
const MOVES = { ...GAME.moves, struggle: { name: 'Forcejeo', type: null, cat: 'phys', power: 50, acc: 100, status: null, statusChance: 0 } };
const TC = GAME.typeChart;
const TYPES = GAME.types;

const SPECIES = GAME.species;
const byId = id => DEX.get(id);
const isLegend = id => {
  const p = DEX.get(id);
  return !!p && (p.legendary || p.mythical);
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MH = C.multiHit || {};
const MH_ODDS = C.multiHitOdds || [0.35, 0.35, 0.15, 0.15];
const SIG = C.signaturePower || {};
const OVR = C.moveOverrides || {};

function movePower(key) {
  if (SIG[key] != null) return SIG[key];
  if (OVR[key] != null) return OVR[key];
  const base = MOVES[key]?.power || 0;
  const h = MH[key];
  if (h == null) return base;
  if (Array.isArray(h)) return h.reduce((a, b) => a + b, 0);
  if (h === '2-5') return base * MH_ODDS.reduce((a, o, i) => a + o * (i + 2), 0);
  return base * h;
}
function minPower(key) {
  return MH[key] === '2-5' ? 2 * (MOVES[key]?.power || 0) : movePower(key);
}
function moveAcc(key) {
  const p = movePower(key);
  const [a, b, c] = C.accCurve;
  if (p <= 0) return MOVES[key]?.acc ?? 100;
  return 100 - (100 - c) * Math.min(1, Math.max(0, p - a) / (b - a));
}

function effectiveness(type, types) {
  let m = 1;
  for (const t of types) m *= TC[type]?.[t] ?? 1;
  return Math.min(C.typeEfficiencyMax ?? 4, Math.max(0, m));
}
// The game's immunity/STAB checks use the unclamped product (`rn(type,types,true)`).
function rawEffectiveness(type, types) {
  let m = 1;
  for (const t of types) m *= TC[type]?.[t] ?? 1;
  return m;
}

// The game ignores the ban when it would leave the Pokémon without any attack.
function usableMoves(list, ban) {
  if (!Array.isArray(ban) || !ban.length) return list;
  const blocked = new Set(ban);
  const kept = list.filter(k => !blocked.has(k));
  return kept.some(k => movePower(k) > 0) ? kept : [...list];
}

// Prepared profiles: stats and moves never change between two identical units.
const prepCache = new Map();
function profile(id, { level = 100, shiny = false, shinyBonus, rank = 0, statMult = 1, hpMult = 1, zone = false, moves, taste, ban } = {}) {
  const p = DEX.get(id);
  if (!p) throw new Error('unknown species ' + id);
  const moveKey = moves ? moves.join(',') : '';
  const banKey = Array.isArray(ban) ? [...ban].sort().join(',') : '';
  const shinyKey = Number.isFinite(shinyBonus) ? shinyBonus : '';
  const key = `${id}|${level}|${shiny ? 1 : 0}|${shinyKey}|${rank}|${statMult}|${hpMult}|${zone ? 1 : 0}|${moveKey}|${tasteKey(taste)}|${banKey}`;
  let pr = prepCache.get(key);
  if (!pr) {
    const mon = { id, level, shiny, shinyBonus, rank, statMult, hpMult, taste };
    pr = {
      st: Object.freeze(statsOf(mon)), max: maxHp(mon, zone),
      moves: moves || usableMoves(p.battleMoves?.length ? p.battleMoves : p.moves, ban), key,
    };
    prepCache.set(key, pr);
  }
  return pr;
}
// One battle unit. `zone` removes the global HP boost, as a legendary zone does.
function unit(id, opts = {}) {
  if (!Number.isFinite(opts.shinyBonus) && Number.isFinite(opts.sb) && opts.sb >= 0) {
    opts = { ...opts, shinyBonus: opts.sb / 100 };
  }
  const p = DEX.get(id);
  const pr = profile(id, opts);
  return {
    id, name: p.name, types: p.types, level: opts.level ?? 100, shiny: !!opts.shiny,
    shinyBonus: opts.shinyBonus, rank: opts.rank ?? 0, statMult: opts.statMult ?? 1, pkey: pr.key,
    st: pr.st, max: pr.max, hp: pr.max, moves: pr.moves,
    status: null, sleep: 0, confused: 0, bit: 0, lost: 0, stCap: 0, sr: 0,
    rage: 0, rageMax: 0, lockCd: 0, mon: opts,
  };
}
// Bundle `ns`/`Hn` (`xn=132`): Ditto attacks as the target's species, keeping its
// own level, rank, shiny bonus and nature. HP, speed, defences and status moves
// stay its own. The status is read live from the original unit.
const DITTO = 132;
const mimicCache = new Map();
function mimic(a, d) {
  if (a.id !== DITTO || d.id === DITTO) return a;
  const key = a.pkey + '~' + d.id;
  let form = mimicCache.get(key);
  if (!form) {
    const pr = profile(d.id, { ...a.mon, moves: undefined });
    form = { id: d.id, types: DEX.get(d.id).types, st: pr.st, moves: pr.moves, pkey: pr.key };
    mimicCache.set(key, form);
  }
  return { ...a, ...form };
}

const STAB = (u, type) => (DEX.get(u.id).types.includes(type) ? 1.5 : 1);

// Weather/night context. Default (null) leaves every calculation untouched.
function damageContext(opts) {
  if (!opts) return null;
  const weather = typeof opts.weather === 'string' && opts.weather ? opts.weather : null;
  const night = !!opts.night;
  const weatherDamage = opts.weatherDamage;
  if (!weather && !night && !weatherDamage) return null;
  return { weather, weatherDamage, night, key: weatherKey(opts) };
}
function contextOf(ctx) {
  if (!ctx) return null;
  if (typeof ctx.key === 'string') return ctx.key ? ctx : null;
  return damageContext(ctx);
}
function contextMultiplier(ctx, type) {
  return ctx ? weatherDamageMult(ctx.weather, type, ctx.night, ctx.weatherDamage) : 1;
}

function critRoll(rng) { return rng() < C.critChance ? C.critMult : 1; }
function spreadRoll(rng) { return 0.85 + rng() * 0.15; }

function hitPowers(key, rng) {
  const h = MH[key];
  const base = MOVES[key]?.power || 0;
  if (h == null) return null;
  if (Array.isArray(h)) return h;
  let n = 2;
  if (h === '2-5') {
    let r = rng();
    for (let i = 0; i < MH_ODDS.length && (r -= MH_ODDS[i]) > 0; i++) n = i + 3;
  }
  return Array(h === '2-5' ? n : h).fill(base);
}

function rawDamage(a, d, key, eff, crit, roll, P = movePower(key), ctx = null) {
  ctx = contextOf(ctx);
  const M = MOVES[key];
  const phys = M.cat === 'phys';
  const atk = attackOf(a, phys);
  const def = defenseOf(d, phys);
  const base = (2 * a.level / 5 + 2) * P * atk / Math.max(1, def) / 50 + 2;
  const stab = STAB(a, M.type);
  const wx = contextMultiplier(ctx, M.type);
  const typed = wx === 1 ? stab : stab * wx;
  return Math.max(1, Math.floor(base * typed * eff * C.levelGap ** (a.level - d.level) * crit * roll));
}

function strike(a, d, key, eff, mult, rng, P = movePower(key), ctx = null) {
  const hs = hitPowers(key, rng);
  if (!hs) {
    const x = rawDamage(a, d, key, eff, critRoll(rng), spreadRoll(rng), P, ctx);
    return mult !== 1 ? Math.max(1, Math.round(x * mult)) : x;
  }
  let sum = 0;
  for (const p of hs) {
    if (d.hp - sum <= 0) break;
    const x = rawDamage(a, d, key, eff, critRoll(rng), spreadRoll(rng), p, ctx);
    sum += mult !== 1 ? Math.max(1, Math.round(x * mult)) : x;
  }
  return sum;
}

const moveCache = new Map();
function bestMove(a, d, ctx = null) {
  a = mimic(a, d);
  ctx = contextOf(ctx);
  const ck = a.pkey + '>' + d.pkey + '>' + (a.status || '') + '>' + (d.status || '')
    + (ctx?.key ? '>' + ctx.key : '');
  const cached = moveCache.get(ck);
  if (cached !== undefined) return cached;
  let best = null, bv = 0, armed = false;
  for (const k of a.moves) {
    const M = MOVES[k];
    if (!M || movePower(k) <= 0) continue;
    armed = true;
    const phys = M.cat === 'phys';
    const atk = attackOf(a, phys);
    const def = defenseOf(d, phys);
    const e = effectiveness(M.type, d.types);
    if (e <= 0) continue;
    const stab = STAB(a, M.type);
    const wx = contextMultiplier(ctx, M.type);
    const typed = wx === 1 ? stab : stab * wx;
    const v = ((2 * a.level / 5 + 2) * movePower(k) * atk / Math.max(1, def) / 50 + 2) *
      moveAcc(k) / 100 * typed * e;
    if (v > bv) { bv = v; best = k; }
  }
  if (!best && armed) best = 'struggle';
  if (moveCache.size > 400000) moveCache.clear();
  moveCache.set(ck, best);
  return best;
}
// Matchup plan for one pairing: every damaging move with its exact minimum
// damage, every status candidate in learn order, and the best damaging move.
// Identity is explicit and immutable, never a mutable unit object: both
// profile keys (`pkey`, built by `profile()` from id, level, shiny,
// shinyBonus, rank, statMult, hpMult, zone, moves, taste and ban), both
// current statuses (they scale atk/def through `statMul`), both levels, the
// defender's types and the damage multiplier. HP is not part of the
// identity: it is compared against the precomputed minima on every action.
// Confusion and the lock cooldown are not either: status eligibility is
// rechecked through `canApplyStatus` (`canGet`) on every action. A unit
// without a `pkey` (never produced by `unit()`) gets an uncached plan.
const planCache = new Map();
function buildMatchupPlan(a, d, mult, ctx = null) {
  const kos = [];
  const sts = [];
  for (let index = 0; index < a.moves.length; index++) {
    const k = a.moves[index];
    const M = MOVES[k];
    if (M && movePower(k) <= 0 && M.status && (!M.type || effectiveness(M.type, d.types) !== 0)) sts.push(k);
  }
  a = mimic(a, d);
  for (let index = 0; index < a.moves.length; index++) {
    const k = a.moves[index];
    const M = MOVES[k];
    const power = M ? movePower(k) : 0;
    if (power <= 0) continue;
    const eff = effectiveness(M.type, d.types);
    if (eff === 0) continue;
    const raw = rawDamage(a, d, k, eff, 1, 0.85, minPower(k), ctx);
    kos.push({
      k, power, acc: moveAcc(k), index,
      damage: mult === 1 ? raw : Math.max(1, Math.round(raw * mult)),
    });
  }
  // Highest accuracy, then higher power, then learn order (explicit index
  // tie-break): the first entry whose minimum damage covers the defender's
  // current HP is the game's `Is` pick.
  kos.sort((x, y) => y.acc - x.acc || y.power - x.power || x.index - y.index);
  return { kos, sts, best: bestMove(a, d, ctx) };
}
function matchupPlan(a, d, mult, ctx = null) {
  ctx = contextOf(ctx);
  const m = mult === undefined ? 1 : mult;
  if (!a.pkey || !d.pkey) return buildMatchupPlan(a, d, m, ctx);
  const ck = a.pkey + '>' + d.pkey + '>' + (a.status || '') + '>' + (d.status || '') +
    '>' + a.level + '>' + d.level + '>' + d.types.join(',') + '>' + m +
    (ctx?.key ? '>' + ctx.key : '');
  let plan = planCache.get(ck);
  if (plan) return plan;
  plan = buildMatchupPlan(a, d, m, ctx);
  if (planCache.size > 400000) planCache.clear();
  planCache.set(ck, plan);
  return plan;
}

function statusMoveFor(a, d, ctx = null) {
  // The game's `eo(c,y)` keeps the LAST applicable status move in learn order
  // (it overwrites the candidate on every iteration). Eligibility against the
  // defender's current state is rechecked here, on every call.
  const plan = matchupPlan(a, d, undefined, ctx);
  for (let i = plan.sts.length - 1; i >= 0; i--) {
    const k = plan.sts[i];
    if (canGet(d, MOVES[k].status)) return k;
  }
  return null;
}

// The game's `Is(c,a,d,isAlly)`: the highest-accuracy move whose minimum roll
// (0.85, no crit, minimum multi-hit count) already covers the target's current
// HP. Ties fall to the higher base power. Non-KO actions are handled by
// `chooseMove`. Weather/night enter through `Ts`, as in the bundle.
function guaranteedKo(a, d, mult = 1, ctx = null) {
  if (!(d.hp > 0)) return null;
  const plan = matchupPlan(a, d, mult, ctx);
  for (const m of plan.kos) if (m.damage >= d.hp) return m.k;
  return null;
}

// The game's `So(c,a,d,isAlly)` move choice: a guaranteed KO first, then a 30 %
// status move when one is applicable, then the best damaging move (`Nn`/`zt`).
// `STATUS_MOVE_CHANCE` is only rolled when an applicable status move exists:
// the reverse scan stops at the first applicable candidate, exactly like
// `eo` + the single roll in `So`.
function chooseMove(a, d, mult, rng, ctx = null) {
  const plan = matchupPlan(a, d, mult, ctx);
  if (d.hp > 0) for (const m of plan.kos) if (m.damage >= d.hp) return m.k;
  for (let i = plan.sts.length - 1; i >= 0; i--) {
    const k = plan.sts[i];
    if (canGet(d, MOVES[k].status)) {
      // Bundle `Dr`: with only struggle left, an applicable status move always wins.
      if (rng() < (C.statusMoveChance ?? 0.3) || plan.best === 'struggle') return k;
      break;
    }
  }
  return plan.best;
}

// Eligibility lives in `status-rules.mjs` (bundle `a.STATUS.canGet`): one major
// status at a time, confusion tracked apart and sleep/freeze blocked during the
// boss lock cooldown.
function canGet(d, status) {
  return canApplyStatus(d, status);
}
function clearStatus(u) {
  u.status = null; u.sleep = 0; u.bit = 0; u.lost = 0; u.stCap = 0;
}
function applyStatus(d, status, rng) {
  if (!canApplyStatus(d, status)) return false;
  // Confusion is not a major status: the bundle's `inflict` sets `confused`
  // and returns without touching `status` (they coexist).
  if (status === 'confusion') {
    d.confused = 2 + Math.floor(rng() * 4);
    return true;
  }
  d.status = status;
  // Inflicting a non-confusion status restarts its own counters (Ke()).
  d.bit = 0; d.lost = 0;
  // Progressive resistance (`Et`): only sleep/freeze/paralysis count, one
  // counter per receiving unit shared by every attacker. In the bundle the
  // resolver passes the battle object and the target (`Et(battle, target,
  // status)`, `kt(target, battle, status)`), so the counter is
  // `battle.sr[target.uid]` — never keyed by the attacker, who is not passed
  // at all. Storing it on the receiving unit (`d.sr`) is the same scalar.
  // The counter rises on a successful infliction, so the first one is
  // unpenalised; failed rolls do not increment it.
  const counted = resistApplies(status);
  const count = counted ? (d.sr || 0) + 1 : (d.sr || 0);
  if (counted) d.sr = count;
  // Boss status fade: the game counts every sleep/freeze/paralysis inflicted on
  // that target and caps the duration with BOSS_STATUS.FADE.
  const fade = d.rageMax ? C.bossStatus?.FADE?.[status] : null;
  if (fade?.length) {
    d.stCap = fade[Math.min(count, fade.length) - 1] ?? 0;
  } else {
    d.stCap = 0;
  }
  if (status === 'sleep') d.sleep = 1 + Math.floor(rng() * (d.stCap > 0 ? d.stCap : 3));
  return true;
}

function statusBlock(u, rng) {
  const BS = C.bossStatus || {};
  if (u.status === 'sleep' || u.status === 'freeze') {
    if (u.rageMax) {
      // Bosses stay locked for at most BOSS_STATUS.LOCK_MAX turns (and at most
      // their fade cap), then act. Waking also arms the re-lock cooldown.
      const cap = Math.min(BS.LOCK_MAX ?? 2, u.stCap > 0 ? u.stCap : Infinity);
      const stays = u.lost < cap && (u.status === 'sleep'
        ? u.lost < (u.sleep ?? 0)
        : rng() >= (C.thaw ?? 0));
      if (stays) { u.lost++; return u.status; }
      clearStatus(u);
      u.lockCd = (BS.LOCK_CD ?? 2) + 1;
    } else if (u.status === 'sleep') {
      if (u.sleep > 0) { u.sleep--; return 'sleep'; }
      clearStatus(u);
    } else {
      if (rng() >= C.thaw) return 'freeze';
      clearStatus(u);
    }
  }
  if (u.status === 'paralysis') {
    u.bit++;
    const cap = u.stCap > 0 ? u.stCap : (C.statusFx?.PARA_TURNS ?? 3);
    const blocked = rng() < C.fullPara;
    if (u.bit >= cap) clearStatus(u);
    if (blocked) return 'paralysis';
  }
  if (u.confused > 0) {
    u.confused--;
    if (u.confused <= 0) return null;
    if (rng() < C.confusionSelfHit) {
      const dmg = Math.max(1, Math.floor((2 * u.level / 5 + 2) * 40 * u.st.atk / Math.max(1, u.st.def) / 50 + 2));
      u.hp = Math.max(0, u.hp - dmg);
      return 'confusion';
    }
  }
  return null;
}

function statMul(u, k) {
  const x = C.statusFx?.STAT?.[u.status];
  return x && x[0] === k ? x[1] : 1;
}
function attackOf(u, phys) { return phys ? u.st.atk * statMul(u, 'atk') : u.st.spa * statMul(u, 'spa'); }
function defenseOf(u, phys) { return phys ? u.st.def * statMul(u, 'def') : u.st.spd * statMul(u, 'spd'); }

// Passive role attribution (`opts.trackRoles`). It only reads the same state
// and events the battle already produces, never consumes RNG and never changes
// a choice: parity with the tracker off is bit-for-bit for every outcome.
// Rows are created for the allied team only; statuses/damage on the boss are
// attributed to the ally that applied them (statusSource/confusionSource).
function createRoleTracker() {
  return { rows: new Map(), statusSource: new Map(), confusionSource: new Map() };
}
function roleRowFor(tracker, unit) {
  let row = tracker.rows.get(unit);
  if (!row) {
    row = {
      physical: 0, special: 0, poisonDot: 0, burnDot: 0,
      blockedTurns: 0, paralysisBlocked: 0, sleepFreezeBlocked: 0,
      confusion: 0, roundsAlive: 0, absorbed: 0, actions: 0,
    };
    tracker.rows.set(unit, row);
  }
  return row;
}
function noteRoleStatusApplied(tracker, source, target, status) {
  if (!tracker) return;
  if (status === 'confusion') tracker.confusionSource.set(target, source);
  else tracker.statusSource.set(target, { status, source });
}
function roleRowOfSource(tracker, source) {
  return source && tracker ? tracker.rows.get(source) : undefined;
}
function roleCreditAbsorbed(tracker, target, amount) {
  if (!tracker || !(amount > 0)) return;
  const row = tracker.rows.get(target);
  if (row) row.absorbed += amount;
}

// Damage of one chosen move, including status secondary effects.
function useMove(a, d, key, mult, rng, opts, ctx = damageContext(opts)) {
  ctx = contextOf(ctx);
  const M = MOVES[key];
  const eff = effectiveness(M.type, d.types);
  if (eff === 0) return 0;
  const elite = opts?.eliteResist ?? 1;
  if (movePower(key) <= 0) {
    // Status move: capped chance (`min(acc, cap)`), scaled by the target's
    // resistance (elite tier × progressive, bundle `kt`).
    const chance = cappedMoveChance(key, M, movePower(key));
    if (rng() * 100 >= chance * resistMultiplier(M.status, elite, d.sr || 0)) return 0;
    const st = resolveTri(rng, M.status);
    if (!st) return 0;
    const applied = applyStatus(d, st, rng);
    if (applied && opts?.roleTracker) noteRoleStatusApplied(opts.roleTracker, a, d, st);
    return 0;
  }
  // Bundle `ps` (`Lt` WeakSet): after an attacker misses a damaging move, its
  // next damaging move hits without rolling accuracy. The attacker object is
  // the key (boss rage uses the boss; scripted zone multi-target passes null).
  if (opts?.missPity) {
    if (opts.missPity.has(a)) opts.missPity.delete(a);
    else if (rng() * 100 > moveAcc(key)) { opts.missPity.add(a); return 0; }
  } else if (rng() * 100 > moveAcc(key)) return 0;
  const dmg = strike(mimic(a, d), d, key, eff, mult, rng, undefined, ctx);
  d.hp = Math.max(0, d.hp - dmg);
  // Bundle `Lr`: a damaging fire move thaws the target before its own secondary
  // roll. A thawed boss gets the same re-lock cooldown as when it thaws alone (`rr`).
  if (dmg > 0 && d.hp > 0 && !opts?.noSecondary && d.status === 'freeze' && M.type === 'fire') {
    clearStatus(d);
    if (d.rageMax) d.lockCd = (C.bossStatus?.LOCK_CD ?? 2) + 1;
  }
  // Boss rage reactions (bundle `Ao` → `jt`) apply damage with `Yt` only and
  // never roll the move's secondary status (`effectOf`/`inflict` live only in
  // the normal action resolver `bo`). `noSecondary` keeps those reactions
  // side-effect free (and skips their RNG draws), matching the bundle.
  if (dmg > 0 && M.status && d.hp > 0 && !opts?.noSecondary) {
    // The bundle resolves `effectOf` (Tri Attack's random kind) and then rolls
    // the capped chance against the target's resistance.
    const st = resolveTri(rng, M.status);
    const chance = cappedSecondaryChance(key, M, movePower(key)) / 100;
    if (rng() < chance * resistMultiplier(st, elite, d.sr || 0)) {
      const applied = applyStatus(d, st, rng);
      if (applied && opts?.roleTracker) noteRoleStatusApplied(opts.roleTracker, a, d, st);
    }
  }
  return dmg;
}

// Best move against a group, as the game's `Kn` does for a full-rage burst:
// sum the expected damage over every living ally and keep the maximum.
// Group damage depends on profiles and status, never current HP or RNG.
// Preserve target order for identical floating-point sums and tie breaks.
// The bundle's `jt` weighs weather/night for the group too (`WEATHER.damageMult`).
const burstCache = new Map();
function bestMoveAgainstAll(a, targets, ctx = null) {
  ctx = contextOf(ctx);
  const key = [a,...targets].map(u => u.pkey + ':' + (u.status || '')).join('>') + (ctx ? '>' + ctx.key : '');
  if (burstCache.has(key)) return burstCache.get(key);
  let best = null, bv = 0;
  for (const k of a.moves) {
    if (movePower(k) <= 0 || !MOVES[k]) continue;
    let v = 0;
    for (const t of targets) v += expectedDamage(a, t, k, ctx);
    if (v > bv) { bv = v; best = k; }
  }
  if (burstCache.size >= 10000) burstCache.clear();
  burstCache.set(key, best);
  return best;
}

// The game's `zo(c,y,null)`: prefer a non-STAB move, then the weakest one.
// A scripted move (zone counter/burst) wins when it is not immune.
function scriptedOrWeakest(a, target, preset, ctx = null) {
  if (preset && MOVES[preset] && rawEffectiveness(MOVES[preset].type, target.types) !== 0) return preset;
  const best = bestMove(a, target, ctx);
  const cand = a.moves.filter(k => {
    const M = MOVES[k];
    return M && movePower(k) > 0 && k !== best && rawEffectiveness(M.type, target.types) !== 0;
  });
  const offType = cand.filter(k => !a.types.includes(MOVES[k].type));
  const pool = (offType.length ? offType : cand).slice().sort((x, y) => movePower(x) - movePower(y));
  return pool[0] ?? best;
}

// The game's `Ao(c,y)`: the median-power STAB move that can hit the target.
const stabCache = new Map();
function stabMedianMove(a, target) {
  const cacheKey = a.pkey + '>' + target.types.join(',');
  if (stabCache.has(cacheKey)) return stabCache.get(cacheKey);
  const cand = [...new Set(a.moves.filter(k => {
    const M = MOVES[k];
    return M && movePower(k) > 0 && a.types.includes(M.type) &&
      rawEffectiveness(M.type, target.types) !== 0;
  }))].sort((x, y) => movePower(x) - movePower(y));
  const move = cand.length ? cand[(cand.length - 1) >> 1] : null;
  if (stabCache.size >= 10000) stabCache.clear();
  stabCache.set(cacheKey, move);
  return move;
}

function counterMoveFor(boss, target, preset, ctx = null) {
  if (preset) return scriptedOrWeakest(boss, target, preset, ctx);
  return stabMedianMove(boss, target) ?? scriptedOrWeakest(boss, target, null, ctx);
}

function burstMoveFor(boss, target, alive, preset, ctx = null) {
  if (preset) {
    // A scripted burst that is not in MOVES falls back to the game's `zo`
    // selection, not to the group-wide `Kn`.
    if (!MOVES[preset]) return scriptedOrWeakest(boss, target, preset, ctx) ?? bestMoveAgainstAll(boss, alive, ctx);
    if (rawEffectiveness(MOVES[preset].type, target.types) !== 0) return preset;
    return bestMove(boss, target, ctx) ?? bestMoveAgainstAll(boss, alive, ctx);
  }
  return bestMoveAgainstAll(boss, alive, ctx) ?? bestMove(boss, target, ctx);
}

// The game's `Er`: resolved after one ally action that damaged the zone boss
// (not after each impact of a multi-hit move, and never for damage over time).
// Sleep/freeze skip it entirely; paralysis can block it. The rage counter caps
// at RAGE; a full counter resets to 0 and hits every living ally in team order,
// otherwise one random living ally is hit.
function bossRage(boss, allies, opts = {}) {
  const out = [];
  if (!boss || boss.hp <= 0 || !boss.rageMax) return out;
  if (boss.status === 'sleep' || boss.status === 'freeze') return out;
  const BS = C.bossStatus || {};
  const rng = opts.rng || Math.random;
  if (boss.status === 'paralysis' && rng() < (BS.PARA_BLOCK ?? 0)) {
    out.push({ type: 'status', side: 'enemy', id: boss.id, status: 'paralysis', what: 'block' });
    if (opts.events) opts.events.push(...out);
    return out;
  }
  const lz = C.legendZone || {};
  const alive = allies.filter(a => a.hp > 0);
  // Bundle `Co` (`RAGE_TEAM`): smaller teams fill the counter faster, by team size at the start.
  const teamSize = C.teamSize ?? 6;
  const brought = opts.brought ?? allies.length;
  const rageStep = lz.RAGE_TEAM && brought ? teamSize / Math.min(teamSize, brought) : 1;
  boss.rage = Math.min(boss.rageMax, (boss.rage || 0) + rageStep);
  const full = boss.rage >= boss.rageMax - 1e-9;
  out.push({ type: 'rage', side: 'enemy', id: boss.id, rage: boss.rage, max: boss.rageMax, full });
  if (!alive.length) {
    if (opts.events) opts.events.push(...out);
    return out;
  }
  const power = opts.enemyPower ?? 1;
  const ctx = damageContext(opts);
  // Bundle `Ao`/`jt`: rage counter and burst hit with `Yt` only (no secondary
  // status roll); the normal action resolver `bo` keeps its secondary effects.
  // Bundle `ps` (`Lt` WeakSet): a miss by the boss is remembered too, and a
  // rage hit/attack can consume or set that same attacker-keyed pity.
  const missPity = opts.missPity ?? new WeakSet();
  const hitOpts = { weather: opts.weather, weatherDamage: opts.weatherDamage, night: opts.night, noSecondary: true, missPity };
  if (full) {
    boss.rage = 0;
    alive.forEach((target, index) => {
      const key = burstMoveFor(boss, target, alive, opts.burstMove, ctx);
      if (!key) return;
      const hpBefore = target.hp;
      const damage = useMove(boss, target, key, power * (lz.BURST ?? 1), rng, hitOpts, ctx);
      if (opts.roleTracker) roleCreditAbsorbed(opts.roleTracker, target, hpBefore - target.hp);
      out.push({
        type: 'attack', side: 'enemy', kind: opts.kind, counter: false, rage: true,
        uid: boss.id, target: target.id, targetIndex: index, count: alive.length,
        zone: true, zoneFollow: index > 0, zoneLast: index === alive.length - 1,
        move: key, damage, hp: target.hp, maxHp: target.max,
      });
    });
    out.push({ type: 'rage', side: 'enemy', id: boss.id, rage: 0, max: boss.rageMax, full: false, reset: true });
  } else {
    const index = Math.floor(rng() * alive.length);
    const target = alive[index];
    const key = counterMoveFor(boss, target, opts.counterMove, ctx);
    if (key) {
      const hpBefore = target.hp;
      const damage = useMove(boss, target, key, power * (lz.COUNTER ?? 0.3), rng, hitOpts, ctx);
      if (opts.roleTracker) roleCreditAbsorbed(opts.roleTracker, target, hpBefore - target.hp);
      out.push({
        type: 'attack', side: 'enemy', kind: opts.kind, counter: true, rage: false,
        uid: boss.id, target: target.id, targetIndex: index, move: key,
        damage, hp: target.hp, maxHp: target.max,
      });
    }
  }
  if (opts.events) opts.events.push(...out);
  return out;
}

function tickDot(u, rng, boss = false, eliteHurt = 0) {
  if (u.status !== 'burn' && u.status !== 'poison') return 0;
  u.bit++;
  const maxTurns = boss ? (C.bossStatus?.DOT_TURNS || 4) : (C.statusFx?.DOT_TURNS || 5);
  const dmg = Math.max(1, Math.floor(u.max / (boss && eliteHurt ? eliteHurt : 8)));
  u.hp = Math.max(0, u.hp - dmg);
  if (u.bit >= maxTurns) { u.status = null; u.bit = 0; }
  return dmg;
}

// Matchup score used by the game's auto-switch (bundle `Rt`/`qe`, ported
// from the verified native `lo` in tools/rust/ug-expedition/src/combat.rs):
// both sides value the matchup with statuses stripped, the best damaging
// move (`Nn`) at the fixed 0.925 roll, scaled by accuracy; the score is
// log2(enemy turns to survive / ally turns to survive). The caller picks
// the HIGHEST score. Weather/night enter when the battle context carries
// them (bundle Mn).
function matchupScore(ally, foe, ctx = null) {
  ctx = contextOf(ctx);
  const stripped = u => ({ ...u, status: null });
  const a = stripped(ally);
  const f = stripped(foe);
  const surviveTurns = (att, def) => {
    const mv = bestMove(att, def, ctx);
    if (!mv) return 1000;
    const eff = effectiveness(MOVES[mv].type, def.types);
    if (eff <= 0) return 1000;
    const dmg = rawDamage(mimic(att, def), def, mv, eff, 1, 0.925, movePower(mv), ctx) * moveAcc(mv) / 100;
    return dmg > 0 ? Math.max(1, def.max / dmg) : 1000;
  };
  return Math.log2(surviveTurns(f, a) / surviveTurns(a, f));
}
function expectedDamage(a, d, key, ctx = null) {
  a = mimic(a, d);
  ctx = contextOf(ctx);
  const M = MOVES[key];
  if (!M || movePower(key) <= 0) return 0;
  const phys = M.cat === 'phys';
  const e = effectiveness(M.type, d.types);
  if (e <= 0) return 0;
  const stab = STAB(a, M.type);
  const wx = contextMultiplier(ctx, M.type);
  const typed = wx === 1 ? stab : stab * wx;
  return ((2 * a.level / 5 + 2) * movePower(key) * attackOf(a, phys) / Math.max(1, defenseOf(d, phys)) / 50 + 2) *
    typed * e * moveAcc(key) / 100;
}

/**
 * One battle.
 * opts.kind: 'elite' | 'league' | 'underground'
 * opts.enemies: units (already scaled)
 * opts.slots: active allies (1 for league/underground, 6 for elite)
 * opts.enemyPower: damage multiplier applied to enemy hits
 * opts.enemyHpMult: already baked into units.hpMult
 * opts.eliteTier: status resistance + boss DoT
 */
function battle(team, enemies, opts = {}) {
  const rng = opts.rng || mulberry32(1);
  const kind = opts.kind || 'elite';
  const slots = opts.slots ?? (kind === 'elite' ? 6 : 1);
  const enemyPower = opts.enemyPower ?? 1;
  const eliteTier = opts.eliteTier || 0;
  const resist = eliteTier ? C.elite.resist[eliteTier] ?? 1 : 1;
  const bossFight = kind === 'elite' || !!opts.boss;
  const ctx = damageContext(opts);
  const missPity = new WeakSet();
  const hitOpts = { weather: opts.weather, weatherDamage: opts.weatherDamage, night: opts.night, missPity };
  const allies = team.map(u => u);
  const foes = enemies.map(u => u);
  let rounds = 0;
  let damageDealt = 0;
  const enemyHp0 = foes.reduce((a, f) => a + f.max, 0);

  const aliveAllies = () => allies.filter(a => a.hp > 0);
  const aliveFoes = () => foes.filter(f => f.hp > 0);

  // Optional instrumentation (`opts.trackDamage`): direct and over-time damage
  // per participant. It allocates nothing when the flag is off.
  // Direct damage, burn/poison ticks and confusion self-damage are attributed
  // separately; `total` is their sum. The bundle's confusion self-hit never
  // passes through the attack path, so it is not direct damage.
  const emptyRow = () => ({ direct: 0, dot: 0, confusion: 0, actions: 0 });
  const tracker = opts.trackDamage ? { allies: new Map(), foes: new Map() } : null;
  const roleTracker = opts.trackRoles ? createRoleTracker() : null;
  if (roleTracker) for (const ally of allies) roleRowFor(roleTracker, ally);
  function credit(side, unit, amount, kind = 'direct') {
    if (!tracker || !(amount > 0)) return;
    const rows = tracker[side];
    let row = rows.get(unit);
    if (!row) { row = emptyRow(); rows.set(unit, row); }
    row[kind] += amount;
  }
  function bump(side, unit) {
    if (roleTracker) {
      const roleRow = roleTracker.rows.get(unit);
      if (roleRow) roleRow.actions++;
    }
    if (!tracker) return;
    const rows = tracker[side];
    let row = rows.get(unit);
    if (!row) { row = emptyRow(); rows.set(unit, row); }
    row.actions++;
  }
  function damageReport() {
    if (!tracker) return undefined;
    const rows = (side, list) => list.map(u => {
      const row = tracker[side].get(u) ?? emptyRow();
      return {
        id: u.id, direct: row.direct, dot: row.dot, confusion: row.confusion,
        total: row.direct + row.dot + row.confusion, actions: row.actions, max: u.max,
      };
    });
    return { allies: rows('allies', allies), foes: rows('foes', foes) };
  }
  function rolesReport() {
    if (!roleTracker) return undefined;
    return allies.map((u, index) => {
      const row = roleTracker.rows.get(u);
      return {
        id: u.id, index, max: u.max,
        physical: row.physical, special: row.special,
        poisonDot: row.poisonDot, burnDot: row.burnDot,
        blockedTurns: row.blockedTurns, paralysisBlocked: row.paralysisBlocked,
        sleepFreezeBlocked: row.sleepFreezeBlocked, confusion: row.confusion,
        roundsAlive: row.roundsAlive, absorbed: row.absorbed, actions: row.actions,
      };
    });
  }
  const finish = result => {
    if (roleTracker) result.roles = rolesReport();
    return result;
  };

  // Bundle `uo`/`za`: highest matchup score wins, the incumbent gets +0.1,
  // ties keep road (party) order because only a strictly greater score
  // replaces the current best.
  function pickAlly(incumbent = null) {
    const alive = aliveAllies();
    if (!alive.length) return null;
    if (slots >= 6) return alive[0];
    const foe = aliveFoes()[0];
    if (!foe) return alive[0];
    let best = null;
    let bestScore = -Infinity;
    for (const ally of alive) {
      let score = matchupScore(ally, foe, ctx);
      if (ally === incumbent) score += 0.1;
      if (score > bestScore) { bestScore = score; best = ally; }
    }
    return best;
  }

  let incumbent = null;
  while (rounds < C.maxRounds) {
    rounds++;
    for (const f of foes) if (f.lockCd > 0) f.lockCd--;
    const activeAllies = slots >= 6 ? aliveAllies() : [pickAlly(incumbent)].filter(Boolean);
    if (slots < 6 && activeAllies[0]) incumbent = activeAllies[0];
    const activeFoes = aliveFoes().slice(0, slots >= 6 ? foes.length : 1);
    if (!activeAllies.length || !activeFoes.length) break;
    if (roleTracker) {
      for (const ally of allies) if (ally.hp > 0) roleRowFor(roleTracker, ally).roundsAlive++;
    }

    const queue = [
      ...activeAllies.map(u => ({ side: 'ally', u, spe: u.st.spe * (u.status === 'paralysis' ? 0.25 : 1) })),
      ...activeFoes.map(u => ({ side: 'enemy', u, spe: u.st.spe * (u.status === 'paralysis' ? 0.25 : 1) })),
    ].sort((a, b) => b.spe - a.spe || rng() - 0.5);

    for (const q of queue) {
      const u = q.u;
      // The bundle ends the battle as soon as one side is down (`br`/`sr`): nobody
      // else acts, and burn or poison cannot change who won.
      if (!aliveFoes().length || !aliveAllies().length) break;
      if (u.hp <= 0) continue;
      let enraged = null;
      if (q.side === 'ally' && !activeAllies.includes(u)) continue;
      if (q.side === 'enemy' && !activeFoes.includes(u)) continue;
      const isAlly = q.side === 'ally';
      const hpBeforeStatus = u.hp;
      const blocked = statusBlock(u, rng);
      if (blocked === 'confusion' && hpBeforeStatus > u.hp) {
        credit(isAlly ? 'allies' : 'foes', u, hpBeforeStatus - u.hp, 'confusion');
        if (roleTracker) {
          const row = roleRowOfSource(roleTracker, roleTracker.confusionSource.get(u));
          if (row) row.confusion += hpBeforeStatus - u.hp;
        }
      } else if (blocked && roleTracker) {
        const info = roleTracker.statusSource.get(u);
        const row = info && info.status === blocked ? roleRowOfSource(roleTracker, info.source) : null;
        if (row) {
          row.blockedTurns++;
          if (blocked === 'paralysis') row.paralysisBlocked++;
          else if (blocked === 'sleep' || blocked === 'freeze') row.sleepFreezeBlocked++;
        }
      }
      if (!blocked) {
        if (isAlly) {
          const targets = aliveFoes();
          if (!targets.length) break;
          const target = targets.slice().sort((a, b) => {
            const ma = bestMove(u, a, ctx), mb = bestMove(u, b, ctx);
            const va = ma ? expectedDamage(u, a, ma, ctx) / Math.max(1, a.hp) : 0;
            const vb = mb ? expectedDamage(u, b, mb, ctx) / Math.max(1, b.hp) : 0;
            return vb - va;
          })[0];
          const key = chooseMove(u, target, 1, rng, ctx);
          if (key) {
            bump('allies', u);
            const before = target.hp;
            // Elite resistance belongs to the target: it only applies when the
            // elite boss is the one receiving the status.
            useMove(u, target, key, 1, rng, {
              eliteResist: target.rageMax ? resist : 1, ...hitOpts,
              ...(roleTracker ? { roleTracker } : {}),
            }, ctx);
            const dealt = before - target.hp;
            if (dealt > 0) {
              damageDealt += dealt;
              credit('foes', target, dealt, 'direct');
              if (roleTracker) {
                const row = roleTracker.rows.get(u);
                if (row && MOVES[key]?.cat === 'phys') row.physical += dealt;
                else if (row && MOVES[key]?.cat === 'spec') row.special += dealt;
              }
              if (bossFight && target.rageMax && target.hp > 0) enraged = target;
            }
          }
        } else {
          const targets = aliveAllies();
          if (!targets.length) break;
          const target = slots >= 6 ? targets[Math.floor(rng() * targets.length)] : activeAllies[0];
          const key = chooseMove(u, target, enemyPower, rng, ctx);
          if (key) {
            bump('foes', u);
            const hpBefore = target.hp;
            credit('allies', target, useMove(u, target, key, enemyPower, rng, hitOpts, ctx), 'direct');
            if (roleTracker) roleCreditAbsorbed(roleTracker, target, hpBefore - target.hp);
          }
        }
      }
      // The game ticks a unit's burn/poison right after its own action (`Gs` in
      // the action resolver), even when a status blocked that action; a unit
      // that fainted never ticks. Damage over time never feeds `Er`.
      if (u.hp > 0 && (isAlly ? aliveFoes() : aliveAllies()).length) {
        const dotStatus = u.status;
        const dot = tickDot(u, rng, !!u.rageMax, C.elite.hurt?.[eliteTier]);
        if (dot) {
          credit(isAlly ? 'allies' : 'foes', u, dot, 'dot');
          if (roleTracker && (dotStatus === 'burn' || dotStatus === 'poison')) {
            const info = roleTracker.statusSource.get(u);
            const row = info && info.status === dotStatus ? roleRowOfSource(roleTracker, info.source) : null;
            if (row) {
              if (dotStatus === 'poison') row.poisonDot += dot;
              else row.burnDot += dot;
            }
          }
        }
      }
      // Bundle `Co`: once per damaging ally action, after the attacker's own
      // burn/poison tick (`Go`); not per multi-hit impact nor for damage over time.
      if (enraged && aliveAllies().length) {
        bossRage(enraged, allies, {
          rng, kind, enemyPower, ...hitOpts,
          burstMove: opts.burstMove, counterMove: opts.counterMove,
          events: opts.events,
          ...(roleTracker ? { roleTracker } : {}),
        });
      }
    }

    // Damage over time is applied per action above (`Gs` in the bundle), not at
    // the end of the round.
    if (!aliveFoes().length) return finish({ win: true, rounds, hp: hpFrac(allies), dmg: damageDealt / Math.max(1, enemyHp0), damage: damageReport() });
    if (!aliveAllies().length) return finish({ win: false, rounds, hp: 0, dmg: damageDealt / Math.max(1, enemyHp0), damage: damageReport() });
  }

  // stall: compare remaining HP share
  const frac = hpFrac(allies), efrac = hpFrac(foes);
  const win = kind !== 'elite' && frac > efrac;
  return finish({ win, rounds, hp: frac, dmg: damageDealt / Math.max(1, enemyHp0), stall: true, damage: damageReport() });
}
function hpFrac(list) {
  const max = list.reduce((a, u) => a + u.max, 0);
  const cur = list.reduce((a, u) => a + Math.max(0, u.hp), 0);
  return max ? cur / max : 0;
}

// Only player stats are capped. Preserve the actual rank on saved teams.
// The d789 extraction predates the OVER field (bundle CONFIG.ELITE.OVER).
function combatRank(rank, opts) {
  const tier = opts.eliteTier;
  if (!['elite','league'].includes(opts.kind) || !tier || !(rank > tier)) return rank;
  const over = C.elite?.over ?? (GAME.build === 'd789542d2a' ? 0.1 : null);
  return over == null ? rank : tier + (rank - tier) * over;
}

function runMany(teamMons, makeEnemies, n, opts = {}) {
  let wins = 0, hp = 0, dmg = 0, rounds = 0;
  for (let i = 0; i < n; i++) {
    const rng = mulberry32(opts.seed ? opts.seed * 7919 + i * 104729 : 1 + i * 104729);
    const team = teamMons.map(m => unit(m.id, { ...m, rank: combatRank(m.rank, opts), zone: opts.kind === 'elite' }));
    const foes = makeEnemies();
    const r = battle(team, foes, { ...opts, rng });
    if (r.win) wins++;
    hp += r.hp; dmg += r.dmg; rounds += r.rounds;
  }
  return { win: wins / n, hp: hp / n, dmg: dmg / n, rounds: rounds / n };
}

  return {
    GAME, MOVES, SPECIES, byId, isLegend, mulberry32, movePower, minPower, moveAcc,
    statsOf, maxHp, statMultiplier: STATS.statMultiplier, shinyBonusOf, STAT_KEYS: STATS.STAT_KEYS,
    TASTE_STATS: STATS.TASTE_STATS, tasteKey, effectiveness, profile, unit,
    expectedDamage, battle, bossRage, mimic, combatRank, runMany, tasteBonus, tasteMult, usableMoves,
    // Bundle action-selection primitives (`Is`, `eo`, `So`). Exposed so tests and
    // the lab can pin the choice without replaying a whole battle.
    guaranteedKo, statusMoveFor, chooseMove, matchupScore,
  };
}
