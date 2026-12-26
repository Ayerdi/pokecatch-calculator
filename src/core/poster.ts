import { zoneNight } from '../engine/weather-rules.mjs';
import type { Conditions, Game, Member, Meta, RunStats, Species } from './types.ts';
import { num, pct, rate, wilson } from './stats.ts';
import { artUrls } from '../ui/art.tsx';
import { tally } from '../ui/bits.tsx';
import { modifiers, natureLabel, PHASE, STAGE, WEATHER } from '../ui/labels.ts';

export const POSTER = { width: 1200, height: 1500, scale: 1.5 };
export interface PosterInput {
  game: Game; meta: Meta; boss: Species; place: string; bossHp: number; weather: string | null; isMega: boolean;
  conditions: Conditions; team: Member[]; species: Species[]; run: RunStats; theme: 'light' | 'dark'; site: string;
}
const THEMES = {
  light: { paper: '#f5f0e6', ink: '#231d17', soft: '#6a5e50', rule: '#d8cdbb', accent: '#b8472c', mix: 0.3 },
  dark: { paper: '#1d1916', ink: '#f1e8da', soft: '#b3a693', rule: '#443b32', accent: '#ea8462', mix: 0.26 },
};
const SERIF = '"Newsreader Variable", Georgia, serif';
const SANS = '"Schibsted Grotesk Variable", system-ui, sans-serif';

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)];
  return `rgb(${x.map((v, i) => Math.round(v * t + y[i] * (1 - t))).join(',')})`;
};
async function loadArt(species: Species, shiny: boolean): Promise<HTMLImageElement | null> {
  for (const url of artUrls(species, shiny)) {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = url;
      await img.decode();
      return img;
    } catch { /* prueba la siguiente */ }
  }
  return null;
}

