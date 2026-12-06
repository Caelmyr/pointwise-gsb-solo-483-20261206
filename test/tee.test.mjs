import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  TEE, sourceDriver, runTee, enumerateCombos, paretoFront, walkTo,
  makeCheckpoint, serializeCheckpoint, reopenCheckpoint, continueCheckpoint,
  firstBranchReturnClock,
} from '../src/tee.mjs';
import { clampStations, receiveClamp, CLAMP } from '../src/clamp.mjs';
import { mount, step, witness } from '../src/bench.mjs';

// The exact original station run ordered by this work order:
// empty pipe + hard cap, real feed 1 on clocks 1..4, wait to clock 13, seal.
function sealedSlowSource() {
  let bench = mount('hard');
  for (let t = 1; t <= 13; t++) bench = step(bench, t <= 4 ? 1 : 0);
  return witness(bench, 'GSB-483-2-SRC');
}
const source = sealedSlowSource();
const adopted = runTee({ witnessSeries: source.series, yShort: 1, yLong: 1, sourceId: source.identity });

test('source | original slow seal is rated and its remote trace matches the order', () => {
  assert.equal(source.volume, 4);
  assert.equal(source.series.length, 13);
  assert.deepEqual(source.series, [4, 4, 4, 5.5, 5.5, 5.5, 5.5, 4, 4, 3.625, 3.625, 3.625, 3.625]);
});

test('driver | sealed remote minus base is the trunk incident, zero outside window', () => {
  const d = sourceDriver(source.series);
  assert.equal(d.length, 21);
  assert.deepEqual(d.slice(0, 13), [0, 0, 0, 1.5, 1.5, 1.5, 1.5, 0, 0, -0.375, -0.375, -0.375, -0.375]);
  assert.deepEqual(d.slice(13), new Array(8).fill(0));
  assert.throws(() => sourceDriver([1, 2]), /13 real clocks/);
});

test('tee | pressure continuity and directed flow conservation hold every clock', () => {
  for (const r of adopted.rows) {
    const pM = r.aM + r.bM;
    const pS = r.aS + r.bS;
    const pL = r.aL + r.bL;
    assert.ok(Math.abs(pM - pS) < 1e-10, `clock ${r.tick} pressure continuity main/short`);
    assert.ok(Math.abs(pM - pL) < 1e-10, `clock ${r.tick} pressure continuity main/long`);
    const flow = TEE.trunkAdmittance * (r.aM - r.bM)
      + adopted.config.yS * (r.aS - r.bS)
      + adopted.config.yL * (r.aL - r.bL);
    assert.ok(Math.abs(flow) < 1e-10, `clock ${r.tick} flow conservation got ${flow}`);
    assert.ok(Math.abs(TEE.base + pM - r.teePressure) < 1e-10);
  }
});

test('tee | round-trip delays are exactly two legs and first return is short at clock 6', () => {
  const first = firstBranchReturnClock(adopted);
  assert.deepEqual({ tick: first.tick, port: first.port }, { tick: 6, port: 'short' });
  assert.equal(adopted.rows[5].aS, 0.5);          // 0.5 * bS(4)=0.5*1
  assert.equal(adopted.rows[7].aL, 0.5);          // long first return at clock 8
  assert.equal(adopted.rows[5].aL, 0);
  // Tip pressure = base + arriving wave + cap reflection (r=+1/2).
  assert.equal(adopted.rows[4].tipShort, 5.5);    // clock 5: qS = bS(4)=1
  assert.equal(adopted.rows[7].tipLong, 6);       // clock 8: qL = bL(6)=4/3
  assert.equal(adopted.rows[8].tipLong, 6);       // clock 9: qL = bL(7)=4/3
  assert.ok(Math.abs(adopted.rows[9].tipLong - 25 / 6) < 1e-12); // clock 10: qL=bL(8)=1/9
});

