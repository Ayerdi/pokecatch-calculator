// Examen contra el código del juego. Se pasa después de `data:import` y antes de publicar.
//   npm run data:exam                          lo que falte; reanuda por jefe
//   npm run data:exam -- --accept              guarda la foto de las reglas después de revisar lo nuevo
//   npm run data:exam -- --bosses=73831,717 --fights=120 --pages=3 --force
import fs from 'node:fs';
import type { Dex } from '../../src/core/legality.ts';
import { openAir } from '../../src/core/sky.ts';
import { ALL_NATURES } from '../../src/core/natures.ts';
import { eliteBossProfile } from '../../src/engine/elite-knobs.mjs';
import { STATUS_IMMUNE } from '../../src/engine/status-rules.mjs';
import { weatherDamageMult } from '../../src/engine/weather-rules.mjs';
import type { BestTeam, Boss, Member } from '../../src/core/types.ts';
import { gaps, suspicious, type Gap } from './compare.ts';
import { dice, examTeams } from './teams.ts';
import { currentBundle, openGame, type Fight, type Foe } from './game.ts';
import { changes, combatRules } from './rules.ts';
import { at, dataSeal, EXAM, fastSimulator, loadGame, PHOTO, photoSeal, readExam, replay, sameReplay, type BossExam, type Trial } from './seal.ts';

const arg = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const flag = (name: string) => process.argv.includes(`--${name}`);
const FIGHTS = Number(arg('fights') ?? 120), PAGES = Number(arg('pages') ?? 3), OURS = 4000;

const game = loadGame(), sim = fastSimulator(game);
const dex: Dex = new Map(game.species.map(s => [s.id, s]));
const best = new Map<number, BestTeam>(JSON.parse(fs.readFileSync(new URL('../../public/data/best-teams.json', import.meta.url), 'utf8')).teams.map((t: BestTeam) => [t.bossId, t]));
const name = (id: number) => dex.get(id)?.name ?? String(id);
const bundle = await currentBundle();
const meta = JSON.parse(fs.readFileSync(new URL('../../public/data/meta.json', import.meta.url), 'utf8'));
console.log(`Juego publicado: ${bundle.version} (${bundle.build}). Datos de la calculadora: ${meta.gameVersion} (${meta.gameBuild}).`);
const { browser, newPage } = await openGame(bundle);
try { process.exitCode = await main(); } finally { await browser.close(); }

