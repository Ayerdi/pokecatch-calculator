//! Un combate de élite: seis contra un jefe, con las mismas reglas y el mismo orden de tiradas de azar
//! que `src/engine/engine-core.mjs`. No sabe nada de tipos ni de estadísticas: recibe tablas ya
//! calculadas por `src/core/kernel.ts`. `test/kernel.test.ts` exige que ambos den lo mismo tirada a tirada.
#![allow(static_mut_refs)]

const MOVES: usize = 34;
const STS: usize = 12;
const KOS: usize = 32;
const BITS: usize = 4096;

// Estados: 0 ninguno, 1 quemado, 2 envenenado, 3 paralizado, 4 dormido, 5 congelado, 6 confuso, 7 triataque.
const BURN: u8 = 1;
const POISON: u8 = 2;
const PARA: u8 = 3;
const SLEEP: u8 = 4;
const FREEZE: u8 = 5;
const CONFUSION: u8 = 6;
const TRI: u8 = 7;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Move {
    kind: f64, // 0 estado, 1 un golpe, 2 varios golpes, 3 de dos a cinco
    acc: f64,
    chance: f64,
    status: f64,
    hits: f64,
    special: f64,
    listed: f64, // cada golpe con su potencia
    fire: f64,   // descongela al que lo recibe
    pre: [[f64; 9]; 3],
}
/// Lo que un atacante puede hacerle a un rival. El 9 son los estados que cambian el daño: 3 del que pega × 3 del que recibe.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Table {
    sts_n: f64,
    moves_n: f64,
    cornered: f64, // 1 si ningún ataque propio le hace nada al rival: solo le queda Forcejeo
    sts: [f64; STS],
    ko_n: [f64; 9],
    ko_damage: [[f64; KOS]; 9],
    ko_move: [[f64; KOS]; 9],
    best: [f64; 9],
    counter: [f64; 9],
    burst: [f64; 9],
    group: [[f64; MOVES]; 9],
    moves: [Move; MOVES],
}
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Body {
    max: f64,
    spe: f64,
    self_hit: f64,
    tick: f64,
    immune: f64,
}
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Rules {
    power: f64,
    burst: f64,
    counter: f64,
    resist: f64,
    rage: f64,
    crit_chance: f64,
    crit_mult: f64,
    status_move: f64,
    full_para: f64,
    thaw: f64,
    self_hit: f64,
    para_block: f64,
    para_turns: f64,
    dot_ally: f64,
    dot_boss: f64,
    lock_max: f64,
    lock_cd: f64,
    max_rounds: f64,
    step: f64, // lo que sube la furia con cada golpe: 6 entre los que llevas
    odds: [f64; 4],
    fade: [[f64; 4]; 3], // dormir, congelar, paralizar: cuántos valores y cuáles
}
#[repr(C)]
pub struct Input {
    rules: Rules,
    bodies: [Body; 7],
    out: [Table; 6],
    back: [Table; 6],
}
#[repr(C)]
pub struct Output {
    wins: f64,
    damage: f64,
    rounds: f64,
    loss: [f64; 10],
    roles: [[f64; 7]; 6], // físico, especial, veneno y quemadura, confusión, recibido, turnos, en pie
    acts: [[f64; ACTS]; 2], // acciones de cada tipo, en los combates perdidos y en los ganados
}
/// Tipos de acción. Cada uno tarda lo suyo en el juego: `src/core/clock.ts` pone los milisegundos.
const ACTS: usize = 10;
const HIT: usize = 0;
const MISS: usize = 1;
const GIVE: usize = 2;
const FOE_HIT: usize = 3;
const FOE_MISS: usize = 4;
const STUCK: usize = 5;
const COUNTER: usize = 6;
const BURST: usize = 7;
const TICK: usize = 8;
const FALL: usize = 9;

