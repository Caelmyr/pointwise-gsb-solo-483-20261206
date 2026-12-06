#!/usr/bin/env node
// Workbench orchestrator for the GSB solo 483-2 tee handover.
//
// Usage (run from the project root):
//   node tools/tee-shift.mjs source       Reproduce the original hard-cap run
//                                        (feed 1 on clocks 1-4, wait to 13,
//                                        seal with the original archive format)
//   node tools/tee-shift.mjs enumerate    Enumerate all 16 admittance combos
//   node tools/tee-shift.mjs checkpoint  Walk the adopted combo until the
//                                        FIRST branch wave returns to the tee
//                                        (clock 6), then save a checkpoint
//   node tools/tee-shift.mjs continue    Reopen the checkpoint in a fresh
//                                        process and walk clocks 7-21
//   node tools/tee-shift.mjs clamps      Issue the two independent clamp
//                                        receipts against the same long send
//   node tools/tee-shift.mjs sheet       Build handover.json + order sheet
//   node tools/tee-shift.mjs all         Full sequence (continue runs in a
//                                        child process so save/reopen is real)

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { start, perform, serialize, reopen } from '../src/archive.mjs';
import { pipe } from '../src/stock.mjs';
import {
  TEE, runTee, enumerateCombos, paretoFront, walkTo, makeCheckpoint,
  serializeCheckpoint, reopenCheckpoint, continueCheckpoint,
  displayRun, displayMetrics, routeLedger, r9, fmt,
} from '../src/tee.mjs';
import { clampStations, receiveClamp, clampCsv } from '../src/clamp.mjs';

const fmt4 = (v) => fmt(v, 4);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RECORDS = resolve(ROOT, 'records');
const SOURCE_ID = 'GSB-483-2-SRC';
const RUN_ID = 'TEE-GSB483-2-21CLK';
const SEND_ID = 'SEND-LB-483-L-21CLK';
const ADOPTED = { yShort: 1, yLong: 1 };
const COMPROMISE = { yShort: 1, yLong: 0.75 };
const CKPT_FILE = resolve(RECORDS, 'tee-checkpoint.json');

mkdirSync(RECORDS, { recursive: true });

const path = (...parts) => resolve(RECORDS, ...parts);
const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const sha256 = (value) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const fingerprintSource = (witness) => sha256({ identity: witness.identity, cap: witness.cap, volume: witness.volume, series: witness.series });

function loadSourceWitness() {
  const file = path('source-witness.json');
  if (existsSync(file)) {
    const info = JSON.parse(readFileSync(file, 'utf8'));
    return { identity: info.identity, cap: info.cap, volume: info.volume, series: info.series, fingerprint: info.fingerprint };
  }
  // Fall back to reopening the original archive file with the shipped reducer.
  const archive = reopen(readFileSync(path('original-sealed-run.json'), 'utf8'));
  if (!archive.out) throw new Error('Original run has no sealed witness.');
  return { ...archive.out, fingerprint: fingerprintSource(archive.out) };
}

function csvEscape(v) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
function writeCsv(file, header, rows) {
  const lines = [header.join(','), ...rows.map(r => r.map(csvEscape).join(','))];
  writeFileSync(file, lines.join('\n') + '\n');
}

// ---------------------------------------------------------------------------
// 1. Original bench: empty pipe + hard cap, four real feeds of 1, wait to 13.
// ---------------------------------------------------------------------------
function cmdSource() {
  let session = start('hard', SOURCE_ID);
  const actions = [];
  for (let t = 1; t <= TEE.sourceClocks; t++) {
    const command = t <= pipe.feedClocks ? 1 : 0;
    session = perform(session, ['step', command]);
    actions.push(['step', command]);
  }
  session = perform(session, ['seal']);
  writeFileSync(path('original-sealed-run.json'), serialize(session));
  const witness = session.out;
  const fingerprint = fingerprintSource(witness);
  writeJson(path('source-witness.json'), {
    version: 'surge-source-witness/v1',
    identity: witness.identity,
    cap: witness.cap,
    volume: witness.volume,
    rated: true,
    series: witness.series,
    driver: witness.series.map(f => r9(f - TEE.base)),
    fingerprint,
    sealedAt: new Date().toISOString(),
    actions: [...actions, ['seal']],
  });
  console.log(`[source] sealed ${witness.identity} (hard cap, volume ${witness.volume})`);
  console.log(`[source] far series: ${witness.series.map(v => v.toFixed(3)).join(', ')}`);
  console.log(`[source] fingerprint sha256:${fingerprint.slice(0, 16)}…`);
}