async function main(): Promise<number> {
  const page = await newPage();

  // 1. ¿Hay reglas que no conocemos?
  const shape = await page.evaluate(() => (window as any).__exam.shape());
  const code = combatRules(bundle.source);
  const photo = { ...shape, code: code.map(r => r.hash) };
  const old = fs.existsSync(PHOTO) ? JSON.parse(fs.readFileSync(PHOTO, 'utf8')) : null;
  if (flag('accept')) {
    const text = JSON.stringify(photo, null, 1) + '\n';
    if (!old || JSON.stringify(old) !== JSON.stringify(photo)) fs.writeFileSync(PHOTO, text);
    console.log('Foto de las reglas guardada.');
  } else {
    const news = old ? [...changes(old.fields, shape.fields), ...changes(old.values, shape.values)] : ['no hay foto anterior'];
    const fresh = old ? code.filter(r => !old.code.includes(r.hash)) : [];
    if (news.length || fresh.length) {
      const path = new URL('../../.official/cambios.txt', import.meta.url);
      fs.writeFileSync(path, fresh.map(r => `// usa ${r.at}\n${r.code}`).join('\n\n'));
      console.error(`\nEl juego trae reglas sin revisar:\n${news.map(n => `  ${n}`).join('\n')}\n  funciones de combate nuevas o cambiadas: ${fresh.length} (${path.pathname})`);
      console.error('Revísalas, pásalas al motor si hace falta y repite con --accept.');
      return 2;
    }
  }

  // 2. Tablas: tienen que ser iguales.
  const wrong = await compareTables(page);
  if (wrong.length) {
    console.error(`\nLas tablas no coinciden con el juego (${wrong.length}):\n${wrong.slice(0, 40).map(w => `  ${w}`).join('\n')}`);
    return 1;
  }
  console.log('Tablas iguales: especies, movimientos, tipos, estados, fichas y jefes.');

  // 3. Combates.
  const only = arg('bosses')?.split(',').map(Number);
  const before = readExam();
  // Un examen vale para otra versión si ni las reglas ni nuestros resultados han cambiado.
  const valid = new Map((before && before.photo === photoSeal() ? before.bosses : []).map(b => [b.id, b]));
  const done = new Map<number, BossExam>();
  for (const b of game.bosses) {
    const last = valid.get(b.id);
    if (last?.ok && !flag('force') && sameReplay(sim, last)) done.set(b.id, last);
  }
  const queue = game.bosses.filter(b => !done.has(b.id) && (!only || only.includes(b.id)));
  const save = () => fs.writeFileSync(EXAM, JSON.stringify({
    build: bundle.build, version: bundle.version, checkedAt: new Date().toISOString().slice(0, 10), data: dataSeal(), photo: photoSeal(),
    bosses: game.bosses.flatMap(b => done.get(b.id) ?? []),
  }) + '\n');
  save();
  console.log(`${done.size} jefes ya examinados, ${queue.length} por examinar.`);
  const failed: string[] = [], t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(PAGES, queue.length) }, async (_, k) => {
    const own = k ? await newPage() : page;
    for (let boss = queue.shift(); boss; boss = queue.shift()) {
      const { exam, notes } = await examine(own, boss);
      done.set(boss.id, exam);
      save();
      const rates = exam.trials.map(t => `${(t.game.wins / t.game.fights * 100).toFixed(0)}/${(t.ours.wins / t.ours.fights * 100).toFixed(0)} %`).join(', ');
      console.log(`${exam.ok ? 'bien' : 'MAL '} ${name(boss.id)}: juego/nuestro ${rates} · ${done.size}/75 · ${Math.round((Date.now() - t0) / 1000)} s`);
      if (!exam.ok) { failed.push(name(boss.id)); for (const n of notes) console.log(`     ${n}`); }
    }
  }));
  // Un fallo pequeño repartido entre todos no se ve jefe a jefe, pero sí en la suma.
  let sum = 0, noise = 0;
  for (const t of [...done.values()].flatMap(b => b.trials)) {
    const p = t.ours.wins / t.ours.fights;
    sum += t.game.wins - p * t.game.fights;
    noise += Math.max(p * (1 - p), 1e-4) * t.game.fights * (1 + t.game.fights / t.ours.fights);
  }
  const total = [...done.values()].flatMap(b => b.trials).reduce((a, t) => a + t.game.fights, 0), z = sum / Math.sqrt(noise || 1);
  console.log(`En conjunto: ${total} combates del juego, diferencia media ${(sum / total * 100).toFixed(2)} puntos (z ${z.toFixed(1)}).`);
  if (Math.abs(z) > 4) failed.push('el conjunto');
  if (failed.length) { console.error(`No publiques: no cuadra ${failed.join(', ')}.`); return 1; }
  if (done.size < game.bosses.length) { console.error(`Faltan ${game.bosses.length - done.size} jefes.`); return 1; }
  console.log('Los 75 jefes aprueban.');
  return 0;
}

type Page = Awaited<ReturnType<typeof newPage>>;

