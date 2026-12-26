// Vuelve a jugar con el código del juego los equipos de `test/fixtures/juego.json`: los hay de tres, cuatro y cinco, con Ditto
// y contra jefes que merodean, que el examen no cubre. Hace falta si un parche cambia a alguno de esos jefes o equipos.
//   npm run data:real-fights -- --fights=250 --pages=3
import fs from 'node:fs';
import type { Member } from '../../src/core/types.ts';
import { currentBundle, openGame, type Fight } from './game.ts';
import { at, fastSimulator, loadGame } from './seal.ts';

const FILE = new URL('../../test/fixtures/juego.json', import.meta.url);
const opt = (name: string, value: number) => Number(process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value);
const cases: { boss: number; stage: number; hp: number; wins: number; n: number; team: Member[] }[] = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const sim = fastSimulator(loadGame()), count = opt('fights', 250), queue = [...cases];
const bundle = await currentBundle(), { browser, newPage } = await openGame(bundle);
await Promise.all(Array.from({ length: opt('pages', 3) }, async () => {
  const page = await newPage();
  for (let c = queue.shift(); c; c = queue.shift()) {
    let n = 0, wins = 0;
    while (n < count) {
      const r: { out: Fight[]; error?: string } = await page.evaluate(([id, s, t, most]) => (window as any).__exam.fights(id, s, t, 8000, most), [c.boss, c.stage, c.team, count - n] as const);
      if (r.error) throw new Error(`${c.boss}: ${r.error}`);
      n += r.out.length;
      wins += r.out.filter(f => f.won).length;
    }
    Object.assign(c, { n, wins, hp: sim.bossSheet(at(c.boss, c.stage)).hp });
    console.log(`${c.boss} etapa ${c.stage}, ${c.team.length} Pokémon: juego ${(wins / n * 100).toFixed(1)} %, nosotros ${(sim.run(c.team, at(c.boss, c.stage), 0, 20_000, false).wins / 200).toFixed(1)} %`);
  }
}));
await browser.close();
fs.writeFileSync(FILE, JSON.stringify(cases));
console.log(`Grabado con ${bundle.version} (${bundle.build}).`);
