// PokéCatch v0.6.332, CONFIG.WEATHER.TYPES, CONFIG.NIGHT_DAMAGE y WEATHER.damageMult.
// Las zonas con luna o noche propia activan el bono incluso durante el día.
// La hora del dispositivo no interviene en los combates de zona.
export function zoneNight(zone) {
  return !!(zone?.night || zone?.when === 'night' || zone?.moon);
}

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
  psyche: Object.freeze({ psychic: 1.1 }),
});

/** Bundle `CONFIG.NIGHT_DAMAGE`. Used only when the caller declares night. */
export const NIGHT_DAMAGE = Object.freeze({ ghost: 1.1, dark: 1.1 });

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * Multiplier applied to one damaging move type: weather table × night table.
 * Unknown/missing weather stays neutral (1); `night` defaults to false.
 */
export function weatherDamageMult(weather, type, night = false, weatherDamage = null) {
  // A raid table replaces the whole named weather table, including absent types.
  const table = weatherDamage ?? (typeof weather === 'string' && has(WEATHER_DAMAGE, weather)
    ? WEATHER_DAMAGE[weather]
    : null);
  const w = table && has(table, type) ? table[type] : 1;
  const n = night && has(NIGHT_DAMAGE, type) ? NIGHT_DAMAGE[type] : 1;
  return w * n;
}

export function weatherKey(ctx) {
  const wx = ctx?.weatherDamage ? JSON.stringify(ctx.weatherDamage) : (ctx?.weather ?? '');
  return ctx?.night ? wx + '|n' : wx;
}

export const WEATHER_RULES_SOURCE = Object.freeze({
  build: 'e2057e16bb',
  bundle: 'tools/raw/app.js',
  structures: Object.freeze([
    'CONFIG.WEATHER.TYPES[*].damage',
    'CONFIG.NIGHT_DAMAGE',
    'WEATHER.damageMult = (weatherDamage ?? weather) × night',
    'WEATHER.damageMult applies to damage, move selection and burst selection',
  ]),
});
