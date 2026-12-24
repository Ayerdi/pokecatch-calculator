import { ALL_NATURES, likelyNatures, sameNature } from './natures.ts';
import type { Simulator } from './simulator.ts';
import { pairedDiff } from './stats.ts';
import type { Swap } from './swaps.ts';
import type { Conditions, Member, Nature, RunStats } from './types.ts';

/** Simula varios equipos con las mismas semillas. En la web lo hacen los workers; en los tests, el motor directo. */
export type Runner = (teams: Member[][], trials: number, from: number, onDone: (battles: number) => void) => Promise<RunStats[]>;
export type OnProgress = (value: number, text: string) => void;
export type Gain = ReturnType<typeof pairedDiff>;

// Cada ronda usa semillas propias para no premiar la suerte. La final usa las de «Simular 10.000».
const SEEDS = { screen: 1_000_000, confirm: 2_000_000, refine: 3_000_000, decide: 4_000_000, shortlist: 5_000_000, final: 0 };
export const SWAP_BUDGET = {
  screen: 24, plainScreen: 40, confirm: 200, plainConfirm: 800, refine: 200, shortlist: 1000, shortlisted: 6, decide: 3000, final: 10000, confirmed: 48, plainConfirmed: 64, finalists: 8,
};
export const ONE_NATURE_BUDGET = { first: 500, second: 3000, keep: 6, shown: 3, final: 10000 };
export const NATURE_BUDGET = { first: 500, second: 2000, keep: 5, decide: 10000, final: 10000 };
/**
 * Diferencia entre dos equipos con el listón que se pide para recomendar un cambio: 3 errores típicos. Con el 95 %
 * habitual, eligiendo entre tantas opciones, de vez en cuando la suerte se colaría como mejora.
 */
export const clearDiff = (a: RunStats, b: RunStats) => pairedDiff(a.winBits, b.winBits, 3);

const score = (r: RunStats) => (r.wins + r.damage) / r.trials - (r.rounds / r.trials) * 5e-4;
const withNature = (team: Member[], slot: number, nature: Nature | null) =>
  team.map((m, i) => (i === slot ? { ...m, nature } : m));

function meter(run: Runner, plan: number, onProgress: OnProgress) {
  let base = 0;
  return async (teams: Member[][], trials: number, from: number, text: string) => {
    onProgress(Math.min(1, base / plan), text);
    const results = await run(teams, trials, from, done => onProgress(Math.min(1, (base + done) / plan), text));
    base += teams.length * trials;
    return results;
  };
}

export interface SwapResult {
  swap: Swap; run: RunStats; nature: Nature | null;
  /** Ventaja de la mejor naturaleza sobre la neutra. null si no se han probado naturalezas. */
  gain: Gain | null;
}
interface Option { swap: Swap; nature: Nature | null }

