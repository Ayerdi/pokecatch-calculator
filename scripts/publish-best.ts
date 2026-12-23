// Pasa a la web lo que ha encontrado `npm run data:search` y mide cada equipo con las tiradas de la calculadora.
// Uso: npm run data:publish-best
import fs from 'node:fs';
import path from 'node:path';
import { teamIssues } from '../src/core/legality.ts';
import { bestTeamMembers } from '../src/core/share.ts';
import type { BestTeam, Game } from '../src/core/types.ts';
import { dataSha, SEARCH_METHOD, type Found } from './search-best.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const file = path.join(ROOT, 'public/data/best-teams.json');
const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));
const game: Game = read(path.join(ROOT, 'public/data/game.json'));
const dex = new Map(game.species.map(s => [s.id, s]));
const best = read(file) as { engineSha256: string; teams: BestTeam[] };
let count = 0;
best.teams = best.teams.map(old => {
  const source = path.join(ROOT, '.search', `${old.bossId}.json`);
  if (!fs.existsSync(source)) return old;
  const f: Found = read(source);
  if (f.engineSha256 !== dataSha() || f.method !== SEARCH_METHOD) throw new Error(`Búsqueda de otra versión: ${old.bossId}`);
  const team: BestTeam = {
    bossId: old.bossId, team: f.team, natures: f.natures, measured: null,
    search: { ...f.validation, candidates: f.candidates, battles: f.battles, starts: f.starts.filter(s => s.from !== 'repaso').length },
  };
  const issues = teamIssues(bestTeamMembers(team), old.bossId, dex);
  if (issues.length) throw new Error(`${old.bossId}: ${issues.join(' ')}`);
  count++;
  const same = JSON.stringify([old.team, old.natures]) === JSON.stringify([team.team, team.natures]);
  return { ...team, measured: same ? old.measured : null, subs: same ? old.subs : null };
});
fs.writeFileSync(file, JSON.stringify(best));
console.log(`${count} de ${best.teams.length} jefes con búsqueda. Ahora: npm run data:measure`);
