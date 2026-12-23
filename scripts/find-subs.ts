// Busca con quién sustituir a cada Pokémon de los equipos publicados, midiendo siempre el equipo completo.
// Uso, después de data:measure: npm run data:subs -- --workers=6 [--bosses=73831,717] [--force]
// Guarda jefe a jefe en public/data/best-teams.json, así que se puede cortar y reanudar.
import fs from 'node:fs';
import path from 'node:path';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { ALL_NATURES, likelyNatures } from '../src/core/natures.ts';
import { bestTeamMembers } from '../src/core/share.ts';
import { createSimulator } from '../src/core/simulator.ts';
import { CLOSE, withSub } from '../src/core/subs.ts';
import { legalSwaps } from '../src/core/swaps.ts';
import type { BestTeam, Conditions, Game, Member, Nature, Sub, SubSlot } from '../src/core/types.ts';
import { kernelModule } from './kernel-file.ts';

const FILE = path.resolve(import.meta.dirname, '../public/data/best-teams.json');
const game: Game = JSON.parse(fs.readFileSync(path.join(path.dirname(FILE), 'game.json'), 'utf8'));
const dex = new Map(game.species.map(s => [s.id, s]));

if (!isMainThread) {
  const sim = createSimulator(game, kernelModule());
  parentPort!.on('message', (t: BestTeam) => {
    const c: Conditions = { bossId: t.bossId, stage: 6, phase: 'day', weather: 'zone' };
    const play = (team: Member[], from: number, trials: number) => sim.run(team, c, from, trials, false);
    const own = bestTeamMembers(t);
    // La decisión se toma con tiradas que no han servido para elegir. La cifra publicada son las de la web.
    const DECIDE = 50_000;
    const SHOW = t.measured!.trials;
    const base = play(own, 80_000_000, DECIDE).wins / DECIDE;
    const shown = t.measured!.wins / SHOW;
    const slots = own.map((_, slot): SubSlot => {
      type Option = { id: number; nature: Nature | null; sum: number; n: number };
      const teamOf = (o: { id: number; nature: Nature | null }) => withSub(t, slot, { ...o, wins: 0 });
      /** Juega y deja la mejor versión de cada uno. Con `one`, una sola forma por especie: si no, Arceus llena la final. */
      const pass = (options: Option[], from: number, trials: number, keep: number, one = true) => {
        for (const o of options) {
          const r = play(teamOf(o), from, trials);
          o.sum += r.wins + r.damage * 0.5 - r.rounds * 2e-4;
          o.n += trials;
        }
        const seen = new Set<number>();
        return options.sort((a, b) => b.sum / b.n - a.sum / a.n).filter(o => { const k = one ? dex.get(o.id)!.num : o.id; return !seen.has(k) && seen.add(k); }).slice(0, keep);
      };
      const start = (id: number, natures: readonly (Nature | null)[]) => natures.map(nature => ({ id, nature, sum: 0, n: 0 }));
      const ids = legalSwaps(own, t.bossId, dex, { slots: [slot], allowMega: true, allowLegend: true, bonus: 0.1 }).map(s => s.species.id);
      let left = pass(ids.flatMap(id => start(id, likelyNatures(sim, id, c).slice(0, 2))), 60_000_000, 150, 60, false);
      left = pass(left.flatMap(o => start(o.id, [null, ...likelyNatures(sim, o.id, c)])), 61_000_000, 400, 16);
      const all = left.flatMap(o => start(o.id, ALL_NATURES));
      left = pass(all, 62_000_000, 800, 6);
      // Con pocas tiradas se cuela una naturaleza que no es la mejor, y con eso basta para pasarse del medio punto.
      const top = (list: Option[], n: number) => left.flatMap(o => list.filter(x => x.id === o.id).sort((a, b) => b.sum / b.n - a.sum / a.n).slice(0, n));
      const ten = top(all, 10);
      left = pass(ten, 63_000_000, 3000, 5);
      left = pass(top(ten, 4), 64_000_000, 20_000, 5);
      const final = left.map(o => ({ o, wins: play(teamOf(o), 80_000_000, DECIDE).wins / DECIDE })).sort((a, b) => b.wins - a.wins)
        .map(({ o, wins }) => ({ wins, sub: { id: o.id, nature: o.nature, wins: play(teamOf(o), 0, SHOW).wins } as Sub }));
      const close = final.filter(x => x.wins > base - CLOSE && x.sub.wins / SHOW > shown - CLOSE);
      const picks = close.slice(0, 3);
      return picks.length
        ? { close: true, options: picks.map(x => x.sub).sort((a, b) => dex.get(a.id)!.name.localeCompare(dex.get(b.id)!.name, 'es')) }
        : { close: false, options: [final[0].sub] };
    });
    parentPort!.postMessage({ bossId: t.bossId, slots });
  });
} else {
  const opt = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
  const best = JSON.parse(fs.readFileSync(FILE, 'utf8')) as { teams: BestTeam[] };
  const wanted = opt('bosses')?.split(',').map(Number);
  const queue = best.teams.filter(t => (!wanted || wanted.includes(t.bossId)) && (process.argv.includes('--force') || !t.subs));
  if (queue.some(t => !t.measured)) throw new Error('Faltan equipos por medir: npm run data:measure');
  const total = queue.length;
  let done = 0;
  const name = (id: number) => dex.get(id)!.name;
  await Promise.all(Array.from({ length: Math.min(Number(opt('workers') ?? 4), total) }, () => new Promise<void>((ok, no) => {
    const worker = new Worker(new URL(import.meta.url));
    const next = () => { const t = queue.shift(); if (t) worker.postMessage(t); else { void worker.terminate(); ok(); } };
    worker.on('error', no);
    worker.on('message', ({ bossId, slots }: { bossId: number; slots: SubSlot[] }) => {
      const t = best.teams.find(x => x.bossId === bossId)!;
      t.subs = { trials: t.measured!.trials, slots };
      fs.writeFileSync(FILE, JSON.stringify(best));
      console.log(`[${++done}/${total}] ${name(bossId)} ${(t.measured!.wins / t.measured!.trials * 100).toFixed(2)}: ${slots.map((s, i) =>
        `${name(t.team[i])} ${s.close ? '≈' : '✖'} ${s.options.map(o => `${name(o.id)} ${(o.wins / t.subs!.trials * 100).toFixed(2)}`).join(', ')}`).join(' | ')}`);
      next();
    });
    next();
  })));
}
