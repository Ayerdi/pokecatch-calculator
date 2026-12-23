import { useRef, useState } from 'react';
import type { Dex } from '../core/legality.ts';
import { isAbort, type SimPool } from '../core/pool.ts';
import { num, pairedDiff, pp, rate, wilson } from '../core/stats.ts';
import { legalSwaps, type Swap } from '../core/swaps.ts';
import type { Conditions, Member, RunStats, Slot } from '../core/types.ts';
import { Art } from './art.tsx';
import { Dialog, Progress } from './bits.tsx';
import type { Outcome } from './Result.tsx';

export function TeamStrip({ team, dex }: { team: readonly Slot[]; dex: Dex }) {
  return (
    <ul className="strip">
      {team.map((m, i) => m && (
        <li key={i} title={dex.get(m.id)!.name}><Art species={dex.get(m.id)!} shiny={m.shiny} small /><span>{dex.get(m.id)!.name}</span></li>
      ))}
    </ul>
  );
}

const sameFight = (a: Conditions, b: Conditions) =>
  a.bossId === b.bossId && a.stage === b.stage && a.phase === b.phase && a.weather === b.weather;

export function Compare({ outcome, reference, stale, dex, onPin, onSwap, onClear, onRunReference }: {
  outcome: Outcome | null; reference: Outcome | null; stale: boolean; dex: Dex;
  onPin: () => void; onSwap: () => void; onClear: () => void; onRunReference: () => void;
}) {
  if (!reference) {
    return (
      <section className="panel" aria-labelledby="compare-title">
        <div className="section-head"><h2 id="compare-title">Comparar dos equipos</h2></div>
        <p>Guarda este resultado como referencia, cambia lo que quieras y simula otra vez. Los dos equipos pelean con las mismas tiradas de dados, así que la diferencia sale mucho más limpia.</p>
        <button type="button" className="btn" disabled={!outcome || stale} onClick={onPin}>Usar este equipo como referencia</button>
      </section>
    );
  }
  const comparable = outcome && !stale && sameFight(outcome.conditions, reference.conditions);
  const diff = comparable && outcome.key !== reference.key ? pairedDiff(reference.run.winBits, outcome.run.winBits) : null;
  const verdict = diff && (diff.low > 0 ? 'El equipo actual gana más.' : diff.high < 0 ? 'La referencia gana más.' : 'Con estas tiradas no se distingue cuál gana más.');
  const cell = (o: Outcome) => {
    const ci = wilson(o.run.wins, o.run.trials);
    return <><b className="compare-rate">{rate(o.run.wins / o.run.trials)}</b><small>{rate(ci.low)} a {rate(ci.high)}, {num(o.run.trials)} combates</small></>;
  };
  return (
    <section className="panel" aria-labelledby="compare-title">
      <div className="section-head">
        <h2 id="compare-title">Comparar dos equipos</h2>
        <div className="section-tools">
          <button type="button" className="btn-quiet" onClick={onSwap}>Volver a la referencia</button>
          <button type="button" className="btn-quiet" onClick={onClear}>Quitar</button>
        </div>
      </div>
      <div className="compare">
        <div><h3>Referencia</h3><TeamStrip team={reference.team} dex={dex} /><p>{cell(reference)}</p></div>
        <div><h3>Actual</h3>{outcome && !stale ? <><TeamStrip team={outcome.team} dex={dex} /><p>{cell(outcome)}</p></> : <p className="hint">Simula el equipo actual para compararlo.</p>}</div>
      </div>
      {outcome && !stale && !comparable && (
        <p className="hint hint-warn">La referencia es de otro jefe u otras condiciones. <button type="button" className="btn-quiet" onClick={onRunReference}>Simularla en este combate</button></p>
      )}
      {diff && (
        <p className="verdict"><b>{pp(diff.mean)}</b> {verdict} <small>IC95 de {pp(diff.low)} a {pp(diff.high)}, {num(diff.n)} combates emparejados</small></p>
      )}
      {comparable && !diff && <p className="hint">Es el mismo equipo. Cambia algo y vuelve a simular.</p>}
    </section>
  );
}

