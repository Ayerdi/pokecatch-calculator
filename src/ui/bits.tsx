import { useEffect, useRef, type ReactNode } from 'react';
import type { Goal } from '../core/my-team.ts';
import type { RunStats } from '../core/types.ts';

export function Dialog({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
    el.querySelector<HTMLElement>('input.search')?.focus();
    document.documentElement.classList.add('has-dialog');
    return () => document.documentElement.classList.remove('has-dialog');
  }, []);
  return (
    <dialog
      ref={ref} className={`dialog ${className}`} aria-label={title} onClose={onClose}
      onMouseDown={e => { if (e.target === ref.current) ref.current?.close(); }}
    >
      <div className="dialog-body">
        <header className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="btn-quiet" onClick={() => ref.current?.close()}>Cerrar</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

const GOALS = [['safe', 'Más seguro'], ['fast', 'Más rápido']] as const;
export function GoalPicker({ goal, onGoal }: { goal: Goal; onGoal: (g: Goal) => void }) {
  return (
    <div className="segmented" role="group" aria-label="Qué equipo prefieres">
      {GOALS.map(([k, label]) => <button key={k} type="button" aria-pressed={goal === k} onClick={() => onGoal(k)}>{label}</button>)}
    </div>
  );
}
export interface Tally { wins: number; close: number }
/** Reparte 100 marcas: victorias, derrotas con el jefe por debajo del 10 % de vida y el resto. */
export function tally(run: RunStats | null): Tally | null {
  if (!run?.trials) return null;
  let wins = Math.round((run.wins / run.trials) * 100);
  if (run.wins && !wins) wins = 1;
  if (run.wins < run.trials && wins === 100) wins = 99;
  return { wins, close: Math.min(100 - wins, Math.round((run.lossBins[0] / run.trials) * 100)) };
}
export function Marks({ run }: { run: RunStats | null }) {
  const t = tally(run);
  const label = t ? `De cada 100 combates, ganas ${t.wins}. En ${t.close} pierdes con el jefe por debajo del 10 % de vida.` : 'Aún no hay resultado.';
  return (
    <svg className="marks" viewBox="0 0 200 200" role="img" aria-label={label}>
      {Array.from({ length: 100 }, (_, i) => {
        const x = 10 + (i % 10) * 20;
        const y = 10 + Math.floor(i / 10) * 20;
        const kind = !t ? 'idle' : i < t.wins ? 'win' : i < t.wins + t.close ? 'close' : 'loss';
        return (
          <g key={i} className={`mark mark-${kind}`}>
            <circle cx={x} cy={y} r={kind === 'win' ? 7.2 : 6.4} />
            {kind === 'close' && <circle className="mark-core" cx={x} cy={y} r="2.6" />}
          </g>
        );
      })}
    </svg>
  );
}
export function Progress({ value, label }: { value: number; label: string }) {
  return (
    <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <i style={{ transform: `scaleX(${value})` }} />
    </div>
  );
}
