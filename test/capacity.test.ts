import test from 'node:test';
import assert from 'node:assert/strict';
import { at, fastSimulator, loadGame } from '../scripts/official/seal.ts';
import { newMember } from '../src/core/share.ts';

// Las tablas del motor rápido tienen tamaño fijo. Con el parche v0.6.332 una se quedó corta y la simulación fallaba.
test('cualquier Pokémon cabe en el motor rápido', () => {
  const game = loadGame(), sim = fastSimulator(game);
  const size = new Map(game.species.map(s => {
    const known = s.battleMoves.filter(k => game.moves[k]), attacks = known.filter(k => sim.movePower(k) > 0).length;
    return [s.id, { attacks, status: known.length - attacks }];
  }));
  for (const s of game.species) assert.ok(size.get(s.id)!.attacks <= 32, `${s.name}: ${size.get(s.id)!.attacks} ataques`);
  // Los que más llevan, de verdad, contra todos los jefes.
  const most = game.species.toSorted((a, b) => size.get(b.id)!.attacks - size.get(a.id)!.attacks).slice(0, 30);
  for (const boss of game.bosses) for (const s of most) if (s.id !== boss.id) sim.run([newMember(s.id)], at(boss.id), 0, 1, false);
});