async function compareTables(page: Page): Promise<string[]> {
  const wrong: string[] = [];
  const same = (what: string, theirs: unknown, ours: unknown) => {
    const a = JSON.stringify(theirs), b = JSON.stringify(ours);
    if (a !== b) wrong.push(`${what}: juego ${a}, nosotros ${b}`);
  };
  const sorted = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  // Fichas con nivel, brillo, rango y naturaleza variados.
  const next = dice(7);
  const cases: Member[] = game.species.map(s => ({
    id: s.id, shiny: next() < 0.5, bonus: 0, rank: Math.floor(next() * 6), level: 1 + Math.floor(next() * 100),
    nature: ALL_NATURES[Math.floor(next() * ALL_NATURES.length)], ban: [],
  }));
  const t = await page.evaluate(([m, i, c]) => (window as any).__exam.tables(m, i, c), [Object.keys(game.moves), game.species.map(s => s.id), cases] as const);
  if (t.extra.length) wrong.push(`Pokémon que nos faltan: ${t.extra.join(', ')}`);
  for (const s of game.species) {
    const g = t.species[s.id];
    if (!g) { wrong.push(`${s.name}: ya no está en el juego`); continue; }
    same(`${s.name}, tipos`, g.types, s.types);
    same(`${s.name}, estadísticas`, sorted(g.stats), sorted(s.stats));
  }
  for (const [key, m] of Object.entries(game.moves)) {
    const g = t.moves[key];
    if (!g) { wrong.push(`${m.name}: ya no está en el juego`); continue; }
    same(`${m.name}, tipo`, g.type, m.type);
    same(`${m.name}, categoría`, g.cat, m.cat);
    if (m.cat !== 'status') same(`${m.name}, potencia`, g.power, sim.movePower(key));
    same(`${m.name}, estado`, g.status, m.status);
  }
  for (const [a, row] of Object.entries(game.typeChart)) for (const d of Object.keys(game.types)) same(`${a} contra ${d}`, t.chart[a]?.[d] ?? 1, row[d] ?? 1);
  for (const [status, types] of Object.entries(t.immune)) same(`inmunes a ${status}`, [...types as string[]].sort(), [...STATUS_IMMUNE[status] ?? []].sort());
  cases.forEach((c, i) => {
    const mine = sim.memberSheet(c, at(game.bosses[0].id, 5));
    if (c.rank === 5 || c.rank === 0) { same(`${name(c.id)}, PS de la ficha`, t.mons[i].hp, mine.hp); same(`${name(c.id)}, ficha`, sorted(t.mons[i].stats), sorted(mine.stats)); }
  });
  const known = new Set(game.bosses.flatMap(b => [b.id, b.zone.id]));
  for (const z of t.zones) for (const id of z.forms ?? [z.id]) if (!known.has(id)) wrong.push(`Jefe que nos falta: ${name(id)} (zona ${z.id})`);
  for (const boss of game.bosses) for (const stage of boss.shinyOnly ? [6] : [1, 2, 3, 4, 5, 6]) {
    const foe: Foe | null = await page.evaluate(([id, s]) => (window as any).__exam.foe(id, s), [boss.id, stage] as const);
    const where = `${name(boss.id)}, etapa ${stage}`;
    if (!foe) { wrong.push(`${where}: el juego no deja empezar`); continue; }
    const mine = sim.bossSheet(at(boss.id, stage));
    same(`${where}, id`, foe.id, boss.id);
    same(`${where}, PS`, foe.hp, mine.hp);
    same(`${where}, estadísticas`, sorted(foe.stats), sorted(mine.stats));
    same(`${where}, fuerza`, +foe.power.toFixed(6), +eliteBossProfile(boss.zone, stage, game.config).power.toFixed(6));
    same(`${where}, clima que cambia cada hora`, foe.open, openAir(boss.id));
    same(`${where}, estallido`, foe.burst, boss.zone.burst ?? null);
    for (const type of Object.keys(game.types)) same(`${where}, clima sobre ${type}`, +foe.mult[type].toFixed(6), +weatherDamageMult(mine.weather, type, mine.night, mine.weatherDamage).toFixed(6));
  }
  return wrong;
}

async function play(page: Page, boss: Boss, team: Member[], count: number): Promise<Fight[]> {
  const fights: Fight[] = [];
  while (fights.length < count) {
    const r: { out: Fight[]; error?: string } = await page.evaluate(
      ([id, t, most]) => (window as any).__exam.fights(id, 6, t, 8000, most), [boss.id, team, count - fights.length] as const);
    if (r.error) throw new Error(`${name(boss.id)}: ${r.error}`);
    fights.push(...r.out);
  }
  return fights;
}

async function examine(page: Page, boss: Boss): Promise<{ exam: BossExam; notes: string[] }> {
  const trials: Trial[] = [], notes: string[] = [];
  let ok = true, worst = 0;
  for (const team of examTeams(game, sim, boss, best.get(boss.id)!)) {
    const ours = sim.run(team, at(boss.id), 0, OURS, true);
    const bossHp = sim.bossSheet(at(boss.id)).hp;
    const names = team.map(m => name(m.id));
    let fights = await play(page, boss, team, FIGHTS);
    let bad: Gap[] = gaps(fights, ours, bossHp, names).filter(g => suspicious(g));
    if (bad.length) {
      // Son unas 3.900 comparaciones: alguna sale mal por azar. Solo suspende si se repite con combates nuevos.
      const again = await play(page, boss, team, FIGHTS * 2);
      const second = new Map(gaps(again, ours, bossHp, names).map(g => [g.what, g]));
      bad = bad.map(g => ({ ...second.get(g.what)!, first: g.z })).filter(g => Math.sign(g.z) === Math.sign((g as any).first) && suspicious(g, 3));
      fights = [...fights, ...again];
    }
    const all = gaps(fights, ours, bossHp, names);
    worst = Math.max(worst, Math.abs(all[0].z));
    if (bad.length) {
      ok = false;
      notes.push(...bad.slice(0, 6).map(g => `${g.what}: juego ${(g.game * 100).toFixed(1)} %, nosotros ${(g.ours * 100).toFixed(1)} % (z ${g.z.toFixed(1)})`));
    }
    const round = (x: number) => Math.round(x * 1e4) / 1e4;
    trials.push({
      team, replay: replay(sim, boss.id, team),
      game: { fights: fights.length, wins: fights.filter(f => f.won).length, left: round(fights.reduce((a, f) => a + f.left, 0) / fights.length) },
      ours: { fights: OURS, wins: ours.wins, left: round(1 - ours.damage / OURS) },
    });
  }
  return { exam: { id: boss.id, ok, worst: Math.round(worst * 10) / 10, trials }, notes };
}
