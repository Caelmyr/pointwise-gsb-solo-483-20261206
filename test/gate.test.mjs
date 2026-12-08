import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { start, perform, serialize, reopen } from '../src/archive.mjs';
import {
  GATE, GATE_VERSION, CANONICAL_COMMANDS, GateTamperError,
  createGate, performGate, setGateC, validateSource, sourceFromBenchSession,
  balanceOf, isWon, reopenGate, serializeGate, executePolicy, planAction,
  gateSlice,
} from '../src/gate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const close = (actual, expected, tol = 1e-9) => assert.ok(Math.abs(actual - expected) <= tol,
  `expected ${actual} ≈ ${expected} (tol ${tol})`);

// The prescribed ordinary-bench preparation: Hard cap, four real Feed 1,
// nine Wait one clock -> the thirteen-clock Export run archive.
function benchSession(id = 'tap-7') {
  let s = start('hard', id);
  for (let i = 0; i < 13; i += 1) s = perform(s, ['step', i < 4 ? 1 : 0]);
  return s;
}
const source = (id = 'tap-7') => sourceFromBenchSession(benchSession(id));

function runGate(c, clocks = 30) {
  let g = createGate(source(), c);
  for (let t = 0; t < clocks; t += 1) g = performGate(g, ['step']);
  return g;
}
function firstGE(g, threshold = 2.7) {
  return g.rows.find(r => r.generated >= threshold)?.tick ?? null;
}

