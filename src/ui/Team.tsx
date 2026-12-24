import { useState } from 'react';
import type { Dex } from '../core/legality.ts';
import type { BoostStat, Conditions, Game, Member, Slot } from '../core/types.ts';
import type { SimPool } from '../core/pool.ts';
import type { Simulator } from '../core/simulator.ts';
import { num, pct } from '../core/stats.ts';
import { membersOf } from '../core/share.ts';
import { Art, Types } from './art.tsx';
import { Dialog } from './bits.tsx';
import { BOOST } from '../core/natures.ts';
import { natureLabel, natureSpoken, STAT } from './labels.ts';
import { NatureAdvice } from './Search.tsx';

const BONUSES = Array.from({ length: 11 }, (_, i) => i * 2);
const bonusLabel = (n: number) => `+${n} %`;

function BonusSelect({ value, onChange, label }: { value: number | null; onChange: (v: number) => void; label: string }) {
  const shown = value === null ? '' : String(Math.round(value * 100));
  const odd = shown !== '' && !BONUSES.includes(Number(shown));
  return (
    <select aria-label={label} value={shown} onChange={e => onChange(Number(e.target.value) / 100)}>
      {value === null && <option value="" disabled>Varios</option>}
      {odd && <option value={shown}>{bonusLabel(Number(shown))}</option>}
      {BONUSES.map(n => <option key={n} value={n}>{bonusLabel(n)}</option>)}
    </select>
  );
}

export function Team({ game, dex, team, issues, onPick, onEdit, onChange, onLibrary }: {
  game: Game; dex: Dex; team: Slot[]; issues: string[]; onPick: (slot: number) => void; onEdit: (slot: number, nature?: boolean) => void;
  onChange: (team: Slot[]) => void; onLibrary: () => void;
}) {
  const set = (slot: number, value: Slot) => onChange(team.map((m, i) => (i === slot ? value : m)));
  const count = team.filter(m => m).length;
  const shinies = team.filter(m => m?.shiny).map(m => m!.bonus);
  const common = shinies.length && shinies.every(b => b === shinies[0]) ? shinies[0] : shinies.length ? null : 0.1;
  return (
    <section className="team" aria-labelledby="team-title">
      <div className="section-head">
        <h2 id="team-title">Tu equipo</h2>
        <div className="section-tools">
          <label className="inline-field">Shinydex de todos
            <BonusSelect label="Shinydex de todos los shiny" value={common} onChange={bonus => onChange(team.map(m => m && { ...m, bonus }))} />
          </label>
          <button type="button" className="btn" onClick={onLibrary}>Mis equipos</button>
        </div>
      </div>
      <ol className="slots">
        {team.map((m, i) => {
          if (!m) {
            return (
              <li key={i}>
                <button type="button" className="slot slot-empty" onClick={() => onPick(i)}>
                  <span aria-hidden="true">+</span>Añadir Pokémon
                </button>
              </li>
            );
          }
          const s = dex.get(m.id)!;
          const tuned = m.rank !== 5 || m.level !== undefined || m.nature || m.ban.length > 0;
          return (
            <li key={i} className="slot">
              <button type="button" className="slot-main" onClick={() => onPick(i)} aria-label={`Cambiar ${s.name}`}>
                <Art species={s} shiny={m.shiny} />
                <span className="slot-name">{s.name}</span>
                <Types species={s} game={game} />
                <small>Nv. {m.level ?? 100} · {m.rank ? `${m.rank} ★` : 'sin rango'}</small>
                <span className={m.nature ? 'nature' : 'nature is-neutral'} aria-label={`Naturaleza ${natureSpoken(m.nature)}`}>{m.nature ? natureLabel(m.nature) : 'Naturaleza neutra'}</span>
              </button>
              {!m.nature && <button type="button" className="slot-nature" onClick={() => onEdit(i, true)} aria-label={`¿Cuál le va mejor a ${s.name}?`}>¿Cuál le va mejor?</button>}
              <button type="button" className="slot-remove" aria-label={`Quitar ${s.name}`} onClick={() => set(i, null)}>×</button>
              <div className="slot-tools">
                <button type="button" className="shiny" aria-pressed={m.shiny} aria-label={`${s.name} shiny`} onClick={() => set(i, { ...m, shiny: !m.shiny })}>
                  <span aria-hidden="true">✦</span> Shiny
                </button>
                {m.shiny && <BonusSelect label={`Shinydex de ${s.name}`} value={m.bonus} onChange={bonus => set(i, { ...m, bonus })} />}
                <button type="button" className={`slot-edit ${tuned ? 'is-tuned' : ''}`} onClick={() => onEdit(i)} aria-label={`Ajustar ${s.name}${tuned ? ' (tiene ajustes)' : ''}`}>Ajustar</button>
              </div>
            </li>
          );
        })}
      </ol>
      {!issues.length && count < 6 && <p className="hint">{count === 1 ? 'Va 1 Pokémon' : `Van ${count} Pokémon`}. Con menos de seis, el jefe se enfurece antes: cada golpe le sube la furia {num(6 / count, 1)} en lugar de 1. Está contado.</p>}
      {issues.length > 0 && <ul className="issues" role="status">{issues.map(t => <li key={t}>{t}</li>)}</ul>}
    </section>
  );
}

