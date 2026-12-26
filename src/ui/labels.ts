import { NIGHT_DAMAGE, WEATHER_DAMAGE } from '../engine/weather-rules.mjs';
import { raises } from '../core/natures.ts';
import type { Game, Nature, Phase, StatKey } from '../core/types.ts';

export const WEATHER: Record<string, string> = {
  none: 'Sin clima', sun: 'Sol', rain: 'Lluvia', storm: 'Tormenta', snow: 'Nieve', blizzard: 'Ventisca',
  fog: 'Niebla', gale: 'Vendaval', ash: 'Ceniza', breeze: 'Brisa', sand: 'Arena', psyche: 'Campo Psíquico',
};
export const WEATHER_OPTIONS = ['zone', ...Object.keys(WEATHER)];
export const PHASE: Record<Phase, string> = { morning: 'Mañana', day: 'Día', night: 'Noche' };
export const PHASE_HOURS: Record<Phase, string> = { morning: '8 a 10 h', day: '10 a 20 h', night: '20 a 8 h' };
export const STAGE = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];
export const STAT: Record<StatKey, string> = { hp: 'PS', atk: 'Ataque', def: 'Defensa', spa: 'At. Esp.', spd: 'Def. Esp.', spe: 'Velocidad' };
const SHORT: Record<StatKey, string> = { hp: 'PS', atk: 'Atq', def: 'Def', spa: 'AtE', spd: 'DfE', spe: 'Vel' };
/** Si no está a tope, dice cuánto sube: «↑ Ataque 9 %». */
const ups = (n: Nature, names: Record<StatKey, string>, before: string, join: string) =>
  raises(n).map(([k, v]) => `${before}${names[k]}${n.levels ? ` ${Math.round(v * 100)}\u00a0%` : ''}`).join(join);
const joined = (up: string, down: string) => (up ? `${up} ${down}` : down);
export const natureLabel = (n: Nature | null) => (n ? joined(ups(n, STAT, '↑ ', ' '), `↓ ${STAT[n.down]}`) : 'Neutra');
export const natureShort = (n: Nature | null) => (n ? joined(ups(n, SHORT, '↑', ' '), `↓${SHORT[n.down]}`) : 'Neutra');
/** Para lectores de pantalla y títulos. */
export const natureSpoken = (n: Nature | null) => (n ? `${raises(n).length ? `sube ${ups(n, STAT, '', ' y ')} y ` : ''}baja ${STAT[n.down]}` : 'neutra');
export const REGION: Record<string, string> = { kanto: 'Kanto', johto: 'Johto', hoenn: 'Hoenn', sinnoh: 'Sinnoh', unova: 'Teselia', kalos: 'Kalos' };

/** «Fuego ×1,1 · Agua ×0,9», o vacío si el clima no toca el daño. */
export function modifiers(game: Game, weather: string | null, phase: Phase, weatherDamage?: Record<string, number>): string {
  const total: Record<string, number> = { ...(weatherDamage ?? (weather ? WEATHER_DAMAGE[weather] : {})) };
  if (phase === 'night') for (const [k, v] of Object.entries(NIGHT_DAMAGE)) total[k] = (total[k] ?? 1) * v;
  return Object.entries(total).map(([k, v]) => `${game.types[k].name} ×${v.toLocaleString('es-ES', { maximumFractionDigits: 2 })}`).join(' · ');
}
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
