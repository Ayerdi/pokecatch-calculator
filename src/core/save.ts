import { BOOST } from './natures.ts';
import type { BoostStat, Game, Member, Nature, Species } from './types.ts';

/** Clave con la que el juego guarda la partida en el navegador. */
export const SAVE_KEY = 'gachamon-save-v1';
export const GAME_ORIGIN = 'https://pokecatch-online.app';

/** Regiones del Shinydex, por número de Pokédex. */
const REGIONS = [
  { key: 'kanto', from: 1, to: 151 }, { key: 'johto', from: 152, to: 251 }, { key: 'hoenn', from: 252, to: 386 },
  { key: 'sinnoh', from: 387, to: 493 }, { key: 'unova', from: 494, to: 649 }, { key: 'kalos', from: 650, to: 721 },
];
/** Los que solo salen por misiones de intercambio: el juego no los cuenta en el Shinydex. */
const QUEST = new Set([442, 479, 610, 611, 612, 636, 637]);
const STEPS = 10;
const MAX_BONUS = 0.2;

export interface RegionDex { key: string; got: number; total: number; bonus: number }
/** Lo único que se guarda de la partida: los Pokémon y el Shinydex. */
export interface Box { importedAt: string; count: number; regions: RegionDex[]; members: Member[];
  /** De los que tienes repetidos, la copia que más daría a tope si no es la más fuerte de ahora. Falta en partidas importadas antes de la 1.8. */
  raise?: Member[];
}

type Dict = Record<string, any>;
const isDict = (x: unknown): x is Dict => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []);
const whole = (x: unknown, low: number, high: number) => Math.min(high, Math.max(low, Math.floor(Number(x) || 0)));

/** El juego guarda la partida normal o comprimida en filas (`fmt: 2`). Se lee solo lo que hace falta. */
function unpack(save: Dict): { mons: Dict[]; dex: Dict; shiny: Set<number> } {
  const packed = save.fmt === 2 && isDict(save.mz) ? save.mz : null;
  const mons = packed
    ? list(packed.m).filter(Array.isArray).map(r => ({ uid: r[0], id: r[1], level: r[2], ...(isDict(r[7]) ? r[7] : {}) }))
    : list(save.mons).filter(isDict);
  const dex = isDict(save.dex) ? save.dex : {};
  const shiny = new Set(Object.keys(dex).filter(id => (Array.isArray(dex[id]) ? dex[id][3] : dex[id]?.shiny)).map(Number));
  return { mons, dex, shiny };
}

/** La naturaleza real, que en el juego se entrena poco a poco y puede subir dos estadísticas. */
export function natureFrom(taste: unknown): Nature | null {
  if (!isDict(taste) || !BOOST.includes(taste.h)) return null;
  const up = isDict(taste.up) ? taste.up : {};
  const raised = BOOST.filter(k => k !== taste.h && Number(up[k]) > 0)
    .map(k => [k, Math.min(25, Math.round(Number(up[k]) * 100) / 100)] as [BoostStat, number])
    .filter(([, level]) => level > 0).sort((a, b) => b[1] - a[1]);
  const down = taste.h as BoostStat;
  if (raised.length === 1 && raised[0][1] === 25) return { up: raised[0][0], down };
  return { up: raised[0]?.[0] ?? BOOST.find(k => k !== down)!, down, levels: Object.fromEntries(raised) };
}

/** Cuánto multiplican sus estadísticas el nivel, el rango y el brillo. Sirve para elegir entre copias. */
export const strength = (m: Member, game: Game) =>
  (2 * (m.level ?? 100) + 5) * (1 + (m.shiny ? m.bonus : 0)) * game.underground.rankStat ** m.rank;

/** Gemas para llegar a rango 5: cada rango cuesta tantas como su número. */
export const gemsToMax = (m: Member) => [1, 2, 3, 4, 5].filter(r => r > m.rank).reduce((a, b) => a + b, 0);