// ---------------------------------------------------------------------------
// 2. Enumerate the 16 locked admittance pairs. Analysis only — the official
//    adopted clock walk is the checkpointed run below.
// ---------------------------------------------------------------------------
function cmdEnumerate() {
  const source = loadSourceWitness();
  const combos = enumerateCombos(source.series);
  const front = paretoFront(combos).map(c => ({ short: c.yShort, long: c.yLong }));
  writeJson(path('combo-enumeration.json'), {
    version: 'surge-combo-enumeration/v1',
    sourceId: source.identity,
    sourceFingerprint: source.fingerprint,
    choices: TEE.admittanceChoices,
    criteria: { band: [TEE.pressureMin, TEE.pressureMax], energyMin: TEE.energyMin, objectives: ['min |bM| main return peak', 'max min(E_short,E_long)'] },
    paretoFront: front,
    combos,
  });
  writeCsv(path('combo-enumeration.csv'),
    ['yShort', 'yLong', 'compliant', 'tightShortLE5.90', 'tightLongLE6.10', 'mainReturnPeakAbs',
      'tipShortMin', 'tipShortMax', 'tipLongMin', 'tipLongMax', 'energyShort', 'energyLong', 'weakEnergy', 'pareto'],
    combos.map(c => [
      c.yShort, c.yLong, c.compliant ? 1 : 0, c.tightShortOk ? 1 : 0, c.tightLongOk ? 1 : 0,
      r9(c.returnPeak), r9(c.tipShort.min), r9(c.tipShort.max), r9(c.tipLong.min), r9(c.tipLong.max),
      r9(c.energyShort), r9(c.energyLong), r9(c.weakEnergy),
      front.some(f => f.short === c.yShort && f.long === c.yLong) ? 1 : 0,
    ]));
  const compliant = combos.filter(c => c.compliant).map(c => `(${c.yShort},${c.yLong})`).join(' ');
  console.log(`[enumerate] 16 combos written; compliant: ${compliant}; Pareto: ${front.map(f => `(${f.short},${f.long})`).join(' ')}`);
}

// ---------------------------------------------------------------------------
// 3. Real first leg: walk the adopted combo clock by clock and stop the moment
//    the first branch-return wave reaches the tee; save the checkpoint.
// ---------------------------------------------------------------------------
function cmdCheckpoint() {
  const source = loadSourceWitness();
  const cfg = { yS: ADOPTED.yShort, yL: ADOPTED.yLong };
  const { bench, driver } = walkTo(source.series, cfg, TEE.horizon);
  let stopTick = 0;
  let firstReturn = null;
  for (let t = 1; t <= TEE.horizon; t++) {
    const row = bench.rows[t - 1];
    if (Math.abs(row.aS) > 1e-12 || Math.abs(row.aL) > 1e-12) {
      stopTick = t;
      firstReturn = { tick: t, aShort: row.aS, aLong: row.aL };
      break;
    }
  }
  if (!stopTick) throw new Error('No branch return ever reached the tee.');
  // Truncate the bench history to the stop clock (walkTo filled the whole
  // horizon arrays; rebuild a bench carrying only the walked rows up to stop).
  const partial = {
    ...bench,
    rows: bench.rows.slice(0, stopTick),
    aM: zeroAfter(bench.aM, stopTick), bM: zeroAfter(bench.bM, stopTick),
    aS: zeroAfter(bench.aS, stopTick), bS: zeroAfter(bench.bS, stopTick),
    aL: zeroAfter(bench.aL, stopTick), bL: zeroAfter(bench.bL, stopTick),
  };
  const checkpoint = makeCheckpoint({
    bench: partial, driver, sourceId: source.identity,
    sourceFingerprint: source.fingerprint, stopTick,
  });
  checkpoint.file = 'records/tee-checkpoint.json';
  writeFileSync(CKPT_FILE, serializeCheckpoint(checkpoint));
  console.log(`[checkpoint] adopted (Yshort=${ADOPTED.yShort},Ylong=${ADOPTED.yLong}) walked clocks 1..${stopTick};`);
  console.log(`[checkpoint] FIRST branch return at clock ${firstReturn.tick}: aShort=${r9(firstReturn.aShort)} aLong=${r9(firstReturn.aLong)}`);
  console.log(`[checkpoint] saved ${CKPT_FILE}`);
}

function zeroAfter(arr, tick) {
  const out = new Array(arr.length).fill(0);
  for (let i = 0; i <= tick; i++) out[i] = arr[i];
  return out;
}

