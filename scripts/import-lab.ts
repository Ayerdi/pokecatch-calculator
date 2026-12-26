// Importa motor y datos desde una copia local de PokéCatch Lab (solo lectura).
// Uso: npm run data:import -- /ruta/a/pokecacth --version=v0.6.311 --build=3d4b31f6fd
// Con --keep-engine trae solo los datos y deja el motor de src/engine/ como está.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (name: string) => args.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const LAB = path.resolve(args.find(a => !a.startsWith('--')) ?? path.join(ROOT, '../pokecacth'));
// El motor puede venir de otra copia del Lab (por ejemplo, mientras se regeneran los artefactos).
const ENGINE_LAB = path.resolve(opt('engine') ?? LAB);
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(LAB, file), 'utf8'));
const write = (file: string, value: unknown) => {
  const out = path.join(ROOT, 'public/data', file);
  fs.writeFileSync(out, JSON.stringify(value));
  console.log(file, (fs.statSync(out).size / 1024).toFixed(0), 'KB');
};

const ENGINE = ['engine-core', 'stats', 'status-rules', 'weather-rules', 'elite-knobs'];
const hash = crypto.createHash('sha256');
const engineDir = args.includes('--keep-engine') ? path.join(ROOT, 'src/engine') : path.join(ENGINE_LAB, 'tools/sim');
const sources = ENGINE.map(name => [name, fs.readFileSync(path.join(engineDir, `${name}.mjs`))] as const);
// Se comprueba antes de escribir. Reglas del juego que han faltado alguna vez, con el texto que las delata:
// un motor sin ellas da cifras falsas. test/rules.test.ts comprueba que además funcionan.
const RULES: Record<string, string> = {
  'el daño propio de cada incursión': 'ctx.weatherDamage', 'acertar tras un fallo': 'missPity', 'Forcejeo': "'struggle'", 'Ditto': 'mimic(', 'el Fuego descongela': "M.type === 'fire'",
  'el clima al elegir el estallido': 'bestMoveAgainstAll(boss, alive, ctx)', 'la furia después del veneno': 'enraged', 'la furia con menos de seis': 'lz.RAGE_TEAM && brought',
};
const missing = Object.keys(RULES).filter(rule => !sources[0][1].includes(RULES[rule]));
if (missing.length) throw new Error(`Al motor de origen le falta: ${missing.join(', ')}. No se ha tocado nada. Con --keep-engine se importan solo los datos.`);
for (const [name, source] of sources) {
  hash.update(source);
  fs.writeFileSync(path.join(ROOT, `src/engine/${name}.mjs`), source);
}

const game = read('data/game.json');
if (game.megaRaid.some((raid: any) => !raid.weatherDamage)) throw new Error('Falta el daño por tipo de una incursión. Revisa la extracción del Lab.');
const forms = read('data/pokemon-form-sprites.json').forms;
const best = read('data/boss-best-teams.json');
const audited = read('data/boss-best-teams-winrate.json');
const changelog = read('data/game-changelog.json');
const { withMegaRaidZone } = await import(pathToFileURL(path.join(LAB, 'tools/lib/mega-raid.mjs')).href);