export async function searchSwaps({ team, swaps, conditions, sim, natures, run, onProgress = () => {}, budget = SWAP_BUDGET }: {
  team: Member[]; swaps: Swap[]; conditions: Conditions; sim: Simulator; natures: boolean; run: Runner;
  onProgress?: OnProgress; budget?: typeof SWAP_BUDGET;
}): Promise<{ base: RunStats; rows: SwapResult[] }> {
  const teamOf = (o: Option) => withNature(o.swap.team, o.swap.slot, o.nature);
  const keepCount = Math.min(swaps.length, natures ? budget.confirmed : budget.plainConfirmed);
  const finalists = Math.min(swaps.length, budget.finalists);
  const plan = (natures
    ? swaps.length * 2 * budget.screen + keepCount * 5 * budget.confirm + finalists * (ALL_NATURES.length * budget.refine + budget.shortlisted * budget.shortlist + 2 * budget.decide)
    : swaps.length * budget.plainScreen + keepCount * budget.plainConfirm) + (finalists + 1) * budget.final;
  const round = meter(run, plan, onProgress);
  // Cada opción acumula lo que ha hecho en todas las rondas: con pocas tiradas, una mala racha borraría a una buena.
  const tally = new Map<Swap, Map<string, { sum: number; trials: number }>>();
  const keyOf = (n: Nature | null) => (n ? `${n.up}/${n.down}/${Object.entries(n.levels ?? {})}` : '');
  const mean = (o: Option) => {
    const t = tally.get(o.swap)!.get(keyOf(o.nature))!;
    return t.sum / t.trials;
  };
  const byMean = (options: Option[]) => options.map(o => ({ o, s: mean(o) })).sort((a, b) => b.s - a.s).map(x => x.o);
  const measure = async (options: Option[], trials: number, from: number, text: string) => {
    const runs = await round(options.map(teamOf), trials, from, text);
    options.forEach((o, i) => {
      if (!tally.has(o.swap)) tally.set(o.swap, new Map());
      const own = tally.get(o.swap)!;
      const t = own.get(keyOf(o.nature)) ?? { sum: 0, trials: 0 };
      own.set(keyOf(o.nature), { sum: t.sum + score(runs[i]) * trials, trials: t.trials + trials });
    });
  };
  /** Mide y se queda con la mejor versión de cada cambio, de mejor a peor. */
  const pass = async (options: Option[], trials: number, from: number, keep: number, text: string) => {
    await measure(options, trials, from, text);
    const seen = new Set<Swap>();
    return byMean(options).filter(o => !seen.has(o.swap) && seen.add(o.swap)).slice(0, keep);
  };

  const likely = new Map<number, Nature[]>();
  const guess = (swap: Swap) => {
    const id = swap.species.id;
    if (!likely.has(id)) likely.set(id, likelyNatures(sim, id, conditions));
    return likely.get(id)!;
  };
  // Sin buscar naturalezas, cada uno entra con la que trae.
  const asIs = (swap: Swap) => swap.team[swap.slot].nature;
  const screen: Option[] = swaps.flatMap(swap => (natures ? guess(swap).slice(0, 2) : [asIs(swap)]).map(nature => ({ swap, nature })));
  let picks = await pass(screen, natures ? budget.screen : budget.plainScreen, SEEDS.screen, keepCount, `Probando ${swaps.length} cambios`);
  picks = await pass(
    picks.flatMap(({ swap }) => (natures ? [null, ...guess(swap)] : [asIs(swap)]).map(nature => ({ swap, nature }))),
    natures ? budget.confirm : budget.plainConfirm, SEEDS.confirm, finalists, `Repitiendo los ${keepCount} mejores`,
  );
  const gains = new Map<Swap, Gain>();
  if (natures) {
    const all = picks.map(({ swap }) => ALL_NATURES.map(nature => ({ swap, nature })));
    await measure(all.flat(), budget.refine, SEEDS.refine, 'Probando las 20 naturalezas en los finalistas');
    const shortlist = all.flatMap(options => byMean(options).slice(0, budget.shortlisted));
    picks = await pass(shortlist, budget.shortlist, SEEDS.shortlist, finalists, 'Repitiendo las mejores naturalezas');
    // Solo se recomienda una naturaleza si gana a la neutra con claridad, en tiradas nuevas.
    const pairs = picks.flatMap(o => [{ ...o, nature: null }, o]);
    const runs = await round(pairs.map(teamOf), budget.decide, SEEDS.decide, 'Comparando con la naturaleza neutra');
    picks = picks.map((o, i) => {
      const gain = pairedDiff(runs[i * 2].winBits, runs[i * 2 + 1].winBits);
      gains.set(o.swap, gain);
      return gain.low > 0 ? o : { ...o, nature: null };
    });
  }
  const [base, ...runs] = await round([team, ...picks.map(teamOf)], budget.final, SEEDS.final, 'Midiendo los finalistas');
  const rows = picks.map((o, i) => ({ swap: { ...o.swap, team: teamOf(o) }, nature: o.nature, run: runs[i], gain: gains.get(o.swap) ?? null }))
    .sort((a, b) => b.run.wins - a.run.wins || score(b.run) - score(a.run));
  return { base, rows };
}

