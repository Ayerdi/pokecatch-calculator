import { useEffect, useRef, useState } from 'react';
import { clock, FASTER, fightTime, teamTime } from '../core/clock.ts';
import type { Dex } from '../core/legality.ts';
import { invest, isMaxed, searchMyTeam, searchUpgrades, UPGRADE_BUDGET, type Goal, type MyTeam, type Upgrade } from '../core/my-team.ts';
import { likelyNatures, sameNature } from '../core/natures.ts';
import type { Owned } from '../core/owned.ts';
import { isAbort, type SimPool } from '../core/pool.ts';
import { clearDiff, NATURE_BUDGET, ONE_NATURE_BUDGET, searchNature, searchNatures, searchSwaps, SWAP_BUDGET, type NatureOption, type NatureRow, type OnProgress, type Runner, type SwapResult } from '../core/search.ts';
import { gemsToMax } from '../core/save.ts';
import type { Simulator } from '../core/simulator.ts';
import { num, pp, rate } from '../core/stats.ts';
import { fastOf } from '../core/subs.ts';
import { legalSwaps } from '../core/swaps.ts';
import type { BestTeam, Conditions, Member, Nature, RunStats } from '../core/types.ts';
import { Art } from './art.tsx';
import { GoalPicker, Progress } from './bits.tsx';
import { TeamStrip } from './Extras.tsx';
import { natureLabel, natureSpoken } from './labels.ts';