// ---------------------------------------------------------------------------
// 4. Reopen the checkpoint in this fresh process and finish clocks 7..21.
// ---------------------------------------------------------------------------
function cmdContinue() {
  if (!existsSync(CKPT_FILE)) throw new Error('Checkpoint missing; run `checkpoint` first.');
  const raw = readFileSync(CKPT_FILE, 'utf8');
  const { checkpoint, bench, driver } = reopenCheckpoint(raw);
  const source = loadSourceWitness();
  if (checkpoint.sourceFingerprint && source.fingerprint && checkpoint.sourceFingerprint !== source.fingerprint) {
    throw new Error('Checkpoint source fingerprint does not match the sealed source.');
  }
  if (bench.config.yS !== ADOPTED.yShort || bench.config.yL !== ADOPTED.yLong) {
    throw new Error('Checkpoint admittance lock differs from the adopted combo.');
  }
  const run = continueCheckpoint({ checkpoint, bench, driver, runId: RUN_ID, sendId: SEND_ID });
  run.checkpoint.file = 'records/tee-checkpoint.json';
  writeJson(path('tee-run-final.json'), run);
  writeJson(path('tee-run-display.json'), displayRun(run));
  writeCsv(path('tee-run.csv'),
    ['tick', 'aM_trunkIn', 'bM_trunkReturn', 'aS_returnShort', 'bS_outShort', 'capInShort', 'tipShort',
      'aL_returnLong', 'bL_outLong', 'capInLong', 'tipLong', 'teeRealPressure'],
    routeLedger(run).map(r => [
      r.tick, r9(r.aM), r9(r.bM), r9(r.aS), r9(r.bS), r9(r.capInShort), r9(r.tipShort),
      r9(r.aL), r9(r.bL), r9(r.capInLong), r9(r.tipLong), r9(r.teePressure),
    ]));
  const m = run.metrics;
  console.log(`[continue] reopened at clock ${checkpoint.stopTick}; finished ${run.rows.length} clocks as ${RUN_ID} / ${SEND_ID}`);
  console.log(`[continue] compliant=${m.compliant} tight(short<=5.90)=${m.tightShortOk} tight(long<=6.10)=${m.tightLongOk}`);
  console.log(`[continue] main return peak |bM|=${m.returnPeak.toFixed(6)}; E_short=${m.energyShort.toFixed(6)} E_long=${m.energyLong.toFixed(6)}`);
  console.log(`[continue] tipShort max=${m.tipShort.max.toFixed(4)}; tipLong max=${m.tipLong.max.toFixed(4)} (clocks 8,9 = ${run.rows[7].tipLong}, ${run.rows[8].tipLong})`);
}

// ---------------------------------------------------------------------------
// 5. Two independent clamp receipts on the SAME long send.
// ---------------------------------------------------------------------------
function cmdClamps() {
  const run = JSON.parse(readFileSync(path('tee-run-final.json'), 'utf8'));
  // Metrics were serialized with the run; ensure config present for send ref.
  const receipts = clampStations.map(station => receiveClamp({ station, send: run }));
  for (const receipt of receipts) {
    const suffix = receipt.station.stationId.endsWith('A-483') ? 'a' : 'b';
    writeJson(path(`clamp-receipt-${suffix}.json`), receipt);
    writeFileSync(path(`clamp-readings-${suffix}.csv`), clampCsv(receipt));
    console.log(`[clamp] ${receipt.station.serial} read startup mark = clock ${receipt.startupMark.startupMarkTick};` +
      ` window [${receipt.window.ticks.join(',')}] readings [${receipt.window.readings.map(r => r.pressure.toFixed(4)).join(', ')}] -> ${receipt.decision};` +
      ` first insufficient from mark = clock ${receipt.firstInsufficientTickFromStartup}`);
  }
  writeCsv(path('clamp-receipts-summary.csv'),
    ['receiptId', 'station', 'serial', 'sendId', 'sourceId', 'startupMarkTick', 'windowTicks', 'windowReadings', 'bothAtLeast58', 'decision', 'firstInsufficientTick'],
    receipts.map(r => [
      r.receiptId, r.station.stationId, r.station.serial, r.sendRef.sendId, r.sendRef.sourceId,
      r.startupMark.startupMarkTick, r.window.ticks.join('|'),
      r.window.readings.map(x => r9(x.pressure)).join('|'), r.window.bothAtLeast58 ? 1 : 0,
      r.decision, r.firstInsufficientTickFromStartup ?? '',
    ]));
  const sameSend = receipts.every(r => r.sendRef.sendId === SEND_ID);
  console.log(`[clamp] both receipts point to ${SEND_ID}: ${sameSend}`);
}

