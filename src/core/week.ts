// Deoxys cambia de forma cada lunes, a las 00:00 UTC. Misma cuenta que el juego: semanas desde 1970, por turnos.
import type { Boss } from './types.ts';

const DAY = 864e5;
export function formOfWeek(forms: readonly number[], now: number): number {
  const day = Math.floor(now / DAY);
  // El 1 de enero de 1970 fue jueves: tres días después del lunes.
  const monday = day - (day + 3) % 7;
  return forms[Math.floor(monday / 7) % forms.length];
}
/** Jefes sin etapas que elegir: van siempre en la VI. */
export const oneStage = (boss: Boss) => boss.set === 'mega' || !!boss.shinyOnly;
/** ¿Es la forma que sale ahora? null si el jefe no cambia. */
export const isOut = (boss: Boss, now = Date.now()) => (boss.weekly ? formOfWeek(boss.weekly, now) === boss.id : null);
