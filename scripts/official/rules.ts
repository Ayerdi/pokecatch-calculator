// Huella del código de combate del juego. El minificador cambia los nombres en cada versión, así que se comparan
// las funciones sin nombres propios: si una cambia de verdad, su huella no estaba en la versión revisada.
import crypto from 'node:crypto';
import * as acorn from 'acorn';

/** Nombres que el minificador respeta y que solo usa quien calcula combates. */
const MARKS = new Set(['damageMult', 'damageOf', 'weatherDamage', 'nightHere', 'fightRank', 'movePower', 'moveAcc', 'hitPowers', 'minPower', 'effectOf', 'canGet', 'inflict',
  'rageMax', 'lockCd', 'eliteKnobs', 'ELITE_ADJ', 'ELITE_CHROMA', 'NIGHT_DAMAGE', 'STATUS_FX', 'BOSS_STATUS', 'STATUS_SURE', 'STATUS_TEAM', 'STATUS_RESIST', 'STATUS_PARA_COST',
  'STATUS_MOVE_CHANCE', 'FULL_PARA_CHANCE', 'THAW_CHANCE', 'CONFUSION_SELF_HIT', 'STALL_ROUNDS', 'MAX_ROUNDS', 'DRAIN', 'TYPE_EFF_MAX', 'CRIT_CHANCE', 'CRIT_MULT',
  'HP_LEVEL_SCALE', 'HP_BOOST', 'LEVEL_GAP', 'ENEMY_HP_PER_ALLY', 'ENEMY_DAMAGE', 'ENCOUNTER_EDGE', 'SPEED_WEAR', 'RAGE_TEAM', 'HURT', 'RESIST', 'SIGNATURE_POWER', 'RANK_STAT',
  'SHINY_STAT_BONUS', 'MULTI_HIT_ODDS', 'BASE']);
const isFunction = (n: any) => /Function/.test(n.type);

export interface Rule { hash: string; at: string; code: string }

export function combatRules(source: string, skipped?: Rule[]): Rule[] {
  const ast = acorn.parse(source, { ecmaVersion: 'latest' });
  const found = new Map<any, string>();
  const stack: any[] = [];
  (function walk(node: any) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const n of node) walk(n); return; }
    if (!node.type) return;
    const fn = isFunction(node);
    if (fn) stack.push(node);
    if (node.type === 'MemberExpression' && !node.computed && MARKS.has(node.property.name) && stack.length) {
      // La función más pequeña que lo usa, salvo que sea una flecha de una línea dentro de otra.
      let owner = stack.length - 1;
      while (owner > 0 && stack[owner].end - stack[owner].start < 120 && stack[owner - 1].end - stack[owner - 1].start < 4000) owner--;
      found.set(stack[owner], node.property.name);
    }
    for (const key in node) if (key !== 'type' && node[key] && typeof node[key] === 'object') walk(node[key]);
    if (fn) stack.pop();
  })(ast);
  const rules = new Map<string, Rule>();
  for (const [node, at] of found) {
    const code = source.slice(node.start, node.end);
    // Lo que pinta pantallas cambia cada semana y no decide nada. Los módulos enteros tampoco: van por sus funciones.
    if (code.length > 20_000 || /<\/(div|span|b|p|button|i|small|li|h\d)>|classList|querySelector|innerHTML/.test(code)) { skipped?.push({ hash: '', at, code }); continue; }
    const hash = crypto.createHash('sha256').update(anonymous(code)).digest('hex').slice(0, 16);
    rules.set(hash, { hash, at, code });
  }
  return [...rules.values()].sort((a, b) => a.hash.localeCompare(b.hash));
}

/** El código sin los nombres que inventa el minificador. */
function anonymous(code: string): string {
  const text = `(${code.replace(/^(async )?(?!function|async|\(|[\w$]+\s*=>)([\w$]+\()/, '$1function $2')})`;
  let out = '', before = '';
  let tokens: acorn.Token[];
  try { tokens = [...acorn.tokenizer(text, { ecmaVersion: 'latest' })]; } catch { return code; }
  tokens.forEach((t, i) => {
    const raw = text.slice(t.start, t.end), after = tokens[i + 1] && text.slice(tokens[i + 1].start, tokens[i + 1].end);
    const own = t.type.label === 'name' && before !== '.' && before !== '?.' && !(after === ':' && (before === '{' || before === ','));
    out += (own ? '_' : raw) + ' ';
    before = raw;
  });
  return out;
}

/** Lista de diferencias legibles entre dos fotos de los campos y valores del juego. */
export function changes(before: any, after: any, at = ''): string[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  if (Array.isArray(before) && Array.isArray(after) && [...before, ...after].every(x => typeof x === 'string')) {
    return [...after.filter(x => !before.includes(x)).map(x => `${at}: nuevo «${x}»`), ...before.filter(x => !after.includes(x)).map(x => `${at}: desaparece «${x}»`)];
  }
  if (before && after && typeof before === 'object' && typeof after === 'object') {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(k => changes(before[k], after[k], at ? `${at}.${k}` : k));
  }
  return [`${at}: ${JSON.stringify(before)} → ${JSON.stringify(after)}`];
}