const MOVE0: Move = Move { kind: 0.0, acc: 0.0, chance: 0.0, status: 0.0, hits: 0.0, special: 0.0, listed: 0.0, fire: 0.0, pre: [[0.0; 9]; 3] };
const TABLE0: Table = Table {
    sts_n: 0.0, moves_n: 0.0, cornered: 0.0, sts: [0.0; STS], ko_n: [0.0; 9], ko_damage: [[0.0; KOS]; 9], ko_move: [[0.0; KOS]; 9],
    best: [0.0; 9], counter: [0.0; 9], burst: [0.0; 9], group: [[0.0; MOVES]; 9], moves: [MOVE0; MOVES],
};
static mut INPUT: Input = Input {
    rules: Rules {
        power: 0.0, burst: 0.0, counter: 0.0, resist: 0.0, rage: 0.0, crit_chance: 0.0, crit_mult: 0.0, status_move: 0.0,
        full_para: 0.0, thaw: 0.0, self_hit: 0.0, para_block: 0.0, para_turns: 0.0, dot_ally: 0.0, dot_boss: 0.0,
        lock_max: 0.0, lock_cd: 0.0, max_rounds: 0.0, step: 0.0, odds: [0.0; 4], fade: [[0.0; 4]; 3],
    },
    bodies: [Body { max: 0.0, spe: 0.0, self_hit: 0.0, tick: 0.0, immune: 0.0 }; 7],
    out: [TABLE0; 6],
    back: [TABLE0; 6],
};
static mut OUTPUT: Output = Output { wins: 0.0, damage: 0.0, rounds: 0.0, loss: [0.0; 10], roles: [[0.0; 7]; 6], acts: [[0.0; ACTS]; 2] };
static mut WIN: [u8; BITS] = [0; BITS];

#[no_mangle]
pub extern "C" fn input() -> *const Input { &raw const INPUT }
#[no_mangle]
pub extern "C" fn output() -> *const Output { &raw const OUTPUT }
#[no_mangle]
pub extern "C" fn bits() -> *const u8 { unsafe { WIN.as_ptr() } }
/// Tamaño de una tabla y de su parte fija, en números de 64 bits, para comprobar que JS y Rust se entienden.
#[no_mangle]
pub extern "C" fn table_size() -> usize { core::mem::size_of::<Table>() / 8 }

struct Rng(u32);
impl Rng {
    #[inline(always)]
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6D2B79F5);
        let a = self.0;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        ((t ^ (t >> 14)) as f64) / 4294967296.0
    }
}

