import { useMemo, useState } from 'react';
import { slotBlock, type Dex } from '../core/legality.ts';
import type { Owned } from '../core/owned.ts';
import { strength } from '../core/save.ts';
import type { Boss, Game, Member, Slot, Species } from '../core/types.ts';
import { isOut } from '../core/week.ts';
import { Art, Types } from './art.tsx';
import { Dialog } from './bits.tsx';
import { fold, REGION } from './labels.ts';
import { Copy } from './MyPc.tsx';

function matches(species: Species, words: string[], game: Game, extra = '') {
  const hay = fold(`${species.name} ${species.key} ${species.types.map(t => game.types[t].name).join(' ')} ${extra}`);
  return words.every(w => (/^#?\d+$/.test(w) ? [species.id, species.num].includes(Number(w.replace('#', ''))) : hay.includes(w)));
}
const words = (query: string) => fold(query).split(/\s+/).filter(Boolean);

export function BossPicker({ game, dex, current, onPick, onClose }: {
  game: Game; dex: Dex; current: number; onPick: (b: Boss) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const w = words(query);
  const found = game.bosses.filter(b => matches(dex.get(b.id)!, w, game, `${b.place} ${REGION[b.region]}`));
  const groups: [string, Boss[]][] = [
    ['Incursiones Mega', found.filter(b => b.set === 'mega')],
    ['Jefes Élite', found.filter(b => b.set === 'elite')],
  ];
  return (
    <Dialog title="Elige jefe" onClose={onClose} className="dialog-wide">
      <input
        className="search" type="text" enterKeyHint="search" placeholder="Nombre, tipo, zona o región" aria-label="Buscar jefe"
        value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && found[0]) onPick(found[0]); }}
      />
      <div className="dialog-scroll">
        {!found.length && <p className="empty">Ningún jefe coincide con «{query}».</p>}
        {groups.map(([title, bosses]) => bosses.length > 0 && (
          <section key={title}>
            <h3 className="group-title">{title} <span>{bosses.length}</span></h3>
            <ul className="boss-grid">
              {bosses.map(b => {
                const s = dex.get(b.id)!;
                return (
                  <li key={b.id}>
                    <button type="button" className="boss-tile" aria-current={b.id === current} onClick={() => onPick(b)}>
                      <Art species={s} shiny small />
                      <span><b>{s.name}</b><small>{b.place}{isOut(b) && <em className="out-now"> esta semana</em>}</small></span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

type Kind = 'all' | 'mine' | 'normal' | 'mega' | 'legend';
const KINDS: [Kind, string][] = [['all', 'Todos'], ['normal', 'Normales'], ['mega', 'Megas'], ['legend', 'Legendarios']];

export function MonPicker({ game, dex, team, slot, bossId, own, onPick, onClose }: {
  game: Game; dex: Dex; team: Slot[]; slot: number; bossId: number; own: Owned | null; onPick: (s: Species, mine?: Member) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [limit, setLimit] = useState(60);
  const found = useMemo(() => {
    const w = words(query);
    // Primero los tuyos, de más a menos fuerte.
    const power = ({ s, mine }: { s: Species; mine?: Member }) => (mine ? s.bst * strength(mine, game) : 0);
    return game.species
      .filter(s => (!type || s.types.includes(type)) && matches(s, w, game))
      // Tener uno no quita poder probarlo a tope: salen tus copias y también el de referencia.
      .flatMap((s): { s: Species; block: string | null; mine?: Member }[] => {
        const block = slotBlock(s, slot, team, bossId, dex);
        return [...(own?.copies(s.id) ?? []).map(mine => ({ s, block, mine })), { s, block }];
      })
      .filter(({ s, mine }) => kind === 'all' || (kind === 'mine' ? !!mine : kind === 'mega' ? s.mega : kind === 'legend' ? s.legendary || s.mythical : !s.mega && !s.legendary && !s.mythical))
      .sort((a, b) => Number(!!a.block) - Number(!!b.block) || power(b) - power(a) || b.s.bst - a.s.bst || a.s.id - b.s.id);
  }, [game, query, type, kind, slot, team, bossId, dex, own]);
  const first = found.find(f => !f.block);
  const reset = () => setLimit(60);
  return (
    <Dialog title={team[slot] ? `Sustituir a ${dex.get(team[slot]!.id)!.name}` : 'Añadir Pokémon'} onClose={onClose} className="dialog-wide">
      <div className="picker-tools">
        <input
          className="search" type="text" enterKeyHint="search" placeholder="Nombre, número o tipo" aria-label="Buscar Pokémon"
          value={query} onChange={e => { setQuery(e.target.value); reset(); }}
          onKeyDown={e => { if (e.key === 'Enter' && first) onPick(first.s, first.mine); }}
        />
        <select aria-label="Tipo" value={type} onChange={e => { setType(e.target.value); reset(); }}>
          <option value="">Cualquier tipo</option>
          {Object.entries(game.types).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}
        </select>
        <div className="segmented" role="group" aria-label="Clase">
          {(own ? [KINDS[0], ['mine', 'Míos'] as [Kind, string], ...KINDS.slice(1)] : KINDS).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); reset(); }}>{label}</button>
          ))}
        </div>
      </div>
      <div className="dialog-scroll">
        {!found.length && <p className="empty">No hay ninguno con esos filtros.</p>}
        <ul className="mon-list">
          {found.slice(0, limit).map(({ s, block, mine }) => (
            <li key={`${s.id}${mine ? `${mine.shiny}${mine.rank}` : ''}`}>
              <button type="button" className="mon-row" disabled={!!block} onClick={() => onPick(s, mine)}>
                <Art species={s} shiny={mine ? mine.shiny : true} small />
                <span className="mon-row-name"><b>{s.name}</b><small>{mine ? <><strong>Tuyo</strong> · <Copy m={mine} /></> : `n.º ${s.num}${own ? ' · ✦ shiny, nv. 100, 5 ★' : ''}`}</small></span>
                {block ? <small className="mon-row-block">{block}</small> : <Types species={s} game={game} />}
                <span className="mon-row-bst"><b>{s.bst}</b><small>base</small></span>
              </button>
            </li>
          ))}
        </ul>
        {found.length > limit && (
          <button type="button" className="btn more" onClick={() => setLimit(limit + 120)}>Ver más ({found.length - limit})</button>
        )}
      </div>
    </Dialog>
  );
}