// El extractor deja varias formas con su nombre francés.
const FORM_ES: Record<string, string> = {
  'Forme Chaleur': 'Calor', 'Forme Lavage': 'Lavado', 'Forme Froid': 'Frío', 'Forme Hélice': 'Ventilador',
  'Forme Tonte': 'Corte', 'Hoopa Déchaîné': 'Desatado', Femelle: 'Hembra', 'Fleur Jaune': 'Flor Amarilla',
  'Fleur Orange': 'Flor Naranja', 'Fleur Bleue': 'Flor Azul', 'Fleur Blanche': 'Flor Blanca',
  'Taille Mini': 'Tamaño Pequeño', 'Taille Maxi': 'Tamaño Grande', 'Taille Ultra': 'Tamaño Extragrande',
  'Troizépi': 'Pico Oreja', 'Temps Ensoleillé': 'Forma Soleada', 'Motif Bleu': 'Raya Azul',
  'Mode Transe': 'Modo Daruma', 'Forme Assaut': 'Forma Filo', 'Coupe Cœur': 'Corte Corazón',
  'Coupe Étoile': 'Corte Estrella', 'Coupe Diamant': 'Corte Diamante', 'Coupe Demoiselle': 'Corte Señorita',
  'Coupe Madame': 'Corte Dama', 'Coupe Monsieur': 'Corte Caballero', 'Coupe Reine': 'Corte Aristócrata',
  'Coupe Kabuki': 'Corte Kabuki', 'Coupe Pharaon': 'Corte Faraónico', 'Motif Archipel': 'Isleño',
  'Motif Continent': 'Continental', 'Motif Monarchie': 'Regio', 'Motif Fantaisie': 'Fantasía',
  'Motif Verdure': 'Vergel', 'Motif Sécheresse': 'Desierto', 'Motif Blizzard': 'Polar', 'Motif Jungle': 'Jungla',
  'Motif Rivage': 'Marino', 'Motif Métropole': 'Moderno', 'Motif Cyclone': 'Monzón',
  'Motif Soleil Levant': 'Solar', 'Motif Poké Ball': 'Poké Ball', 'Motif Banquise': 'Tundra',
  'Motif Delta': 'Pantano', 'Motif Sable': 'Oasis', 'Motif Mangrove': 'Estepa', 'Motif Zénith': 'Océano',
  'Motif Glace': 'Taiga',
};
function displayName(raw: string): string {
  const match = /^(.*?)\s*\((.+)\)$/.exec(raw);
  if (!match) return raw;
  const [, base, form] = match;
  const mega = /^Méga(?:\s+([XY]))?$/.exec(form);
  if (mega) return `Mega ${base}${mega[1] ? ` ${mega[1]}` : ''}`;
  if (form === 'Primo') return `${base} primal`;
  return `${base} (${FORM_ES[form] ?? form})`;
}

const species = game.species.map((s: any) => ({
  id: s.id, num: s.num ?? s.id, key: s.key, name: displayName(s.name), types: s.types, stats: s.stats, bst: s.bst,
  legendary: !!s.legendary, mythical: !!s.mythical, baby: !!s.baby, mega: !!s.mega, lastEvo: !!s.lastEvo,
  battleMoves: s.battleMoves?.length ? s.battleMoves : s.moves,
  art: forms[s.id]?.papiId ?? (!s.form && !s.unique && s.id <= 1025 ? s.id : 0),
}));
const used = new Set(species.flatMap((s: any) => s.battleMoves));
for (const zone of game.zones) { used.add(zone.burst); used.add(zone.counter); }
for (const raid of game.megaRaid) used.add(raid.burst);
const moves = Object.fromEntries(Object.entries(game.moves).filter(([key]) => used.has(key)));

const PLACE_ES: Record<string, string> = {
  'Repaire Team Flare': 'Guarida del Team Flare', 'Grotte Coda': 'Cueva Desenlace', 'Grotte Miroitante': 'Cueva Reflejos',
  'Grotte Origine': 'Cueva Ancestral', 'Caverne Azurée': 'Cueva Celeste', 'Île du Sud': 'Isla del Sur', 'Pilier Céleste': 'Pilar Celeste',
  Batisques: 'Ciudad Batik', 'Route 17': 'Ruta 17', 'Kyurem Negro': 'Cueva Cíclope', 'Kyurem Blanco': 'Cueva Cíclope',
};
const ZONE_KEYS = ['id', 'species', 'name', 'region', 'hp', 'power', 'eliteAdj', 'formAdj', 'eliteChroma',
  'eliteChromaByForm', 'eliteOverride', 'eliteHp', 'eliteP', 'forms', 'burst', 'counter', 'weather', 'weatherDamage', 'night', 'moon', 'when'];
const placeOf = (entry: any, base: any): string =>
  entry.set === 'rotation' ? game.megaRaid.find((r: any) => r.id === entry.bossId).zone : base.name;