#[derive(Clone, Copy, Default)]
struct Unit {
    hp: f64,
    status: u8,
    pity: bool,
    sleep: i32,
    confused: i32,
    bit: i32,
    lost: i32,
    cap: i32,
    sr: i32,
    rage: f64,
    lock: i32,
}
impl Unit {
    fn clear(&mut self) {
        self.status = 0;
        self.sleep = 0;
        self.bit = 0;
        self.lost = 0;
        self.cap = 0;
    }
}
#[inline(always)]
fn class(attacker: u8, defender: u8) -> usize {
    let a = if attacker == BURN { 3 } else if attacker == POISON { 6 } else { 0 };
    let d = if defender == SLEEP { 1 } else if defender == FREEZE { 2 } else { 0 };
    a + d
}
#[inline(always)]
fn round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}
fn can_get(d: &Unit, body: &Body, status: u8) -> bool {
    if status == CONFUSION { return d.confused <= 0; }
    if status == 0 || d.status != 0 { return false; }
    if (status == SLEEP || status == FREEZE) && d.lock > 0 { return false; }
    (body.immune as u32) & (1 << status) == 0
}
const RESIST: [f64; 3] = [1.0, 0.6, 0.6 * 0.6];
fn resist(status: u8, elite: f64, count: i32) -> f64 {
    if status != SLEEP && status != FREEZE && status != PARA { return elite; }
    elite * if count < 3 { RESIST[count as usize] } else { 0.25 }
}
fn tri(rng: &mut Rng, status: u8) -> u8 {
    if status == TRI { [BURN, PARA, FREEZE][(rng.next() * 3.0) as usize] } else { status }
}
fn apply(d: &mut Unit, body: &Body, boss: bool, status: u8, rng: &mut Rng, r: &Rules) -> bool {
    if !can_get(d, body, status) { return false; }
    if status == CONFUSION {
        d.confused = 2 + (rng.next() * 4.0) as i32;
        return true;
    }
    d.status = status;
    d.bit = 0;
    d.lost = 0;
    let slot = match status { SLEEP => 0, FREEZE => 1, PARA => 2, _ => 3 };
    if slot < 3 { d.sr += 1; }
    d.cap = 0;
    if boss && slot < 3 && r.fade[slot][0] > 0.0 {
        let n = (d.sr as f64).min(r.fade[slot][0]) as usize;
        d.cap = r.fade[slot][n] as i32;
    }
    if status == SLEEP { d.sleep = 1 + (rng.next() * if d.cap > 0 { d.cap as f64 } else { 3.0 }) as i32; }
    true
}
/// Turno perdido: devuelve el estado que lo bloquea, o 0.
fn blocked(u: &mut Unit, body: &Body, boss: bool, rng: &mut Rng, r: &Rules) -> u8 {
    if u.status == SLEEP || u.status == FREEZE {
        let status = u.status;
        if boss {
            let cap = if u.cap > 0 { r.lock_max.min(u.cap as f64) } else { r.lock_max };
            let stays = (u.lost as f64) < cap && if status == SLEEP { u.lost < u.sleep } else { rng.next() >= r.thaw };
            if stays { u.lost += 1; return status; }
            u.clear();
            u.lock = r.lock_cd as i32 + 1;
        } else if status == SLEEP {
            if u.sleep > 0 { u.sleep -= 1; return SLEEP; }
            u.clear();
        } else {
            if rng.next() >= r.thaw { return FREEZE; }
            u.clear();
        }
    }
    if u.status == PARA {
        u.bit += 1;
        let cap = if u.cap > 0 { u.cap } else { r.para_turns as i32 };
        let stuck = rng.next() < r.full_para;
        if u.bit >= cap { u.clear(); }
        if stuck { return PARA; }
    }
    if u.confused > 0 {
        u.confused -= 1;
        if u.confused <= 0 { return 0; }
        if rng.next() < r.self_hit {
            u.hp = (u.hp - body.self_hit).max(0.0);
            return CONFUSION;
        }
    }
    0
}
fn choose(t: &Table, a: &Unit, d: &Unit, body: &Body, rng: &mut Rng, r: &Rules) -> i32 {
    let c = class(a.status, d.status);
    for i in 0..t.ko_n[c] as usize {
        if t.ko_damage[c][i] >= d.hp { return t.ko_move[c][i] as i32; }
    }
    for i in (0..t.sts_n as usize).rev() {
        let k = t.sts[i] as usize;
        if can_get(d, body, t.moves[k].status as u8) {
            if rng.next() < r.status_move || t.cornered == 1.0 { return k as i32; }
            break;
        }
    }
    t.best[c] as i32
}
/// Devuelve el daño y el estado que ha dejado (0 si ninguno).
#[allow(clippy::too_many_arguments)]
fn attack(a: &mut Unit, d: &mut Unit, body: &Body, boss: bool, m: &Move, mult: f64, elite: f64, secondary: bool, rng: &mut Rng, r: &Rules) -> (f64, u8) {
    let status = m.status as u8;
    if m.kind == 0.0 {
        if rng.next() * 100.0 >= m.chance * resist(status, elite, d.sr) { return (0.0, 0); }
        let st = tri(rng, status);
        return (0.0, if st != 0 && apply(d, body, boss, st, rng, r) { st } else { 0 });
    }
    // Inmune: ni daño ni tiradas. Le pasa al estallido, que elige un solo movimiento para todo el equipo.
    if m.pre[0][0] == 0.0 { return (0.0, 0); }
    if a.pity {
        a.pity = false;
    } else if rng.next() * 100.0 > m.acc {
        a.pity = true;
        return (0.0, 0);
    }
    let c = class(a.status, d.status);
    let mut hits = m.hits as usize;
    if m.kind == 3.0 {
        hits = 2;
        let mut x = rng.next();
        for (i, odd) in r.odds.iter().enumerate() {
            x -= odd;
            if x > 0.0 { hits = i + 3; } else { break; }
        }
    }
    let mut sum = 0.0;
    for h in 0..hits {
        if m.kind != 1.0 && d.hp - sum <= 0.0 { break; }
        let crit = if rng.next() < r.crit_chance { r.crit_mult } else { 1.0 };
        let roll = 0.85 + rng.next() * 0.15;
        let pre = m.pre[if m.listed != 0.0 { h } else { 0 }][c];
        let x = (pre * crit * roll).floor().max(1.0);
        sum += if mult != 1.0 { round(x * mult).max(1.0) } else { x };
    }
    d.hp = (d.hp - sum).max(0.0);
    let mut left = 0;
    if sum > 0.0 && d.hp > 0.0 && secondary && m.fire != 0.0 && d.status == FREEZE {
        d.clear();
        if boss { d.lock = r.lock_cd as i32 + 1; }
    }
    if sum > 0.0 && status != 0 && d.hp > 0.0 && secondary {
        let st = tri(rng, status);
        if rng.next() < m.chance * resist(st, elite, d.sr) && apply(d, body, boss, st, rng, r) { left = st; }
    }
    (sum, left)
}
fn tick(u: &mut Unit, body: &Body, turns: f64) -> f64 {
    if u.status != BURN && u.status != POISON { return 0.0; }
    u.bit += 1;
    u.hp = (u.hp - body.tick).max(0.0);
    if u.bit as f64 >= turns { u.status = 0; u.bit = 0; }
    body.tick
}