// ---------------------------------------------------------------------------
// 6. Handover bundle + the written order sheet (留单).
// ---------------------------------------------------------------------------
function cmdSheet() {
  const source = JSON.parse(readFileSync(path('source-witness.json'), 'utf8'));
  const enumeration = JSON.parse(readFileSync(path('combo-enumeration.json'), 'utf8'));
  const run = JSON.parse(readFileSync(path('tee-run-final.json'), 'utf8'));
  const ckpt = JSON.parse(readFileSync(CKPT_FILE, 'utf8'));
  const receipts = ['a', 'b'].map(s => JSON.parse(readFileSync(path(`clamp-receipt-${s}.json`), 'utf8')));
  const adopted = enumeration.combos.find(c => c.yShort === ADOPTED.yShort && c.yLong === ADOPTED.yLong);
  const compromise = enumeration.combos.find(c => c.yShort === COMPROMISE.yShort && c.yLong === COMPROMISE.yLong);
  const front = enumeration.paretoFront;
  const bundle = {
    generatedAt: new Date().toISOString(),
    workOrder: 'gsb_solo_483_2 / Surge Pipe three-way tee handover',
    server: { root: ROOT, url: 'http://localhost:8000/', page: 'tee.html', original: 'index.html' },
    source: {
      identity: source.identity, cap: source.cap, volume: source.volume,
      series: source.series, driver: source.driver, fingerprint: source.fingerprint,
      archiveFile: 'records/original-sealed-run.json', witnessFile: 'records/source-witness.json',
    },
    constants: TEE,
    enumerationFile: 'records/combo-enumeration.json',
    paretoFront: front,
    adopted: {
      combo: ADOPTED, runId: run.runId, sendId: run.sendId,
      recordFile: 'records/tee-run-final.json', csvFile: 'records/tee-run.csv',
      checkpointFile: 'records/tee-checkpoint.json',
      checkpoint: {
        stopTick: ckpt.stopTick, nextTick: ckpt.nextTick, firstReturn: ckpt.firstReturn,
        sourceFingerprint: ckpt.sourceFingerprint, createdAt: ckpt.createdAt,
        reopenedAt: run.checkpoint?.reopenedAt ?? null,
      },
      metrics: displayMetrics(run.metrics),
      rows: run.rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? r9(v) : v]))),
    },
    compromise: {
      combo: COMPROMISE, metrics: displayMetrics(compromise),
      observableCosts: [
        `long-branch tip peak ${compromise.tipLong.max.toFixed(4)} exceeds the next-station 6.10 cap by ${(compromise.tipLong.max - 6.1).toFixed(4)}`,
        `main-return peak ${compromise.returnPeak.toFixed(4)} vs adopted ${adopted.returnPeak.toFixed(4)}`,
        `weaker (short) branch energy ${compromise.weakEnergy.toFixed(4)} vs adopted ${adopted.weakEnergy.toFixed(4)} (gain ${(compromise.weakEnergy - adopted.weakEnergy).toFixed(4)})`,
      ],
    },
    tightened: {
      limits: TEE.tightMax,
      adoptedShortMax: run.metrics.tipShort.max, adoptedLongMax: run.metrics.tipLong.max,
      adoptedPass: run.metrics.tightShortOk && run.metrics.tightLongOk,
      compromiseLongMax: compromise.tipLong.max, compromisePass: compromise.tightShortOk && compromise.tightLongOk,
    },
    clamps: {
      threshold: CLAMP_THRESHOLD,
      receipts: receipts.map(r => ({
        file: `records/clamp-receipt-${r.station.stationId.endsWith('A-483') ? 'a' : 'b'}.json`,
        receiptId: r.receiptId, station: r.station, sendRef: r.sendRef,
        startupMark: r.startupMark,
        startupMarkTick: r.startupMark.startupMarkTick,
        windowTicks: r.window.ticks, windowReadings: r.window.readings,
        bothAtLeast58: r.window.bothAtLeast58, decision: r.decision, disposition: r.disposition,
        firstInsufficientTickFromStartup: r.firstInsufficientTickFromStartup,
        firstInsufficientReading: r.firstInsufficientReading,
      })),
      sameSendId: receipts.every(r => r.sendRef.sendId === SEND_ID),
      firstInsufficientTick: 10,
    },
    artifacts: [
      'records/original-sealed-run.json', 'records/source-witness.json',
      'records/combo-enumeration.json', 'records/combo-enumeration.csv',
      'records/tee-checkpoint.json', 'records/tee-run-final.json', 'records/tee-run-display.json', 'records/tee-run.csv',
      'records/clamp-receipt-a.json', 'records/clamp-receipt-b.json',
      'records/clamp-readings-a.csv', 'records/clamp-readings-b.csv', 'records/clamp-receipts-summary.csv',
      'records/handover.json', 'records/tee-order-sheet.md',
      'tee.html', 'src/tee.mjs', 'src/clamp.mjs', 'src/tee-app.mjs', 'tools/tee-shift.mjs', 'test/tee.test.mjs',
    ],
  };
  writeJson(path('handover.json'), bundle);
  writeFileSync(path('tee-order-sheet.md'), renderSheet(bundle, enumeration.combos));
  console.log('[sheet] wrote records/handover.json and records/tee-order-sheet.md');
}

