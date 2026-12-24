import { useEffect, useRef, useState } from 'react';
import type { Dex } from '../core/legality.ts';
import type { Goal } from '../core/my-team.ts';
import { bookmarklet, GAME_ORIGIN, SAVE_KEY, strength, type Box } from '../core/save.ts';
import { num } from '../core/stats.ts';
import type { Game, Member } from '../core/types.ts';
import { isOut } from '../core/week.ts';
import { Art } from './art.tsx';
import { GoalPicker } from './bits.tsx';
import { fold, natureShort, natureSpoken, REGION } from './labels.ts';

/** «Nv. 72 · 3 ★ · ✦ +14 %»: lo que cambia entre tu copia y la de referencia. */
export function Copy({ m }: { m: Member }) {
  return (
    <>
      Nv. {m.level ?? 100} · {m.rank ? `${m.rank} ★` : 'sin rango'}{m.shiny && ` · ✦ +${Math.round(m.bonus * 100)} %`}
      {' · '}<span className={m.nature ? 'nature' : 'nature is-neutral'} aria-label={`naturaleza ${natureSpoken(m.nature)}`}>{m.nature ? natureShort(m.nature) : 'naturaleza neutra'}</span>
    </>
  );
}

const COPY_LINE = `copy(localStorage.getItem('${SAVE_KEY}'))`;
const site = () => `${location.origin}${location.pathname}`;