export interface NatureRow { slot: number; before: Nature | null; after: Nature | null; status: 'better' | 'together' | 'unclear' | 'same' | 'locked'; gain: Gain | null }
/** Ajusta la naturaleza de cada miembro por turnos, con los demás ya ajustados. */
export async function searchNatures({ team, locked = [], run, onProgress = () => {}, budget = NATURE_BUDGET }: {
  team: Member[]; locked?: number[]; run: Runner; onProgress?: OnProgress; budget?: typeof NATURE_BUDGET;
}): Promise<{ team: Member[]; base: RunStats; run: RunStats; rows: NatureRow[] }> {
  const slots = team.map((_, i) => i).filter(i => !locked.includes(i));
  const plan = slots.length * (ALL_NATURES.length * budget.first + budget.keep * budget.second) + (slots.length + 2) * budget.decide + 2 * budget.final;
  const round = meter(run, plan, onProgress);
  let current = team;
  const ranked = new Map<number, (Nature | null)[]>();
  for (const [step, slot] of slots.entries()) {
    const runs = await round(ALL_NATURES.map(n => withNature(current, slot, n)), budget.first, SEEDS.confirm, `Primera vuelta, Pokémon ${step + 1} de ${slots.length}`);
    const order = ALL_NATURES.map((n, i) => ({ n, s: score(runs[i]) })).sort((a, b) => b.s - a.s).map(x => x.n);
    ranked.set(slot, order);
    current = withNature(current, slot, order[0]);
  }
  for (const [step, slot] of slots.entries()) {
    const before = team[slot].nature;
    const options = [before, ...ranked.get(slot)!.filter(n => !sameNature(n, before))].slice(0, budget.keep);
    const runs = await round(options.map(n => withNature(current, slot, n)), budget.second, SEEDS.refine, `Segunda vuelta, Pokémon ${step + 1} de ${slots.length}`);
    const top = options.map((n, i) => ({ n, s: score(runs[i]) })).sort((a, b) => b.s - a.s)[0].n;
    current = withNature(current, slot, top);
  }
  // Manda el equipo entero: si los demás ajustes ya bastan para ganar, quitar uno no baja nada, pero quitarlos
  // todos sí. Con una mejora clara del conjunto solo se quita el ajuste que resta.
  const tuned = current;
  const [original, whole, ...without] = await round([team, tuned, ...slots.map(i => withNature(tuned, i, team[i].nature))], budget.decide, SEEDS.decide, 'Comprobando cada cambio');
  const clear = clearDiff(original, whole).low > 0;
  const rows: NatureRow[] = team.map((m, slot) => {
    const before = m.nature;
    if (locked.includes(slot)) return { slot, before, after: before, status: 'locked', gain: null };
    if (sameNature(tuned[slot].nature, before)) return { slot, before, after: before, status: 'same', gain: null };
    const gain = clearDiff(without[slots.indexOf(slot)], whole);
    const status = gain.low > 0 ? 'better' : clear && gain.high >= 0 ? 'together' : 'unclear';
    if (status === 'unclear') current = withNature(current, slot, before);
    return { slot, before, after: current[slot].nature, status, gain };
  });
  const [base, final] = await round([team, current], budget.final, SEEDS.final, 'Midiendo el equipo final');
  // La última palabra la tienen tiradas que no han servido para elegir.
  if (clearDiff(base, final).low <= 0) {
    return { team, base, run: base, rows: rows.map(r => (r.status === 'locked' || r.status === 'same' ? r : { ...r, after: r.before, status: 'unclear' })) };
  }
  return { team: current, base, run: final, rows };
}

export interface NatureOption { nature: Nature | null; run: RunStats }
/**
 * La mejor naturaleza de un solo miembro, sin tocar a los demás. Devuelve las mejores, la que lleva y la neutra,
 * de más a menos, medidas con las tiradas de «Simular 10.000».
 */
export async function searchNature({ team, slot, run, onProgress = () => {}, budget = ONE_NATURE_BUDGET }: {
  team: Member[]; slot: number; run: Runner; onProgress?: OnProgress; budget?: typeof ONE_NATURE_BUDGET;
}): Promise<NatureOption[]> {
  const before = team[slot].nature;
  const round = meter(run, ALL_NATURES.length * budget.first + budget.keep * budget.second + (budget.shown + 2) * budget.final, onProgress);
  const measure = async (options: (Nature | null)[], trials: number, from: number, text: string): Promise<NatureOption[]> => {
    const runs = await round(options.map(n => withNature(team, slot, n)), trials, from, text);
    return options.map((nature, i) => ({ nature, run: runs[i] })).sort((a, b) => score(b.run) - score(a.run));
  };
  const first = await measure(ALL_NATURES, budget.first, SEEDS.confirm, 'Probando las 20 naturalezas');
  const second = await measure(first.slice(0, budget.keep).map(o => o.nature), budget.second, SEEDS.refine, `Repitiendo las ${budget.keep} mejores`);
  const last = [...second.slice(0, budget.shown).map(o => o.nature), null, before];
  const final = await measure(last.filter((n, i) => last.findIndex(x => sameNature(x, n)) === i), budget.final, SEEDS.final, 'Midiendo las finalistas');
  // Aquí se enseña el porcentaje: manda él, y el daño y las rondas solo desempatan.
  return final.sort((a, b) => b.run.wins - a.run.wins);
}
