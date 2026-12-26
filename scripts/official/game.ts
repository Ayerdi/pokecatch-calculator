// Abre el código público de PokéCatch en un Chromium sin conexión a sus servicios, para jugar combates y leer sus tablas.
// El código se descarga a .official/ (ignorado por git): es del juego y no se publica con la calculadora.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';

export const ROOT = path.resolve(import.meta.dirname, '../..');
const SITE = 'https://pokecatch-online.app/';
export interface Bundle { build: string; version: string; sha256: string; source: string }

/** Descarga la versión publicada ahora, o la reutiliza si ya está. */
export async function currentBundle(): Promise<Bundle> {
  const get = async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.text();
  };
  const boot = await get(SITE + 'boot.js');
  const build = /window\.BUILD="([^"]+)"/.exec(boot)?.[1];
  const file = /bundle\/app\.[0-9a-f]+\.js/.exec(boot)?.[0];
  if (!build || !file) throw new Error('boot.js ha cambiado de formato: no encuentro la versión o el archivo del juego.');
  const local = path.join(ROOT, '.official', path.basename(file));
  if (!fs.existsSync(local)) {
    fs.mkdirSync(path.dirname(local), { recursive: true });
    fs.writeFileSync(local, await get(SITE + file));
  }
  const source = fs.readFileSync(local, 'utf8');
  const version = /CHANGELOG=\[\{date:"[^"]+",title:"[^"]*?(v[\d.]+\d)/.exec(source)?.[1] ?? '';
  return { build, version, source, sha256: crypto.createHash('sha256').update(source).digest('hex') };
}

/** Deja a la vista el objeto con los módulos del juego y quita el arranque de la interfaz. Las reglas no se tocan. */
function expose(code: string): string {
  const proxy = /([\w$]+)=new Proxy\(Object\.create\(null\),\{get:/.exec(code);
  if (!proxy) throw new Error('El juego ha cambiado de estructura: no encuentro el objeto con sus módulos.');
  code = `${code.slice(0, proxy.index)}${proxy[1]}=__PCT__=${code.slice(proxy.index + proxy[1].length + 1)}`;
  let app = -1;
  for (const m of code.matchAll(/[\w$]\.App\s*=\s*\{/g)) app = m.index;
  if (app > 0) {
    const cut = Math.max(code.lastIndexOf('}(),function(){', app), code.lastIndexOf('}(),(()=>{', app));
    if (cut > 0) code = code.slice(0, cut + 3) + '})();';
  }
  return code.split('typeof document>"u"').join('!0');
}

export async function openGame(bundle: Bundle): Promise<{ browser: Browser; newPage: () => Promise<Page> }> {
  const body = expose(bundle.source);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
  return {
    browser,
    async newPage() {
      const ctx = await browser.newContext();
      await ctx.route('**/*', route => {
        const url = new URL(route.request().url());
        // Solo lectura y solo su web: ni cuentas, ni partidas, ni estadísticas de uso.
        if (route.request().method() !== 'GET' || url.origin + '/' !== SITE || url.pathname.startsWith('/api')) return route.abort();
        if (/\/app[.\w]*\.js$/.test(url.pathname)) return route.fulfill({ contentType: 'text/javascript', body });
        return route.continue();
      });
      const page = await ctx.newPage();
      // Reloj propio: el juego cree que pasa el tiempo y no espera a las animaciones.
      await page.addInitScript(() => {
        let t = 1e6;
        Object.defineProperty(window, 'performance', { value: { now: () => t }, configurable: true });
        (window as any).__adv = (ms: number) => { t += ms; };
      });
      await page.goto(SITE, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!((window as any).__PCT__?.Game && (window as any).__PCT__?.Adventure), null, { timeout: 60_000 });
      await page.evaluate(`window.__exam=(${inPage.toString()})();0`);
      return page;
    },
  };
}

export interface Fight { won: boolean; left: number; rows: { dealt: number; dot: number; ph: number; sp: number; taken: number; ko: boolean }[] }
export interface Foe { id: number; hp: number; stats: Record<string, number>; power: number; burst: string | null; open: boolean; mult: Record<string, number>; node: string[] }

/** Se ejecuta dentro de la página del juego. */
function inPage() {
  const T = (window as any).__PCT__, G = T.Game, A = T.Adventure, LZ = T.LegendZones;
  try { G.load(); } catch { /* sin partida */ }
  let target = 0, stage = 6;
  Object.assign(LZ, {
    eliteOpen: () => true, eliteCan: () => true, shut: () => false,
    chromaStage: () => (stage === 6 ? 2 : 0),
    // Deoxys cambia cada semana; aquí sale la forma que toque examinar.
    eliteFoe: () => target,
  });
  const noon = { ...T.DAYTIME.phase(new Date(2026, 11, 23, 12).getTime()), key: 'day' };
  T.DAYTIME.phase = () => noon;
  // Las zonas al aire libre cambian de clima cada hora: aquí, siempre despejado.
  T.WEATHER.force('clear');
  const types = Object.keys(T.TYPE_CHART);
  const mon = (m: any, i: number) => ({
    uid: 'q' + i, id: m.id, level: m.level ?? 100, xp: 0, caughtAt: Date.now(), shiny: !!m.shiny, rank: m.rank,
    ...(m.nature ? { taste: { h: m.nature.down, up: { [m.nature.up]: 25 }, sw: {}, n: 25 } } : {}),
  });
  const zoneOf = (id: number) => (LZ.get(id) ? id : LZ.zoneOf(id)?.id);
  function enter(bossId: number, at: number, team: any[]) {
    target = bossId; stage = at;
    const s = G.S, zone = zoneOf(bossId);
    s.elite = { ...(s.elite || {}), [zone]: { mc: { caught: true } } };
    s.mega = { ...(s.mega || {}), r0: 1 };
    s.mons = team.map(mon); s.team = s.mons.map((m: any) => m.uid);
    if (Array.isArray(s.road)) s.road = s.team.slice();
    // El juego borra los Kyogre primal que no constan como capturados, por un fallo antiguo suyo.
    const primal = s.mons.find((m: any) => m.id === 73821);
    if (primal) s.elite[73821] = { ...s.elite[73821], mc: { caught: true, uid: primal.uid } };
    localStorage.setItem(T.CONFIG.SAVE_KEY || 'gachamon-save-v1', JSON.stringify(s));
    G.load();
    return zone;
  }
  const leave = () => { if (A.state) { A.state.zone = null; A.state.battle = null; A.state.pending = null; } };
  const step = () => { (window as any).__adv(2800); try { A.addTime(2800); } catch { /* sin combate */ } return A.step() || []; };
  return {
    foe(bossId: number, at: number) {
      const zone = enter(bossId, at, [{ id: 143, rank: 5, shiny: true }]);
      if (!A.startZone(zone, at)) return null;
      for (let k = 0; k < 50; k++) {
        for (const e of step()) if (e.type === 'battleStart') {
          const node = A.state.nodes[A.state.node];
          const out = {
            id: e.enemy.id, hp: G.maxHp(e.enemy), stats: { ...G.statsOf(e.enemy) },
            power: LZ.eliteKnobs(zone, e.enemy.id, Math.min(at, 5), at === 6).power, burst: LZ.get(zone)?.burst ?? null,
            open: node.weather === undefined && !T.DAYTIME.indoorNode(node),
            mult: Object.fromEntries(types.map(t => [t, T.WEATHER.damageMult(node, t)])),
            node: [...new Set([...Object.keys(node), ...Object.keys(A.state.battle), ...Object.keys(e.enemy)])].sort(),
          };
          leave();
          return out;
        }
      }
      leave();
      return null;
    },
    fights(bossId: number, at: number, team: any[], ms: number, most: number) {
      const zone = enter(bossId, at, team), out: any[] = [], t0 = Date.now();
      if (G.teamMons().map((m: any) => m.id).join() !== team.map(m => m.id).join()) return { error: 'el juego no acepta el equipo entero', out };
      if (G.teamMons().some((m: any) => G.shinyStat(m) !== 0)) return { error: 'el Shinydex de la partida de prueba no está a cero', out };
      while (Date.now() - t0 < ms && out.length < most) {
        if (!A.startZone(zone, at)) return { error: 'no deja empezar', out };
        let done = false, foe: any = null;
        for (let k = 0; k < 6000 && !done; k++) for (const e of step()) {
          if (e.type === 'battleStart') foe = e.enemy;
          if (e.type !== 'meter') continue;
          done = true;
          const rows = new Map(e.rows.map((r: any) => [r.uid, r]));
          out.push({
            won: !!e.won, left: e.won ? 0 : Math.max(0, G.curHp(foe)) / G.maxHp(foe),
            rows: team.map((_, i) => { const r: any = rows.get('q' + i) ?? {}; return { dealt: r.dealt || 0, dot: r.dot || 0, ph: r.ph || 0, sp: r.sp || 0, taken: r.taken || 0, ko: !!r.ko }; }),
          });
        }
        if (!done) return { error: 'el combate no acaba', out };
        leave();
      }
      return { out };
    },
    tables(moves: string[], ids: number[], cases: any[]) {
      // En las zonas de jefe no hay bono de PS, y con `sb` el juego no mira el Shinydex.
      const boost = T.CONFIG.HP_BOOST;
      T.CONFIG.HP_BOOST = 1;
      const sheets = cases.map(c => { const m = { ...mon(c, 0), uid: 'ficha', sb: 0 }; return { hp: G.maxHp(m), stats: { ...G.statsOf(m) } }; });
      T.CONFIG.HP_BOOST = boost;
      const status = ['burn', 'poison', 'paralysis', 'sleep', 'freeze', 'confusion'];
      return {
        species: Object.fromEntries(ids.filter(id => G.DEX[id]).map(id => {
          const d = G.DEX[id], m = { ...mon({ id, rank: 0 }, 0), rank: 0 };
          return [id, { types: d.types, stats: d.stats, moves: [...new Set(G.learnOf(m).filter((l: any) => l[0] <= 100).map((l: any) => l[1]))] }];
        })),
        extra: Object.keys(G.DEX).map(Number).filter(id => !ids.includes(id)),
        moves: Object.fromEntries(moves.filter(k => T.MOVES[k]).map(k => {
          const m = T.MOVES[k], s = T.STATUS.MOVES[k];
          return [k, { type: m.type, cat: m.cat, power: G.movePower(k), acc: G.moveAcc(m.key ? m : { ...m, key: k }, k), status: s?.[0] ?? null, chance: T.STATUS.effectOf(k)?.chance ?? 0 }];
        })),
        chart: T.TYPE_CHART,
        immune: Object.fromEntries(status.map(s => [s, types.filter(t => { const id = Object.keys(G.DEX).find(i => G.DEX[i].types.length === 1 && G.DEX[i].types[0] === t); return id && !T.STATUS.canGet({ id: +id }, s); })])),
        mons: sheets,
        zones: [...LZ.ZONES, ...LZ.ROAM_ZONES, ...LZ.MEGA_ZONES].map((z: any) => ({ id: z.id, forms: z.forms ?? null, chromaOf: z.chromaOf ?? null })),
      };
    },
    /** Todo lo que el juego usa para decidir un combate: si aparece algo que no estaba, hay que mirarlo a mano. */
    shape() {
      const keys = (list: any) => [...new Set(Object.values(list).flatMap((x: any) => Object.keys(x)))].sort();
      const C = T.CONFIG;
      return {
        fields: {
          CONFIG: Object.keys(C).sort(), MOVES: keys(T.MOVES), POKEDEX: keys(G.DEX), STATUS: Object.keys(T.STATUS).sort(),
          'zonas legendarias': keys([...LZ.ZONES, ...LZ.ROAM_ZONES]), 'incursiones Mega': keys(LZ.MEGA_ZONES),
          'climas': keys(C.WEATHER.TYPES), LEGEND_ZONE: Object.keys(C.LEGEND_ZONE).sort(), ELITE: Object.keys(C.ELITE).sort(),
        },
        values: Object.fromEntries(['WEATHER', 'NIGHT_DAMAGE', 'NIGHT_SLEEP', 'STATUS_FX', 'BOSS_STATUS', 'STATUS_SURE', 'STATUS_TEAM', 'STATUS_PARA_COST', 'STATUS_MOVE_CHANCE', 'STATUS_RESIST',
          'FULL_PARA_CHANCE', 'THAW_CHANCE', 'CONFUSION_SELF_HIT', 'STALL_ROUNDS', 'MAX_ROUNDS', 'DRAIN', 'POWER_SLOPE', 'TYPE_POWER', 'TYPE_EFF_MAX', 'TYPE_EFF_MIN',
          'CRIT_CHANCE', 'CRIT_MULT', 'HP_LEVEL_SCALE', 'HP_LEVEL_MAX', 'HP_BOOST', 'LEVEL_GAP', 'COUNTER_READY', 'ENEMY_HP_PER_ALLY', 'ENEMY_DAMAGE', 'BOSS_POWER', 'ENCOUNTER_EDGE',
          'SPEED_WEAR', 'LEGEND_ZONE', 'TASTES', 'ACC_CURVE', 'MOVE_POWER_OVERRIDES', 'SIGNATURE_POWER', 'MULTI_HIT', 'MULTI_HIT_ODDS', 'MOVE_RECHARGE', 'MOVE_BLACKLIST', 'SHINY_DEX', 'SHINY_STAT_BONUS', 'TEAM_SIZE', 'TEAM_APART']
          .map(k => [k, k === 'WEATHER' ? Object.fromEntries(Object.entries(C.WEATHER.TYPES).map(([w, x]: any) => [w, x.damage ?? null])) : C[k] ?? null])
          .concat([['ELITE', Object.fromEntries(['BASE', 'HP', 'POWER', 'HURT', 'RESIST', 'OVER', 'TIERS'].map(k => [k, C.ELITE[k] ?? null]))], ['UNDERGROUND', { RANK_STAT: C.UNDERGROUND.RANK_STAT, RANK_MAX: C.UNDERGROUND.RANK_MAX }]])),
      };
    },
  };
}
