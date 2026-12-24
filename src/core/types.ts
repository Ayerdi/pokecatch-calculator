export type TypeKey = string;
export type StatKey = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';
export type BoostStat = Exclude<StatKey, 'hp'>;

export interface Species {
  id: number; num: number; key: string; name: string; types: TypeKey[];
  stats: Record<StatKey, number>; bst: number;
  legendary: boolean; mythical: boolean; baby: boolean; mega: boolean;
  lastEvo: boolean; battleMoves: string[];
  /** Artwork de PokeAPI cuando la forma tiene número propio. 0 = usar el sprite del juego. */
  art: number;
}
export interface Move {
  name: string; type: TypeKey; cat: 'phys' | 'spec' | 'status'; power: number; acc: number;
  status: string | null; statusChance: number;
}
export interface Boss {
  id: number; set: 'elite' | 'mega'; place: string; region: string;
  zone: Record<string, any> & { weather: string | null };
  /** Formas que se turnan en esta zona, una por semana y en este orden (`week.ts`). */
  weekly?: number[];
  /** Solo se pelea en Élite VI, la shiny: las formas de Genesect con módulo. */
  shinyOnly?: true;
}
export interface Game {
  config: Record<string, any>;
  types: Record<TypeKey, { name: string; color: string }>;
  typeChart: Record<TypeKey, Record<TypeKey, number>>;
  moves: Record<string, Move>;
  species: Species[];
  underground: { rankStat: number };
  bosses: Boss[];
}
export interface Meta {
  gameVersion: string; gameBuild: string; checkedAt: string; importedAt: string;
  engineSha256: string; counts: { species: number; moves: number; bosses: number };
}
export interface Nature {
  up: BoostStat; down: BoostStat;
  /** Solo si no está entrenada a tope: cuánto lleva cada estadística que sube, de 0 a 25. Sin esto, `up` va al máximo. */
  levels?: Partial<Record<BoostStat, number>>;
}
export interface Member {
  id: number; shiny: boolean;
  /** Bonus del Shinydex, de 0 a 0,2. Lo indica la persona; nunca se deduce. */
  bonus: number;
  rank: number;
  /** Sin él, nivel 100. */
  level?: number;
  nature: Nature | null;
  /** Movimientos vetados. */
  ban: string[];
}
export type Slot = Member | null;
export type Phase = 'morning' | 'day' | 'night';
export interface Conditions {
  bossId: number; stage: number; phase: Phase;
  /** 'zone' usa el clima real de la zona. */
  weather: string;
}
export interface MemberStats {
  dealt: number; physical: number; special: number; dot: number;
  taken: number; survived: number; blocked: number; confusion: number;
}
export interface RunStats {
  trials: number; wins: number; damage: number; rounds: number;
  /** Batallas perdidas según la vida que le quedaba al jefe, en tramos del 10 %. */
  lossBins: number[];
  winBits: Uint8Array;
  members: MemberStats[];
  /** Acciones de cada tipo en los combates perdidos y en los ganados (`clock.ts`). null con el motor en JS, que no las cuenta. */
  acts: [number[], number[]] | null;
}
/** Un sustituto, con las victorias del equipo entero al ponerlo. */
export interface Sub { id: number; nature: Nature | null; wins: number }
/** `close`: todos pierden menos de medio punto. Si no hay ninguno así, va solo el que menos pierde. */
export interface SubSlot { close: boolean; options: Sub[] }
export interface BestTeam {
  bossId: number; team: number[];
  measured: { wins: number; trials: number; damage: number; rounds: number; /** Acciones de cada tipo por victoria: las de los combates ganados y las de todos. */ acts?: { win: number[]; all: number[] } } | null;
  /** Cómo se encontró: tiradas de validación nuevas, equipos probados y puntos de partida. null si viene del Lab sin buscar. */
  search: { trials: number; wins: number; damage: number; rounds: number; candidates: number; battles: number; starts: number } | null;
  /** El que menos tiempo cuesta por victoria, contando las derrotas. null si no ahorra al menos un 8 % (`FASTER`).
   * Puede llevar menos de seis: entonces basta con que ahorre un segundo y pierda menos de medio punto. */
  fast?: Pick<BestTeam, 'team' | 'natures' | 'measured' | 'search'> | null;
  /** Sin ellas, el equipo es de naturaleza neutra. */
  natures?: (Nature | null)[] | null;
  /** Sustitutos de cada miembro, cambiando solo ese, con las mismas tiradas que `measured`. */
  subs?: { trials: number; slots: SubSlot[] } | null;
}
