import kernelUrl from '../engine/kernel.wasm?url';
import { emptyRun, mergeRun } from './stats.ts';
import type { Conditions, Game, Member, RunStats } from './types.ts';

interface Task { team: Member[]; conditions: Conditions; from: number; trials: number; detail: boolean }
interface Job extends Task { id: number; resolve: (s: RunStats) => void; reject: (e: unknown) => void; signal?: AbortSignal }

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';
const aborted = () => new DOMException('Cancelado', 'AbortError');

/** El núcleo rápido. Si el navegador no puede con él, se juega con el motor en JS: tarda más y da lo mismo. */
const loadKernel = () => fetch(kernelUrl).then(async res => (res.ok ? WebAssembly.compile(await res.arrayBuffer()) : null)).catch(() => null);

/** Reparte tramos cortos entre varios Web Workers. Cancelar solo descarta lo que está en cola. */
export class SimPool {
  private idle: Worker[] = [];
  private queue: Job[] = [];
  private active = new Map<Worker, Job>();
  private nextId = 1;
  readonly size: number;

  constructor(game: Game) {
    this.size = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
    const kernel = loadKernel();
    for (let i = 0; i < this.size; i++) {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        const job = this.active.get(worker);
        this.active.delete(worker);
        this.idle.push(worker);
        if (job) data.error ? job.reject(new Error(data.error)) : job.resolve(data.stats);
        this.pump();
      };
      worker.onerror = event => {
        this.active.get(worker)?.reject(new Error(event.message || 'El motor no ha podido arrancar'));
        this.active.delete(worker);
      };
      void kernel.then(module => {
        worker.postMessage({ type: 'init', game, kernel: module });
        this.idle.push(worker);
        this.pump();
      });
    }
  }
  private pump() {
    while (this.idle.length && this.queue.length) {
      const job = this.queue.shift()!;
      if (job.signal?.aborted) { job.reject(aborted()); continue; }
      const worker = this.idle.pop()!;
      this.active.set(worker, job);
      const { id, team, conditions, from, trials, detail } = job;
      worker.postMessage({ type: 'run', id, team, conditions, from, trials, detail });
    }
  }
  private submit(task: Task, signal?: AbortSignal): Promise<RunStats> {
    return new Promise((resolve, reject) => {
      this.queue.push({ ...task, signal, id: this.nextId++, resolve, reject });
      this.pump();
    });
  }
  /** Simula varios equipos con las mismas semillas. `onProgress` recibe batallas hechas y totales. */
  async runTeams(teams: Member[][], conditions: Conditions, trials: number, {
    from = 0, detail = false, signal, onProgress,
  }: { from?: number; detail?: boolean; signal?: AbortSignal; onProgress?: (done: number, total: number, partial: RunStats[]) => void } = {}): Promise<RunStats[]> {
    const chunk = 500;
    const total = teams.length * trials;
    const results = teams.map(team => emptyRun(trials, detail ? team.length : 0));
    let done = 0;
    const jobs: Promise<void>[] = [];
    teams.forEach((team, t) => {
      for (let start = 0; start < trials; start += chunk) {
        const size = Math.min(chunk, trials - start);
        jobs.push(this.submit({ team, conditions, from: from + start, trials: size, detail }, signal).then(part => {
          if (signal?.aborted) throw aborted();
          mergeRun(results[t], part, start);
          done += size;
          onProgress?.(done, total, results);
        }));
      }
    });
    const settled = await Promise.allSettled(jobs);
    const failed = settled.find(s => s.status === 'rejected');
    if (failed) throw failed.reason;
    return results;
  }
}
