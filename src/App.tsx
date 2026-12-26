import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { teamIssues, type Dex } from './core/legality.ts';
import { ownedBox } from './core/owned.ts';
import { isAbort, SimPool } from './core/pool.ts';
import { bestTeamMembers, decodeState, encodeState, newMember, membersOf, padTeam, type AppState } from './core/share.ts';
import { readSave, type Box } from './core/save.ts';
import { createSimulator } from './core/simulator.ts';
import { openAir } from './core/sky.ts';
import { formOfWeek, isOut, oneStage } from './core/week.ts';
import { num, rate } from './core/stats.ts';
import { fastOf, variantOf, withSub } from './core/subs.ts';
import { clock, teamTime } from './core/clock.ts';
import type { BestTeam, Boss, Conditions, Game, Member, Meta, RunStats, Slot, Sub } from './core/types.ts';
import { Art, Types } from './ui/art.tsx';
import type { Goal } from './core/my-team.ts';
import { BestTeams } from './ui/BestTeams.tsx';
import { Changelog, VERSION } from './ui/Changelog.tsx';
import { Compare, Library, Lineup, type SavedTeam } from './ui/Extras.tsx';
import { MyPc } from './ui/MyPc.tsx';
import { MyTeamSearch, NatureSearch, Swaps } from './ui/Search.tsx';
import { modifiers, REGION, STAGE, WEATHER, WEATHER_OPTIONS } from './ui/labels.ts';
import { Method } from './ui/Method.tsx';
import { BossPicker, MonPicker } from './ui/Pickers.tsx';
import { PosterDialog } from './ui/PosterDialog.tsx';
import { Breakdown, DEFAULT_TRIALS, ResultPanel, type Outcome } from './ui/Result.tsx';
import { MemberEditor, Team } from './ui/Team.tsx';

/** El examen contra el código del juego (`npm run data:exam`): con qué versión y qué jefes lo han aprobado. */
interface Exam { build: string; bosses: { id: number; ok: boolean }[] }
interface Data { game: Game; meta: Meta; best: BestTeam[]; exam: Exam; dex: Dex }
const DEFAULT_BOSS = 73831;
/** La versión que sirve el juego ahora mismo. Si no se puede leer, no se dice nada. */
const liveBuild = () => fetch('https://pokecatch-online.app/boot.js')
  .then(async res => (res.ok ? /window\.BUILD="([0-9a-f]+)"/.exec(await res.text())?.[1] ?? null : null)).catch(() => null);
/** Un equipo publicado, en las condiciones en las que se buscó. */
const bestState = (t: BestTeam, change?: { slot: number; sub: Sub }): AppState => ({
  conditions: { bossId: t.bossId, stage: 6, phase: 'day', weather: 'zone' }, team: padTeam(change ? withSub(t, change.slot, change.sub) : bestTeamMembers(t)),
});
const EXAMPLES = [
  { name: 'Sin Mega y con Kyogre sin shiny', query: 'jefe=73831&equipo=382.n,80,226,272,593,365' },
];
const json = async (file: string) => {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
};
const store = {
  get<T>(key: string, fallback: T): T {
    try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; }
  },
  set(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* navegación privada */ } },
};

export function Root() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    Promise.all([json('game.json'), json('meta.json'), json('best-teams.json'), json('exam.json')])
      .then(([game, meta, best, exam]) => setData({ game, meta, best: best.teams, exam, dex: new Map(game.species.map((s: Game['species'][number]) => [s.id, s])) }))
      .catch(() => setFailed(true));
  }, []);
  if (failed) return <div className="boot"><p>No se han podido cargar los datos.</p><button type="button" className="btn" onClick={() => location.reload()}>Reintentar</button></div>;
  if (!data) return <div className="boot" role="status"><p>Cargando Pokédex…</p></div>;
  return <App {...data} />;
}