const bosses = best.bosses.flatMap((entry: any) => {
  const base = game.zones.find((z: any) => z.id === entry.zoneId || z.species === entry.zoneId);
  let zone = base;
  if (entry.set === 'rotation') {
    // Latias y Latios no tienen zona fija: solo existen como incursión.
    const spec = species.find((s: any) => s.id === entry.bossId);
    zone = { ...withMegaRaidZone(game, base ?? { id: entry.zoneId, species: spec.num, forms: null, weather: null }, entry.bossId), forms: [entry.bossId] };
  }
  if (!zone) throw new Error(`Sin zona para el jefe ${entry.bossId}`);
  const boss = {
    id: entry.bossId, set: entry.set === 'rotation' ? 'mega' : 'elite',
    place: PLACE_ES[placeOf(entry, base)] ?? placeOf(entry, base), region: entry.set === 'rotation' ? 'kalos' : base.region,
    zone: { ...Object.fromEntries(ZONE_KEYS.filter(k => zone[k] != null).map(k => [k, zone[k]])), weather: zone.weather ?? null },
  };
  // Deoxys cambia de forma cada semana, y cada una es otro combate: PS, daño y estadísticas propios.
  if (boss.set === 'mega' || !(zone.forms?.length > 1)) return [boss];
  return zone.forms.map((id: number) => ({ ...boss, id, weekly: zone.forms, zone: { ...boss.zone, forms: [id] } }));
});
// El Lab no lee la lista de los legendarios que merodean (`ROAM_ZONES` en el juego) ni las formas de Genesect.
for (const { after, boss } of JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/more-bosses.json'), 'utf8'))) {
  if (!bosses.some((b: any) => b.id === boss.id)) bosses.splice(bosses.findIndex((b: any) => b.id === after) + 1, 0, boss);
}
const slim = {
  config: game.config, types: Object.fromEntries(Object.entries(game.types).map(([k, t]: any) => [k, { name: t.name, color: t.color }])),
  typeChart: game.typeChart, underground: { rankStat: game.underground.rankStat ?? 1 }, moves, species, bosses,
};

// Los equipos buscados aquí se conservan. Si cambia el motor o los datos hay que volver a medirlos y buscar otra vez.
const sha = hash.digest('hex');
const dataFile = (f: string) => path.join(ROOT, 'public/data', f);
const old = fs.existsSync(dataFile('best-teams.json')) ? JSON.parse(fs.readFileSync(dataFile('best-teams.json'), 'utf8')) : null;
const before = fs.existsSync(dataFile('game.json')) ? JSON.parse(fs.readFileSync(dataFile('game.json'), 'utf8')) : null;
const rules = (g: any) => JSON.stringify({ ...g, bosses: null });
const sameRules = old?.engineSha256 === sha && before && rules(before) === rules(slim);
/** Lo medido contra un jefe vale mientras no cambien las reglas ni ese jefe. */
const same = (boss: any) => sameRules && JSON.stringify(before.bosses.find((b: any) => b.id === boss.id)) === JSON.stringify(boss);
const teams = bosses.map((boss: any) => {
  const kept = old?.teams.find((t: any) => t.bossId === boss.id && t.search);
  if (kept) return same(boss) ? kept : { ...kept, measured: null, subs: null, fast: kept.fast ? { ...kept.fast, measured: null } : null };
  // Una forma nueva de un jefe empieza con el equipo de la primera, hasta que se le busque el suyo.
  const entry = best.bosses.find((b: any) => b.bossId === boss.id) ?? best.bosses.find((b: any) => boss.weekly?.includes(b.bossId) || b.bossId === 383);
  const source = audited.bosses.find((b: any) => b.bossId === entry.bossId && b.confirmed) ?? entry;
  return { bossId: boss.id, team: source.teamIds, ...(source.natures ? { natures: source.natures } : {}), measured: null, search: null };
});

fs.mkdirSync(path.join(ROOT, 'public/data'), { recursive: true });
write('game.json', slim);
write('best-teams.json', { engineSha256: sha, teams });
write('meta.json', {
  gameVersion: opt('version') ?? changelog.version, gameBuild: opt('build') ?? changelog.build,
  checkedAt: new Date().toISOString().slice(0, 10), importedAt: new Date().toISOString(), engineSha256: sha,
  counts: { species: species.length, moves: Object.keys(moves).length, bosses: bosses.length },
});
