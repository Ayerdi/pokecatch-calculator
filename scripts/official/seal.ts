// Lo que ata el examen al motor y a los datos con los que se hizo. Lo usan el examen y el test que bloquea la publicación.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createSimulator, type Simulator } from '../../src/core/simulator.ts';
import type { Conditions, Game, Member } from '../../src/core/types.ts';
import { kernelModule } from '../kernel-file.ts';

const file = (name: string) => new URL(`../../public/data/${name}`, import.meta.url);
export const EXAM = file('exam.json');
export const PHOTO = new URL('./rules.json', import.meta.url);

/** Un equipo del examen. `game` son combates con el código del juego y `ours` los nuestros. */
export interface Trial {
  team: Member[];
  game: { fights: number; wins: number; left: number };
  ours: { fights: number; wins: number; left: number };
  /** Victorias y rondas de nuestros primeros combates: si cambian, el examen ya no vale. */
  replay: [number, number];
}
export interface BossExam { id: number; ok: boolean; worst: number; trials: Trial[] }
export interface Exam { build: string; version: string; checkedAt: string; data: string; photo: string; bosses: BossExam[] }

export const REPLAY = 200;
export const at = (bossId: number, stage = 6): Conditions => ({ bossId, stage, phase: 'day', weather: 'zone' });
export const sha = (text: string | Buffer) => crypto.createHash('sha256').update(text).digest('hex');
export const loadGame = (): Game => JSON.parse(fs.readFileSync(file('game.json'), 'utf8'));
export const dataSeal = () => sha(fs.readFileSync(file('game.json')));
export const photoSeal = () => (fs.existsSync(PHOTO) ? sha(fs.readFileSync(PHOTO)) : '');
export const readExam = (): Exam | null => (fs.existsSync(EXAM) ? JSON.parse(fs.readFileSync(EXAM, 'utf8')) : null);
export const fastSimulator = (game: Game) => createSimulator(game, kernelModule());

export function replay(sim: Simulator, bossId: number, team: Member[]): [number, number] {
  const run = sim.run(team, at(bossId), 0, REPLAY, false);
  return [run.wins, run.rounds];
}
export const sameReplay = (sim: Simulator, boss: BossExam) =>
  boss.trials.every(t => replay(sim, boss.id, t.team).join() === t.replay.join());

/** Por qué no se puede publicar. Lista vacía = todos los jefes han aprobado con esta versión, este motor y estos datos. */
export function examIssues(exam: Exam | null, game: Game, build: string, sim: Simulator): string[] {
  if (!exam) return ['No hay examen.'];
  const issues: string[] = [];
  if (exam.build !== build) issues.push(`El examen es de la versión ${exam.build} y los datos de la ${build}.`);
  if (exam.data !== dataSeal()) issues.push('game.json ha cambiado después del examen.');
  if (exam.photo !== photoSeal()) issues.push('La foto de las reglas ha cambiado después del examen.');
  for (const { id } of game.bosses) {
    const boss = exam.bosses.find(b => b.id === id);
    const name = game.species.find(s => s.id === id)?.name ?? id;
    if (!boss?.trials.length) issues.push(`${name}: sin examinar.`);
    else if (!boss.ok) issues.push(`${name}: no cuadra con el juego.`);
    else if (!sameReplay(sim, boss)) issues.push(`${name}: el motor da otra cosa que cuando se examinó.`);
  }
  return issues;
}
