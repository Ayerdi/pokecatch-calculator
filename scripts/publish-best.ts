// Pasa a la web lo que han encontrado `npm run data:search`, `data:search -- --goal=fast` y `--goal=short`.
// Después hay que medir cada equipo con las tiradas de la calculadora: npm run data:measure
// Uso: npm run data:publish-best [-- --goal=fast] [--bosses=386,38601]   (publica solo esa búsqueda o esos jefes)
import fs from 'node:fs';
import path from 'node:path';
import { FASTER, fightTime } from '../src/core/clock.ts';
import { teamIssues } from '../src/core/legality.ts';
import { bestTeamMembers } from '../src/core/share.ts';
import { createSimulator } from '../src/core/simulator.ts';
import { CLOSE, fastOf } from '../src/core/subs.ts';
import type { BestTeam, Game } from '../src/core/types.ts';
import { kernelModule } from './kernel-file.ts';
import { dataSha, outDir, SEARCH_METHOD, type Found, type Goal } from './search-best.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const file = path.join(ROOT, 'public/data/best-teams.json');
const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));
const game: Game = read(path.join(ROOT, 'public/data/game.json'));
const dex = new Map(game.species.map(s => [s.id, s]));
const best = read(file) as { engineSha256: string; teams: BestTeam[] };
const sha = dataSha();
const same = (a: Pick<BestTeam, 'team' | 'natures'>, b: Pick<BestTeam, 'team' | 'natures'>) => JSON.stringify([a.team, a.natures]) === JSON.stringify([b.team, b.natures]);
const only = process.argv.find(a => a.startsWith('--goal='))?.slice(7);
const bosses = process.argv.find(a => a.startsWith('--bosses='))?.slice(9).split(',').map(Number);
function found(goal: Goal, bossId: number): Found | null {
  if ((only && only !== goal) || (bosses && !bosses.includes(bossId))) return null;
  const source = path.join(outDir(goal), `${bossId}.json`);
  if (!fs.existsSync(source)) return null;
  const f: Found = read(source);
  if (f.engineSha256 !== sha || f.method !== SEARCH_METHOD) throw new Error(`Búsqueda de otra versión: ${bossId}`);
  return f;
}
/** Lo encontrado, con la medición anterior si el equipo no ha cambiado. */
function entry(f: Found, bossId: number, old?: Pick<BestTeam, 'team' | 'natures' | 'measured'> | null, short = false) {
  const { ms: _, ...validation } = f.validation;
  const team = {
    team: f.team, natures: f.natures,
    search: { ...validation, candidates: f.candidates, battles: f.battles, starts: f.starts.filter(s => s.from !== 'repaso').length },
  };
  const issues = teamIssues(bestTeamMembers({ bossId, measured: null, ...team }), bossId, dex);
  if (f.team.length !== 6 && !short) issues.push('No son seis.');
  if (issues.length) throw new Error(`${bossId}: ${issues.join(' ')}`);
  return { ...team, measured: old && same(old, team) ? old.measured : null };
}
const count = { safe: 0, fast: 0, short: 0 };
const sim = createSimulator(game, kernelModule());
/** Tiempo por victoria a ×3 en las mismas tiradas que la validación de las búsquedas. */
function play(t: BestTeam) {
  const r = sim.run(bestTeamMembers(t), { bossId: t.bossId, stage: 6, phase: 'day', weather: 'zone' }, 50_000_000, 100_000, false);
  return { time: fightTime(r, 3)?.perWin ?? Infinity, wins: r.wins / r.trials };
}
const pace = (t: BestTeam) => play(t).time;
best.teams = best.teams.map(old => {
  if (bosses && !bosses.includes(old.bossId)) return old;
  const f = found('safe', old.bossId);
  let next: BestTeam = old;
  if (f) {
    const team = entry(f, old.bossId, old);
    next = { bossId: old.bossId, ...team, subs: same(old, team) ? old.subs : null, fast: old.fast };
    count.safe++;
  }
  const quick = found('fast', old.bossId);
  if (quick) {
    const fast = entry(quick, old.bossId, old.fast);
    const worth = pace({ bossId: old.bossId, ...fast }) < pace(next) * (1 - FASTER);
    if (worth) count.fast++;
    next = { ...next, fast: worth ? fast : null };
  }
  // Con cinco o cuatro basta con que ahorre un segundo y gane casi lo mismo: es uno menos que subir.
  const few = found('short', old.bossId);
  if (!few) return next;
  const fast = entry(few, old.bossId, old.fast, true);
  const [short, six] = [{ bossId: old.bossId, ...fast }, fastOf(next)].map(t => play(t));
  if (six.time - short.time < 1000 || six.wins - short.wins > CLOSE) return next;
  count.short++;
  return { ...next, fast };
});
fs.writeFileSync(file, JSON.stringify(best));
console.log(`${count.safe} de ${best.teams.length} jefes con búsqueda y ${count.fast} con un equipo claramente más rápido, y ${count.short} con menos de seis. Ahora: npm run data:measure`);