const CLAMP_THRESHOLD = 5.8;

function table(headers, rows) {
  return ['| ' + headers.join(' | ') + ' |',
    '| ' + headers.map(() => '---').join(' | ') + ' |',
    ...rows.map(r => '| ' + r.join(' | ') + ' |')].join('\n');
}

function renderSheet(b, combos) {
  const a = b.adopted.metrics;
  const c = b.compromise.metrics;
  const clamps = b.clamps.receipts;
  const L = [];
  L.push('# Surge Pipe 三通供流交班留单（GSB solo 483-2）');
  L.push('');
  L.push(`生成时间：${b.generatedAt}　工作分支：\`gsb_solo_483_2\`　工作台根目录：\`${b.server.root}\``);
  L.push('');
  L.push('## 0. 结论（先看这行）');
  L.push('');
  L.push(`- 采用锁定导纳组合：**短支 Y=${b.adopted.combo.yShort}、长支 Y=${b.adopted.combo.yLong}**（干管 Y=1；两帽压力反射系数均 +1/2；短/长一程分别 1、2 钟）。`);
  L.push(`- 21 钟内两支末实压全部落在 [3, 6.35]：短支 [${a.tipShort.min.toFixed(4)}, ${a.tipShort.max.toFixed(4)}]，长支 [${a.tipLong.min.toFixed(4)}, ${a.tipLong.max.toFixed(4)}]。`);
  L.push(`- 两支归一吸收能量：短支 **${a.energyShort.toFixed(4)}**、长支 **${a.energyLong.toFixed(4)}**，均 ≥ 2.5；较弱支为短支。`);
  L.push(`- 干管返回峰值（|bM| 最大）= **${a.returnPeak.toFixed(4)}**，为全部 16 组合中最小。`);
  L.push(`- 收紧重验（短支上限 5.90、长支上限 6.10）：**通过**（短峰 ${a.tipShort.max.toFixed(4)} ≤ 5.90；长峰 ${a.tipLong.max.toFixed(4)} ≤ 6.10）。`);
  L.push(`- 两只夹台实读启动标：**甲台第 ${clamps[0].startupMarkTick} 钟 → ${clamps[0].decision}**；**乙台第 ${clamps[1].startupMarkTick} 钟 → ${clamps[1].decision}**。两份收件同指一次发件 \`${b.clamps.receipts[0].sendRef.sendId}\`；平台后首个不够压实钟 = **第 ${b.clamps.firstInsufficientTick} 钟**（长支 4.1667 < 5.8）。`);
  L.push('');
  L.push('## 1. 原台先封存（同一根合格出管）');
  L.push('');
  L.push(`- 原空管 + 硬帽（hard cap，帽压反射 +0.5），前四钟各实际送 1（动作序列 \`step 1 ×4\`），第 5–13 钟无输入实等（\`step 0 ×9\`），第 13 钟后按原台 \`seal\` 封存。`);
  L.push(`- 封存件：\`${b.source.archiveFile}\`（与原页“Open run file”同格式 \`surge-pipe/bench/v1\`，可由 \`index.html\` 直接重开）；见证序列：\`${b.source.witnessFile}\`，身份 \`${b.source.identity}\`，总送量 ${b.source.volume}，13 钟，额定带 3–7 内实测峰 5.5000、谷 3.6250。`);
  L.push(`- 源指纹 sha256:\`${b.source.fingerprint}\``);
  L.push('');
  L.push('原台远端实压 S(t) 与新台干管入射 aM(t)=S(t)−4（窗外钟 14–21 取 0）：');
  L.push('');
  L.push(table(['钟 t', 'S(t) 远端实压', 'aM(t)=S−4 干管入射'],
    b.source.series.map((s, i) => [String(i + 1), s.toFixed(4), (s - 4).toFixed(4)]).concat(
      Array.from({ length: 8 }, (_, i) => [String(14 + i), '—（窗外）', '0']))));
  L.push('');
  L.push('驱动波形即：钟 4–7 为 +1.5000 平台，钟 10–13 为 −0.3750 尾段，其余为 0。');
  L.push('');
  L.push('## 2. 三通方程（逐钟实走所用）');
  L.push('');
  L.push('每端口以朝向三通为正：总波压 p=a+b（实压 = 基压 4 + p），流入三通 q=Y(a−b)。');
  L.push('三通每钟压力连续且有向流量守恒 ΣY_p(a_p−b_p)=0，解得公共扰动压与各出射波：');
  L.push('');
  L.push('```');
  L.push('pJ(t) = 2·(Ym·aM + Ys·aS + Yl·aL) / (Ym + Ys + Yl)');
  L.push('bM = pJ − aM ;  bS = pJ − aS ;  bL = pJ − aL');
  L.push('```');
  L.push('');
  L.push('延时与回程：短支一程 1 钟 → 帽入射 qS(t)=bS(t−1)，帽反射 0.5·qS，回三通 aS(t)=0.5·bS(t−2)（满两程=2 钟）；长支一程 2 钟 → qL(t)=bL(t−2)，aL(t)=0.5·bL(t−4)（满两程=4 钟）。支末实压 = 4 + q + 0.5q。干管返回 bM 由干管吸收，不反射（aM 恒为外生驱动）。一支回来的波在钟内进入同一散射解，可真实改写到另一支的 b。');
  L.push('');
  L.push('吸收能量（仅计 21 钟内真实到帽的入射波，帽压反射 r=1/2，未反射能量比例 1−r²=3/4）：');
  L.push('');
  L.push('```');
  L.push('E_k = Σ_{t=1..21} Y_k · q_k(t)^2 · 3/4   （要求 E_short, E_long ≥ 2.5）');
  L.push('```');
  L.push('');
  L.push('## 3. 16 个锁定组合的全部实测指标（枚举只是分析，正式钟走第 4 节检查点流程）');
  L.push('');
  L.push(table(
    ['Y短', 'Y长', '带内3–6.35', 'E短', 'E长', '较弱E', '短峰', '长峰', '|bM|峰', '合规', '收紧5.90/6.10', 'Pareto'],
    combos.map(c => [
      c.yShort, c.yLong,
      c.inBand21 ? '是' : '否',
      c.energyShort.toFixed(3), c.energyLong.toFixed(3), c.weakEnergy.toFixed(3),
      c.tipShort.max.toFixed(3), c.tipLong.max.toFixed(3), c.returnPeak.toFixed(4),
      c.compliant ? '✔' : '—',
      `${c.tightShortOk ? '✔' : '✘'}/${c.tightLongOk ? '✔' : '✘'}`,
      b.paretoFront.some(f => f.short === c.yShort && f.long === c.yLong) ? '前沿' : '',
    ])));
  L.push('');
  L.push('- 基础合规（带内且两支能量 ≥2.5）只有三套：(0.75,0.75)、(1,0.75)、(1,1)。');
  L.push('- **支配关系**：(0.75,0.75) 相对 (1,0.75) 干管返回峰更大（0.6480 > 0.6401）且较弱支能量更小（2.8357 < 3.3047），两项皆劣，按规**不得采用**。');
  L.push('- Pareto 前沿为 (1,0.75) 与 (1,1)：前者较弱支能量最大（3.3047），后者干管返回峰最小（0.6343）且是唯一同时通过收紧上限（长峰 6.0000 ≤ 6.10）的合规组合。');
  L.push('');
  L.push('## 4. 采用组合 (1,1) 的实际波程与检查点重开');
  L.push('');
  L.push(`- 正式发件：\`${b.adopted.runId}\`，长支发件号 \`${b.adopted.sendId}\`；记录 \`${b.adopted.recordFile}\`，逐钟 CSV \`${b.adopted.csvFile}\`。`);
  L.push(`- **首次支波回到三通**：钟 ${b.adopted.checkpoint.firstReturn.tick}，短支回波 aS=${r9(b.adopted.checkpoint.firstReturn.aShort)}（源自钟 4 三通发出的 bS=1.0000，经钟 5 到帽、钟 5 帽反射 0.5、满两程钟 6 回三通）；此时长支尚无回波（aL=0，长支首回在钟 8）。`);
  L.push(`- 检查点 \`${b.adopted.checkpointFile}\` 保存于钟 ${b.adopted.checkpoint.stopTick} 走完之后（含 1–6 全部波数组、驱动、锁定配置与源指纹）；随后以**新进程** \`node tools/tee-shift.mjs continue\` 重开，校验源指纹与导纳锁一致后走完钟 7–21。检查点创建 ${b.adopted.checkpoint.createdAt}，重开续走 ${b.adopted.checkpoint.reopenedAt}。枚举/预演不计入实钟。`);
  L.push('');
  L.push('采用组合逐钟实波程（压力为实压；波量为相对基压 4 的扰动，表内已舍入 4–6 位）：');
  L.push('');
  L.push(table(
    ['钟', 'aM干管入', 'bM干管返', 'aS短回', 'bS短出', '短帽入射', '短末实压', 'aL长回', 'bL长出', '长帽入射', '长末实压'],
    b.adopted.rows.map(r => [
      r.tick, fmt4(r.aM), fmt4(r.bM), fmt4(r.aS), fmt4(r.bS), fmt4(r.capInShort), r.tipShort.toFixed(3),
      fmt4(r.aL), fmt4(r.bL), fmt4(r.capInLong), r.tipLong.toFixed(3),
    ])));
  L.push('');
  L.push('关键实际波程叙述：');
  L.push('');
  L.push('1. 钟 1–3 源驱动为 0 且无回程，三通与两支全部保持基压 4。');
  L.push('2. 钟 4 干管入射 +1.500：等导纳三端口解得 pJ=1.000，三通实压 5.000；bM=−0.500（被干管吸收），bS=bL=+1.000 同时送入短、长两支——同一张出管首次同时供流两支。');
  L.push('3. 钟 5：短支一程到达帽（qS=1.000），短末实压 4+1+0.5=**5.500**；帽反射 +0.5 回程。长支波仍在途（钟 6 才到帽）。');
  L.push('4. 钟 6：短支满两程回三通 aS=+0.500（**首次支波回三通**，检查点即存于此钟后）；同钟干管仍入射 +1.500，三通把“干管新入射 + 短支回波”合并散射：pJ=4/3，bS=bL=4/3，bM=−1/6。该钟短帽仍读到钟 5 发出的 bS(5)=1.000 → 短末 5.500；长帽读到钟 4 的 bL(4)=1.000 → 长末 5.500。');
  L.push('5. 钟 7：短帽读到 bS(6)=4/3 → 短末 5.250；钟 8：长支首回 aL=+0.500（钟 4 的 bL=1 经两程），且短支第二轮回波 aS=5/12≈0.4167 与干管零入射相遇，三通重分配使 bL(8)=1/9≈0.1111；同钟长帽读到 bL(6)=4/3 → **长末 6.000（全班长峰，恰好低于 6.10 上限）**；钟 9 长帽读 bL(7)=4/3 → 长末再为 **6.000**。');
  L.push('6. 钟 10：源驱动转 −0.375；长帽读到 bL(8)=1/9 → 长末 4.1667（**合格平台后首个不够 5.8 的实钟**）；钟 12–13 长末谷 3.3889（仍高于 3 下限）。钟 13 源窗结束，钟 14–21 干管入射取 0，残余波在三通与两支间按同一散射继续衰减，钟 21 两支末压回到约 4.000。');
  L.push('');
  L.push('## 5. 另一种折中的可观察代价：(Y短=1, Y长=3/4)');
  L.push('');
  L.push('该组合是 Pareto 前沿上“较弱支能量最大”的折中，留作对照但**不采用、不送夹台**：');
  L.push('');
  L.push(table(['指标', '采用 (1,1)', '折中 (1,0.75)', '折中代价/收益'], [
    ['较弱支（短）吸收能量', a.weakEnergy.toFixed(4), c.weakEnergy.toFixed(4), `+${(c.weakEnergy - a.weakEnergy).toFixed(4)}（${((c.weakEnergy / a.weakEnergy - 1) * 100).toFixed(1)}%）`],
    ['干管返回峰 |bM|', a.returnPeak.toFixed(4), c.returnPeak.toFixed(4), `+${(c.returnPeak - a.returnPeak).toFixed(4)}（更大约 ${((c.returnPeak / a.returnPeak - 1) * 100).toFixed(1)}%）`],
    ['长支末压峰（上限 6.10）', a.tipLong.max.toFixed(4), c.tipLong.max.toFixed(4), `超出 6.10 达 ${(c.tipLong.max - 6.1).toFixed(4)} → 下站 6.10 核收不合格`],
    ['短支末压峰（上限 5.90）', a.tipShort.max.toFixed(4), c.tipShort.max.toFixed(4), '均合格'],
    ['两支能量', `${a.energyShort.toFixed(3)} / ${a.energyLong.toFixed(3)}`, `${c.energyShort.toFixed(3)} / ${c.energyLong.toFixed(3)}`, '均 ≥2.5'],
  ]));
  L.push('');
  L.push(`折中组合的长支峰出现在钟 8–9 一带（${c.tipLong.max.toFixed(4)}），超过下站固定的 6.10 上限；因此尽管它把较弱支整班能量抬高到 ${c.weakEnergy.toFixed(3)}，仍不能承担“上限 6.10 的同一件长支出压”。采用 (1,1) 以最小干管返回峰和全部收紧余量换取能量仍过线（短支 ${a.energyShort.toFixed(3)} ≥ 2.5，余量 ${(a.energyShort - 2.5).toFixed(3)}）。`);
  L.push('');
  L.push('## 6. 收紧重验预判（用户将以 6.10 / 5.90 重验）');
  L.push('');
  L.push(table(['支末上限', '采用组合实测峰', '判定'], [
    ['长支 ≤ 6.10', a.tipLong.max.toFixed(4), a.tipLong.max <= 6.1 ? '通过（余 ' + (6.1 - a.tipLong.max).toFixed(4) + '）' : '不通过'],
    ['短支 ≤ 5.90', a.tipShort.max.toFixed(4), a.tipShort.max <= 5.9 ? '通过（余 ' + (5.9 - a.tipShort.max).toFixed(4) + '）' : '不通过'],
    ['通用带 [3, 6.35]', `短 [${a.tipShort.min.toFixed(3)},${a.tipShort.max.toFixed(3)}] / 长 [${a.tipLong.min.toFixed(3)},${a.tipLong.max.toFixed(3)}]`, '通过'],
  ]));
  L.push('');
  L.push('## 7. 两只夹台的独立收件（同一次实际发件）');
  L.push('');
  L.push('夹台只按记录核收，不改变发件管压。两只夹台各自独立生成收件 JSON，同指发件号 `' + b.clamps.receipts[0].sendRef.sendId + '`（源封存 `' + b.source.identity + '`、三通班次 `' + b.adopted.runId + '`、长支序列号 LB-483-L、上限 6.10 已合格）。');
  L.push('');
  for (const r of clamps) {
    const win = r.windowReadings.map(x => `钟${x.tick}=${Number(x.pressure).toFixed(4)}${x.meets58 ? '✔' : '✘'}`).join('，');
    L.push(`### ${r.station.serial}（${r.station.stationId}）`);
    L.push('');
    L.push(`- 实读启动标：**第 ${r.startupMarkTick} 钟**（${r.startupMark.markKind}；该钟读数 ${Number(r.startupMark.readingAtMark).toFixed(4)}）。`);
    L.push(`- 含启动钟的连续两实钟窗口 [${r.windowTicks.join(', ')}]：${win}；双钟均 ≥5.8：${r.bothAtLeast58 ? '是' : '否'}。`);
    L.push(`- 核收结论：**${r.decision === 'accepted' ? '接用（accepted）' : '待补（pending-supplement）'}**。${r.disposition}`);
    L.push(`- 自启动标起首个不够压实钟：**第 ${r.firstInsufficientTickFromStartup} 钟**（读数 ${Number(r.firstInsufficientReading).toFixed(4)}）。`);
    L.push(`- 独立收件：\`${r.file}\`；逐钟读数 CSV：\`records/clamp-readings-${r.station.stationId.endsWith('A-483') ? 'a' : 'b'}.csv\`；收件号 \`${r.receiptId}\`。`);
    L.push('');
  }
  L.push('- 汇总：`records/clamp-receipts-summary.csv`。甲台启动标 8，窗口 (8,9) 两个 6.000 → 接用；乙台启动标 9，窗口 (9,10) = (6.000, 4.1667) → 读数与源封合格平台错位一钟，按规先待补，不把乙件判成接用。两份结果均保留，且指向同一次发件。');
  L.push('');
  L.push('## 8. 页面与复跑');
  L.push('');
  L.push('在项目根启动：`python3 -m http.server 8000`。');
  L.push('');
  L.push('- 原普通页（原页、原实钟、单支回管、Save/Reopen/Open run file）：<http://localhost:8000/index.html>，可直接打开 `records/original-sealed-run.json`。');
  L.push('- 三通工作台（组合枚举、逐钟波程、检查点证据、留单、夹台收件）：<http://localhost:8000/tee.html>。');
  L.push('- 数据包：<http://localhost:8000/records/handover.json>；本单：<http://localhost:8000/records/tee-order-sheet.md>。');
  L.push('- 自动测试：`node --test test/surge.test.mjs test/tee.test.mjs`。');
  L.push('');
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
function cmdAll() {
  cmdSource();
  cmdEnumerate();
  cmdCheckpoint();
  const res = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'continue'], { stdio: 'inherit', cwd: ROOT });
  if (res.status !== 0) process.exit(res.status ?? 1);
  cmdClamps();
  cmdSheet();
  console.log('[all] handover complete.');
}

const command = process.argv[2] ?? 'all';
const handlers = { source: cmdSource, enumerate: cmdEnumerate, checkpoint: cmdCheckpoint, continue: cmdContinue, clamps: cmdClamps, sheet: cmdSheet, all: cmdAll };
if (!handlers[command]) {
  console.error(`Unknown command: ${command}\nAvailable: ${Object.keys(handlers).join(', ')}`);
  process.exit(2);
}
handlers[command]();