export async function drawPoster(input: PosterInput): Promise<HTMLCanvasElement> {
  const { width: W, height: H, scale } = POSTER;
  const { game, boss, run, team, species, conditions } = input;
  const c = THEMES[input.theme];
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const g = canvas.getContext('2d')!;
  g.scale(scale, scale);
  await Promise.all([document.fonts.load(`500 120px ${SERIF}`), document.fonts.load(`500 24px ${SANS}`), document.fonts.load(`650 24px ${SANS}`)]);
  const [bossArt, ...teamArt] = await Promise.all([loadArt(boss, conditions.stage === 6), ...species.map((s, i) => loadArt(s, team[i].shiny))]);

  const text = (value: string, x: number, y: number, font: string, color = c.ink, align: CanvasTextAlign = 'left') => {
    g.font = font;
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(value, x, y);
  };
  const wrap = (value: string, font: string, max: number): string[] => {
    g.font = font;
    const lines: string[] = [];
    for (const word of value.split(' ')) {
      const joined = lines.length ? `${lines.at(-1)} ${word}` : word;
      if (lines.length && g.measureText(joined).width <= max) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    return lines;
  };
  const fits = (lines: string[], max: number) => lines.every(l => g.measureText(l).width <= max);
  const image = (img: HTMLImageElement, x: number, y: number, box: number) => {
    const ratio = Math.min(box / img.naturalWidth, box / img.naturalHeight);
    const [w, h] = [img.naturalWidth * ratio, img.naturalHeight * ratio];
    g.imageSmoothingEnabled = img.naturalWidth >= 200;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, x + (box - w) / 2, y + (box - h) / 2, w, h);
  };
  const line = (y: number) => { g.fillStyle = c.rule; g.fillRect(64, y, W - 128, 1.5); };

  g.fillStyle = c.paper;
  g.fillRect(0, 0, W, H);

  // Lámina del jefe, teñida con su tipo.
  const plateH = 640;
  g.fillStyle = mix(game.types[boss.types[0]].color, c.paper, c.mix);
  g.fillRect(0, 0, W, plateH);
  if (boss.types[1]) {
    g.fillStyle = mix(game.types[boss.types[1]].color, c.paper, c.mix);
    g.beginPath();
    g.arc(870, 330, 250, 0, Math.PI * 2);
    g.fill();
  }
  if (bossArt) image(bossArt, 600, 40, 580);

  text(input.isMega ? 'Incursión Mega' : `Élite ${STAGE[conditions.stage]}${conditions.stage === 6 ? ' ✦' : ''}`, 64, 96, `650 26px ${SANS}`);
  text(input.place, 64, 132, `500 26px ${SANS}`, c.soft);
  let size = 128;
  let lines: string[] = [];
  for (; size > 60; size -= 4) {
    lines = wrap(boss.name, `500 ${size}px ${SERIF}`, 510);
    if (lines.length <= 3 && fits(lines, 510)) break;
  }
  lines.forEach((l, i) => text(l, 60, 262 + i * size * 0.94, `500 ${size}px ${SERIF}`));
  const zone = game.bosses.find(b => b.id === conditions.bossId)?.zone;
  const phase = zoneNight(zone) ? 'night' : 'day';
  const mods = modifiers(game, input.weather, phase, conditions.weather === 'zone' ? zone?.weatherDamage : undefined);
  const info = [
    `${num(input.bossHp)} PS`,
    [input.weather ? WEATHER[input.weather] : 'Sin clima', PHASE[phase].toLowerCase()].join(', '),
    ...(mods ? [mods] : []),
  ];
  info.forEach((l, i) => text(l, 64, plateH - 44 - (info.length - 1 - i) * 36, `${i ? 500 : 650} 26px ${SANS}`, i === 2 ? c.soft : c.ink));

  // Resultado.
  const p = run.wins / run.trials;
  const ci = wilson(run.wins, run.trials);
  let big = 216;
  do { big -= 4; g.font = `500 ${big}px ${SERIF}`; } while (g.measureText(rate(p)).width > 680);
  text('Victorias', 64, 706, `650 26px ${SANS}`);
  text(rate(p), 56, 878, `500 ${big}px ${SERIF}`, c.accent);
  text(`Entre ${rate(ci.low)} y ${rate(ci.high)} (IC95)`, 64, 950, `500 26px ${SANS}`, c.ink);
  text(`${num(run.trials)} combates · ${pct(run.damage / run.trials)} de daño medio · ${num(run.rounds / run.trials, 1)} rondas`, 64, 988, `500 24px ${SANS}`, c.soft);
  const t = tally(run)!;
  for (let i = 0; i < 100; i++) {
    const x = 838 + (i % 10) * 32;
    const y = 700 + Math.floor(i / 10) * 32;
    g.beginPath();
    if (i < t.wins) {
      g.fillStyle = c.accent;
      g.arc(x, y, 11.5, 0, Math.PI * 2);
      g.fill();
    } else {
      g.strokeStyle = i < t.wins + t.close ? c.accent : c.soft;
      g.lineWidth = 1.6;
      g.arc(x, y, 10, 0, Math.PI * 2);
      g.stroke();
      if (i < t.wins + t.close) {
        g.fillStyle = c.accent;
        g.beginPath();
        g.arc(x, y, 4, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // Equipo.
  line(1034);
  const total = run.members.reduce((a, m) => a + m.dealt, 0) || 1;
  const top = Math.max(...run.members.map(m => m.dealt), 1);
  const col = (W - 128) / 6;
  species.forEach((s, i) => {
    // Con menos de seis, centrados.
    const x = 64 + col * (i + (6 - species.length) / 2);
    const mid = x + col / 2;
    const art = teamArt[i];
    if (art) image(art, x + 14, 1046, col - 28);
    let ns = 25;
    let nl: string[];
    do { nl = wrap(s.name, `650 ${ns}px ${SANS}`, col - 12); ns--; } while ((nl.length > 2 || !fits(nl, col - 12)) && ns > 14);
    ns++;
    nl.forEach((l, k) => text(l, mid, 1232 + k * (ns + 4), `650 ${ns}px ${SANS}`, c.ink, 'center'));
    const m = team[i];
    const tags = [m.shiny ? `✦ +${Math.round(m.bonus * 100)} %` : 'Sin shiny', ...(m.rank !== 5 ? [`${m.rank} ★`] : [])].join(' · ');
    text(tags, mid, 1292, `500 20px ${SANS}`, c.soft, 'center');
    let size = 19;
    const nature = m.nature ? natureLabel(m.nature) : 'Naturaleza neutra';
    do { size--; g.font = `550 ${size}px ${SANS}`; } while (g.measureText(nature).width > col - 8 && size > 12);
    text(nature, mid, 1320, `550 ${size}px ${SANS}`, m.nature ? c.accent : c.soft, 'center');
    const bw = col - 40;
    g.fillStyle = c.rule;
    g.fillRect(x + 20, 1346, bw, 8);
    g.fillStyle = c.accent;
    g.fillRect(x + 20, 1346, bw * (run.members[i].dealt / top), 8);
    text(`${pct(run.members[i].dealt / total, 0)} del daño`, mid, 1384, `500 19px ${SANS}`, c.ink, 'center');
  });

  line(1418);
  text(`PokéCatch ${input.meta.gameVersion}. Es una simulación, no una promesa.`, 64, 1460, `500 20px ${SANS}`, c.soft);
  text(input.site, W - 64, 1460, `500 20px ${SANS}`, c.soft, 'right');
  return canvas;
}