/// Furia del jefe tras cada ataque que le hace daño.
fn rage(boss: &mut Unit, allies: &mut [Unit; 6], input: &Input, rng: &mut Rng, taken: &mut [f64; 6], acts: &mut [f64; ACTS]) {
    let r = &input.rules;
    if boss.status == SLEEP || boss.status == FREEZE { return; }
    if boss.status == PARA && rng.next() < r.para_block { acts[STUCK] += 1.0; return; }
    let mut alive = [0usize; 6];
    let mut n = 0;
    for (i, a) in allies.iter().enumerate() { if a.hp > 0.0 { alive[n] = i; n += 1; } }
    boss.rage = (boss.rage + r.step).min(r.rage);
    if n == 0 { return; }
    if boss.rage >= r.rage - 1e-9 {
        boss.rage = 0.0;
        acts[BURST] += 1.0;
        for &i in &alive[..n] {
            let t = &input.back[i];
            let mut k = t.burst[class(boss.status, allies[i].status)] as i32;
            if k == -2 {
                // Sin estallido propio: el movimiento que más daño hace a todo el equipo.
                let mut top = 0.0;
                k = -1;
                for m in 0..t.moves_n as usize {
                    let mut v = 0.0;
                    for &j in &alive[..n] { v += input.back[j].group[class(boss.status, allies[j].status)][m]; }
                    if v > top { top = v; k = m as i32; }
                }
                if k < 0 { k = t.best[class(boss.status, allies[i].status)] as i32; }
            }
            if k < 0 { continue; }
            let before = allies[i].hp;
            attack(boss, &mut allies[i], &input.bodies[i], false, &t.moves[k as usize], r.power * r.burst, 1.0, false, rng, r);
            taken[i] += before - allies[i].hp;
            if before > 0.0 && allies[i].hp <= 0.0 { acts[FALL] += 1.0; }
        }
    } else {
        let i = alive[(rng.next() * n as f64) as usize];
        let t = &input.back[i];
        let k = t.counter[class(boss.status, allies[i].status)] as i32;
        if k >= 0 {
            let before = allies[i].hp;
            attack(boss, &mut allies[i], &input.bodies[i], false, &t.moves[k as usize], r.power * r.counter, 1.0, false, rng, r);
            taken[i] += before - allies[i].hp;
            acts[COUNTER] += 1.0;
            if allies[i].hp <= 0.0 { acts[FALL] += 1.0; }
        }
    }
}

/// Inserción binaria, como hace `Array.prototype.sort` de V8 con listas cortas. Importa porque los empates de
/// velocidad gastan azar: con otro algoritmo saldría otra pelea.
fn order(queue: &mut [(f64, u8)], rng: &mut Rng) {
    for start in 1..queue.len() {
        let pivot = queue[start];
        let (mut lo, mut hi) = (0, start);
        while lo < hi {
            let mid = lo + ((hi - lo) >> 1);
            let d = queue[mid].0 - pivot.0;
            if (if d != 0.0 { d } else { rng.next() - 0.5 }) < 0.0 { hi = mid; } else { lo = mid + 1; }
        }
        queue.copy_within(lo..start, lo + 1);
        queue[lo] = pivot;
    }
}