type Route = 'simular' | 'equipos' | 'pc' | 'metodo' | 'novedades';
const PAGES: Route[] = ['equipos', 'pc', 'metodo', 'novedades'];
const NAV: [Route, string][] = [['simular', 'Simular'], ['equipos', 'Mejores equipos'], ['pc', 'Mis Pokémon'], ['metodo', 'Cómo se calcula']];
/** #/?jefe=…  ·  #/equipos  ·  #/pc  ·  #/metodo  ·  #/novedades */
function readHash(): { route: Route; query: string } {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { route: PAGES.find(p => p === path) ?? 'simular', query };
}

function App({ game, meta, best, exam, dex }: Data) {
  const sim = useMemo(() => createSimulator(game), [game]);
  const pool = useMemo(() => new SimPool(game), [game]);
  const [route, setRoute] = useState<Route>(() => readHash().route);
  const champion = bestState(best.find(t => t.bossId === DEFAULT_BOSS)!);
  const [state, setState] = useState<AppState>(() =>
    decodeState(readHash().query, game, WEATHER_OPTIONS) ?? decodeState(store.get('pcc.last', ''), game, WEATHER_OPTIONS) ?? champion);
  const examples = [{ name: 'El mejor contra Groudon primal', query: encodeState(champion, game) }, ...EXAMPLES];
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [reference, setReference] = useState<Outcome | null>(null);
  const [live, setLive] = useState<RunStats | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dialog, setDialog] = useState<null | 'boss' | 'library' | 'poster' | { pick: number } | { edit: number; nature?: boolean }>(null);
  const [saved, setSaved] = useState<SavedTeam[]>(() => store.get('pcc.teams', []));
  const [box, setBox] = useState<Box | null>(() => {
    const kept = store.get<Box | null>('pcc.pc', null);
    // Una forma que ya no esté en el juego no debe tirar la página.
    return kept?.members ? { ...kept, members: kept.members.filter(m => dex.has(m.id)), raise: kept.raise?.filter(m => dex.has(m.id)) } : null;
  });
  const own = useMemo(() => (box?.members.length ? ownedBox(box, game, dex) : null), [box, game, dex]);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? 'light');
  const [natureRequest, setNatureRequest] = useState(0);
  const [swapRequest, setSwapRequest] = useState(0);
  const [mineRequest, setMineRequest] = useState(0);
  const abort = useRef<AbortController | null>(null);

  const { conditions, team } = state;
  const boss = game.bosses.find(b => b.id === conditions.bossId)!;
  const bossSpecies = dex.get(boss.id)!;
  const sheet = useMemo(() => sim.bossSheet(conditions), [sim, conditions]);
  const members = useMemo(() => membersOf(team), [team]);
  const issues = useMemo(() => teamIssues(team, conditions.bossId, dex), [team, conditions.bossId, dex]);
  const key = useMemo(() => encodeState(state, game), [state, game]);
  const stale = outcome?.key !== key;

  useEffect(() => {
    store.set('pcc.last', key);
    if (route === 'simular') history.replaceState(null, '', `#/?${key}`);
  }, [key, route]);
  useEffect(() => {
    const onHash = () => {
      const next = readHash();
      setRoute(next.route);
      const decoded = decodeState(next.query, game, WEATHER_OPTIONS);
      if (decoded) setState(decoded);
      scrollTo(0, 0);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, [game]);

  const simulate = useCallback(async (target: AppState, trials: number): Promise<Outcome | null> => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError(null);
    setProgress(0);
    setLive(null);
    const members = membersOf(target.team);
    try {
      let last = 0;
      const [run] = await pool.runTeams([members], target.conditions, trials, {
        detail: true, signal: controller.signal,
        onProgress: (done, total, [partial]) => {
          const now = performance.now();
          if (now - last < 90) return;
          last = now;
          setProgress(done / total);
          setLive({ ...partial });
        },
      });
      const next = { team: members, conditions: target.conditions, run, key: encodeState(target, game) };
      setOutcome(next);
      return next;
    } catch (e) {
      if (!isAbort(e)) setError('La simulación ha fallado. Recarga la página y prueba otra vez.');
      return null;
    } finally {
      if (abort.current === controller) { setBusy(false); setLive(null); }
    }
  }, [pool, game]);

  // La primera carga (o un enlace compartido) llega ya con su cifra.
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current || route !== 'simular') return;
    booted.current = true;
    if (!issues.length) void simulate(state, DEFAULT_TRIALS);
  }, [route, issues, state, simulate]);

  const setConditions = (patch: Partial<Conditions>) => setState(s => ({ ...s, conditions: { ...s.conditions, ...patch } }));
  const setTeam = (next: Slot[]) => setState(s => ({ ...s, team: next }));
  const setMember = (slot: number, m: Slot) => setTeam(team.map((x, i) => (i === slot ? m : x)));
  const go = (target: Route) => {
    location.hash = target === 'simular' ? `#/?${key}` : `#/${target}`;
  };
  const link = `${location.origin}${location.pathname}#/?${key}`;
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { prompt('Copia el enlace:', link); }
  };
  const loadBest = async (t: BestTeam, then: 'load' | 'mine' | 'poster' | 'natures', change?: { slot: number; sub: Sub }) => {
    const next = bestState(t, change);
    if (then === 'mine') next.team = next.team.map(m => (m && own?.find(dex.get(m.id)!)) ?? m);
    booted.current = true;
    setState(next);
    location.hash = `#/?${encodeState(next, game)}`;
    const done = await simulate(next, DEFAULT_TRIALS);
    if (done && then === 'poster') setDialog('poster');
    if (done && then === 'natures') setNatureRequest(n => n + 1);
  };
  const applyTeam = (next: Member[]) => {
    const target = { conditions, team: padTeam(next) };
    if (outcome && !stale && !reference) setReference(outcome);
    setState(target);
    void simulate(target, DEFAULT_TRIALS);
  };
  const saveTeams = (list: SavedTeam[]) => { setSaved(list); store.set('pcc.teams', list); };
  const importSave = (text: string): string | null => {
    try {
      const next = readSave(text, game);
      setBox(next);
      store.set('pcc.pc', next);
      return null;
    } catch (e) { return e instanceof Error ? e.message : 'No se ha podido leer la partida.'; }
  };
  const forget = () => { setBox(null); try { localStorage.removeItem('pcc.pc'); } catch { /* da igual */ } };
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('pcc.theme', next); } catch { /* da igual */ }
    setTheme(next);
  };
  const [goal, setGoal] = useState<Goal>('safe');
  const [outdated, setOutdated] = useState(false);
  useEffect(() => { void liveBuild().then(build => setOutdated(!!build && build !== meta.gameBuild)); }, [meta]);
  const posterInput = useMemo(() => outcome && ({
    game, meta, boss: dex.get(outcome.conditions.bossId)!, bossHp: sim.bossSheet(outcome.conditions).hp, weather: sim.bossSheet(outcome.conditions).weather,
    place: game.bosses.find(b => b.id === outcome.conditions.bossId)!.place, isMega: game.bosses.find(b => b.id === outcome.conditions.bossId)!.set === 'mega',
    conditions: outcome.conditions, team: outcome.team, species: outcome.team.map(m => dex.get(m.id)!), run: outcome.run,
    site: `${location.host}${location.pathname}`.replace(/\/(index\.html)?$/, ''),
  }), [outcome, game, meta, dex, sim]);

  const recommended = best.find(t => t.bossId === boss.id);
  const variant = variantOf(recommended, team);
  /** ¿Está puesto ese equipo publicado, tal cual? */
  const isOn = (t: BestTeam) => encodeState({ conditions, team: padTeam(bestTeamMembers(t)) }, game) === key;
  const untouched = !!recommended && [recommended, fastOf(recommended)].some(isOn);
  const usualFight = conditions.stage === 6 && conditions.weather === 'zone';
  const pickBoss = (b: Boss) => {
    setDialog(null);
    if (b.id === boss.id) return;
    const next = best.find(t => t.bossId === b.id);
    // Quien no ha tocado el equipo recibe el del nuevo jefe, ya simulado. El que se ha montado uno propio lo conserva.
    if (next && (untouched || variant || team.every(m => !m))) void loadBest(goal === 'fast' ? fastOf(next) : next, 'load');
    else setConditions({ bossId: b.id, weather: 'zone', ...(oneStage(b) ? { stage: 6 } : {}) });
  };
  const examined = !outdated && exam.build === meta.gameBuild && exam.bosses.some(b => b.id === boss.id && b.ok);
  const mods = modifiers(game, sheet.weather, sheet.night ? 'night' : 'day', sheet.weatherDamage);
  const colors = bossSpecies.types.map(t => game.types[t].color);
  return (
    <>
      <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Ir al contenido</a>
      <header className="top">
        <a className="brand" href="#/" onClick={e => { e.preventDefault(); go('simular'); }}>Calculadora PokéCatch</a>
        <nav aria-label="Secciones">
          {NAV.map(([k, label]) => (
            <a key={k} href={k === 'simular' ? `#/?${key}` : `#/${k}`} aria-current={route === k ? 'page' : undefined}>{label}</a>
          ))}
        </nav>
        <button type="button" className="btn-quiet theme" onClick={toggleTheme}>{theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}</button>
      </header>

      {outdated && <p className="notice" role="status">El juego se ha actualizado después de {meta.gameVersion}, la última versión que hemos revisado. Si ha cambiado algo del combate, estas cifras pueden no cuadrar.</p>}
      {route === 'equipos' && <BestTeams game={game} dex={dex} teams={best} own={own} goal={goal} onGoal={setGoal} onLoad={loadBest} />}
      {route === 'pc' && <MyPc game={game} dex={dex} box={box} onImport={importSave} onForget={forget} bossId={boss.id} goal={goal} onGoal={setGoal}
        onSearch={bossId => {
          const next = { ...state, conditions: { ...conditions, bossId, stage: 6, weather: 'zone' } };
          booted.current = true;
          abort.current?.abort();
          setState(next);
          setMineRequest(n => n + 1);
          location.hash = `#/?${encodeState(next, game)}`;
        }} />}
      {route === 'novedades' && <Changelog />}
      {route === 'metodo' && <Method meta={meta} />}
      {route === 'simular' && (
        <main id="main" tabIndex={-1}>
          {variant && recommended && (
            <div className="variant" role="status">
              <p><b>Variante del recomendado: {dex.get(variant.sub.id)!.name} por {dex.get(recommended.team[variant.slot])!.name}.</b> Los demás son los mismos. Si cambias otro, vuelve a simular.</p>
              <button type="button" className="btn" onClick={() => void loadBest(recommended, 'load')}>Volver al recomendado</button>
            </div>
          )}
          <section className="plate" style={{ '--t1': colors[0], '--t2': colors[1] ?? colors[0] } as React.CSSProperties} aria-label="Jefe">
            <div className="plate-text">
              <p className="plate-where"><b>{boss.set === 'mega' ? 'Incursión Mega' : `Élite ${STAGE[conditions.stage]}${conditions.stage === 6 ? ' ✦' : ''}`}</b> {boss.place}{boss.set === 'elite' && `, ${REGION[boss.region]}`}</p>
              <h1>{bossSpecies.name}</h1>
              <Types species={bossSpecies} game={game} />
              {boss.weekly && (isOut(boss)
                ? <p className="plate-week">Es la forma de esta semana. Cambia cada lunes.</p>
                : <p className="plate-week">Esta semana sale {dex.get(formOfWeek(boss.weekly, Date.now()))!.name}{formOfWeek(boss.weekly, Date.now()) === boss.weekly[0] && ' en su forma normal'}. <button type="button" className="btn btn-quiet" onClick={() => pickBoss(game.bosses.find(b => b.id === formOfWeek(boss.weekly!, Date.now()))!)}>Verla</button></p>)}
              <dl className="plate-facts">
                <div><dt>PS</dt><dd>{num(sheet.hp)}</dd></div>
                <div><dt>Ataque</dt><dd>{num(sheet.stats.atk)}</dd></div>
                <div><dt>At. Esp.</dt><dd>{num(sheet.stats.spa)}</dd></div>
                <div><dt>Velocidad</dt><dd>{num(sheet.stats.spe)}</dd></div>
                <div><dt>Daño</dt><dd>×{num(sheet.power, 2)}</dd></div>
              </dl>
              <button type="button" className="btn btn-ink" onClick={() => setDialog('boss')}>Elegir entre los {game.bosses.length} jefes</button>
            </div>
            <div className="plate-art"><Art species={bossSpecies} shiny={conditions.stage === 6} /></div>
          </section>
          <div className="conditions" role="group" aria-label="Condiciones del combate">
            {!oneStage(boss) && (
              <label className="inline-field">Etapa
                <select value={conditions.stage} onChange={e => setConditions({ stage: Number(e.target.value) })}>
                  {[6, 5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{n === 6 ? 'VI ✦ (shiny)' : STAGE[n]}</option>)}
                </select>
              </label>
            )}
            <label className="inline-field">Clima
              <select value={conditions.weather} onChange={e => setConditions({ weather: e.target.value })}>
                <option value="zone">El de la zona ({(boss.zone.weather ? WEATHER[boss.zone.weather] : openAir(boss.id) ? 'Despejado' : WEATHER.none).toLowerCase()})</option>
                {Object.entries(WEATHER).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            <p className="mods">{sheet.night && 'Noche en la zona · '}{mods || 'Sin cambios en el daño'}{openAir(boss.id)
              ? '. Aquí el clima cambia cada hora: mira cuál tienes en el juego y elígelo.'
              : conditions.weather !== 'zone' && '. Clima hipotético: esta zona no lo tiene.'}</p>
          </div>

          {recommended?.measured && (
            <section className="advised" aria-labelledby="advised-title">
              <h2 id="advised-title">El mejor equipo contra {bossSpecies.name}</h2>
              <ul>
                {(recommended.fast?.measured ? [recommended, fastOf(recommended)] : [recommended]).map((t, i) => {
                  const m = t.measured!;
                  const time = teamTime(m, 3);
                  const kind = i ? 'Más rápido' : 'Más seguro';
                  return (
                    <li key={kind}>
                      <div className="advised-score">
                        <h3>{kind}</h3>
                        <p><b>{rate(m.wins / m.trials)}</b> de victorias</p>
                        {time && <p>{clock(time.perWin)} por victoria</p>}
                        {t.team.length < 6 && <p>Con {t.team.length} basta</p>}
                      {isOn(t)
                        ? <span className="advised-on">Es el que tienes puesto</span>
                        : <button type="button" className={i ? 'btn' : 'btn btn-main'} aria-label={i ? 'Usar el rápido' : 'Usar el seguro'} onClick={() => void (usualFight ? loadBest(t, 'load') : applyTeam(bestTeamMembers(t)))}>Usar este</button>}
                      </div>
                      <Lineup team={bestTeamMembers(t)} dex={dex} game={game} own={own} />
                    </li>
                  );
                })}
              </ul>
              <p className="hint">Con todos shiny +10 % y rango 5{usualFight ? '' : ', medido en Élite VI con el clima de la zona. Úsalo y verás la cifra con lo que has elegido arriba'}. El tiempo es a ×3 y cuenta los combates que pierdes.{!recommended.fast?.measured && ' No hay otro claramente más rápido.'}</p>
            </section>
          )}

          <div className="bench">
            <Team
              game={game} dex={dex} team={team} issues={issues} onChange={setTeam}
              onPick={slot => setDialog({ pick: slot })} onEdit={(slot, nature) => setDialog({ edit: slot, nature })} onLibrary={() => setDialog('library')}
            />
            <ResultPanel
              examined={examined} outcome={outcome} live={live} stale={stale} busy={busy} progress={progress} blocked={issues.length > 0} error={error} copied={copied}
              onRun={n => void simulate(state, n)} onCancel={() => abort.current?.abort()} onPoster={() => setDialog('poster')} onLink={copyLink}
              onAdvice={() => setSwapRequest(n => n + 1)}
            />
            <div className="details">
              {!own && outcome && !stale && <Breakdown outcome={outcome} dex={dex} bossHp={sheet.hp} />}
              <MyTeamSearch
                request={mineRequest} onRequestDone={() => setMineRequest(0)} goal={goal} onGoal={setGoal}
                own={own} sim={sim} recommended={recommended} bossName={bossSpecies.name} conditions={conditions} dex={dex} pool={pool} blocked={busy} onApply={applyTeam}
              />
              {own && outcome && !stale && <Breakdown outcome={outcome} dex={dex} bossHp={sheet.hp} />}
              <Swaps
                own={own} team={members} conditions={conditions} stateKey={key} dex={dex} sim={sim} pool={pool} blocked={issues.length > 0 || busy}
                request={swapRequest} onRequestDone={() => setSwapRequest(0)} onApply={applyTeam}
              />
              <NatureSearch
                team={members} conditions={conditions} stateKey={key} dex={dex} pool={pool} blocked={issues.length > 0 || busy}
                request={natureRequest} onRequestDone={() => setNatureRequest(0)} onApply={applyTeam}
              />
              <Compare
                outcome={outcome} reference={reference} stale={stale} dex={dex}
                onPin={() => setReference(outcome)} onClear={() => setReference(null)}
                onSwap={() => { const r = reference!; if (outcome && !stale) setReference(outcome); setState({ conditions: r.conditions, team: padTeam(r.team) }); setOutcome(r); }}
                onRunReference={async () => {
                  const [run] = await pool.runTeams([reference!.team], conditions, outcome!.run.trials, { detail: true });
                  setReference({ team: reference!.team, conditions, run, key: encodeState({ team: padTeam(reference!.team), conditions }, game) });
                }}
              />
            </div>
          </div>
        </main>
      )}
      <footer className="foot">
        <p>Calculadora {VERSION}. <a href="#/novedades">Novedades</a></p>
        <p>Datos de PokéCatch {meta.gameVersion} (build {meta.gameBuild}). Es una simulación, no una promesa: en el juego puedes tener mejor o peor suerte.</p>
        <p>Hecho por aficionados, sin relación con PokéCatch ni con Nintendo. <a href="https://github.com/Ayerdi/pokecatch-calculator">Código en GitHub</a></p>
      </footer>

      {dialog === 'boss' && (
        <BossPicker game={game} dex={dex} current={boss.id} onClose={() => setDialog(null)}
          onPick={pickBoss} />
      )}
      {typeof dialog === 'object' && dialog && 'pick' in dialog && (
        <MonPicker game={game} dex={dex} team={team} slot={dialog.pick} bossId={boss.id} own={own} onClose={() => setDialog(null)}
          onPick={(s, mine) => {
            const old = team[dialog.pick];
            // Si tienes uno, el de referencia lleva tu Shinydex de su región.
            const yours = own?.exact(s.id);
            setMember(dialog.pick, mine ?? (yours ? newMember(s.id, yours.bonus) : old?.id === s.id ? old : newMember(s.id, old?.bonus ?? team.find(m => m?.shiny)?.bonus)));
            setDialog(null);
          }} />
      )}
      {typeof dialog === 'object' && dialog && 'edit' in dialog && team[dialog.edit] && (
        <MemberEditor game={game} dex={dex} team={team} slot={dialog.edit} legal={!issues.length} nature={!!dialog.nature} conditions={conditions} sim={sim} pool={pool}
          onSave={m => setMember(dialog.edit, m)} onClose={() => setDialog(null)} />
      )}
      {dialog === 'library' && (
        <Library
          saved={saved} current={key} examples={examples} dex={dex} onClose={() => setDialog(null)}
          describe={q => { const s = decodeState(q, game, WEATHER_OPTIONS); return s && { boss: dex.get(s.conditions.bossId)!.name, team: s.team }; }}
          onSave={name => saveTeams([{ name, query: key, savedAt: new Date().toISOString() }, ...saved])}
          onLoad={q => {
            const s = decodeState(q, game, WEATHER_OPTIONS)!;
            setState(s);
            setDialog(null);
            if (!teamIssues(s.team, s.conditions.bossId, dex).length) void simulate(s, DEFAULT_TRIALS);
          }}
          onDelete={i => saveTeams(saved.filter((_, k) => k !== i))}
        />
      )}
      {dialog === 'poster' && posterInput && <PosterDialog input={posterInput} onLink={copyLink} copied={copied} onClose={() => setDialog(null)} />}
    </>
  );
}