// ---------- Source provenance ----------
test('gate source | the real Export run of four Feed 1 + nine waits is accepted and replayable', () => {
  const s = benchSession();
  assert.deepEqual(s.bench.rows.map(r => r.command), CANONICAL_COMMANDS);
  assert.equal(s.bench.volume, 4);
  const exported = serialize(s);
  const reopenedBench = reopen(exported); // exactly the header Export run file
  const src = sourceFromBenchSession(reopenedBench);
  assert.equal(src.version, 'surge-pipe/bench/v1');
  assert.equal(src.cap, 'hard');
  assert.equal(src.id, 'tap-7');
  assert.deepEqual(src.commands, [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('gate source | only the canonical Hard timing is collected; other archives are refused', () => {
  assert.throws(() => validateSource({ version: 'surge-pipe/bench/v1', cap: 'relief', id: 'x-1', commands: CANONICAL_COMMANDS }), /Hard cap/);
  assert.throws(() => validateSource({ version: 'surge-pipe/bench/v1', cap: 'hard', id: 'x-1', commands: [1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0] }), /四拍/);
  assert.throws(() => validateSource({ version: 'surge-pipe/bench/v1', cap: 'hard', id: 'x-1', commands: [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }), /四拍/);
  assert.throws(() => validateSource({ version: 'surge-pipe/bench/v1', cap: 'hard', id: 'x-1', commands: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0] }), /十三钟/);
  assert.throws(() => validateSource({ version: 'old', cap: 'hard', id: 'x-1', commands: CANONICAL_COMMANDS }), /Export run/);
  assert.throws(() => validateSource({ version: 'surge-pipe/bench/v1', cap: 'hard', id: 'bad id!', commands: CANONICAL_COMMANDS }), /具名身份/);
  // A partially run ordinary bench cannot be claimed as the source archive.
  let partial = start('hard', 'p-1');
  for (let i = 0; i < 7; i += 1) partial = perform(partial, ['step', i < 4 ? 1 : 0]);
  assert.throws(() => sourceFromBenchSession(partial), /十三钟/);
});

test('gate source | selecting the same archive again mounts an independent new game', () => {
  const src = source();
  const a = createGate(src, 0.7);
  const b = createGate(src, 0.7);
  const a5 = Array.from({ length: 5 }).reduce(g => performGate(g, ['step']), a);
  assert.equal(a5.t, 5);
  assert.equal(b.t, 0);
  assert.notEqual(a5.rows, b.rows);
});

// ---------- The first verifiable new rule at clock 4 (c=.5) ----------
test('gate physics | clock 4 c=.5 matches every mandated fraction', () => {
  const g = runGate(0.5, 4);
  const r4 = g.rows[3];
  assert.equal(r4.tick, 4);
  assert.equal(r4.a, 1);
  close(r4.vm, 8 / 15, 1e-12);
  close(r4.x, 8 / 15, 1e-12);
  close(r4.v, 16 / 15, 1e-12);
  close(r4.b, 7 / 15, 1e-12);
  close(r4.gen, 32 / 225, 1e-12);
  close(r4.f, 1, 1e-12);
  for (const r of g.rows.slice(0, 3)) {
    assert.equal(r.x, 0); assert.equal(r.v, 0); assert.equal(r.b, 0); assert.equal(r.gen, 0);
  }
});

test('gate physics | the real b4=7/15 reaches the inlet at clock 7 as f7=-7/30 and returns at t10', () => {
  const g = runGate(0.5, 10);
  const r7 = g.rows[6];
  close(r7.f, -7 / 30, 1e-12);
  // a_10 = f_7 by the three-clock flight, and it is the very same stored value
  assert.equal(g.rows[9].a, r7.f);
  close(g.rows[9].a, -7 / 30, 1e-12);
  // The old hard-cap half return would have been +1/2 at clock 4; the new
  // feedback must never equal that substitution.
  assert.notEqual(g.rows[3].b, 0.5);
  close(g.rows[3].b, 7 / 15, 1e-12);
});

test('gate physics | per-clock mechanical-energy identity holds for many c', () => {
  for (const c of [0, 0.01, 0.5, 0.66, 0.7, 1, 2, 4]) {
    const g = runGate(c, 30);
    let prevX = 0, prevV = 0;
    for (const r of g.rows) {
      const eBefore = prevV * prevV / 2 + prevX * prevX / 4;
      const eAfter = r.v * r.v / 2 + r.x * r.x / 4;
      close((eAfter - eBefore) + r.gen, r.a * r.a - r.b * r.b, 1e-10);
      prevX = r.x; prevV = r.v;
    }
    close(g.generated, g.rows.at(-1).generated, 1e-12);
  }
});

test('gate physics | c=.5 and c=4 are generic loads, not name-fixed returns', () => {
  const half = runGate(0.5, 4).rows[3];
  const four = runGate(4, 4).rows[3];
  close(four.vm, 2 / (3.25 + 4), 1e-12);
  close(four.b, 1 - 2 / 7.25, 1e-12);
  close(four.gen, 4 * (2 / 7.25) ** 2, 1e-12);
  assert.ok(four.b !== half.b);
  const zero = runGate(0, 30);
  assert.equal(zero.generated, 0); // no damping -> no generation, waves still move
  assert.ok(zero.maxX > 2.4);
});

test('gate physics | spatial slice exposes the three-clock wave path', () => {
  const g = runGate(0.5, 4);
  assert.deepEqual([0, 1, 2, 3].map(i => gateSlice(g.rows, i).forward),
    [g.rows[3].f, g.rows[2].f, g.rows[1].f, g.rows[0].f]);
  assert.equal(gateSlice(g.rows, 3).backward, g.rows[3].b); // b_t at the piston
  assert.equal(gateSlice(g.rows, 0).backward, g.rows[0].b); // b_(t-3)=0 at inlet
  assert.throws(() => gateSlice(g.rows, 4), RangeError);
});

// ---------- Mandated scenario numbers ----------
test('gate scenarios | c=.7 clock 7 x≈2.791322565 and battery first reaches 2.7 at clock 26', () => {
  const g7 = runGate(0.7, 7);
  close(g7.x, 2.791322565, 1e-8);
  assert.equal(g7.maxXTick, 7);
  const g = runGate(0.7, 30);
  assert.equal(firstGE(g), 26);
  assert.ok(g.rows[24].generated < 2.7);
  close(g.rows[25].generated, 2.704073729, 1e-8);
  close(g.generated, 2.705981611, 1e-7);
  assert.ok(g.maxX >= GATE.mechTravel);
});

test('gate scenarios | c=1 never reaches mechanical travel but charges electric by clock 12', () => {
  const g = runGate(1, 30);
  assert.ok(g.maxX < GATE.mechTravel, `maxX=${g.maxX}`);
  assert.ok(g.maxX >= GATE.innerGate); // the mandated electric win still crosses 2.4
  assert.equal(firstGE(g), 12);
  close(g.rows[11].generated, 2.709615667, 1e-8);

  let g12 = runGate(1, 12);
  const balanceBefore = balanceOf(g12);
  assert.ok(balanceBefore >= 2.7);
  g12 = performGate(g12, ['openElec']);
  assert.equal(g12.doors.elec, true);
  assert.equal(g12.spent, 2.7);
  close(balanceOf(g12), balanceBefore - 2.7, 1e-12);
  assert.equal(g12.doorHistory.at(-1).balanceAfter, balanceOf(g12));
  assert.throws(() => performGate(g12, ['openElec']), /已开/);
  const passed = performGate(g12, ['passElec']);
  assert.equal(passed.player.pos, 'elec');
  assert.equal(passed.player.arriveTick, 12);
  assert.equal(isWon(passed), true);
  assert.throws(() => performGate(passed, ['passElec']), /同一玩家/);
  assert.throws(() => performGate(passed, ['openMech']), /承诺出口/);
  // Wave clocks may continue after leaving; the player is not copied elsewhere.
  const later = performGate(passed, ['step']);
  assert.equal(later.t, 13);
  assert.equal(later.player.pos, 'elec');
  assert.equal(later.player.arriveTick, 12);
});

test('gate boundary | c=.66 yields 2.654533085, never enough for electric, rejection leaves the scene', () => {
  const g = runGate(0.66, 30);
  close(g.generated, 2.654533085, 1e-8);
  assert.ok(g.generated < 2.7);
  assert.equal(balanceOf(g), g.generated);
  for (let t = 1; t <= 30; t += 1) {
    const prefix = runGate(0.66, t);
    assert.throws(() => performGate(prefix, ['openElec']), /电门拒绝/);
    assert.equal(prefix.doors.elec, false);
    assert.equal(prefix.spent, 0);
  }
  assert.throws(() => performGate(g, ['openElec']), /电门拒绝/);
  assert.equal(g.t, 30);
  assert.equal(g.actions.length, 30);
  assert.equal(g.doors.elec, false);
});

test('gate negative control | using the old hard-cap fixed return as feedback gives 2.728654189 and t16 false open', () => {
  // Deliberately wrong model: inlet feedback reuses the Hard cap's fixed
  // b_hard = +0.5 a instead of the piston's real b = a - vm.
  function wrongHybrid(c, clocks = 30) {
    const f = Array(clocks + 4).fill(0);
    const bh = Array(clocks + 4).fill(0);
    let x = 0, v = 0, generated = 0, first = null;
    const gens = [];
    for (let t = 1; t <= clocks; t += 1) {
      const u = t <= 4 ? 1 : 0;
      const a = t - 3 >= 1 ? f[t - 3] : 0;
      const vm = (2 * v + 2 * a - x / 2) / (3.25 + c);
      v = 2 * vm - v; x += vm;
      const gen = c * vm * vm;
      generated += gen; gens.push(generated);
      bh[t] = 0.5 * a;
      f[t] = u - (t - 3 >= 1 ? bh[t - 3] / 2 : 0);
      if (first === null && generated >= 2.7) first = t;
    }
    return { total: generated, first, at16: gens[15] };
  }
  const wrong = wrongHybrid(0.66);
  close(wrong.total, 2.728654189, 1e-8);
  assert.equal(wrong.first, 16);
  const real = runGate(0.66, 16);
  assert.ok(real.generated < 2.7); // the actual new feedback excludes the false t16 opening
  assert.notEqual(firstGE(runGate(0.66, 30)), 16);
});

// ---------- Required manual branches ----------
test('gate branch | c=.7 at clock 7 really opens and walks the mechanical door -> win at 7', () => {
  let g = runGate(0.7, 7);
  assert.ok(g.x >= GATE.mechTravel);
  g = performGate(g, ['openMech']);
  assert.equal(g.doors.mech, true);
  assert.equal(g.player.pos, 'cabin'); // open != pass
  assert.equal(g.doorHistory[0].tick, 7);
  g = performGate(g, ['passMech']);
  assert.equal(g.player.pos, 'mech');
  assert.equal(g.player.arriveTick, 7);
  assert.equal(isWon(g), true);
});

test('gate branch | open mechanical at 7 only, pass at 10 after the piston fell; late open at 10 is refused', () => {
  // Legal kept branch: opened-not-passed at clock 7.
  let kept = runGate(0.7, 7);
  kept = performGate(kept, ['openMech']);
  kept = Array.from({ length: 3 }).reduce(g => performGate(g, ['step']), kept); // clocks 8,9,10
  assert.equal(kept.t, 10);
  close(kept.x, 1.253980437, 1e-6); // piston has fallen well below 2.75
  assert.ok(kept.x < GATE.mechTravel);
  assert.equal(kept.doors.mech, true); // pawl keeps the door
  const passed = performGate(kept, ['passMech']);
  assert.equal(passed.player.pos, 'mech');
  assert.equal(passed.player.arriveTick, 10); // arrival is the real passing clock
  assert.equal(isWon(passed), true);

  // Negative: never opened at 7; requesting the mechanical door at 10 must
  // be rejected on CURRENT travel and change nothing.
  const late = runGate(0.7, 10);
  const stamp = () => '2026-12-08T00:00:00.000Z';
  const snapshot = serializeGate(late, stamp);
  assert.throws(() => performGate(late, ['openMech']), /当前实际行程/);
  assert.equal(late.doors.mech, false);
  assert.equal(late.t, 10);
  assert.equal(late.actions.length, 10);
  assert.equal(serializeGate(late, stamp), snapshot);
});

test('gate rules | threshold comparisons include equality and use raw values, never rounded display', () => {
  let g = createGate(source(), 0.7);
  g = { ...g, x: GATE.mechTravel };
  assert.doesNotThrow(() => performGate(g, ['openMech']));
  let g2 = createGate(source(), 0.7);
  g2 = { ...g2, x: GATE.mechTravel - 1e-12 };
  assert.throws(() => performGate(g2, ['openMech']), /机械门拒绝/);

  let e = createGate(source(), 0.7);
  e = { ...e, generated: GATE.elecCost, spent: 0 };
  const openedEqual = performGate(e, ['openElec']);
  assert.equal(openedEqual.doors.elec, true);
  assert.equal(openedEqual.spent, 2.7);
  const eBelow = { ...createGate(source(), 0.7), generated: GATE.elecCost - 1e-12, spent: 0 };
  assert.throws(() => performGate(eBelow, ['openElec']), /电门拒绝/);
});

test('gate rules | rejected operations never move clock, waves, battery, doors or player', () => {
  const g = runGate(0.7, 5);
  assert.ok(g.x < GATE.mechTravel && balanceOf(g) < GATE.elecCost);
  const snapshot = JSON.stringify({ t: g.t, x: g.x, v: g.v, generated: g.generated, spent: g.spent, doors: g.doors, player: g.player, rows: g.rows, actions: g.actions });
  const attempts = [
    () => performGate(g, ['openMech']),
    () => performGate(g, ['passMech']),
    () => performGate(g, ['openElec']),
    () => performGate(g, ['passElec']),
  ];
  for (const attempt of attempts) assert.throws(attempt);
  assert.equal(JSON.stringify({ t: g.t, x: g.x, v: g.v, generated: g.generated, spent: g.spent, doors: g.doors, player: g.player, rows: g.rows, actions: g.actions }), snapshot);
  assert.throws(() => performGate(runGate(0.7, 30), ['step']), /三十钟/);
});

test('gate rules | c is continuous in [0,4] and locks after the first clock', () => {
  assert.doesNotThrow(() => createGate(source(), 0));
  assert.doesNotThrow(() => createGate(source(), 4));
  assert.doesNotThrow(() => createGate(source(), 0.66));
  for (const bad of [-0.01, 4.01, NaN, Infinity, '0.7', null]) {
    assert.throws(() => createGate(source(), bad), /阻尼 c/);
  }
  let g = createGate(source(), 0.7);
  g = setGateC(g, 0.93);
  assert.equal(g.c, 0.93);
  g = performGate(g, ['step']);
  assert.equal(g.t, 1);
  assert.throws(() => setGateC(g, 1), /锁定/);
  assert.equal(g.c, 0.93);
});

// ---------- Save / cold reopen / tamper ----------
test('gate archive | downloaded mid-game (opened mech, not passed) cold-reopens by replay', () => {
  let g = runGate(0.7, 7);
  g = performGate(g, ['openMech']);
  const text = serializeGate(g, () => '2026-12-08T00:00:00.000Z');
  const r = reopenGate(text);
  assert.equal(r.version, GATE_VERSION);
  assert.equal(r.t, 7);
  close(r.x, g.x, 1e-15);
  assert.deepEqual(r.rows, g.rows);
  assert.deepEqual(r.doors, { mech: true, elec: false });
  assert.deepEqual(r.player, { pos: 'cabin', exit: null, arriveTick: null });
  assert.equal(r.generated, g.generated);
  assert.deepEqual(r.actions, g.actions);
  assert.equal(r.source.id, 'tap-7');
  // Continue after the cold open: three clocks to t10 then walk the latched door.
  let continued = r;
  for (let i = 0; i < 3; i += 1) continued = performGate(continued, ['step']);
  assert.equal(continued.t, 10);
  continued = performGate(continued, ['passMech']);
  assert.equal(continued.player.pos, 'mech');
  assert.equal(continued.player.arriveTick, 10);
});

test('gate archive | after real electric deduction and passage, cold open never refunds or rewrites', () => {
  let g = runGate(1, 12);
  g = performGate(g, ['openElec']);
  g = performGate(g, ['passElec']);
  const text = serializeGate(g);
  const r = reopenGate(text);
  assert.equal(r.spent, 2.7);
  close(balanceOf(r), g.generated - 2.7, 1e-12);
  assert.equal(r.player.pos, 'elec');
  assert.equal(r.player.arriveTick, 12);
  assert.equal(isWon(r), true);
  const again = reopenGate(serializeGate(r));
  assert.equal(again.spent, 2.7);
  assert.equal(again.player.arriveTick, 12);
});

test('gate archive | tampered derived balance/flags/position are rejected', () => {
  const g = performGate(runGate(0.7, 7), ['openMech']);
  const text = serializeGate(g);

  const tamperedBalance = JSON.parse(text);
  tamperedBalance.snapshot.balance = 999;
  tamperedBalance.snapshot.generated = 999;
  assert.throws(() => reopenGate(JSON.stringify(tamperedBalance)), GateTamperError);

  const tamperedPos = JSON.parse(text);
  delete tamperedPos.digest;
  tamperedPos.snapshot.pos = 'elec';
  tamperedPos.snapshot.exit = 'elec';
  tamperedPos.snapshot.arriveTick = 7;
  assert.throws(() => reopenGate(JSON.stringify(tamperedPos)), /重演不一致/);

  const tamperedLog = JSON.parse(text);
  tamperedLog.actions.push(['passElec']); // impossible without elec open / derived mismatch
  assert.throws(() => reopenGate(JSON.stringify(tamperedLog)), /(电门尚未|重演不一致|完整性)/);

  // The ordinary bench export is not a gate save.
  assert.throws(() => reopenGate(serialize(benchSession())), /活塞发电通行|gate\/v1/);
});

// ---------- Strategy workbench ----------
test('strategy | default mech-first executes c=.7 mechanical at 7 and c=1 electric at 12', () => {
  const a = executePolicy(createGate(source(), 0.7), 'mech-first');
  assert.equal(a.outcome.pos, 'mech');
  assert.equal(a.outcome.arriveTick, 7);
  assert.equal(a.outcome.won, true);
  assert.equal(a.state.t, 7);
  assert.deepEqual(a.planned.slice(-2), [['openMech'], ['passMech']]);

  const b = executePolicy(createGate(source(), 1), 'mech-first');
  assert.equal(b.outcome.pos, 'elec');
  assert.equal(b.outcome.arriveTick, 12);
  assert.equal(b.outcome.won, true);
  assert.equal(b.outcome.spent, 2.7);
  assert.deepEqual(b.planned.slice(-2), [['openElec'], ['passElec']]);
});

test('strategy | the alternative same-source elec-wait preserves c=.7 electric at 26', () => {
  const r = executePolicy(createGate(source(), 0.7), 'elec-wait');
  assert.equal(r.outcome.pos, 'elec');
  assert.equal(r.outcome.arriveTick, 26);
  assert.equal(r.outcome.won, true);
  assert.equal(r.outcome.spent, 2.7);
  close(r.outcome.balance, 2.704073729081937 - 2.7, 1e-8);
  assert.ok(!r.planned.some(a => a[0] === 'openMech' || a[0] === 'passMech'));
});

test('strategy | adoption is not execution; planner continues from live mid-game reality', () => {
  const fresh = createGate(source(), 0.7);
  executePolicy(fresh, 'mech-first'); // executor clones internally
  assert.equal(fresh.t, 0);
  assert.equal(fresh.rows.length, 0);
  assert.equal(fresh.actions.length, 0);
  assert.deepEqual(fresh.player, { pos: 'cabin', exit: null, arriveTick: null });

  // Manual open-only at 7 -> default strategy walks the latched mechanical door.
  let mid = performGate(runGate(0.7, 7), ['openMech']);
  const cont = executePolicy(mid, 'mech-first');
  assert.equal(cont.outcome.pos, 'mech');
  assert.equal(cont.outcome.arriveTick, 7);
  assert.deepEqual(cont.planned, [['passMech']]);

  // With the mechanical door already open but not walked, the electric-wait
  // policy may still take the legal electric branch at 26 (both doors open first).
  const branch = executePolicy(mid, 'elec-wait');
  assert.equal(branch.outcome.pos, 'elec');
  assert.equal(branch.outcome.arriveTick, 26);
  assert.equal(branch.state.doors.mech, true);
  assert.equal(branch.state.doors.elec, true);
  assert.throws(() => planAction(createGate(source(), 0.7), 'nope'), /未知策略/);
});

test('strategy | a damping that never reaches inner gate can enter a corridor but is not a win', () => {
  // c=1.5 charges the electric door around clock 12 but maxX≈2.165 < 2.4.
  const r = executePolicy(createGate(source(), 1.5), 'mech-first');
  assert.equal(r.outcome.pos, 'elec');
  assert.equal(r.outcome.innerReached, false);
  assert.equal(r.outcome.won, false);
});

// ---------- Homepage surface preservation ----------
test('surface | index.html keeps every original bench hook and adds the gate game', () => {
  const html = readFileSync(join(here, '..', 'index.html'), 'utf8');
  for (const id of ['save', 'reopen', 'file', 'open', 'cap', 'mount', 'strokes', 'pipe', 'old', 'export', 'seal', 'seal-key', 'branch', 'dock', 'read', 'return-csv', 'return-rows', 'pipe-rows']) {
    assert.ok(html.includes(`id="${id}"`), `missing original id ${id}`);
  }
  for (const id of ['gate-lab', 'gate-canvas', 'gate-c', 'gate-step', 'gate-open-mech', 'gate-pass-mech', 'gate-open-elec', 'gate-pass-elec', 'gate-source-file', 'gate-open-file', 'gate-save', 'gate-reset', 'gate-run-strategy', 'gate-stop-strategy', 'gate-adopt', 'gate-preview', 'gate-rows', 'gate-status']) {
    assert.ok(html.includes(`id="${id}"`), `missing gate id ${id}`);
  }
  assert.ok(html.includes('src="src/app.mjs"'));
  assert.ok(html.includes('src="src/gate-app.mjs"'));
  assert.ok(html.includes('bench.css'));
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual(dupes, [], `duplicate ids: ${[...new Set(dupes)].join(',')}`);
});