test('tee | adopted (1,1) meets band, energy floor and the tightened 6.10/5.90 limits', () => {
  const m = adopted.metrics;
  assert.equal(m.compliant, true);
  assert.equal(m.inBand21, true);
  assert.ok(m.tipShort.min >= 3 && m.tipShort.max <= 6.35);
  assert.ok(m.tipLong.min >= 3 && m.tipLong.max <= 6.35);
  assert.ok(m.energyShort >= 2.5 && m.energyLong >= 2.5);
  assert.ok(Math.abs(m.energyShort - 2.742577207155982) < 1e-12);
  assert.ok(Math.abs(m.energyLong - 4.503824964043931) < 1e-12);
  assert.ok(Math.abs(m.returnPeak - 0.6342592592592593) < 1e-12);
  assert.equal(m.tipShort.max, 5.5);
  assert.equal(m.tipLong.max, 6);
  assert.equal(m.tightShortOk, true);
  assert.equal(m.tightLongOk, true);
});

test('tee | exactly three base-compliant combos; (0.75,0.75) is Pareto-dominated', () => {
  const combos = enumerateCombos(source.series);
  assert.equal(combos.length, 16);
  const compliant = combos.filter(c => c.compliant).map(c => `${c.yShort},${c.yLong}`).sort();
  assert.deepEqual(compliant, ['0.75,0.75', '1,0.75', '1,1']);
  const front = paretoFront(combos).map(c => `${c.yShort},${c.yLong}`).sort();
  assert.deepEqual(front, ['1,0.75', '1,1']);
  const d = combos.find(c => c.yShort === 0.75 && c.yLong === 0.75);
  const dom = combos.find(c => c.yShort === 1 && c.yLong === 0.75);
  assert.ok(d.returnPeak > dom.returnPeak && d.weakEnergy < dom.weakEnergy);
  // Only (1,1) stays qualified when the next station tightens the long cap to 6.10.
  const tightLong = combos.filter(c => c.compliant && c.tightLongOk).map(c => `${c.yShort},${c.yLong}`);
  assert.deepEqual(tightLong, ['1,1']);
  // (1,1) has the smallest main-return peak of every one of the 16 combos.
  const best = combos.reduce((a, c) => c.returnPeak < a.returnPeak ? c : a);
  assert.equal(`${best.yShort},${best.yLong}`, '1,1');
});

test('checkpoint | save after first return and reopen continues bit-equivalent', () => {
  const { bench, driver } = walkTo(source.series, { yS: 1, yL: 1 }, 6);
  assert.equal(bench.rows.length, 6);
  const ck = makeCheckpoint({ bench, driver, sourceId: source.identity, sourceFingerprint: 'test-fp', stopTick: 6 });
  const text = serializeCheckpoint(ck);
  const reopened = reopenCheckpoint(text);
  assert.equal(reopened.checkpoint.stopTick, 6);
  const resumed = continueCheckpoint({ ...reopened, runId: 'R-TEST', sendId: 'S-TEST', now: '2026-12-06T00:00:00.000Z' });
  const full = runTee({ witnessSeries: source.series, yShort: 1, yLong: 1, sourceId: source.identity, now: '2026-12-06T00:00:00.000Z' });
  assert.equal(resumed.rows.length, 21);
  assert.deepEqual(resumed.rows, full.rows);
  assert.ok(Math.abs(resumed.metrics.energyShort - full.metrics.energyShort) < 1e-15);
  assert.throws(() => reopenCheckpoint('{"version":"nope"}'), /checkpoint/);
});

