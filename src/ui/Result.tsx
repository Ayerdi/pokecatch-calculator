import type { Dex } from '../core/legality.ts';
import type { Conditions, Member, RunStats } from '../core/types.ts';
import { clock, fightTime } from '../core/clock.ts';
import { num, pct, rate, wilson } from '../core/stats.ts';
import { Art } from './art.tsx';
import { Marks, Progress, tally } from './bits.tsx';

export interface Outcome { team: Member[]; conditions: Conditions; run: RunStats; key: string }
export const DEFAULT_TRIALS = 10000;
export const TRIALS = [1000, DEFAULT_TRIALS, 100000];

export function ResultPanel({ outcome, live, stale, busy, progress, blocked, error, onRun, onCancel, onPoster, onLink, onAdvice, copied, examined }: {
  outcome: Outcome | null; live: RunStats | null; stale: boolean; busy: boolean; progress: number; blocked: boolean; error: string | null;
  onRun: (n: number) => void; onCancel: () => void; onPoster: () => void; onLink: () => void; onAdvice: () => void; copied: boolean;
  /** ¿Ha aprobado este jefe el examen contra el código del juego, con la versión que se juega ahora? */
  examined: boolean;
}) {
  const run = live ?? outcome?.run ?? null;
  const ci = run?.trials ? wilson(run.wins, run.trials) : null;
  const t = tally(run);
  const fast = run && fightTime(run, 3);
  const slow = run && fightTime(run, 1);
  const old = stale && !busy && !!outcome;
  return (
    <section className="result" aria-labelledby="result-title" aria-busy={busy}>
      <h2 id="result-title">Victorias</h2>
      <div className={old ? 'result-main is-old' : 'result-main'}>
        <p className="big-rate" aria-live={busy ? 'off' : 'polite'}>{run?.trials ? rate(run.wins / run.trials) : '—'}</p>
        <p className="ci">
          {ci && run ? <>Entre {rate(ci.low)} y {rate(ci.high)} (IC95), {num(run.trials)} combates</> : 'Completa el equipo y simula.'}
        </p>
        {!examined && <p className="hint hint-warn">Cifra sin comprobar: aún no hemos comparado a este jefe con la versión actual del juego.</p>}
        <Marks run={run} />
        {t && (
          <ul className="legend">
            <li><i className="key key-win" />Ganas <b>{t.wins}</b></li>
            <li><i className="key key-close" />Casi <b>{t.close}</b></li>
            <li><i className="key key-loss" />Lejos <b>{100 - t.wins - t.close}</b></li>
          </ul>
        )}
        {t && <p className="hint">De cada 100 combates. «Casi» es perder con el jefe por debajo del 10 % de vida.</p>}
        <dl className="facts">
          <div><dt>Daño medio al jefe</dt><dd>{run?.trials ? pct(run.damage / run.trials) : '—'}</dd></div>
          <div><dt>Rondas de media</dt><dd>{run?.trials ? num(run.rounds / run.trials, 1) : '—'}</dd></div>
          {fast && slow && <>
            <div><dt>Tiempo en ganar, a ×3</dt><dd>{clock(fast.win)}</dd></div>
            <div><dt>Tiempo en ganar, a ×1</dt><dd>{clock(slow.win)}</dd></div>
          </>}
        </dl>
        {fast && slow && run.wins / run.trials < 0.95 && (
          <p className="hint">Media de los combates que ganas. Contando los que pierdes, cada victoria te cuesta {clock(fast.perWin)} a ×3 y {clock(slow.perWin)} a ×1.</p>
        )}
      </div>
      {old && <p className="hint hint-warn" role="status">Has cambiado algo. Vuelve a simular para actualizar la cifra.</p>}
      {error && <p className="hint hint-warn" role="alert">{error}</p>}
      {busy ? (
        <div className="running">
          <Progress value={progress} label="Progreso de la simulación" />
          <button type="button" className="btn" onClick={onCancel}>Cancelar</button>
        </div>
      ) : (
        <div className="run-buttons" role="group" aria-label="Simular">
          {TRIALS.map(n => (
            <button key={n} type="button" className={n === DEFAULT_TRIALS ? 'btn btn-main' : 'btn'} disabled={blocked} onClick={() => onRun(n)}>
              {n === DEFAULT_TRIALS ? <>Simular <b>{num(n)}</b></> : num(n)}
            </button>
          ))}
        </div>
      )}
      <button type="button" className="btn advice-button" disabled={blocked || busy} onClick={onAdvice}>Recomiéndame un cambio</button>
      <div className="share-buttons">
        <button type="button" className="btn" disabled={!outcome || stale || busy} onClick={onPoster}>Crear tarjeta</button>
        <button type="button" className="btn" onClick={onLink}>{copied ? 'Enlace copiado' : 'Copiar enlace'}</button>
      </div>
    </section>
  );
}

export function Breakdown({ outcome, dex, bossHp }: { outcome: Outcome; dex: Dex; bossHp: number }) {
  const { run, team } = outcome;
  const n = run.trials;
  const total = run.members.reduce((a, m) => a + m.dealt, 0) || 1;
  const top = Math.max(...run.members.map(m => m.dealt), 1);
  return (
    <section className="panel" aria-labelledby="breakdown-title">
      <div className="section-head"><h2 id="breakdown-title">Qué hace cada uno</h2></div>
      <div className="table-wrap" tabIndex={0} role="region" aria-labelledby="breakdown-title">
        <table className="breakdown">
          <thead><tr>
            <th scope="col">Pokémon</th><th scope="col">Parte del daño</th><th scope="col">Daño</th>
            <th scope="col">Recibe</th><th scope="col">Sigue en pie</th><th scope="col">Por estados</th><th scope="col">Turnos que quita</th>
          </tr></thead>
          <tbody>
            {team.map((m, i) => {
              const s = dex.get(m.id)!;
              const row = run.members[i];
              const status = (row.dot + row.confusion) / n;
              return (
                <tr key={m.id}>
                  <th scope="row"><span><Art species={s} shiny={m.shiny} small />{s.name}</span></th>
                  <td className="cell-bar"><span className="bar"><i style={{ width: `${(row.dealt / top) * 100}%` }} /></span>{pct(row.dealt / total, 0)}</td>
                  <td>{num(row.dealt / n)}</td>
                  <td>{num(row.taken / n)}</td>
                  <td>{pct(row.survived / n, 0)}</td>
                  <td className={status >= 1 ? '' : 'is-zero'}>{status >= 1 ? num(status) : '0'}</td>
                  <td className={row.blocked / n >= 0.05 ? '' : 'is-zero'}>{num(row.blocked / n, 1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Medias por combate. El jefe tiene {num(bossHp)} PS. «Por estados» es el daño de veneno, quemadura y confusión que ya va incluido en «Daño».
        «Turnos que quita» son los que el jefe pierde dormido, congelado o paralizado.
      </p>
    </section>
  );
}
