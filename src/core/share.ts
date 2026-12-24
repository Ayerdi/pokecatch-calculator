import { oneStage } from './week.ts';
import type { BestTeam, BoostStat, Conditions, Game, Member, Phase, Slot } from './types.ts';

export interface AppState { conditions: Conditions; team: Slot[] }

export const PHASES: Phase[] = ['morning', 'day', 'night'];
const PHASE_CODE: Record<Phase, string> = { morning: 'manana', day: 'dia', night: 'noche' };
const STAT_CODE: Record<BoostStat, string> = { atk: 'a', def: 'd', spa: 'e', spd: 'f', spe: 'v' };
const CODE_STAT = Object.fromEntries(Object.entries(STAT_CODE).map(([k, v]) => [v, k])) as Record<string, BoostStat>;

export const DEFAULT_BONUS = 0.1;
export const newMember = (id: number, bonus = DEFAULT_BONUS): Member =>
  ({ id, shiny: true, bonus, rank: 5, nature: null, ban: [] });

/** Los que van, sin huecos. En el juego se puede entrar con menos de seis. */
export const membersOf = (team: readonly Slot[]): Member[] => team.filter(m => m !== null);
/** Seis huecos, con los libres al final. */
export const padTeam = (team: readonly Slot[]): Slot[] => Array.from({ length: 6 }, (_, i) => team[i] ?? null);

/** Equipo publicado tal cual: si la fuente no trae naturalezas, van neutras. */
export const bestTeamMembers = (t: BestTeam): Member[] =>
  t.team.map((id, i) => ({ ...newMember(id), nature: t.natures?.[i] ?? null }));

/** `272`, `382.n` (sin shiny), `80.s12.r4.l72.gae.x03`, `80.gae~a904` (naturaleza a medio entrenar)… Solo se escribe lo que cambia. */
function encodeMember(m: Slot, game: Game): string {
  if (!m) return '0';
  const parts = [String(m.id)];
  if (!m.shiny) parts.push('n');
  else if (Math.round(m.bonus * 100) !== 10) parts.push(`s${Math.round(m.bonus * 100)}`);
  if (m.rank !== 5) parts.push(`r${m.rank}`);
  if (m.level !== undefined && m.level < 100) parts.push(`l${m.level}`);
  if (m.nature) {
    const levels = Object.entries(m.nature.levels ?? {}).map(([k, v]) => `${STAT_CODE[k as BoostStat]}${Math.round(v * 100)}`);
    parts.push(`g${STAT_CODE[m.nature.up]}${STAT_CODE[m.nature.down]}${m.nature.levels ? `~${levels.join('')}` : ''}`);
  }
  if (m.ban.length) {
    const moves = game.species.find(s => s.id === m.id)?.battleMoves ?? [];
    const idx = m.ban.map(key => moves.indexOf(key)).filter(i => i >= 0);
    if (idx.length) parts.push(`x${idx.join('-')}`);
  }
  return parts.join('.');
}
function decodeMember(text: string, game: Game): Slot {
  const [head, ...parts] = text.split('.');
  const species = game.species.find(s => s.id === Number(head));
  if (!species) return null;
  const m = newMember(species.id);
  for (const part of parts) {
    const value = part.slice(1);
    if (part === 'n') m.shiny = false;
    else if (part[0] === 's' && /^\d+$/.test(value)) m.bonus = Math.min(20, Number(value)) / 100;
    else if (part[0] === 'r' && /^[0-5]$/.test(value)) m.rank = Number(value);
    else if (part[0] === 'l' && /^\d{1,2}$/.test(value) && Number(value)) m.level = Number(value);
    else if (part[0] === 'g') {
      const [up, down] = [CODE_STAT[value[0]], CODE_STAT[value[1]]];
      if (!up || !down || up === down) continue;
      m.nature = { up, down };
      if (value[2] === '~') {
        const levels = [...value.slice(3).matchAll(/([adefv])(\d{1,4})/g)].map(([, k, v]): [BoostStat, number] => [CODE_STAT[k], Math.min(25, Number(v) / 100)]);
        m.nature.levels = Object.fromEntries(levels.filter(([k, v]) => k !== down && v > 0).slice(0, 2));
      }
    } else if (part[0] === 'x') {
      m.ban = [...new Set(value.split('-').map(i => species.battleMoves[Number(i)]).filter(Boolean))];
    }
  }
  return m;
}

export function encodeState({ conditions: c, team }: AppState, game: Game): string {
  const p = [`jefe=${c.bossId}`, `equipo=${team.map(m => encodeMember(m, game)).join(',')}`];
  if (c.stage !== 6) p.push(`etapa=${c.stage}`);
  if (c.phase !== 'day') p.push(`fase=${PHASE_CODE[c.phase]}`);
  if (c.weather !== 'zone') p.push(`clima=${c.weather}`);
  return p.join('&');
}
export function decodeState(query: string, game: Game, weathers: readonly string[]): AppState | null {
  const p = new URLSearchParams(query);
  const bossId = Number(p.get('jefe'));
  const boss = game.bosses.find(b => b.id === bossId);
  if (!boss) return null;
  const stage = Number(p.get('etapa') ?? 6);
  const phase = PHASES.find(k => PHASE_CODE[k] === p.get('fase')) ?? 'day';
  const weather = p.get('clima') ?? 'zone';
  const team = padTeam((p.get('equipo') ?? '').split(',').slice(0, 6).map(t => decodeMember(t, game)));
  return {
    conditions: {
      bossId, phase,
      stage: !oneStage(boss) && stage >= 1 && stage <= 6 && Number.isInteger(stage) ? stage : 6,
      weather: weathers.includes(weather) ? weather : 'zone',
    },
    team,
  };
}
