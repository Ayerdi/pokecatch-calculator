import { useState } from 'react';
import type { Dex } from '../core/legality.ts';
import { bestTeamMembers } from '../core/share.ts';
import { num, rate, wilson } from '../core/stats.ts';
import type { BestTeam, Game } from '../core/types.ts';
import { Art, Types } from './art.tsx';
import { TeamStrip } from './Extras.tsx';
import { fold } from './labels.ts';

const FILTERS = [['all', 'Todos'], ['mega', 'Incursiones Mega'], ['elite', 'Élite']] as const;
export function BestTeams({ game, dex, teams, onLoad }: {
  game: Game; dex: Dex; teams: BestTeam[]; onLoad: (t: BestTeam, then: 'load' | 'poster' | 'natures') => void;
}) {
  const [filter, setFilter] = useState<'all' | 'mega' | 'elite'>('all');
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState<'hard' | 'dex'>('hard');
  const final = teams.filter(t => t.status === 'definitiva').length;
  const shown = teams
    .map(t => ({ t, boss: game.bosses.find(b => b.id === t.bossId)!, s: dex.get(t.bossId)!, p: t.measured!.wins / t.measured!.trials }))
    .filter(r => filter === 'all' || r.boss.set === filter)
    .filter(r => fold(`${r.s.name} ${r.boss.place} ${r.t.team.map(id => dex.get(id)!.name).join(' ')}`).includes(fold(query.trim())))
    .sort((a, b) => (order === 'hard' ? a.p - b.p || b.t.measured!.rounds - a.t.measured!.rounds : a.s.num - b.s.num || a.s.id - b.s.id));
  return (
    <main className="page" id="main">
      <header className="page-head">
        <h1>Mejores equipos</h1>
        <p>
          El mejor equipo que hemos encontrado para cada uno de los {teams.length} jefes, todos shiny +10 % y de rango 5. La auditoría definitiva está hecha
          en {final}, con 300.000 combates por finalista. El resto son provisionales: la búsqueda fue más corta y puede haber uno mejor.
        </p>
        <p>Se buscaron y midieron con naturaleza neutra: la fuente no indica ninguna. Con «Naturalezas» cargas el equipo y la calculadora busca cuáles le van mejor.</p>
      </header>
      <div className="best-tools">
        <input className="search" type="search" placeholder="Jefe, zona o Pokémon del equipo" aria-label="Buscar" value={query} onChange={e => setQuery(e.target.value)} />
        <div className="segmented" role="group" aria-label="Tipo de jefe">
          {FILTERS.map(([k, label]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}
        </div>
        <label className="inline-field">Orden
          <select value={order} onChange={e => setOrder(e.target.value as 'hard' | 'dex')}>
            <option value="hard">Más difíciles primero</option><option value="dex">Número de Pokédex</option>
          </select>
        </label>
      </div>
      {!shown.length && <p className="empty">Nada coincide con «{query}».</p>}
      <ul className="best-list">
        {shown.map(({ t, boss, s, p }) => {
          const m = t.measured!;
          const ci = wilson(m.wins, m.trials);
          return (
            <li key={t.bossId}>
              <div className="best-boss">
                <Art species={s} shiny />
                <div><h2>{s.name}</h2><small>{boss.set === 'mega' ? 'Incursión Mega' : boss.place}</small><Types species={s} game={game} /></div>
              </div>
              <TeamStrip team={bestTeamMembers(t)} dex={dex} />
              <div className="best-rate">
                <b>{rate(p)}</b>
                <small>{p === 1 ? `${num(m.rounds, 1)} rondas` : `${rate(ci.low)} a ${rate(ci.high)}`}</small>
              </div>
              <div className="best-source">
                <span className={`badge badge-${t.status}`}>{t.status === 'definitiva' ? 'Auditoría definitiva' : 'Provisional'}</span>
                <small>Publicado: {rate(t.published.rate)} en {num(t.published.trials)}</small>
                <small>{t.natures?.some(Boolean) ? 'Con naturalezas publicadas' : 'Naturaleza neutra (sin especificar)'}</small>
              </div>
              <div className="best-actions">
                <button type="button" className="btn" onClick={() => onLoad(t, 'load')} aria-label={`Cargar el equipo contra ${s.name}`}>Cargar</button>
                <button type="button" className="btn-quiet" onClick={() => onLoad(t, 'poster')} aria-label={`Crear tarjeta contra ${s.name}`}>Tarjeta</button>
                <button type="button" className="btn-quiet" onClick={() => onLoad(t, 'natures')} aria-label={`Buscar naturalezas contra ${s.name}`}>Naturalezas</button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="hint">
        La cifra grande está medida con el motor de esta calculadora (10.000 combates por equipo), la misma que verás al cargarlo. «Publicado» es la de la campaña
        original, hecha con una versión del motor a la que le faltaba una regla de precisión del juego.
      </p>
    </main>
  );
}
