import { useState } from 'react';
import type { Dex } from '../core/legality.ts';
import { num, pairedDiff, pp, rate, wilson } from '../core/stats.ts';
import type { Owned } from '../core/owned.ts';
import type { Conditions, Game, Member, Slot } from '../core/types.ts';
import { Art } from './art.tsx';
import { Dialog } from './bits.tsx';
import { natureShort, natureSpoken } from './labels.ts';
import type { Outcome } from './Result.tsx';

export function TeamStrip({ team, dex, natures = true, own, detail = false }: { team: readonly Slot[]; dex: Dex; natures?: boolean; own?: Owned | null; /** Con rango, nivel si no es 100 y naturaleza aunque sea neutra. */ detail?: boolean }) {
  const missing = (m: Member) => !!own && !own.find(dex.get(m.id)!);
  return (
    <ul className="strip">
      {team.map((m, i) => m && (
        <li key={i} title={dex.get(m.id)!.name} className={missing(m) ? 'is-missing' : undefined}><Art species={dex.get(m.id)!} shiny={m.shiny} small /><span>{dex.get(m.id)!.name}</span>
          {detail && <small>{m.rank ? `${m.rank} ★` : 'Sin rango'}{(m.level ?? 100) < 100 && `, nv. ${m.level}`}</small>}
          {detail && !m.nature && <em className="nature is-neutral">Neutra</em>}
          {natures && m.nature && <em className="nature" aria-label={`naturaleza ${natureSpoken(m.nature)}`}>{natureShort(m.nature)}</em>}
          {missing(m) && <small>Te falta</small>}
        </li>
      ))}
    </ul>
  );
}

/** El equipo en grande: ilustración sobre los colores de sus tipos. */
export function Lineup({ team, dex, game, own }: { team: readonly Member[]; dex: Dex; game: Game; own?: Owned | null }) {
  return (
    <ul className="lineup">
      {team.map(m => {
        const s = dex.get(m.id)!;
        const [a, b = a] = s.types.map(t => game.types[t].color);
        const missing = !!own && !own.find(s);
        return (
          <li key={m.id} className={missing ? 'is-missing' : undefined} style={{ '--t1': a, '--t2': b } as React.CSSProperties}>
            <Art species={s} shiny={m.shiny} />
            <b>{s.name}</b>
            <em className={m.nature ? 'nature' : 'nature is-neutral'} aria-label={`naturaleza ${natureSpoken(m.nature)}`}>{natureShort(m.nature)}</em>
            {missing && <small>Te falta</small>}
          </li>
        );
      })}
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