test('clamp | two independent receipts read marks 8 and 9 on the same long send', () => {
  const send = { ...adopted, runId: 'TEE-TEST', sendId: 'SEND-TEST-LONG' };
  const [a, b] = clampStations.map(station => receiveClamp({ station, send, now: '2026-12-06T00:00:00.000Z' }));
  assert.equal(a.station.serial, 'JC-483-A');
  assert.equal(b.station.serial, 'JC-483-B');
  assert.equal(a.startupMark.startupMarkTick, 8);
  assert.equal(b.startupMark.startupMarkTick, 9);
  assert.deepEqual(a.window.ticks, [8, 9]);
  assert.deepEqual(b.window.ticks, [9, 10]);
  assert.equal(a.window.bothAtLeast58, true);
  assert.equal(b.window.bothAtLeast58, false);
  assert.equal(a.decision, 'accepted');
  assert.equal(b.decision, 'pending-supplement');
  assert.equal(a.firstInsufficientTickFromStartup, 10);
  assert.equal(b.firstInsufficientTickFromStartup, 10);
  assert.ok(Math.abs(b.firstInsufficientReading - 25 / 6) < 1e-12);
  // Both receipts point at the identical actual send and carry 21 independent reads.
  assert.equal(a.sendRef.sendId, 'SEND-TEST-LONG');
  assert.equal(b.sendRef.sendId, 'SEND-TEST-LONG');
  assert.equal(a.sendRef.runId, 'TEE-TEST');
  assert.equal(a.sendRef.sourceId, source.identity);
  assert.equal(a.readings.length, 21);
  assert.equal(b.readings.length, 21);
  assert.equal(CLAMP.threshold, 5.8);
});

test('clamp | a mark-8 station on the compromise (1,0.75) trace would exceed 6.10', () => {
  const compromise = runTee({ witnessSeries: source.series, yShort: 1, yLong: 0.75 });
  assert.ok(compromise.metrics.tipLong.max > 6.1);
  assert.equal(compromise.metrics.compliant, true); // still base-compliant
  assert.equal(compromise.metrics.tightLongOk, false);
});

test('artifacts | delivered records exist and agree with the recomputed adopted run', () => {
  const mustExist = [
    'records/original-sealed-run.json', 'records/source-witness.json',
    'records/combo-enumeration.json', 'records/combo-enumeration.csv',
    'records/tee-checkpoint.json', 'records/tee-run-final.json', 'records/tee-run.csv',
    'records/clamp-receipt-a.json', 'records/clamp-receipt-b.json',
    'records/clamp-readings-a.csv', 'records/clamp-readings-b.csv',
    'records/clamp-receipts-summary.csv', 'records/handover.json', 'records/tee-order-sheet.md',
    'tee.html', 'src/tee-app.mjs',
  ];
  for (const f of mustExist) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), `missing ${f}`);
  const run = JSON.parse(readFileSync(new URL('../records/tee-run-final.json', import.meta.url), 'utf8'));
  assert.equal(run.runId, 'TEE-GSB483-2-21CLK');
  assert.equal(run.sendId, 'SEND-LB-483-L-21CLK');
  assert.equal(run.config.yS, 1);
  assert.equal(run.config.yL, 1);
  assert.equal(run.rows.length, 21);
  assert.equal(run.checkpoint.stopTick, 6);
  const handover = JSON.parse(readFileSync(new URL('../records/handover.json', import.meta.url), 'utf8'));
  assert.equal(handover.adopted.combo.yShort, 1);
  assert.equal(handover.adopted.combo.yLong, 1);
  assert.equal(handover.clamps.sameSendId, true);
  assert.equal(handover.clamps.firstInsufficientTick, 10);
  assert.deepEqual(handover.clamps.receipts.map(r => [r.startupMarkTick, r.decision]), [[8, 'accepted'], [9, 'pending-supplement']]);
  const sheet = readFileSync(new URL('../records/tee-order-sheet.md', import.meta.url), 'utf8');
  for (const token of ['Y=1、长支 Y=1', '第 8 钟', '第 9 钟', '第 10 钟', 'JC-483-A', 'JC-483-B', 'SEND-LB-483-L-21CLK', '另一种折中']) {
    assert.ok(sheet.includes(token), `sheet missing ${token}`);
  }
});