/** Una búsqueda cancelable sobre los workers. Al salir de la página se cancela sola. */
function useSearch(pool: SimPool, conditions: Conditions) {
  const [progress, setProgress] = useState<{ value: number; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  async function start<T>(work: (run: Runner, onProgress: OnProgress) => Promise<T>): Promise<T | null> {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setProgress({ value: 0, text: 'Preparando' });
    const run: Runner = (teams, trials, from, onDone) => {
      let last = 0;
      return pool.runTeams(teams, conditions, trials, {
        from, signal: controller.signal,
        onProgress: done => {
          const now = performance.now();
          if (now - last > 80) { last = now; onDone(done); }
        },
      });
    };
    try {
      return await work(run, (value, text) => setProgress({ value, text }));
    } catch (e) {
      if (!isAbort(e)) setError('La búsqueda ha fallado. Prueba otra vez.');
      return null;
    } finally {
      if (abort.current === controller) setProgress(null);
    }
  }
  return { progress, error, start, cancel: () => abort.current?.abort() };
}
type Search = ReturnType<typeof useSearch>;
function Status({ search }: { search: Search }) {
  return (
    <>
      {search.progress && <div className="search-progress"><Progress value={search.progress.value} label={search.progress.text} /><p className="hint">{search.progress.text}</p></div>}
      {search.error && <p className="hint hint-warn" role="alert">{search.error}</p>}
    </>
  );
}
const names = (list: string[]) => new Intl.ListFormat('es', { type: 'conjunction' }).format(list);

/** Los dos equipos propios, comparados. Con poca diferencia no se dice que uno sea más rápido. */
function versus(fast: RunStats, safe: RunStats): string | null {
  const [a, b] = [perWin(fast), perWin(safe)];
  if (!a || !b) return null;
  if (fast.wins >= safe.wins) return `El más rápido gana lo mismo o más que el que salió como más seguro (${rate(fast.wins / fast.trials)} y ${rate(safe.wins / safe.trials)}): quédate con el más rápido.`;
  if (1 - a / b < FASTER) return 'Tu equipo más seguro tarda casi lo mismo que el más rápido: quédate con el más seguro.';
  return `Con el más rápido, cada victoria te cuesta ${clock(b - a)} menos que con el más seguro, y ganas el ${rate(fast.wins / fast.trials)} en lugar del ${rate(safe.wins / safe.trials)}.`;
}
interface Found { key: string; own: Owned; teams: MyTeam[]; tried: number }
const perWin = (run: RunStats) => fightTime(run, 3)?.perWin ?? null;

export function MyTeamSearch({ request, onRequestDone, goal, onGoal, sim, own, recommended, bossName, conditions, dex, pool, blocked, onApply }: {
  /** Mayor que 0 cuando se pide desde «Mis Pokémon»: la búsqueda arranca sola. */
  request: number; onRequestDone: () => void; goal: Goal; onGoal: (g: Goal) => void;
  sim: Simulator; own: Owned | null; recommended: BestTeam | undefined; bossName: string; conditions: Conditions; dex: Dex; pool: SimPool; blocked: boolean;
  onApply: (team: Member[]) => void;
}) {
  // Cada meta guarda su resultado: al cambiar de una a otra no hay que buscar otra vez.
  const [found, setFound] = useState<Record<Goal, Found | null>>({ safe: null, fast: null });
  const [plan, setPlan] = useState<{ key: string; own: Owned; steps: Upgrade[]; goal: { from: Member[]; team: Member[]; run: RunStats } | null } | null>(null);
  const search = useSearch(pool, conditions);
  const key = Object.values(conditions).join();
  // La búsqueda es de un jefe concreto: si cambia, lo que haya en marcha ya no sirve.
  useEffect(() => search.cancel, [key, own, goal]);
  const section = useRef<HTMLElement>(null);
  const valid = (g: Goal) => (found[g]?.key === key && found[g].own === own ? found[g] : null);
  useEffect(() => {
    if (!request || blocked || !own) return;
    onRequestDone();
    // Al cambiar de página se sube arriba del todo: se baja a la búsqueda justo después.
    setTimeout(() => section.current?.scrollIntoView({ block: 'start' }), 50);
    // Quien viene de ahí quiere ver su equipo, no el que hubiera puesto: se pone el mejor y se simula.
    void go(true);
  }, [request, blocked, own]);
  if (!own) {
    return (
      <section className="panel" aria-labelledby="mine-title">
        <h2 id="mine-title">El mejor equipo con los tuyos</h2>
        <p>Importa tu partida y busca el equipo que mejor te va contra {bossName}, con el nivel, el rango y el Shinydex que tienen.</p>
        <a className="btn" href="#/pc">Importar mis Pokémon</a>
      </section>
    );
  }
  async function go(use = false) {
    const mine = own!;
    // Lo ya encontrado con la otra meta también es punto de partida.
    const known = valid(goal === 'fast' ? 'safe' : 'fast')?.teams.map(t => t.team) ?? [];
    setFound(f => ({ ...f, [goal]: null }));
    if (goal === 'safe') setPlan(null);
    const advised = recommended ? goal === 'fast' ? [fastOf(recommended), recommended] : [recommended] : [];
    const seeds = [...advised.map(t => t.team.map(id => mine.find(dex.get(id)!)).filter(m => m !== undefined)), ...known];
    const result = await search.start((run, onProgress) => searchMyTeam({ fighters: mine.fighters, power: mine.power, seeds, aim: goal, bossId: conditions.bossId, dex, run, onProgress }));
    if (!result) return;
    setFound(f => ({ ...f, [goal]: { key, own: mine, ...result } }));
    const [best] = result.teams;
    if (!best) return;
    if (use) onApply(best.team);
    // «A quién subir» busca ganar más veces: solo acompaña al más seguro.
    if (goal === 'fast' || best.run.wins / best.run.trials >= UPGRADE_BUDGET.enough) return;
    const next = await search.start(async (run, onProgress) => {
      const likely = (id: number) => likelyNatures(sim, id, conditions);
      const steps = await searchUpgrades({ team: best.team, fighters: mine.fighters, raisable: mine.raisable, likely, bossId: conditions.bossId, dex, run, onProgress });
      // El otro camino: el equipo recomendado con tus copias a tope y las naturalezas publicadas.
      const from = recommended?.team.map(id => mine.promise(dex.get(id)!)) ?? [];
      if (from.length !== 6 || from.some(m => !m)) return { steps, goal: null };
      const team = (from as Member[]).map((m, i) => invest(m, recommended!.natures?.[i] ?? null));
      return { steps, goal: { from: from as Member[], team, run: (await run([team], UPGRADE_BUDGET.final, 0, () => {}))[0] } };
    });
    if (next) setPlan({ key, own: mine, ...next });
  }
  const fast = goal === 'fast';
  const current = valid(goal);
  const other = valid(fast ? 'safe' : 'fast');
  const both = current?.teams[0] && other?.teams[0] ? fast ? { fast: current.teams[0].run, safe: other.teams[0].run } : { fast: other.teams[0].run, safe: current.teams[0].run } : null;
  const contrast = both && versus(both.fast, both.safe);
  const advice = !fast && plan?.key === key && plan.own === own ? plan : null;
  const upgrades = advice?.steps;
  const gems = (list: Member[]) => list.reduce((a, m) => a + gemsToMax(m), 0);
  const ideal = recommended && (fast ? fastOf(recommended) : recommended).measured;
  const idealTime = ideal && teamTime(ideal, 3);
  // La cifra publicada es de Élite VI, de día y con el clima de la zona.
  const usual = conditions.stage === 6 && conditions.weather === 'zone' && conditions.phase !== 'night';
  return (
    <section className="panel" aria-labelledby="mine-title" ref={section}>
      <div className="section-head"><h2 id="mine-title">El mejor equipo con los tuyos</h2></div>
      <p>Busca entre los Pokémon de tu partida {fast ? `el equipo con el que menos tardas en conseguir cada victoria contra ${bossName}, contando los combates que pierdes. Si alguien sobra, lo deja en casa` : `el equipo que más gana a ${bossName}`}. Van tal como los tienes ahora.</p>
      <div className="swap-tools">
        <GoalPicker goal={goal} onGoal={onGoal} />
        {search.progress
          ? <button type="button" className="btn" onClick={search.cancel}>Cancelar</button>
          : <button type="button" className="btn btn-main" disabled={blocked} onClick={() => void go()}>Buscar mi mejor equipo</button>}
      </div>
      <Status search={search} />
      {current && !current.teams.length && <p className="hint hint-warn" role="status">Con lo que tienes no sale ningún equipo legal.</p>}
      {current && current.teams.length > 0 && (
        <>
          <ol className="mine-list" role="status">
            {current.teams.map(({ team, run }, i) => (
              <li key={i}>
                <span className="mine-rate"><b>{rate(run.wins / run.trials)}</b><small>{i ? 'Otra opción' : fast ? 'El más rápido' : 'El más seguro'}</small>{perWin(run) && <small><strong>{clock(perWin(run)!)}</strong> por victoria</small>}</span>
                <TeamStrip team={team} dex={dex} detail />
                <button type="button" className={i ? 'btn' : 'btn btn-main'} onClick={() => onApply(team)} aria-label={`Usar el equipo que gana el ${rate(run.wins / run.trials)}`}>Usar este</button>
              </li>
            ))}
          </ol>
          {fast && current.teams[0].team.length < 6 && <p>{current.teams[0].team.length === 1 ? 'Con uno te basta' : `Con ${current.teams[0].team.length} te basta`}: los demás no te hacen ganar más ni tardar menos.</p>}
          {contrast && <p>{contrast}</p>}
          {current.teams[0].run.wins / current.teams[0].run.trials < 0.01 && (
            <p>Con lo que tienes ahora, este jefe te gana casi siempre.{upgrades?.length ? ' Abajo tienes a quién subir para cambiarlo.' : ''}</p>
          )}
          <p className="hint">
            {num(current.tried)} equipos probados, y {num(current.teams[0].run.trials)} combates con cada uno de estos.
            El tiempo es a ×3 y cuenta los combates perdidos.
            {usual && ideal && ` El recomendado, con los seis a tope, gana el ${rate(ideal.wins / ideal.trials)}${fast && idealTime ? ` y tarda ${clock(idealTime.perWin)}` : ''}.`}
            {fast && !other && ' Busca también el más seguro y te digo cuánto ahorras.'}
            {' '}Van con la naturaleza que tienen: cuando elijas uno, mira más abajo cuál le iría mejor a cada uno. Puede haber otro equipo parecido que se haya escapado.
          </p>
          {upgrades && (
            <div className="upgrades" role="status">
              <h3>A quién subir para ganar más</h3>
              {!upgrades.length && <p>Subir a uno solo de los tuyos no cambia nada con claridad.</p>}
              {upgrades.length > 0 && (
                <>
                  <p>En este orden. Cada cifra es la que tendrías con ese y los anteriores a nivel 100, a rango 5 y con la naturaleza que pone. En total son {gems(upgrades.map(u => u.from))} gemas.</p>
                  <ol className="mine-list">
                    {upgrades.map(({ from, to, team, run, also }, i) => {
                      const s = dex.get(from.id)!;
                      const was = i ? upgrades[i - 1].team : current.teams[0].team;
                      const outs = was.filter(m => !team.some(x => x.id === m.id)).map(m => dex.get(m.id)!.name);
                      const others = team.filter(m => m.id !== from.id && !was.some(x => x.id === m.id)).map(m => dex.get(m.id)!.name);
                      return (
                        <li key={from.id}>
                          <span className="mine-rate"><b>{rate(run.wins / run.trials)}</b><small>{pp((run.wins - (i ? upgrades[i - 1] : current.teams[0]).run.wins) / run.trials)}</small></span>
                          <span className="swap-pair">
                            <Art species={s} shiny={from.shiny} small />
                            <span>
                              <b>{i + 1}. {s.name}{from.shiny && ' ✦'}</b>
                              <small>{isMaxed(from) ? 'Ya está a rango 5' : `${[from.rank < 5 && `De rango ${from.rank} a 5`, (from.level ?? 100) < 100 && `de nivel ${from.level} a 100`].filter(Boolean).join(' y ').replace(/^d/, 'D')}${from.rank < 5 ? `, ${gemsToMax(from)} gemas` : ''}`}.</small>
                              <small>{sameNature(from.nature, to.nature) ? 'Deja la naturaleza que tiene' : 'Ponle naturaleza'}: <span className="nature">{natureLabel(to.nature)}</span></small>
                              {outs.length > 0 && <small>Sale{outs.length > 1 && 'n'} {names(outs)}{others.length > 0 && ` y entra${others.length > 1 ? 'n' : ''} también ${names(others)}`}.</small>}
                              {also.length > 0 && <small>También sirve{also.length > 1 && "n"}: {names(also.map(a => `${dex.get(a.from.id)!.name} de rango ${a.from.rank} (${pp(a.diff)})`))}.</small>}
                            </span>
                          </span>
                          <button type="button" className="btn" onClick={() => onApply(team)} aria-label={`Probar el equipo con ${s.name} subido`}>Probar</button>
                        </li>
                      );
                    })}
                  </ol>
                  <p className="hint">Solo cuenta con Pokémon que ya tienes. Los que no salen en la lista siguen con la naturaleza de ahora. Entre los que ayudan casi lo mismo, pone antes al que menos gemas pide. Cada vez que subes un rango, el juego te devuelve el nivel a 5: hay que volver a llevarlo a 100.</p>
                </>
              )}
              {advice?.goal && (
                <>
                  <h3>El recomendado con los tuyos</h3>
                  <p>También tienes los seis del equipo recomendado. Subiéndolos todos y con estas naturalezas, son {gems(advice.goal.from)} gemas.</p>
                  <ul className="mine-list">
                    <li>
                      <span className="mine-rate"><b>{rate(advice.goal.run.wins / advice.goal.run.trials)}</b><small>a tope</small></span>
                      <TeamStrip team={advice.goal.team.map((m, i) => ({ ...m, rank: advice.goal!.from[i].rank, level: advice.goal!.from[i].level }))} dex={dex} detail />
                      <button type="button" className="btn" onClick={() => onApply(advice.goal!.team)} aria-label="Probar el recomendado con los tuyos a tope">Probar</button>
                    </li>
                  </ul>
                  <p className="hint">Debajo de cada uno, el rango y el nivel que tiene ahora y la naturaleza que necesita. La cifra publicada es con los seis shiny y un +10 %; esta usa tus copias y tu Shinydex, por eso no coinciden.</p>
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function Swaps({ own, team, conditions, stateKey, dex, sim, pool, blocked, request, onRequestDone, onApply }: {
  own: Owned | null; team: Member[]; conditions: Conditions; stateKey: string; dex: Dex; sim: Simulator; pool: SimPool; blocked: boolean;
  /** Mayor que 0 cuando se pide desde el resultado: busca en todos los huecos sin más clics. */
  request: number; onRequestDone: () => void; onApply: (team: Member[]) => void;
}) {
  const [slot, setSlot] = useState(-1);
  const [mega, setMega] = useState(true);
  const [legend, setLegend] = useState(true);
  const [natures, setNatures] = useState(true);
  const [onlyMine, setOnlyMine] = useState(true);
  const mine = own && onlyMine ? own : null;
  const [found, setFound] = useState<{ key: string; base: RunStats; rows: SwapResult[]; tried: number; team: Member[]; natures: boolean; mine: boolean } | null>(null);
  const search = useSearch(pool, conditions);

  const section = useRef<HTMLElement>(null);

  async function go(target: number) {
    const members = team;
    const shiny = members.filter(m => m.shiny).map(m => m.bonus);
    const swaps = legalSwaps(members, conditions.bossId, dex, {
      slots: target < 0 ? Array.from({ length: Math.min(6, team.length + 1) }, (_, i) => i) : [target], allowMega: mega, allowLegend: legend, bonus: shiny.length ? Math.min(...shiny) : 0.1, mine: mine?.fighters,
    });
    const tune = natures && !mine;
    setFound(null);
    const result = await search.start((run, onProgress) => searchSwaps({ team: members, swaps, conditions, sim, natures: tune, run, onProgress }));
    if (result) setFound({ key: stateKey, ...result, tried: swaps.length, team: members, natures: tune, mine: !!mine });
  }
  const current = found?.key === stateKey ? found : null;
  useEffect(() => {
    if (!request || blocked) return;
    onRequestDone();
    setSlot(-1);
    section.current?.scrollIntoView({ block: 'start' });
    void go(-1);
  }, [request, blocked]);
  const top = current?.rows[0];
  const topOut = current && top && current.team[top.swap.slot];
  const topDiff = current && top && clearDiff(current.base, top.run);
  const neutral = current?.team.filter(m => !m.nature).map(m => dex.get(m.id)!.name) ?? [];
  return (
    <section className="panel" aria-labelledby="swaps-title" ref={section}>
      <div className="section-head"><h2 id="swaps-title">Qué cambio te ayuda más</h2></div>
      <p>{mine
        ? 'Prueba a sustituir un solo Pokémon por cada uno de los tuyos, tal como los tienes, y se queda con los que más ganan.'
        : 'Prueba a sustituir un solo Pokémon por cualquier otro legal, shiny y de rango 5, y se queda con los que más ganan. También busca la naturaleza del que entra.'}</p>
      <div className="swap-tools">
        <label className="inline-field">Sustituir a
          <select value={slot > Math.min(5, team.length) ? -1 : slot} onChange={e => setSlot(Number(e.target.value))}>
            <option value={-1}>Cualquiera</option>
            {team.map((m, i) => <option key={i} value={i}>{dex.get(m.id)!.name}</option>)}
            {team.length < 6 && <option value={team.length}>Nadie: añadir uno</option>}
          </select>
        </label>
        {own && <label className="check"><input type="checkbox" checked={onlyMine} onChange={e => setOnlyMine(e.target.checked)} />Solo mis Pokémon</label>}
        <label className="check"><input type="checkbox" checked={mega} onChange={e => setMega(e.target.checked)} />Con Megas</label>
        <label className="check"><input type="checkbox" checked={legend} onChange={e => setLegend(e.target.checked)} />Con legendarios</label>
        {!mine && <label className="check"><input type="checkbox" checked={natures} onChange={e => setNatures(e.target.checked)} />Con naturalezas</label>}
        {search.progress
          ? <button type="button" className="btn" onClick={search.cancel}>Cancelar</button>
          : <button type="button" className="btn btn-main" disabled={blocked} onClick={() => void go(slot > Math.min(5, team.length) ? -1 : slot)}>Buscar</button>}
      </div>
      <Status search={search} />
      {found && !current && !search.progress && <p className="hint">El equipo o el combate han cambiado desde la última búsqueda.</p>}
      {current && (
        <>
          <div className="advice" role="status">
            {top && topDiff && topDiff.low > 0 ? (
              <>
                <p className="advice-title">{topOut ? `Quita a ${dex.get(topOut.id)!.name} y mete a ${top.swap.species.name}` : `Añade a ${top.swap.species.name}`}</p>
                <p>
                  Pasas del {rate(current.base.wins / current.base.trials)} al <b>{rate(top.run.wins / top.run.trials)}</b> de victorias
                  {top.nature && <>, con naturaleza que {natureSpoken(top.nature)}</>}.
                </p>
              </>
            ) : <p className="advice-title">Ningún cambio de los probados mejora tu equipo con claridad</p>}
          </div>
          <ol className="swap-list">
            {current.rows.map(({ swap, run, nature, gain }) => {
              // Sin nadie en ese hueco, el que entra no quita a nadie.
              const from: Member | undefined = current.team[swap.slot];
              const out = from && dex.get(from.id)!;
              const diff = clearDiff(current.base, run);
              const tone = diff.low > 0 ? 'good' : diff.high < 0 ? 'bad' : 'even';
              return (
                <li key={`${swap.slot}-${swap.species.id}`}>
                  <span className="swap-pair">
                    {out && <Art species={out} shiny={from.shiny} small className="is-out" />}
                    <Art species={swap.species} shiny={swap.team[swap.slot].shiny} small />
                    <span>
                      <small>{out ? `${out.name} por` : 'Añadir a'}</small><b>{swap.species.name}</b>
                      {current.mine && <small>Nv. {swap.team[swap.slot].level ?? 100} · {swap.team[swap.slot].rank ? `${swap.team[swap.slot].rank} ★` : 'sin rango'}</small>}
                      <span className={nature ? 'nature' : 'nature is-neutral'}>
                        {nature ? <><span aria-hidden="true">{natureLabel(nature)}</span><span className="sr-only">Naturaleza: {natureSpoken(nature)}</span>{gain && ` (${pp(gain.mean)} frente a neutra)`}</>
                          : gain ? 'Neutra: ninguna otra mejora con claridad' : current.mine ? 'Naturaleza neutra' : 'Neutra: no se han probado otras'}
                      </span>
                    </span>
                  </span>
                  <span className="swap-rate"><b>{rate(run.wins / run.trials)}</b><small className={`tone-${tone}`}>{tone === 'even' ? 'sin diferencia clara' : pp(diff.mean)}</small></span>
                  <button type="button" className="btn" onClick={() => onApply(swap.team)} aria-label={out ? `Cambiar ${out.name} por ${swap.species.name}` : `Añadir a ${swap.species.name}`}>Aplicar</button>
                </li>
              );
            })}
          </ol>
          <p className="hint">
            {num(current.tried)} cambios probados. Tu equipo actual gana el {rate(current.base.wins / current.base.trials)} con las mismas {num(SWAP_BUDGET.final)} tiradas.
            La primera criba es rápida: puede escaparse algún cambio parecido a los de la lista.
          </p>
          <p className="hint">
            {current.mine ? 'El que entra lleva la naturaleza que tiene en tu partida.' : current.natures ? 'Solo se ha buscado la naturaleza del que entra.' : 'No se ha buscado ninguna naturaleza.'} Los demás pelean con la que tienen puesta
            {neutral.length ? `, que es neutra en ${names(neutral)}` : ''}. Para ajustarlos, usa la búsqueda de abajo.
          </p>
        </>
      )}
    </section>
  );
}

const STATUS: Record<NatureRow['status'], string> = {
  better: '', together: 'Con las demás ya puestas, apenas se nota.', unclear: 'Ninguna otra mejora con claridad. Se queda como está.', same: 'La que tiene ya es la mejor de las probadas.', locked: 'No se ha buscado: la has fijado tú.',
};
export function NatureSearch({ team, conditions, stateKey, dex, pool, blocked, request, onRequestDone, onApply }: {
  team: Member[]; conditions: Conditions; stateKey: string; dex: Dex; pool: SimPool; blocked: boolean;
  /** Mayor que 0 cuando se pide desde «Mejores equipos»: la búsqueda arranca sola. */
  request: number; onRequestDone: () => void; onApply: (team: Member[]) => void;
}) {
  const [keep, setKeep] = useState(false);
  const [found, setFound] = useState<{ key: string; result: Awaited<ReturnType<typeof searchNatures>>; before: Member[] } | null>(null);
  const search = useSearch(pool, conditions);
  const section = useRef<HTMLElement>(null);
  const set = team.filter(m => m.nature).length;

  async function go() {
    const members = team;
    const locked = keep ? members.map((m, i) => (m.nature ? i : -1)).filter(i => i >= 0) : [];
    setFound(null);
    const result = await search.start((run, onProgress) => searchNatures({ team: members, locked, run, onProgress }));
    if (result) setFound({ key: stateKey, result, before: members });
  }
  useEffect(() => {
    if (!request || blocked) return;
    onRequestDone();
    section.current?.scrollIntoView({ block: 'start' });
    void go();
  }, [request, blocked]);

  const current = found?.key === stateKey ? found : null;
  const r = current?.result;
  const diff = r && clearDiff(r.base, r.run);
  const changed = r?.rows.some(x => !sameNature(x.before, x.after));
  return (
    <section className="panel" aria-labelledby="natures-title" ref={section}>
      <div className="section-head"><h2 id="natures-title">Qué naturaleza le va a cada uno</h2></div>
      <p>Prueba en tu equipo las 20 naturalezas de cada Pokémon, que suben una estadística un 20 % y bajan otra un 20 %, y la neutra. Solo te propone cambios si con ellos ganas más con claridad.</p>
      <div className="swap-tools">
        {set > 0 && <label className="check"><input type="checkbox" checked={keep} disabled={set === team.length} onChange={e => setKeep(e.target.checked)} />{set === 1 ? 'Respetar la que ya he puesto' : `Respetar las ${set} que ya he puesto`}</label>}
        {search.progress
          ? <button type="button" className="btn" onClick={search.cancel}>Cancelar</button>
          : <button type="button" className="btn btn-main" disabled={blocked || (keep && set > 0 && set === team.length)} onClick={go}>Buscar naturalezas</button>}
      </div>
      <Status search={search} />
      {found && !current && !search.progress && <p className="hint">El equipo o el combate han cambiado desde la última búsqueda.</p>}
      {current && r && diff && (
        <>
          <div className="nature-total" role="status">
            <b>{rate(r.run.wins / r.run.trials)}</b>
            <span>{changed ? <>{diff.low > 0 ? <span className="tone-good">{pp(diff.mean)}</span> : 'sin diferencia clara'} frente al {rate(r.base.wins / r.base.trials)} de ahora</> : 'Ninguna naturaleza mejora este equipo con claridad.'}</span>
            {changed && <button type="button" className="btn btn-main" onClick={() => onApply(r.team)}>Aplicar naturalezas</button>}
          </div>
          <ul className="nature-list">
            {r.rows.map(row => {
              const s = dex.get(current.before[row.slot].id)!;
              return (
                <li key={row.slot}>
                  <span className="swap-pair">
                    <Art species={s} shiny={current.before[row.slot].shiny} small />
                    <span><b>{s.name}</b><span className={row.after ? 'nature' : 'nature is-neutral'}>{natureLabel(row.after)}</span>{STATUS[row.status] && <small>{STATUS[row.status]}</small>}</span>
                  </span>
                  {row.status === 'better' && <small className="tone-good">{pp(row.gain!.mean)}</small>}
                </li>
              );
            })}
          </ul>
          <p className="hint">
            La cifra de cada uno es lo que pierde el equipo ajustado si solo a él le dejas la naturaleza de antes. No se suman: la mejora del equipo entero es la de arriba.
            Se ajustan de uno en uno, en dos vueltas y con {num(NATURE_BUDGET.final)} combates al final: puede haber otra combinación parecida o algo mejor.
          </p>
        </>
      )}
    </section>
  );
}

/** Dentro de «Ajustar»: qué naturaleza le va a ese Pokémon contra este jefe, con el resto del equipo como está. */
export function NatureAdvice({ team, slot, legal, focus, name, bossName, conditions, sim, pool, onPick }: {
  team: Member[]; slot: number; /** Pokémon que pueden pelear juntos. */ legal: boolean; /** Se ha abierto para esto: baja hasta aquí. */ focus: boolean; name: string; bossName: string;
  conditions: Conditions; sim: Simulator; pool: SimPool; onPick: (n: Nature | null) => void;
}) {
  const member = team[slot];
  const [found, setFound] = useState<{ key: string; options: NatureOption[] } | null>(null);
  const search = useSearch(pool, conditions);
  // Ponerle una de las medidas no obliga a repetir: las cifras son las mismas.
  const key = JSON.stringify([conditions, team.map((m, i) => (i === slot ? { ...m, nature: null } : m))]);
  const options = found?.key === key ? found.options : null;
  const known = !!options?.some(o => sameNature(o.nature, member.nature));
  useEffect(() => {
    if (!legal || known) return;
    // Espera un poco: el nivel se escribe cifra a cifra.
    const wait = setTimeout(async () => {
      const result = await search.start((run, onProgress) => searchNature({ team, slot, run, onProgress }));
      if (result) setFound({ key, options: result });
    }, 300);
    return () => { clearTimeout(wait); search.cancel(); };
  }, [key, legal, known]);

  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focus) return;
    const frame = requestAnimationFrame(() => section.current?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [focus]);

  const title = <h3 className="group-title">Mejor naturaleza contra {bossName}</h3>;
  if (!legal) {
    const guesses: [string, Nature][] = likelyNatures(sim, member.id, conditions).slice(0, 2).map((n, i) => [i ? 'Para aguantar más' : 'Para pegar más', n]);
    return (
      <section className="nature-advice" aria-label="Mejor naturaleza" ref={section}>
        {title}
        <ul>
          {guesses.map(([why, n]) => (
            <li key={why} className="nature-option is-guess">
              <span><span className="nature">{natureLabel(n)}</span><small>{why}</small></span>
              {sameNature(n, member.nature) ? <small>Puesta</small> : <button type="button" className="btn" aria-label={`Poner ${natureSpoken(n)}`} onClick={() => onPick(n)}>Poner</button>}
            </li>
          ))}
        </ul>
        <p className="hint">Son orientativas y no llevan porcentaje: para medir las 20 hace falta un equipo que pueda pelear.</p>
      </section>
    );
  }
  const now = options?.find(o => sameNature(o.nature, member.nature));
  const top = options?.[0];
  const close = (o: NatureOption) => clearDiff(o.run, top!.run).low <= 0;
  const gain = now && top && clearDiff(now.run, top.run);
  return (
    <section className="nature-advice" aria-label="Mejor naturaleza" ref={section}>
      {title}
      {options && known && !search.progress && top && gain ? (
        <>
          <p role="status">
            {now === top ? <>{name} ya lleva la que mejor le va.</>
              : gain.low > 0 ? <>Con <b>{natureLabel(top.nature)}</b> el equipo sube <span className="tone-good">{pp(gain.mean)}</span> frente a la de ahora.</>
              : <>Aquí la naturaleza de {name} casi no cambia el porcentaje. Si le vas a poner una, la primera es la que mejor sale.</>}
          </p>
          <ul>
            {options.map(o => (
              <li key={natureLabel(o.nature)} className="nature-option">
                <span>
                  <span className={o.nature ? 'nature' : 'nature is-neutral'}>{natureLabel(o.nature)}</span>
                  {o !== top && close(o) && <small>Casi igual que la primera</small>}
                </span>
                <b>{rate(o.run.wins / o.run.trials)}</b>
                {o === now ? <small>Puesta</small> : <button type="button" className="btn" aria-label={`Poner ${natureSpoken(o.nature)}`} onClick={() => onPick(o.nature)}>Poner</button>}
              </li>
            ))}
          </ul>
          <p className="hint">Es lo que gana el equipo entero en {num(ONE_NATURE_BUDGET.final)} combates si a {name} le pones cada una. Se han probado las 20 con los otros cinco como los tienes. Si cambias a otro, puede cambiar la mejor.</p>
        </>
      ) : <Status search={search} />}
    </section>
  );
}
