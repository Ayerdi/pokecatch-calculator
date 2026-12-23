// Mide los equipos publicados con el motor de esta calculadora, para que la cifra de
// «Mejores equipos» sea la misma que sale al cargarlos. Uso: npm run data:measure -- 10000 4
import fs from 'node:fs';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { kernelModule } from './kernel-file.ts';
import { createSimulator } from '../src/core/simulator.ts';
import { newMember } from '../src/core/share.ts';

const DATA = path.resolve(import.meta.dirname, '../public/data');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));

if (!isMainThread) {
  const sim = createSimulator(read('game.json'), kernelModule());
  parentPort!.on('message', ({ bossId, team, natures, kind }) => {
    const r = sim.run(team.map((id: number, i: number) => ({ ...newMember(id), nature: natures?.[i] ?? null })), { bossId, stage: 6, phase: 'day', weather: 'zone' }, 0, workerData.trials, false);
    const perWin = (acts: number[]) => acts.map(n => Math.round(n / Math.max(1, r.wins) * 100) / 100);
    parentPort!.postMessage({ bossId, kind, measured: { wins: r.wins, trials: r.trials, damage: r.damage / r.trials, rounds: r.rounds / r.trials, acts: { win: perWin(r.acts![1]), all: perWin(r.acts![1].map((n, i) => n + r.acts![0][i])) } } });
  });
} else {
  const trials = Number(process.argv[2] ?? 10000);
  const workers = Number(process.argv[3] ?? 4);
  const best = read('best-teams.json');
  // El más seguro y, si lo hay, el más rápido.
  const queue = best.teams.flatMap((t: any) => [{ ...t, kind: 'safe' }, ...(t.fast ? [{ ...t.fast, bossId: t.bossId, kind: 'fast' }] : [])])
    .filter((t: any) => t.measured?.trials !== trials || !t.measured.acts);
  let left = queue.length;
  if (!left) console.log('Todo medido ya.');
  for (let i = 0; i < Math.min(workers, left); i++) {
    const worker = new Worker(new URL(import.meta.url), { workerData: { trials } });
    const next = () => { const t = queue.shift(); t ? worker.postMessage(t) : worker.terminate(); };
    worker.on('message', ({ bossId, kind, measured }) => {
      const t = best.teams.find((x: any) => x.bossId === bossId);
      (kind === 'fast' ? t.fast : t).measured = measured;
      fs.writeFileSync(path.join(DATA, 'best-teams.json'), JSON.stringify(best));
      console.log(bossId, kind, (measured.wins / trials * 100).toFixed(2), `(quedan ${--left})`);
      next();
    });
    next();
  }
}