interface SwapResult { swap: Swap; run: RunStats }
// Las cribas usan tiradas distintas de las finales para no premiar la suerte.
const STAGES = { screen: { trials: 16, from: 1_000_000 }, confirm: { trials: 200, from: 2_000_000, keep: 48 }, final: { trials: 2000, from: 0, keep: 8 } };
const score = (r: RunStats) => (r.wins + r.damage) / r.trials - (r.rounds / r.trials) * 5e-4;

export function Swaps({ team, conditions, stateKey, dex, pool, blocked, onApply }: {
  team: Slot[]; conditions: Conditions; stateKey: string; dex: Dex; pool: SimPool; blocked: boolean; onApply: (team: Member[]) => void;
}) {
  const [slot, setSlot] = useState(-1);
  const [mega, setMega] = useState(true);
  const [legend, setLegend] = useState(true);
  const [progress, setProgress] = useState<{ value: number; text: string } | null>(null);
  const [found, setFound] = useState<{ key: string; base: RunStats; rows: SwapResult[]; tried: number; team: Member[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  async function search() {
    const members = team as Member[];
    const shiny = members.filter(m => m.shiny).map(m => m.bonus);
    const options = { slots: slot < 0 || slot > 5 ? [0, 1, 2, 3, 4, 5] : [slot], allowMega: mega, allowLegend: legend, bonus: shiny.length ? Math.min(...shiny) : 0.1 };
    const controller = new AbortController();
    abort.current = controller;
    const { signal } = controller;
    setError(null);
    setFound(null);
    try {
      let swaps = legalSwaps(members, conditions.bossId, dex, options);
      const tried = swaps.length;
      const round = async (list: Swap[], s: { trials: number; from: number }, start: number, end: number, text: string) => {
        setProgress({ value: start, text });
        let last = 0;
        return pool.runTeams(list.map(x => x.team), conditions, s.trials, {
          from: s.from, signal,
          onProgress: (done, total) => {
            const now = performance.now();
            if (now - last > 80) { last = now; setProgress({ value: start + (end - start) * (done / total), text }); }
          },
        });
      };
      const best = (list: Swap[], runs: RunStats[], keep: number) =>
        list.map((x, i) => ({ x, s: score(runs[i]) })).sort((a, b) => b.s - a.s).slice(0, keep).map(r => r.x);
      swaps = best(swaps, await round(swaps, STAGES.screen, 0, 0.6, `Probando ${num(tried)} cambios`), STAGES.confirm.keep);
      swaps = best(swaps, await round(swaps, STAGES.confirm, 0.6, 0.78, `Repitiendo los ${swaps.length} mejores`), STAGES.final.keep);
      const [base, ...runs] = await round([{ slot: 0, species: dex.get(members[0].id)!, team: members }, ...swaps], STAGES.final, 0.78, 1, 'Midiendo los finalistas');
      const rows = swaps.map((swap, i) => ({ swap, run: runs[i] })).sort((a, b) => b.run.wins - a.run.wins || score(b.run) - score(a.run));
      setFound({ key: stateKey, base, rows, tried, team: members });
    } catch (e) {
      if (!isAbort(e)) setError('La búsqueda ha fallado. Prueba otra vez.');
    } finally {
      setProgress(null);
    }
  }
  const current = found?.key === stateKey ? found : null;
  return (
    <section className="panel" aria-labelledby="swaps-title">
      <div className="section-head"><h2 id="swaps-title">Qué cambio te ayuda más</h2></div>
      <p>Prueba a sustituir un solo Pokémon por cualquier otro legal, shiny y de rango 5, y se queda con los que más ganan.</p>
      <div className="swap-tools">
        <label className="inline-field">Sustituir a
          <select value={slot} onChange={e => setSlot(Number(e.target.value))}>
            <option value={-1}>Cualquiera</option>
            {team.map((m, i) => m && <option key={i} value={i}>{dex.get(m.id)!.name}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={mega} onChange={e => setMega(e.target.checked)} />Con Megas</label>
        <label className="check"><input type="checkbox" checked={legend} onChange={e => setLegend(e.target.checked)} />Con legendarios</label>
        {progress
          ? <button type="button" className="btn" onClick={() => abort.current?.abort()}>Cancelar</button>
          : <button type="button" className="btn btn-main" disabled={blocked} onClick={search}>Buscar</button>}
      </div>
      {progress && <div className="search-progress"><Progress value={progress.value} label={progress.text} /><p className="hint">{progress.text}</p></div>}
      {error && <p className="hint hint-warn" role="alert">{error}</p>}
      {found && !current && !progress && <p className="hint">El equipo o el combate han cambiado desde la última búsqueda.</p>}
      {current && (
        <>
          <ol className="swap-list">
            {current.rows.map(({ swap, run }) => {
              const out = dex.get(current.team[swap.slot].id)!;
              const diff = pairedDiff(current.base.winBits, run.winBits);
              const tone = diff.low > 0 ? 'good' : diff.high < 0 ? 'bad' : 'even';
              return (
                <li key={`${swap.slot}-${swap.species.id}`}>
                  <span className="swap-pair">
                    <Art species={out} shiny={current.team[swap.slot].shiny} small className="is-out" />
                    <Art species={swap.species} shiny small />
                    <span><small>{out.name} por</small><b>{swap.species.name}</b></span>
                  </span>
                  <span className="swap-rate"><b>{rate(run.wins / run.trials)}</b><small className={`tone-${tone}`}>{tone === 'even' ? 'sin diferencia clara' : pp(diff.mean)}</small></span>
                  <button type="button" className="btn" onClick={() => onApply(swap.team)} aria-label={`Cambiar ${out.name} por ${swap.species.name}`}>Aplicar</button>
                </li>
              );
            })}
          </ol>
          <p className="hint">
            {num(current.tried)} cambios probados. Tu equipo actual gana el {rate(current.base.wins / current.base.trials)} con las mismas {num(STAGES.final.trials)} tiradas.
            La primera criba es rápida: puede escaparse algún cambio parecido a los de la lista.
          </p>
        </>
      )}
    </section>
  );
}

export interface SavedTeam { name: string; query: string; savedAt: string }
export function Library({ saved, current, describe, examples, dex, onSave, onLoad, onDelete, onClose }: {
  saved: SavedTeam[]; current: string; describe: (query: string) => { boss: string; team: Slot[] } | null;
  examples: { name: string; query: string }[]; dex: Dex;
  onSave: (name: string) => void; onLoad: (query: string) => void; onDelete: (index: number) => void; onClose: () => void;
}) {
  const [name, setName] = useState('');
  const row = (item: { name: string; query: string }, index: number | null) => {
    const info = describe(item.query);
    if (!info) return null;
    return (
      <li key={`${index}-${item.name}`}>
        <div><b>{item.name}</b><small>contra {info.boss}</small></div>
        <TeamStrip team={info.team} dex={dex} />
        <div className="library-tools">
          <button type="button" className="btn" onClick={() => onLoad(item.query)} aria-label={`Cargar ${item.name}`}>Cargar</button>
          {index !== null && <button type="button" className="btn-quiet" onClick={() => onDelete(index)} aria-label={`Borrar ${item.name}`}>Borrar</button>}
        </div>
      </li>
    );
  };
  return (
    <Dialog title="Mis equipos" onClose={onClose} className="dialog-wide">
      <form className="save-form" onSubmit={e => { e.preventDefault(); onSave(name.trim() || `Equipo ${saved.length + 1}`); setName(''); }}>
        <input className="search" value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="Nombre para el equipo actual" aria-label="Nombre del equipo" />
        <button type="submit" className="btn btn-main" disabled={!current}>Guardar</button>
      </form>
      <div className="dialog-scroll">
        <h3 className="group-title">Guardados <span>{saved.length}</span></h3>
        {saved.length ? <ul className="library">{saved.map((s, i) => row(s, i))}</ul> : <p className="empty">Aún no has guardado ninguno. Se quedan en este navegador.</p>}
        <h3 className="group-title">Ejemplos</h3>
        <ul className="library">{examples.map(e => row(e, null))}</ul>
      </div>
    </Dialog>
  );
}
