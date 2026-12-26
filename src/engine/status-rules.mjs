// Canonical status rules, transcribed from the game bundle (build e2057e16bb,
// `tools/raw/app.js`). This module is the single source of truth shared by
// `tools/sim/combat-model.mjs` (analytical ranking) and
// `tools/sim/engine-core.mjs` (battle engine used by the Lab, the API and the
// empirical boss pilot). No Node APIs: it is also bundled into the browser.
//
// Provenance (all verified in the bundle, never assumed):
//
// 1. Status chance caps. The bundle resolves every status through
//    `a.STATUS.effectOf(moveKey)`:
//
//        const la={status:75,damaging:30,signature:75},
//              X=new Set(["spore","sacred-fire","nuzzle","zap-cannon",
//                         "inferno","dynamic-punch"]),
//              F=m=>X.has(m)?la.signature:a.MOVES?.[m]?.power?la.damaging:la.status;
//        effectOf=m=>{...chance:Math.min(table[m][1],F(m))}
//
//    So a damaging move's secondary is capped at 30 %, a status move at 75 %
//    and the six signature moves keep 75 % even when they are damaging. The cap
//    is applied to the move's own chance *before* the target's resistance:
//    the battle rolls `rng()*100 < chance * kt(target, attacker, status)`
//    (status moves: `>=` for a miss) and `kt` is the resistance multiplier.
//
// 2. Eligibility (`a.STATUS.canGet`):
//
//        L=(u,s)=> s==="confusion"
//          ? !u.confused
//          : u.status || ((s==="sleep"||s==="freeze") && u.lockCd>0)
//            ? false
//            : !IMMUNE[s].some(t=>types(u).includes(t))
//
//    One major status at a time, confusion tracked apart, and sleep/freeze are
//    impossible while the target is inside the post-lock immunity window.
//
// 3. Progressive resistance (`CONFIG.STATUS_RESIST = {STEP:.6, FLOOR:.25,
//    EDGE_LANDS:6, ON:["sleep","freeze","paralysis"]}`):
//
//        vn = c => Math.max(FLOOR, STEP ** c)
//        Qe = () => mean(vn(0..EDGE_LANDS-1))
//        kt = (target, battle, status) =>
//          (target.elite ? ELITE.RESIST[target.elite] : 1) *
//          (ON.includes(status)
//            ? (battle ? vn(battle.sr?.[target.uid] || 0) : Qe())
//            : 1)
//
//    Decoded from the call sites in the action resolver (`So`/`ko`): they
//    pass `kt(target, battle, status)` and `Et(battle, target, status)` —
//    the attacking unit is never passed to either. `Et` increments
//    `battle.sr[target.uid]` after a successful infliction of an ON status,
//    whichever ally applied it, so the counter is ONE scalar per receiving
//    unit shared by every attacker (sleep/freeze/paralysis share it; failed
//    rolls and burn/poison/confusion never increment it). The local engine
//    stores the same scalar on the receiving unit (`d.sr`), which is
//    equivalent: one key per target. The bundle's own analytical model
//    calls `kt(target, null, status)`, i.e. the elite resistance times
//    `Qe()`, the mean over the six edge lands.
//
// 4. Confusion never replaces a major status: `inflict` sets `u.confused` and
//    returns without touching `u.status`; `canGet` reads `u.confused` first.
//
// 5. Tri Attack (`status:"tri"`) resolves to one random kind before the chance
//    roll: `["burn","paralysis","freeze"][floor(random()*3)]`.

/** Bundle `la`: per-move chance caps, in percent. */
export const STATUS_CAPS = Object.freeze({ status: 75, damaging: 30, signature: 75 });

/** Bundle `X`: moves that keep the 75 % cap even when they deal damage. */
export const SIGNATURE_SURE = Object.freeze([
  'spore', 'sacred-fire', 'nuzzle', 'zap-cannon', 'inferno', 'dynamic-punch',
]);
const SIGNATURE_SET = new Set(SIGNATURE_SURE);

/** Bundle `CONFIG.STATUS_RESIST`. */
export const STATUS_RESIST = Object.freeze({
  STEP: 0.6,
  FLOOR: 0.25,
  EDGE_LANDS: 6,
  ON: Object.freeze(['sleep', 'freeze', 'paralysis']),
});
const RESIST_ON = new Set(STATUS_RESIST.ON);

