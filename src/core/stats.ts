import type { RunStats } from './types.ts';

export interface Interval { low: number; high: number }

/** IC95 de Wilson para una proporción. */
export function wilson(wins: number, trials: number, z = 1.959963984540054): Interval {
  if (!(trials > 0)) return { low: 0, high: 1 };
  const p = wins / trials;
  const z2 = z * z;
  const den = 1 + z2 / trials;
  const mid = (p + z2 / (2 * trials)) / den;
  const half = (z / den) * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials));
  return { low: Math.max(0, mid - half), high: Math.min(1, mid + half) };
}

/** Diferencia B − A sobre las mismas semillas, con IC95 de la media pareada. */
export function pairedDiff(a: Uint8Array, b: Uint8Array, z = 1.959963984540054): Interval & { mean: number; n: number } {
  const n = Math.min(a.length, b.length);
  if (n < 2) return { mean: 0, low: -1, high: 1, n };
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < n; i++) {
    const d = b[i] - a[i];
    sum += d;
    squares += d * d;
  }
  const mean = sum / n;
  const sd = Math.sqrt(Math.max(0, squares - n * mean * mean) / (n - 1));
  const half = (z * sd) / Math.sqrt(n);
  return { mean, low: mean - half, high: mean + half, n };
}

const emptyMember = () => ({
  dealt: 0, physical: 0, special: 0, dot: 0, taken: 0, survived: 0, blocked: 0, confusion: 0,
});
/** Acumulador en sumas (no medias): así los tramos se juntan en cualquier orden. */
export function emptyRun(trials: number, size: number): RunStats {
  return {
    trials: 0, wins: 0, damage: 0, rounds: 0, lossBins: Array(10).fill(0),
    winBits: new Uint8Array(trials), members: Array.from({ length: size }, emptyMember),
    acts: null,
  };
}
export function mergeRun(into: RunStats, part: RunStats, offset: number): void {
  into.trials += part.trials;
  into.wins += part.wins;
  into.damage += part.damage;
  into.rounds += part.rounds;
  part.lossBins.forEach((n, i) => { into.lossBins[i] += n; });
  if (part.acts) into.acts = into.acts ? into.acts.map((row, i) => row.map((n, k) => n + part.acts![i][k])) as [number[], number[]] : part.acts;
  into.winBits.set(part.winBits, offset);
  part.members.forEach((m, i) => {
    for (const key of Object.keys(m) as (keyof typeof m)[]) into.members[i][key] += m[key];
  });
}

export const pct = (x: number, digits = 1) =>
  `${(x * 100).toLocaleString('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`;
/** Tasa de victorias: nunca redondea a 0 % ni a 100 % si no es exacto. Muy cerca del 100 % da otro decimal. */
export function rate(x: number, digits = x > 0.998 && x < 1 ? 2 : 1): string {
  const step = 10 ** -(digits + 2);
  if (x > 0 && x < step / 2) return `<${pct(step, digits)}`;
  if (x < 1 && x > 1 - step / 2) return `>${pct(1 - step, digits)}`;
  return pct(x, x === 1 || x === 0 ? 0 : digits);
}
export const num = (x: number, digits = 0) =>
  x.toLocaleString('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: 'always' } as Intl.NumberFormatOptions);
export const pp = (x: number) =>
  `${x > 0 ? '+' : x < 0 ? '−' : ''}${num(Math.abs(x) * 100, 1)} pp`;