fn battle(input: &Input, rng: &mut Rng, roles: &mut [[f64; 7]; 6], acts: &mut [f64; ACTS]) -> (bool, i32, f64) {
    let r = &input.rules;
    let mut allies = [Unit::default(); 6];
    for (a, b) in allies.iter_mut().zip(&input.bodies) { a.hp = b.max; }
    let body = &input.bodies[6];
    let mut boss = Unit { hp: body.max, ..Unit::default() };
    let mut taken = [0.0; 6];
    let mut status_by = (0u8, 0usize);
    let mut confused_by = 0usize;
    let mut rounds = 0;
    let mut win = false;
    while (rounds as f64) < r.max_rounds {
        rounds += 1;
        if boss.lock > 0 { boss.lock -= 1; }
        let mut queue = [(0.0, 0u8); 7];
        let mut n = 0;
        for (i, a) in allies.iter().enumerate() {
            if a.hp > 0.0 { queue[n] = (input.bodies[i].spe * if a.status == PARA { 0.25 } else { 1.0 }, i as u8); n += 1; }
        }
        queue[n] = (body.spe * if boss.status == PARA { 0.25 } else { 1.0 }, 6);
        n += 1;
        order(&mut queue[..n], rng);
        for &(_, who) in &queue[..n] {
            let i = who as usize;
            // El combate acaba en cuanto cae un bando: nadie más actúa, y el veneno ya no cambia quién gana.
            if boss.hp <= 0.0 || allies.iter().all(|a| a.hp <= 0.0) { break; }
            if i < 6 {
                if allies[i].hp <= 0.0 { continue; }
                let mut enraged = false;
                if blocked(&mut allies[i], &input.bodies[i], false, rng, r) != 0 {
                    acts[STUCK] += 1.0;
                } else {
                    let t = &input.out[i];
                    let k = choose(t, &allies[i], &boss, body, rng, r);
                    if k >= 0 {
                        let m = &t.moves[k as usize];
                        let before = boss.hp;
                        let (_, left) = attack(&mut allies[i], &mut boss, body, true, m, 1.0, r.resist, true, rng, r);
                        if left == CONFUSION { confused_by = i; } else if left != 0 { status_by = (left, i); }
                        let dealt = before - boss.hp;
                        acts[if dealt > 0.0 { HIT } else if left != 0 { GIVE } else { MISS }] += 1.0;
                        if dealt > 0.0 {
                            roles[i][m.special as usize] += dealt;
                            enraged = boss.hp > 0.0;
                        }
                    }
                }
                if allies[i].hp > 0.0 && boss.hp > 0.0 {
                    if tick(&mut allies[i], &input.bodies[i], r.dot_ally) > 0.0 { acts[TICK] += 1.0; }
                    if allies[i].hp <= 0.0 { acts[FALL] += 1.0; }
                }
                // La furia va después del veneno o la quemadura del que ha atacado.
                if enraged && allies.iter().any(|a| a.hp > 0.0) { rage(&mut boss, &mut allies, input, rng, &mut taken, acts); }
            } else {
                let before = boss.hp;
                let stop = blocked(&mut boss, body, true, rng, r);
                if stop != 0 { acts[STUCK] += 1.0; }
                if stop == CONFUSION {
                    roles[confused_by][3] += before - boss.hp;
                } else if stop != 0 {
                    if status_by.0 == stop { roles[status_by.1][5] += 1.0; }
                } else {
                    let mut alive = [0usize; 6];
                    let mut left = 0;
                    for (j, a) in allies.iter().enumerate() { if a.hp > 0.0 { alive[left] = j; left += 1; } }
                    let j = alive[(rng.next() * left as f64) as usize];
                    let t = &input.back[j];
                    let k = choose(t, &boss, &allies[j], &input.bodies[j], rng, r);
                    if k >= 0 {
                        let before = allies[j].hp;
                        attack(&mut boss, &mut allies[j], &input.bodies[j], false, &t.moves[k as usize], r.power, 1.0, true, rng, r);
                        taken[j] += before - allies[j].hp;
                        acts[if allies[j].hp < before { FOE_HIT } else { FOE_MISS }] += 1.0;
                        if allies[j].hp <= 0.0 { acts[FALL] += 1.0; }
                    }
                }
                if boss.hp > 0.0 && allies.iter().any(|a| a.hp > 0.0) {
                    let status = boss.status;
                    let dot = tick(&mut boss, body, r.dot_boss);
                    if dot > 0.0 { acts[TICK] += 1.0; }
                    if dot > 0.0 && status_by.0 == status { roles[status_by.1][2] += dot; }
                }
            }
        }
        if boss.hp <= 0.0 { win = true; break; }
        if allies.iter().all(|a| a.hp <= 0.0) { break; }
    }
    for i in 0..6 {
        roles[i][4] += taken[i];
        if allies[i].hp > 0.0 { roles[i][6] += 1.0; }
    }
    (win, rounds, boss.hp)
}

/// Juega `trials` combates (hasta 4.096) desde la tirada `from` y los suma a lo que ya hubiera en la salida.
#[no_mangle]
pub extern "C" fn run(from: f64, trials: usize, reset: u32) {
    let (input, out, win) = unsafe { (&INPUT, &mut OUTPUT, &mut WIN) };
    if reset != 0 { *out = Output { wins: 0.0, damage: 0.0, rounds: 0.0, loss: [0.0; 10], roles: [[0.0; 7]; 6], acts: [[0.0; ACTS]; 2] }; }
    let max = input.bodies[6].max;
    for i in 0..trials.min(BITS) {
        let seed = 1.0 + (from + i as f64) * 104729.0;
        let mut rng = Rng((seed % 4294967296.0) as u32);
        let mut acts = [0.0; ACTS];
        let (won, rounds, hp) = battle(input, &mut rng, &mut out.roles, &mut acts);
        for (sum, n) in out.acts[won as usize].iter_mut().zip(acts) { *sum += n; }
        let left = hp / max;
        out.damage += 1.0 - left;
        out.rounds += rounds as f64;
        win[i] = won as u8;
        if won { out.wins += 1.0; } else { out.loss[((left * 10.0) as usize).min(9)] += 1.0; }
    }
}
