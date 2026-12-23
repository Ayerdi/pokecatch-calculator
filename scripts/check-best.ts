// Pulsa los botones de la calculadora sobre cada equipo publicado: «Recomiéndame un cambio» y «Buscar naturalezas».
// Si alguno encuentra algo mejor, el equipo publicado no era el mejor y hay que volver a buscar desde ahí.
// Uso: npm run data:check-best -- --workers=6 [--bosses=73831,717]
// Lo que encuentra queda en .search/better.json, que sirve de punto de partida:
//   npm run data:search -- --force --bosses=… --seeds=.search/better.json
import fs from 'node:fs';
import path from 'node:path';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { clearDiff, searchNatures, searchSwaps, type Runner } from '../src/core/search.ts';
import { bestTeamMembers } from '../src/core/share.ts';
import { createSimulator } from '../src/core/simulator.ts';
import { pp, rate } from '../src/core/stats.ts';
import { legalSwaps } from '../src/core/swaps.ts';
import type { BestTeam, Conditions, Game, Member } from '../src/core/types.ts';
import { kernelModule } from './kernel-file.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
interface Better { by: string; team: Member[]; before: number; after: number; mean: number }

if (!isMainThread) {
  const game: Game = read('public/data/game.json');
  const dex = new Map(game.species.map(s => [s.id, s]));
  const sim = createSimulator(game, kernelModule());
  parentPort!.on('message', async (t: BestTeam) => {
    const conditions: Conditions = { bossId: t.bossId, stage: 6, phase: 'day', weather: 'zone' };
    const team = bestTeamMembers(t);
    const run: Runner = async (teams, trials, from) => teams.map(x => sim.run(x, conditions, from, trials, false));
    const swaps = legalSwaps(team, t.bossId, dex, { slots: [0, 1, 2, 3, 4, 5], allowMega: true, allowLegend: true, bonus: 0.1 });
    const better: Better[] = [];
    let closest = -1;
    for (const natures of [true, false]) {
      const { base, rows } = await searchSwaps({ team, swaps, conditions, sim, natures, run });
      const d = clearDiff(base, rows[0].run);
      closest = Math.max(closest, d.mean);
      if (d.low > 0) better.push({ by: natures ? 'cambio con naturaleza' : 'cambio', team: rows[0].swap.team, before: base.wins / base.trials, after: rows[0].run.wins / base.trials, mean: d.mean });
    }
    const tuned = await searchNatures({ team, run });
    const d = clearDiff(tuned.base, tuned.run);
    if (d.low > 0) better.push({ by: 'naturalezas', team: tuned.team, before: tuned.base.wins / tuned.base.trials, after: tuned.run.wins / tuned.run.trials, mean: d.mean });
    parentPort!.postMessage({ bossId: t.bossId, better, closest, swaps: swaps.length });
  });
} else {
  const opt = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
  const wanted = opt('bosses')?.split(',').map(Number);
  const queue = (read('public/data/best-teams.json').teams as BestTeam[]).filter(t => !wanted || wanted.includes(t.bossId));
  const total = queue.length;
  const name = new Map((read('public/data/game.json') as Game).species.map(s => [s.id, s.name]));
  const found: Record<string, { team: number[]; natures: Member['nature'][] }[]> = {};
  await Promise.all(Array.from({ length: Math.min(Number(opt('workers') ?? 4), total) }, () => new Promise<void>((ok, no) => {
    const worker = new Worker(new URL(import.meta.url));
    const next = () => { const t = queue.shift(); if (t) worker.postMessage(t); else { void worker.terminate(); ok(); } };
    worker.on('error', no);
    worker.on('message', ({ bossId, better, closest, swaps }: { bossId: number; better: Better[]; closest: number; swaps: number }) => {
      if (better.length) found[bossId] = better.map(b => ({ team: b.team.map(m => m.id), natures: b.team.map(m => m.nature) }));
      console.log(better.length ? '✖' : '✔', name.get(bossId), better.length
        ? better.map(b => `${b.by}: ${rate(b.before)} a ${rate(b.after)} (${pp(b.mean)}), ${b.team.map(m => name.get(m.id)).join(', ')}`).join(' | ')
        : `nada mejor en ${swaps} cambios; el que más se acerca, ${pp(closest)}`);
      next();
    });
    next();
  })));
  fs.mkdirSync(path.join(ROOT, '.search'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, '.search/better.json'), JSON.stringify(found));
  const bad = Object.keys(found);
  console.log(bad.length ? `${bad.length} de ${total} se pueden mejorar: ${bad.join(',')}` : `Los ${total} equipos aguantan`);
  process.exitCode = bad.length ? 1 : 0;
}