/** Bundle `r`: type immunity per status (confusion has none). */
export const STATUS_IMMUNE = Object.freeze({
  burn: Object.freeze(['fire']),
  poison: Object.freeze(['poison', 'steel']),
  freeze: Object.freeze(['ice']),
  paralysis: Object.freeze(['electric']),
  sleep: Object.freeze([]),
  confusion: Object.freeze([]),
});

/** Major statuses: one per target at a time. */
export const MAJOR_STATUSES = Object.freeze(['burn', 'poison', 'paralysis', 'sleep', 'freeze']);

/** Kinds Tri Attack can pick, in bundle order. */
export const TRI_STATUSES = Object.freeze(['burn', 'paralysis', 'freeze']);

const MAJOR_SET = new Set(MAJOR_STATUSES);
const isMajor = status => MAJOR_SET.has(status);

/** Bundle `F`: chance cap (percent) for one move. */
export function statusCap(key, move, power = move?.power ?? 0) {
  if (SIGNATURE_SET.has(key)) return STATUS_CAPS.signature;
  return power > 0 ? STATUS_CAPS.damaging : STATUS_CAPS.status;
}

/**
 * Capped chance (percent) of a status move. The bundle uses the move's base
 * accuracy when present, otherwise the STATUS table chance; both are the same
 * number in the extracted tables (`will-o-wisp` 85, `toxic` 90, `spore` 100).
 */
export function cappedMoveChance(key, move, power = move?.power ?? 0) {
  const chance = move?.acc ?? move?.statusChance ?? 0;
  return Math.min(chance, statusCap(key, move, power));
}

/** Capped chance (percent) of a damaging move's secondary effect. */
export function cappedSecondaryChance(key, move, power = move?.power ?? 0) {
  return Math.min(move?.statusChance ?? 0, statusCap(key, move, power));
}

/** Bundle `vn`: progressive resistance after `count` previous inflictions. */
export function resistStep(count = 0) {
  return Math.max(STATUS_RESIST.FLOOR, STATUS_RESIST.STEP ** Math.max(0, count));
}

/** Bundle `Qe`: mean progressive resistance over the six edge lands. */
export function resistEdges() {
  let total = 0;
  for (let land = 0; land < STATUS_RESIST.EDGE_LANDS; land++) total += resistStep(land);
  return total / STATUS_RESIST.EDGE_LANDS;
}

export function resistApplies(status) {
  return RESIST_ON.has(status);
}

/**
 * Bundle `kt`: elite resistance × progressive resistance. `count` is the
 * target's own counter (shared by every attacker).
 */
export function resistMultiplier(status, eliteResist = 1, count = 0) {
  const elite = Number.isFinite(eliteResist) ? eliteResist : 1;
  return elite * (resistApplies(status) ? resistStep(count) : 1);
}

/** Bundle `r`: type immunity only. */
export function immuneTo(status, types = []) {
  const list = STATUS_IMMUNE[status] || [];
  return list.some(type => types.includes(type));
}

/**
 * Bundle `L` (`canGet`): eligibility against the target's *current* state.
 * `confusion` is independent from the major status; a major status cannot
 * replace another one; sleep/freeze are blocked during the boss lock cooldown.
 */
export function canApplyStatus(target, status) {
  if (!target) return false;
  if (status === 'confusion') return !(target.confused > 0);
  if (!status) return false;
  if (target.status) return false;
  if ((status === 'sleep' || status === 'freeze') && target.lockCd > 0) return false;
  return !immuneTo(status, target.types || []);
}

/** Bundle `effectOf`: resolve Tri Attack's random kind. */
export function resolveTri(rng, status = 'tri') {
  if (status !== 'tri') return status;
  return TRI_STATUSES[Math.floor(rng() * TRI_STATUSES.length)];
}

/** True for statuses that keep one target slot (all but confusion). */
export function isMajorStatus(status) {
  return isMajor(status);
}

export const STATUS_RULES_SOURCE = Object.freeze({
  build: 'e2057e16bb',
  bundle: 'tools/raw/app.js',
  structures: Object.freeze([
    'a.STATUS caps (status 75 / damaging 30 / signature 75) + signature set',
    'STATUS.canGet (electric blocks paralysis, one major status, confusion apart, lock cooldown)',
    'a.STATUS.inflict (confusion keeps the major status)',
    'CONFIG.STATUS_RESIST (STEP 0.6, FLOOR 0.25, EDGE_LANDS 6, ON sleep/freeze/paralysis)',
    'CONFIG.ELITE.RESIST[tier] × progressive resistance',
  ]),
});