export function MemberEditor({ game, dex, team, slot, legal, nature: focus, conditions, sim, pool, onSave, onClose }: {
  game: Game; dex: Dex; team: Slot[]; slot: number; legal: boolean; nature: boolean; conditions: Conditions; sim: Simulator; pool: SimPool; onSave: (m: Member) => void; onClose: () => void;
}) {
  const member = team[slot]!;
  const s = dex.get(member.id)!;
  const sheet = sim.memberSheet(member, conditions);
  const [up, setUp] = useState<BoostStat | ''>(member.nature?.up ?? '');
  const [down, setDown] = useState<BoostStat | ''>(member.nature?.down ?? '');
  const nature = (u: BoostStat | '', d: BoostStat | '') => {
    setUp(u);
    setDown(d);
    onSave({ ...member, nature: u && d && u !== d ? { up: u, down: d } : null });
  };
  const moves = s.battleMoves.filter(k => game.moves[k]);
  const attacks = moves.filter(k => sim.movePower(k) > 0 && !member.ban.includes(k)).length;
  const toggle = (key: string) =>
    onSave({ ...member, ban: member.ban.includes(key) ? member.ban.filter(k => k !== key) : [...member.ban, key] });
  return (
    <Dialog title={s.name} onClose={onClose}>
      <div className="dialog-scroll editor">
        <div className="editor-top">
          <Art species={s} shiny={member.shiny} />
          <dl className="stats">
            {(Object.keys(STAT) as (keyof typeof STAT)[]).map(k => (
              <div key={k} className={k === member.nature?.up ? 'is-up' : k === member.nature?.down ? 'is-down' : ''}>
                <dt>{STAT[k]}</dt><dd>{num(k === 'hp' ? sheet.hp : sheet.stats[k])}</dd>
              </div>
            ))}
          </dl>
        </div>
        <p className="hint">Estadísticas dentro del combate, a nivel {member.level ?? 100} y con todo aplicado.</p>
        <div className="editor-fields">
          <label>Nivel
            <input type="number" min={1} max={100} defaultValue={member.level ?? 100}
              onChange={e => { const n = Math.floor(Number(e.target.value)); if (n >= 1 && n <= 100) onSave({ ...member, level: n < 100 ? n : undefined }); }} />
          </label>
          <label>Rango
            <select value={member.rank} onChange={e => onSave({ ...member, rank: Number(e.target.value) })}>
              {[5, 4, 3, 2, 1, 0].map(n => <option key={n} value={n}>{n ? `${n} ★` : 'Sin rango'}</option>)}
            </select>
          </label>
          <label>Naturaleza: sube 20 %
            <select value={up} onChange={e => nature(e.target.value as BoostStat, down)}>
              <option value="">Nada</option>
              {BOOST.filter(k => k !== down).map(k => <option key={k} value={k}>{STAT[k]}</option>)}
            </select>
          </label>
          <label>Naturaleza: baja 20 %
            <select value={down} onChange={e => nature(up, e.target.value as BoostStat)}>
              <option value="">Nada</option>
              {BOOST.filter(k => k !== up).map(k => <option key={k} value={k}>{STAT[k]}</option>)}
            </select>
          </label>
        </div>
        {member.nature?.levels && <p className="hint">La tuya está a medio entrenar: {natureSpoken(member.nature)}. Si la cambias aquí, se pone al máximo.</p>}
        {!!up !== !!down && <p className="hint hint-warn">Elige también la otra estadística: la naturaleza sube una y baja otra.</p>}
        <NatureAdvice
          team={membersOf(team)} slot={membersOf(team.slice(0, slot)).length} legal={legal} focus={focus} name={s.name} bossName={dex.get(conditions.bossId)!.name} conditions={conditions} sim={sim} pool={pool}
          onPick={n => { setUp(n?.up ?? ''); setDown(n?.down ?? ''); onSave({ ...member, nature: n }); }}
        />
        <h3 className="group-title">Movimientos <span>{moves.length - member.ban.length} de {moves.length}</span></h3>
        <p className="hint">El juego elige el movimiento en cada turno. Desmarca los que tengas vetados. Si ninguno de los que quedan le hace efecto al jefe, usará Forcejeo.</p>
        <ul className="moves">
          {moves.map(k => {
            const m = game.moves[k];
            const power = sim.movePower(k);
            const banned = member.ban.includes(k);
            return (
              <li key={k}>
                <label className={banned ? 'is-banned' : ''}>
                  <input type="checkbox" checked={!banned} disabled={!banned && power > 0 && attacks === 1} onChange={() => toggle(k)} />
                  <i style={{ background: game.types[m.type]?.color }} />
                  <span>{m.name}</span>
                  <small>{power > 0 ? `${num(power)} · ${pct(sim.moveAcc(k) / 100, 0)}` : 'Estado'}</small>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
    </Dialog>
  );
}
