import { createSimulator, type Simulator } from './simulator.ts';
import type { Conditions, Game, Member } from './types.ts';

export type WorkerIn =
  | { type: 'init'; game: Game; kernel: WebAssembly.Module | null }
  | { type: 'run'; id: number; team: Member[]; conditions: Conditions; from: number; trials: number; detail: boolean };

let simulator: Simulator | null = null;
self.onmessage = (event: MessageEvent<WorkerIn>) => {
  const msg = event.data;
  if (msg.type === 'init') {
    try {
      simulator = createSimulator(msg.game, msg.kernel ?? undefined);
    } catch {
      simulator = createSimulator(msg.game);
    }
    return;
  }
  try {
    const stats = simulator!.run(msg.team, msg.conditions, msg.from, msg.trials, msg.detail);
    self.postMessage({ id: msg.id, stats });
  } catch (error) {
    self.postMessage({ id: msg.id, error: String(error) });
  }
};