/** Por especie, la copia más fuerte ahora y, si es otra, la que conviene subir: la de más Shinydex y, a igualdad, la más avanzada. */
export function pickCopies(all: Member[], game: Game): { members: Member[]; raise: Member[] } {
  const byId = new Map<number, Member[]>();
  for (const m of all) byId.set(m.id, [...(byId.get(m.id) ?? []), m]);
  const members: Member[] = [];
  const raise: Member[] = [];
  const shine = (m: Member) => (m.shiny ? m.bonus : 0);
  for (const copies of byId.values()) {
    const top = (score: (m: Member) => number[]) => copies.reduce((a, b) => {
      const [x, y] = [score(a), score(b)];
      const i = x.findIndex((v, k) => Math.abs(v - y[k]) > 1e-9);
      return i >= 0 && y[i] > x[i] ? b : a;
    });
    const now = top(m => [strength(m, game), Number(!!m.nature)]);
    const later = top(m => [shine(m), m.rank, m.level ?? 100, Number(!!m.nature)]);
    members.push(now);
    if (shine(later) > shine(now) || later.rank > now.rank) raise.push(later);
  }
  return { members, raise };
}

export function regionDex(shiny: ReadonlySet<number>, game: Game): RegionDex[] {
  const registered = new Set(game.species.filter(s => shiny.has(s.id)).map(s => s.num));
  return REGIONS.map(({ key, from, to }) => {
    const ids = game.species.filter(s => s.id >= from && s.id <= to && !s.legendary && !s.mythical && !QUEST.has(s.id)).map(s => s.id);
    const got = ids.filter(id => registered.has(id)).length;
    return { key, got, total: ids.length, bonus: (Math.min(STEPS, Math.floor((got * STEPS) / ids.length)) * MAX_BONUS) / STEPS };
  });
}
const regionOf = (s: Species) => REGIONS.find(r => s.num >= r.from && s.num <= r.to)?.key;

/** Lee lo que da `localStorage.getItem('gachamon-save-v1')`. Si no es una partida, lanza un error que se puede enseñar. */
export function readSave(text: string, game: Game): Box {
  let save: unknown;
  try {
    save = JSON.parse(text.trim());
    if (typeof save === 'string') save = JSON.parse(save);
  } catch {
    throw new Error('Esto no es una partida completa. Cópiala otra vez y pégala entera.');
  }
  if (!isDict(save)) throw new Error(save === null ? 'La partida está vacía. Copia la del navegador en el que juegas.' : 'Esto no es una partida de PokéCatch.');
  const { mons, dex: seen, shiny } = unpack(save);
  // Los de la Pensión y las expediciones también son tuyos. Los prestados, no.
  const all = [
    ...mons,
    ...list(save.pension?.mons).map(x => x?.mon),
    ...list(save.under?.slots).flatMap(x => list(x?.mons)),
  ].filter(m => isDict(m) && !m.lent);
  const dex = new Map(game.species.map(s => [s.id, s]));
  const known = all.filter(m => dex.has(m.id));
  if (!known.length) throw new Error('No hay Pokémon en esta partida.');
  for (const m of known) if (m.shiny && seen[m.id]) shiny.add(m.id);
  const regions = regionDex(shiny, game);
  const bonusOf = new Map(regions.map(r => [r.key, r.bonus]));
  const { members, raise } = pickCopies(known.map(m => {
    const species = dex.get(m.id)!;
    const level = whole(m.level, 1, 100);
    return {
      id: species.id, shiny: !!m.shiny, bonus: bonusOf.get(regionOf(species)!) ?? 0.1, rank: whole(m.rank, 0, 5),
      nature: natureFrom(m.taste), ban: species.battleMoves.filter(k => list(m.ban).includes(k)),
      ...(level < 100 ? { level } : {}),
    };
  }), game);
  return { importedAt: new Date().toISOString(), count: known.length, regions, members, raise };
}

/** El botón de marcadores: lee la partida en la web del juego y se la pasa a esta página, sin servidores de por medio. */
export function bookmarklet(site: string): string {
  const code = `(()=>{const t=localStorage.getItem('${SAVE_KEY}');if(!t){alert('Abre PokéCatch con tu partida y pulsa aquí otra vez.');return}`
    + `const u='${site}',o=new URL(u).origin,w=window.open(u+'#/pc');`
    + `if(!w){navigator.clipboard.writeText(t).then(()=>alert('El navegador ha bloqueado la ventana. Tu partida está copiada: pégala en la calculadora, en Mis Pokémon.'),()=>alert('Permite las ventanas emergentes en esta página y vuelve a pulsar.'));return}`
    + `const f=e=>{if(e.source!==w||e.origin!==o||e.data!=='pcc:listo')return;removeEventListener('message',f);w.postMessage({pcc:'partida',texto:t},o)};addEventListener('message',f)})()`;
  return `javascript:${encodeURIComponent(code)}`;
}
