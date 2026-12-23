// Canonical battle weather rules, transcribed from the game bundle (build
// b5e3438c97 / c3fc96bd86, `tools/raw/app.js`). Single source of truth for
// `tools/sim/engine-core.mjs` (browser + Node battles) and the native
// Underground weather snapshot. No Node APIs: it is also bundled into the web.
//
// Provenance (verified in the bundle, never assumed):
//
//   CONFIG.WEATHER.TYPES = {
//     rain:     { damage: { water: 1.1, fire: .9 } },
//     storm:    { damage: { water: 1.1, electric: 1.1, fire: .9 } },
//     sun:      { damage: { fire: 1.1, water: .9 } },
//     fog:      { damage: { ghost: 1.1 } },
//     blizzard: { damage: { ice: 1.1, fire: .9 } },
//     gale:     { damage: { flying: 1.1 } },
//     sand/snow/ash/breeze: no damage table,
//   }
//   CONFIG.NIGHT_DAMAGE = { ghost: 1.1, dark: 1.1 }
//
//   a.WEATHER.damageMult = (node, type) =>
//     (node?.weatherDamage?.[type] ?? CONFIG.WEATHER.TYPES[current]?.damage?.[type] ?? 1) *
//     (DAYTIME.phase() === 'night' ? CONFIG.NIGHT_DAMAGE?.[type] ?? 1 : 1)
//
// `Ts` multiplies this factor into every hit next to STAB; the ally move
// choice `Mn` (`yn` in the bundle) includes it in the move score; the boss
// burst selection `ht` does not include it (damage still does). Night is
// optional in the Lab (`night` option): zones do not carry a day/night phase.

/** Bundle `CONFIG.WEATHER.TYPES[weather].damage`. Frozen, one entry per weather. */
export const WEATHER_DAMAGE = Object.freeze({
  rain: Object.freeze({ water: 1.1, fire: 0.9 }),
  storm: Object.freeze({ water: 1.1, electric: 1.1, fire: 0.9 }),
  sun: Object.freeze({ fire: 1.1, water: 0.9 }),
  sand: Object.freeze({}),
  snow: Object.freeze({}),
  ash: Object.freeze({}),
  fog: Object.freeze({ ghost: 1.1 }),
  blizzard: Object.freeze({ ice: 1.1, fire: 0.9 }),
  breeze: Object.freeze({}),
  gale: Object.freeze({ flying: 1.1 }),
});

/** Bundle `CONFIG.NIGHT_DAMAGE`. Used only when the caller declares night. */
export const NIGHT_DAMAGE = Object.freeze({ ghost: 1.1, dark: 1.1 });

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * Multiplier applied to one damaging move type: weather table × night table.
 * Unknown/missing weather stays neutral (1); `night` defaults to false.
 */
export function weatherDamageMult(weather, type, night = false) {
  const table = typeof weather === 'string' && has(WEATHER_DAMAGE, weather)
    ? WEATHER_DAMAGE[weather]
    : null;
  const w = table && has(table, type) ? table[type] : 1;
  const n = night && has(NIGHT_DAMAGE, type) ? NIGHT_DAMAGE[type] : 1;
  return w * n;
}

export const WEATHER_RULES_SOURCE = Object.freeze({
  build: 'b5e3438c97',
  bundle: 'tools/raw/app.js',
  structures: Object.freeze([
    'CONFIG.WEATHER.TYPES[*].damage',
    'CONFIG.NIGHT_DAMAGE',
    'a.WEATHER.damageMult = weather × night',
    'Ts damage and Mn ally choice include weather; ht burst selection does not',
  ]),
});
