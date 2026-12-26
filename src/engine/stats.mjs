// Canonical effective-stat rules for PokéCatch Lab.
//
// One formula for every surface that needs a Pokémon's battle stats:
//   - the mon sheet (app/src/lib.ts -> pages2.tsx)
//   - the local Elite/League engine (tools/sim/engine-core.mjs)
//   - any script that reads stats from data/game.json
//
// The base game formula is:
//   HP    = floor((floor(2 * base.hp * level / 100) + level + 10) * mult)
//   other = floor((floor(2 * base[k]  * level / 100) + 5)       * mult * tasteMult)
// where mult = shiny * rank * statMult.
//
// Battle-only configuration is explicit and never leaks into the base data:
//   - level, shiny, rank and statMult are shared by sheet and engines;
//   - taste (likes/dislikes) only changes the five non-HP stats;
//   - ban (move vetoes) never changes stats: the engine filters moves instead.
//
// No Node APIs: the browser imports this module directly.
export const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
export const TASTE_STATS = ['atk', 'def', 'spa', 'spd', 'spe'];

const DEFAULT_TASTE = { MAX: 25, CAP: 0.2, LIN: 0.4, DIS0: 0.2 };

export function createStats(GAME) {
  const C = GAME.config || {};
  const RANK_STAT = GAME.underground?.rankStat ?? 1;
  const DEX = new Map((GAME.species || []).map(s => [s.id, s]));
  const TASTE = C.tastes || DEFAULT_TASTE;

  // Same curve the game uses for a Pokébloc: effort 0..MAX maps to 0..CAP.
  function tasteBonus(effort) {
    const v = Math.min(Math.max(+effort || 0, 0), TASTE.MAX) / TASTE.MAX;
    return TASTE.CAP * ((1 - TASTE.LIN) * (1 - (1 - v) ** 2) + TASTE.LIN * v);
  }
  // A taste boosts its liked stats and cuts one disliked stat; HP is untouched.
  function tasteMult(taste, stat) {
    if (!taste || !TASTE_STATS.includes(stat)) return 1;
    return 1 + tasteBonus(taste.up?.[stat] || 0) - (stat === taste.h ? TASTE.DIS0 : 0);
  }

  function tasteKey(taste) {
    if (!taste?.h) return '';
    const up = TASTE_STATS
      .filter(k => (taste.up?.[k] || 0) > 0)
      .map(k => `${k}:${Math.round(taste.up[k] * 1e6) / 1e6}`)
      .join(',');
    return `${taste.h}>${up}`;
  }

  // Shiny, underground rank and scenario multipliers multiply together.
  // `statMult` is the only per-scenario knob (guards, gyms, elite).
  //
  // The game's shiny bonus is the explicit Shinydex bonus of the region when
  // the caller knows it (0..SHINY_DEX.MAX), and the flat SHINY_STAT_BONUS
  // otherwise. `shinyBonus` is that explicit value: 0 is a real value, so it is
  // only read when finite. We never infer Shinydex progress from the roster.
  function shinyBonusOf(mon = {}) {
    if (!mon.shiny) return 0;
    if (Number.isFinite(mon.shinyBonus)) return mon.shinyBonus;
    if (Number.isFinite(mon.sb) && mon.sb >= 0) return mon.sb / 100;
    return C.shinyStatBonus || 0;
  }

  function statMultiplier(mon = {}) {
    return (1 + shinyBonusOf(mon)) *
      (mon.statMult || 1) *
      RANK_STAT ** (mon.rank || 0);
  }

  function statsOf(mon = {}) {
    const base = DEX.get(mon.id)?.stats;
    if (!base) throw new Error('unknown species ' + mon.id);
    const level = mon.level ?? C.maxLevel ?? 100;
    const mul = statMultiplier(mon);
    const f = k => Math.floor((Math.floor(2 * base[k] * level / 100) + 5) * mul * tasteMult(mon.taste, k));
    return {
      hp: Math.floor((Math.floor(2 * base.hp * level / 100) + level + 10) * mul),
      atk: f('atk'), def: f('def'), spa: f('spa'), spd: f('spd'), spe: f('spe'),
    };
  }

  // HP the battle engine actually gives a unit: level scale * global boost
  // (removed inside legendary zones) * per-unit multiplier.
  function maxHp(mon = {}, zone = false) {
    const st = statsOf(mon);
    const level = mon.level ?? C.maxLevel ?? 100;
    const scale = Math.min(C.hpLevelMax, 1 + C.hpLevelScale * level / 100);
    return Math.floor(st.hp * scale * (zone ? 1 : C.hpBoost) * (mon.hpMult || 1));
  }

  return {
    STAT_KEYS, TASTE_STATS, tasteBonus, tasteMult, tasteKey, statMultiplier, statsOf, maxHp,
    shinyBonusOf,
    hasSpecies: id => DEX.has(id),
  };
}