export function MyPc({ game, dex, box, bossId, goal, onGoal, onSearch, onImport, onForget }: {
  game: Game; dex: Dex; box: Box | null; bossId: number; goal: Goal; onGoal: (g: Goal) => void; onSearch: (bossId: number) => void; onImport: (text: string) => string | null; onForget: () => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(24);
  const [target, setTarget] = useState(bossId);
  const button = useRef<HTMLAnchorElement>(null);
  const take = (value: string) => {
    const problem = onImport(value);
    setError(problem);
    if (!problem) setText('');
  };
  const latest = useRef(take);
  latest.current = take;
  // React no deja poner enlaces «javascript:», y un botón de marcadores no puede ser otra cosa.
  useEffect(() => button.current?.setAttribute('href', bookmarklet(site())), []);
  // Si nos ha abierto el botón de marcadores, le avisa de que ya puede mandar la partida. Solo se escucha al juego.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== GAME_ORIGIN || e.source !== window.opener || e.data?.pcc !== 'partida') return;
      latest.current(String(e.data.texto));
      window.opener = null;
    };
    addEventListener('message', onMessage);
    window.opener?.postMessage('pcc:listo', GAME_ORIGIN);
    return () => removeEventListener('message', onMessage);
  }, []);
  const copy = async (what: string, value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(what); } catch { prompt('Cópialo de aquí:', value); }
  };
  const strongest = box && [...box.members]
    .sort((a, b) => strength(b, game) * dex.get(b.id)!.bst - strength(a, game) * dex.get(a.id)!.bst)
    .filter(m => fold(dex.get(m.id)!.name).includes(fold(query.trim())));
  return (
    <main className="page pc" id="main">
      <header className="page-head">
        <h1>Mis Pokémon</h1>
        <p>Trae tu partida de PokéCatch y la calculadora usará los tuyos: nivel, rango, Shinydex, naturaleza y movimientos vetados.</p>
        <p>Todo se queda en este navegador. De la partida solo se guardan los Pokémon y el Shinydex, y nada se envía a ningún sitio.</p>
      </header>
      {error && <p className="hint hint-warn" role="alert">{error}</p>}
      {box && strongest && (
        <section className="panel" aria-labelledby="pc-next">
          <h2 id="pc-next">¿A quién quieres ganar?</h2>
          <p>{goal === 'fast' ? 'Elige jefe y te busco el equipo de los tuyos con el que menos tardas en conseguir cada victoria.' : 'Elige jefe y te busco el equipo de los tuyos que más le gana.'}</p>
          <form className="swap-tools" onSubmit={e => { e.preventDefault(); onSearch(target); }}>
            <label className="inline-field">Jefe
              <select value={target} onChange={e => setTarget(Number(e.target.value))}>
                {([['mega', 'Incursiones Mega'], ['elite', 'Élite VI']] as const).map(([set, label]) => (
                  <optgroup key={set} label={label}>
                    {game.bosses.filter(b => b.set === set).map(b => <option key={b.id} value={b.id}>{dex.get(b.id)!.name}{isOut(b) ? ' · esta semana' : ''}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <GoalPicker goal={goal} onGoal={onGoal} />
            <button type="submit" className="btn btn-main">Buscar mi mejor equipo</button>
          </form>
        </section>
      )}
      {box && strongest && (
        <section className="panel" aria-labelledby="pc-title">
          <div className="section-head">
            <h2 id="pc-title">{num(box.count)} Pokémon importados</h2>
            <button type="button" className="btn-quiet" onClick={onForget}>Borrarlos de aquí</button>
          </div>
          <p role="status">
            Son {num(box.members.length)} distintos, del {new Date(box.importedAt).toLocaleString('es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.
            Si tienes varios iguales, pelea el más fuerte. No se actualiza solo: cuando cambie algo en el juego, vuelve a importarlo.
          </p>
          {!box.raise && <p className="hint hint-warn">Esta importación es de una versión anterior. Vuelve a importar para que, si tienes repetidos, sepa cuál te conviene subir.</p>}
          <h3 className="group-title">Shinydex</h3>
          <ul className="pc-regions">
            {box.regions.map(r => <li key={r.key}><span>{REGION[r.key]}</span><b>+{Math.round(r.bonus * 100)} %</b><small>{r.got} de {r.total} shinies</small></li>)}
          </ul>
          <h3 className="group-title">Todos, del más fuerte al más flojo</h3>
          <input className="search pc-search" type="search" placeholder="Buscar entre los tuyos" aria-label="Buscar entre los tuyos" value={query} onChange={e => { setQuery(e.target.value); setLimit(24); }} />
          {!strongest.length && <p className="empty">No tienes ninguno que se llame «{query}».</p>}
          <ul className="pc-top">
            {strongest.slice(0, limit).map(m => (
              <li key={m.id}><Art species={dex.get(m.id)!} shiny={m.shiny} small /><span><b>{dex.get(m.id)!.name}</b><small><Copy m={m} /></small></span></li>
            ))}
          </ul>
          {strongest.length > limit && <button type="button" className="btn" onClick={() => setLimit(limit + 120)}>Ver más ({num(strongest.length - limit)})</button>}
        </section>
      )}
      <section className="panel" aria-labelledby="pc-button">
        <h2 id="pc-button">{box ? 'Volver a importar' : 'Con un botón en tus marcadores'}</h2>
        <ol className="steps">
          <li>
            Arrastra este botón a la barra de marcadores. Solo hace falta la primera vez.
            <span className="steps-tools">
              <a ref={button} className="btn btn-main" draggable onClick={e => { e.preventDefault(); setCopied('click'); }}>Mis Pokémon a la calculadora</a>
            </span>
            {copied === 'click' && <span className="hint" role="status">Aquí no hace nada: arrástralo a los marcadores y púlsalo con el juego abierto.</span>}
          </li>
          <li>Abre <a href={GAME_ORIGIN} target="_blank" rel="noreferrer">PokéCatch</a> con tu partida.</li>
          <li>Pulsa el botón. Se abre esta página con tus Pokémon puestos.</li>
        </ol>
        <details className="pc-phone" open={matchMedia('(pointer: coarse)').matches}>
          <summary>En el móvil</summary>
          <ol className="steps">
            <li><button type="button" className="btn" onClick={() => void copy('code', bookmarklet(site()))}>{copied === 'code' ? 'Copiado' : 'Copiar el código del botón'}</button></li>
            <li>Guarda cualquier página en marcadores. Edita ese marcador, llámalo «Mis Pokémon» y pega el código donde va la dirección.</li>
            <li>Con el juego abierto en el navegador, escribe «Mis Pokémon» en la barra de direcciones y toca el marcador. En Safari, ábrelo desde la lista de marcadores.</li>
          </ol>
        </details>
      </section>
      <section className="panel" aria-labelledby="pc-paste">
        <h2 id="pc-paste">O pegando la partida</h2>
        <ol className="steps">
          <li>Con el juego abierto, pulsa F12 y entra en «Consola».</li>
          <li>
            Pega esta línea y dale a Intro: copia tu partida. Si el navegador no te deja pegar, escribe antes lo que te pide.
            <span className="steps-tools"><code>{COPY_LINE}</code><button type="button" className="btn" onClick={() => void copy('line', COPY_LINE)}>{copied === 'line' ? 'Copiada' : 'Copiar línea'}</button></span>
          </li>
          <li>Pégala aquí:</li>
        </ol>
        <form className="pc-form" onSubmit={e => { e.preventDefault(); take(text); }}>
          <textarea aria-label="Tu partida" rows={4} spellCheck={false} value={text} onChange={e => setText(e.target.value)} placeholder="{&quot;v&quot;:2, …}" />
          <button type="submit" className="btn btn-main" disabled={!text.trim()}>Importar</button>
        </form>
      </section>
    </main>
  );
}
