import { useState } from 'react';
import { clock, teamTime } from '../core/clock.ts';
import type { Dex } from '../core/legality.ts';
import type { Goal } from '../core/my-team.ts';
import { bestTeamMembers } from '../core/share.ts';
import { num, rate, wilson } from '../core/stats.ts';
import { fastOf } from '../core/subs.ts';
import type { Owned } from '../core/owned.ts';
import type { BestTeam, Game, Sub } from '../core/types.ts';
import { isOut } from '../core/week.ts';
import { Art, Types } from './art.tsx';
import { GoalPicker } from './bits.tsx';
import { Lineup } from './Extras.tsx';
import { fold, natureShort, natureSpoken } from './labels.ts';

const FILTERS = [['all', 'Todos'], ['mega', 'Incursiones Mega'], ['elite', 'Élite']] as const;
type OnLoad = (t: BestTeam, then: 'load' | 'mine' | 'poster' | 'natures', change?: { slot: number; sub: Sub }) => void;

/** Con quién sustituir a cada uno. Cerrado de entrada: lo que se recomienda es el equipo de arriba. */
function Subs({ t, dex, boss, own, onLoad }: { t: BestTeam; dex: Dex; boss: string; own: Owned | null; onLoad: OnLoad }) {
  const [open, setOpen] = useState(false);
  const { slots, trials } = t.subs!;
  return (
    <details className="subs" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary aria-label={`¿Te falta alguno? Sustitutos contra ${boss}`}>¿Te falta alguno?</summary>
      {open && (
        <>
          <ul>
            {slots.map(({ close, options }, slot) => {
              const out = dex.get(t.team[slot])!;
              return (
                <li key={slot}>
                  <span className="subs-out"><Art species={out} shiny small /><span><small>Sin</small><b>{out.name}</b></span></span>
                  <span className={close ? 'subs-verdict' : 'subs-verdict is-hard'}>{close ? 'Casi igual con' : <>Difícil de sustituir. Con {dex.get(options[0].id)!.name} bajas al {rate(options[0].wins / trials)}</>}</span>
                  <span className="subs-options">
                    {options.map(sub => {
                      const s = dex.get(sub.id)!;
                      return (
                        <button key={sub.id} type="button" onClick={() => onLoad(t, 'load', { slot, sub })}
                          aria-label={`Cargar con ${s.name} en lugar de ${out.name}: ${rate(sub.wins / trials)}, naturaleza ${natureSpoken(sub.nature)}`}>
                          <Art species={s} shiny small />
                          <span><b>{s.name}</b><em className={sub.nature ? 'nature' : 'nature is-neutral'}>{natureShort(sub.nature)}</em><small>{rate(sub.wins / trials)}{own?.find(s) && ', lo tienes'}</small></span>
                        </button>
                      );
                    })}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="hint">
            Cada sustituto está medido cambiando solo ese Pokémon. Si cambias dos, vuelve a simular. El porcentaje es el del equipo entero en {num(trials)} combates.
            «Casi igual» es perder menos de medio punto. Van en orden alfabético.
          </p>
        </>
      )}
    </details>
  );
}

export function BestTeams({ game, dex, teams: all, own, goal, onGoal, onLoad }: {
  game: Game; dex: Dex; teams: BestTeam[]; own: Owned | null; goal: Goal; onGoal: (g: Goal) => void; onLoad: OnLoad;
}) {
  const fast = goal === 'fast';
  const teams = fast ? all.map(fastOf) : all;
  const few = all.filter(t => t.fast && t.fast.team.length < 6).length;
  const perWin = (t: BestTeam) => teamTime(t.measured!, 3)?.perWin ?? 0;
  const [filter, setFilter] = useState<'all' | 'mega' | 'elite'>('all');
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState<'hard' | 'dex'>('hard');
  const [ready, setReady] = useState(false);
  const owned = (t: BestTeam) => (own ? t.team.filter(id => own.find(dex.get(id)!)).length : 0);
  const tried = teams.reduce((a, t) => a + (t.search?.candidates ?? 0), 0);
  const sure = teams.filter(t => t.search && t.search.wins / t.search.trials > 0.999).length;
  const shown = teams
    .map(t => ({ t, boss: game.bosses.find(b => b.id === t.bossId)!, s: dex.get(t.bossId)!, p: t.measured!.wins / t.measured!.trials }))
    .filter(r => !own || !ready || owned(r.t) === r.t.team.length)
    .filter(r => filter === 'all' || r.boss.set === filter)
    .filter(r => fold(`${r.s.name} ${r.boss.place} ${r.t.team.map(id => dex.get(id)!.name).join(' ')}`).includes(fold(query.trim())))
    .sort((a, b) => (order === 'hard' ? fast ? perWin(b.t) - perWin(a.t) : a.p - b.p || b.t.measured!.rounds - a.t.measured!.rounds : a.s.num - b.s.num || a.s.id - b.s.id));
  return (
    <main className="page" id="main">
      <header className="page-head">
        <h1>Mejores equipos</h1>
        <p>
          El mejor equipo que ha encontrado la calculadora para cada uno de los {teams.length} jefes, con la naturaleza de cada Pokémon incluida.
          Todos van shiny +10 % y de rango 5. En total ha probado {num(tried / 1e6, 1)} millones de equipos.
        </p>
        {fast ? <p>En {all.filter(t => t.fast).length} de los {all.length} hay uno más rápido que el más seguro{few > 0 && `, y en ${few} de ellos van menos de seis, porque el resto sobra`}. En los demás verás el más seguro: la diferencia es demasiado pequeña.</p> : <p>
          {sure} de {teams.length} ganan más del 99,9 %: ahí ya no queda margen que buscar. En los demás no se puede asegurar que no exista otro mejor,
          porque son demasiadas combinaciones para probarlas todas.
        </p>}
      </header>
      <div className="best-goal">
        <GoalPicker goal={goal} onGoal={onGoal} />
        <p>{fast
          ? 'El que menos tiempo te cuesta por victoria, contando los combates que pierdes. Suele ganar algo menos.'
          : 'El que gana más veces. Entre los que ganan siempre, el que lo hace en menos rondas.'}</p>
      </div>
      <div className="best-tools">
        <input className="search" type="search" placeholder="Jefe, zona o Pokémon del equipo" aria-label="Buscar" value={query} onChange={e => setQuery(e.target.value)} />
        <div className="segmented" role="group" aria-label="Tipo de jefe">
          {FILTERS.map(([k, label]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}
        </div>
        {own && <label className="check"><input type="checkbox" checked={ready} onChange={e => setReady(e.target.checked)} />Solo los que puedo montar</label>}
        <label className="inline-field">Orden
          <select value={order} onChange={e => setOrder(e.target.value as 'hard' | 'dex')}>
            <option value="hard">{fast ? 'Más lentos primero' : 'Más difíciles primero'}</option><option value="dex">Número de Pokédex</option>
          </select>
        </label>
      </div>
      {!shown.length && <p className="empty">{query.trim() ? `Nada coincide con «${query}».` : 'No tienes ninguno completo. Mira los sustitutos o busca el mejor con los tuyos en «Simular».'}</p>}
      <ul className="best-list">
        {shown.map(({ t, boss, s, p }) => {
          const m = t.measured!;
          const time = teamTime(m, 3);
          const safe = all.find(x => x.bossId === t.bossId)!;
          const saved = fast && safe.fast ? teamTime(safe.measured!, 3)!.perWin - time!.perWin : 0;
          const [c1, c2 = c1] = s.types.map(x => game.types[x].color);
          const ci = wilson(m.wins, m.trials);
          return (
            <li key={t.bossId} style={{ '--t1': c1, '--t2': c2 } as React.CSSProperties}>
              <div className="best-boss">
                <Art species={s} shiny />
                <h2>{s.name}</h2>
                <small>{boss.set === 'mega' ? 'Incursión Mega' : boss.place}{isOut(boss) && <em className="out-now"> esta semana</em>}</small>
                <Types species={s} game={game} />
              </div>
              <div className="best-body">
                <Lineup team={bestTeamMembers(t)} dex={dex} game={game} own={own} />
                <div className="best-foot">
                  <div className="best-rate">
                    <b>{rate(p)}</b>
                    <small>{rate(ci.low)} a {rate(ci.high)}</small>
                  </div>
                  <div className="best-source">
                    {time ? <small className="best-time"><b>{clock(time.perWin)}</b> por victoria, a ×3</small> : t.search && <small>{num(m.rounds, 1)} rondas de media</small>}
                    {t.team.length < 6 && <small>Con {t.team.length} basta</small>}
                    {fast && <small>{saved >= 1000 ? `${clock(saved)} menos que el más seguro` : safe.fast ? 'Casi lo mismo que el más seguro' : 'El más seguro ya es rápido'}</small>}
                    {own && <small className="best-owned">{owned(t) === t.team.length ? 'Los tienes todos' : `Tienes ${owned(t)} de ${t.team.length}`}</small>}
                    {t.search && <small>{num(t.search.candidates)} equipos probados</small>}
                  </div>
                  <div className="best-actions">
                    <button type="button" className="btn-quiet" onClick={() => onLoad(t, 'natures')} aria-label={`Buscar naturalezas contra ${s.name}`}>Naturalezas</button>
                    <button type="button" className="btn-quiet" onClick={() => onLoad(t, 'poster')} aria-label={`Crear tarjeta contra ${s.name}`}>Tarjeta</button>
                    {owned(t) === t.team.length && <button type="button" className="btn" onClick={() => onLoad(t, 'mine')} aria-label={`Cargar con los tuyos contra ${s.name}`}>Con los tuyos</button>}
                    <button type="button" className="btn btn-main" onClick={() => onLoad(t, 'load')} aria-label={`Cargar el equipo contra ${s.name}`}>Cargar</button>
                  </div>
                </div>
              {t.subs && <Subs t={t} dex={dex} boss={s.name} own={own} onLoad={onLoad} />}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="hint">
        La cifra grande son 10.000 combates, los mismos que verás al cargar el equipo y simular 10.000. Los equipos se eligieron con otras tiradas para no premiar la suerte.
      </p>
    </main>
  );
}
