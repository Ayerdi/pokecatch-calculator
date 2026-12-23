// Cuánto dura un combate en el juego. El reloj del juego avanza con las animaciones, no por turnos: cada acción
// tarda lo suyo. Los milisegundos están cronometrados con el juego en pantalla (build 75de28d93c), a cada velocidad:
// 263 acciones a ×3 y 119 a ×1. Cada ataque tiene su animación, así que un combate suelto puede irse un 10 %.
import type { BestTeam, RunStats } from './types.ts';

/** Mismo orden que las constantes de `native/src/lib.rs`. */
export const ACTS = ['hit', 'miss', 'give', 'foeHit', 'foeMiss', 'stuck', 'counter', 'burst', 'tick', 'fall'] as const;
/** Las dos velocidades del juego. */
export type Speed = 1 | 3;
export const SPEEDS: readonly Speed[] = [3, 1];
const MS: Record<Speed, Record<(typeof ACTS)[number], number>> = {
  1: { hit: 1700, miss: 1430, give: 2800, foeHit: 1750, foeMiss: 1300, stuck: 1950, counter: 1130, burst: 4300, tick: 900, fall: 400 },
  3: { hit: 790, miss: 600, give: 1400, foeHit: 770, foeMiss: 530, stuck: 650, counter: 490, burst: 2270, tick: 500, fall: 150 },
};
/** La presentación del jefe dura de 10 a 20 segundos, y el historial del juego nunca le apunta más de 10. */
export const INTRO_MS = 10_000;

/** Milisegundos de unas acciones, sin la presentación. */
export const actsMs = (acts: readonly number[], speed: Speed) => ACTS.reduce((sum, k, i) => sum + (acts[i] ?? 0) * MS[speed][k], 0);

export interface FightTime {
  /** Un combate ganado, de media. */
  win: number;
  /** Lo que cuesta cada victoria si repites hasta ganar: incluye los combates perdidos. */
  perWin: number;
}
export function fightTime(run: Pick<RunStats, 'acts' | 'wins' | 'trials'>, speed: Speed): FightTime | null {
  if (!run.acts || !run.wins) return null;
  const [lost, won] = run.acts.map(a => actsMs(a, speed));
  return { win: INTRO_MS + won / run.wins, perWin: (INTRO_MS * run.trials + won + lost) / run.wins };
}

/** Tiempos de un equipo publicado. */
export function teamTime(m: NonNullable<BestTeam['measured']>, speed: Speed): FightTime | null {
  if (!m.acts || !m.wins) return null;
  return { win: INTRO_MS + actsMs(m.acts.win, speed), perWin: (INTRO_MS * m.trials) / m.wins + actsMs(m.acts.all, speed) };
}
/** Con menos ahorro que esto no se puede asegurar que un equipo sea más rápido: los tiempos son aproximados. */
export const FASTER = 0.08;

/** «45 s», «2 min 5 s», «1 h 20 min». */
export function clock(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
  const min = Math.round(s / 60);
  const h = Math.floor(min / 60);
  return `${h.toLocaleString('es-ES')} h${min % 60 && h < 100 ? ` ${min % 60} min` : ''}`;
}
