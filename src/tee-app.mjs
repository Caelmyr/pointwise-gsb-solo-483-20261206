// Browser companion for the tee handover page. It renders the REAL artifacts
// produced by tools/tee-shift.mjs (records/handover.json etc.) and uses the
// same src/tee.mjs physics for the explicitly-labelled browser rehearsal.
import { runTee, TEE } from './tee.mjs';

const $ = (id) => document.getElementById(id);
const fmt = (x, d = 3) => Number(x).toFixed(d);
const r4 = (x) => Number(x).toFixed(4);

let H = null;          // records/handover.json
let ENUM = null;       // records/combo-enumeration.json
let clock = 8;
let playTimer = null;
let simRun = null;

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function chip(text, cls = 'info') {
  return el('span', { class: `chip ${cls}` }, [text]);
}

function renderBanner() {
  const m = H.adopted.metrics;
  const c = H.clamps.receipts;
  const box = $('banner');
  const bold = (t) => el('b', { text: t });
  box.replaceChildren(
    el('span', { class: 'chip ok' }, ['采用组合 ', bold(`(Y短=${H.adopted.combo.yShort}, Y长=${H.adopted.combo.yLong})`)]),
    chip('21 钟带内 [3,6.35] ✔', 'ok'),
    el('span', { class: 'chip ok' }, ['能量 短 ', bold(fmt(m.energyShort, 3)), ' / 长 ', bold(fmt(m.energyLong, 3)), '（≥2.5）']),
    el('span', { class: 'chip info' }, ['干管返回峰 |bM| ', bold(r4(m.returnPeak)), '（16 组合最小）']),
    el('span', { class: 'chip ok' }, ['收紧重验 短≤5.90 峰', fmt(m.tipShort.max, 2), ' / 长≤6.10 峰', fmt(m.tipLong.max, 2), ' 通过']),
    chip(`夹台甲 启动标钟 ${c[0].startupMarkTick} → ${c[0].decision === 'accepted' ? '接用' : '待补'}`, c[0].decision === 'accepted' ? 'ok' : 'warn'),
    chip(`夹台乙 启动标钟 ${c[1].startupMarkTick} → ${c[1].decision === 'accepted' ? '接用' : '待补'}`, c[1].decision === 'accepted' ? 'ok' : 'warn'),
    el('span', { class: 'chip bad' }, ['首个不够压实钟 ', bold(`第 ${H.clamps.firstInsufficientTick} 钟`), '（长支 4.1667）']),
  );
}

function metricCard(label, value, sub = '') {
  return el('div', { class: 'metric' }, [
    el('small', { text: label }),
    el('b', { text: value }),
    sub ? el('span', { class: 'metric-sub', text: sub }) : null,
  ]);
}

function renderAdoptedMetrics() {
  const m = H.adopted.metrics;
  $('adopted-metrics').replaceChildren(
    metricCard('实钟 / 窗口', '21 / 21', `班次 ${H.adopted.runId}`),
    metricCard('短支末压峰', fmt(m.tipShort.max, 3), `谷 ${fmt(m.tipShort.min, 3)} · 限 5.90`),
    metricCard('长支末压峰', fmt(m.tipLong.max, 3), `谷 ${fmt(m.tipLong.min, 3)} · 限 6.10`),
    metricCard('短支吸收能量', fmt(m.energyShort, 4), '门槛 2.5000'),
    metricCard('长支吸收能量', fmt(m.energyLong, 4), '门槛 2.5000'),
    metricCard('干管返回峰 |bM|', r4(m.returnPeak), '越小越好'),
  );
}

function renderSource() {
  const s = H.source;
  const rows = s.series.map((v, i) => el('tr', {}, [
    el('td', { text: String(i + 1) }),
    el('td', { text: v.toFixed(3) }),
    el('td', { text: (v - 4).toFixed(3) }),
  ]));
  const table = el('table', {}, [
    el('thead', {}, [el('tr', {}, [el('th', { text: '钟' }), el('th', { text: 'S 远端实压' }), el('th', { text: 'aM=S−4' })])]),
    el('tbody', {}, rows),
  ]);
  $('source-card').replaceChildren(
    el('dl', { class: 'kv' }, [
      el('dt', { text: '源身份' }), el('dd', { class: 'mono', text: s.identity }),
      el('dt', { text: '原台' }), el('dd', { text: `空管 + ${s.cap} 硬帽；前 4 钟各送 1，等至 13 钟封存；总送量 ${s.volume}` }),
      el('dt', { text: '源指纹' }), el('dd', { class: 'mono', text: s.fingerprint.slice(0, 24) + '…' }),
      el('dt', { text: '封存件' }), el('dd', {}, [el('a', { href: s.archiveFile, target: '_blank', text: s.archiveFile }), '（可在原页 Open run file）']),
      el('dt', { text: '窗外' }), el('dd', { text: '钟 14–21 干管入射取 0；干管返回由干管吸收不反射' }),
    ]),
    el('div', { class: 'scroll', style: 'max-height:240px;margin-top:8px' }, [table]),
  );
}

function comboTag(c) {
  const adopted = c.yShort === 1 && c.yLong === 1;
  const comp = c.yShort === 1 && c.yLong === 0.75;
  if (adopted) return el('span', { class: 'tag adopt', text: '采用' });
  if (comp) return el('span', { class: 'tag comp', text: '折中前沿' });
  if (ENUM.paretoFront.some(f => f.short === c.yShort && f.long === c.yLong)) return el('span', { class: 'tag ok', text: 'Pareto' });
  if (c.compliant) return el('span', { class: 'tag ok', text: '合规' });
  return el('span', { class: 'tag no', text: '不合规' });
}

function renderCombos() {
  const thead = $('combo-table').querySelector('thead');
  thead.replaceChildren(el('tr', {}, ['Y短', 'Y长', '合规', 'E短', 'E长', '较弱E', '短峰', '长峰', '|bM|峰', '收紧', '判定'].map(t => el('th', { text: t }))));
  const tbody = $('combo-table').querySelector('tbody');
  tbody.replaceChildren();
  for (const c of ENUM.combos) {
    const adopted = c.yShort === 1 && c.yLong === 1;
    const comp = c.yShort === 1 && c.yLong === 0.75;
    const dominated = c.yShort === 0.75 && c.yLong === 0.75;
    const tr = el('tr', {
      class: adopted ? 'row-adopted' : comp ? 'row-compromise' : dominated ? 'row-dominated' : '',
      title: '点击在 ④ 预演该组合',
    }, [
      el('td', { text: String(c.yShort) }), el('td', { text: String(c.yLong) }),
      el('td', {}, [c.compliant ? el('span', { class: 'tag ok', text: '✔' }) : el('span', { class: 'tag no', text: '—' })]),
      el('td', { text: fmt(c.energyShort, 2) }), el('td', { text: fmt(c.energyLong, 2) }),
      el('td', { text: fmt(c.weakEnergy, 2) }),
      el('td', { text: fmt(c.tipShort.max, 3) }), el('td', { text: fmt(c.tipLong.max, 3) }),
      el('td', { text: r4(c.returnPeak) }),
      el('td', { text: `${c.tightShortOk ? '✔' : '✘'}/${c.tightLongOk ? '✔' : '✘'}` }),
      el('td', {}, [comboTag(c)]),
    ]);
    tr.addEventListener('click', () => {
      $('sim-ys').value = String(c.yShort);
      $('sim-yl').value = String(c.yLong);
      runSimulation();
      $('sim-result').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    tbody.append(tr);
  }
  const cm = H.compromise.metrics;
  $('decision-notes').replaceChildren(
    el('p', {}, ['合规组合仅三套：(0.75,0.75)、(1,0.75)、(1,1)。', el('br')]),
    el('p', {}, ['(0.75,0.75) 被 (1,0.75) 支配：返回峰 0.6480→0.6401 更小、较弱支能量 2.836→3.305 更大，按规弃用。']),
    el('p', {}, ['前沿二选一：(1,0.75) 较弱支能量最大 ', el('b', { text: fmt(cm.weakEnergy, 4) }),
      '，但长峰 ', el('b', { class: 'sim-bad', text: fmt(cm.tipLong.max, 4) }), ' 超过下站 6.10；采用 (1,1)：返回峰最小 ',
      el('b', { class: 'sim-good', text: r4(H.adopted.metrics.returnPeak) }), '，长峰恰 6.000 ≤ 6.10、短峰 5.500 ≤ 5.90，能量仍全部过线。']),
  );
}

function renderLedger() {
  const thead = $('ledger-table').querySelector('thead');
  thead.replaceChildren(el('tr', {}, ['钟', 'aM干入', 'bM干返', 'aS短回', 'bS短出', '短末压', 'aL长回', 'bL长出', '长末压', '三通实压'].map(t => el('th', { text: t }))));
  const tbody = $('ledger-table').querySelector('tbody');
  tbody.replaceChildren();
  for (const r of H.adopted.rows) {
    const cls = r.tick === 6 ? 'row-checkpoint' : (r.tick === 8 || r.tick === 9 ? 'row-plateau' : r.tick === 10 ? 'row-bad' : '');
    const tr = el('tr', { class: cls }, [
      el('td', { text: String(r.tick) }),
      el('td', { text: r4(r.aM) }), el('td', { text: r4(r.bM) }),
      el('td', { text: r4(r.aS) }), el('td', { text: r4(r.bS) }),
      el('td', { text: fmt(r.tipShort, 3) }),
      el('td', { text: r4(r.aL) }), el('td', { text: r4(r.bL) }),
      el('td', { text: fmt(r.tipLong, 3) }),
      el('td', { text: fmt(r.teePressure, 3) }),
    ]);
    tbody.append(tr);
  }
}

function renderCheckpoint() {
  const cp = H.adopted.checkpoint;
  $('checkpoint-card').replaceChildren(
    el('dl', { class: 'kv' }, [
      el('dt', { text: '检查点' }), el('dd', { class: 'mono' }, [el('a', { href: H.adopted.checkpointFile, target: '_blank', text: H.adopted.checkpointFile })]),
      el('dt', { text: '保存边界' }), el('dd', { text: `走完钟 1–${cp.stopTick} 后存盘（nextTick=${cp.nextTick}）` }),
      el('dt', { text: '首次支波回三通' }), el('dd', { text: `钟 ${cp.firstReturn.tick} · ${cp.firstReturn.port} 支 · a=${r4(cp.firstReturn.aShort ?? cp.firstReturn.aLong)}（短支满两程）` }),
      el('dt', { text: '续走方式' }), el('dd', { text: '新进程执行 node tools/tee-shift.mjs continue，重开检查点并校验源指纹/导纳锁，走完钟 7–21' }),
      el('dt', { text: '源指纹校验' }), el('dd', { class: 'mono', text: (cp.sourceFingerprint ?? '').slice(0, 32) + '…' }),
      el('dt', { text: '时间戳' }), el('dd', { class: 'mono', text: `save ${cp.createdAt} / reopen ${cp.reopenedAt ?? ''}` }),
      el('dt', { text: '正式班次' }), el('dd', { class: 'mono', text: `${H.adopted.runId} / ${H.adopted.sendId}` }),
    ]),
  );
}

function renderClamps() {
  const grid = $('clamp-cards');
  grid.replaceChildren();
  for (const r of H.clamps.receipts) {
    const accepted = r.decision === 'accepted';
    const card = el('div', { class: `clamp-card ${r.decision}` }, [
      el('h3', { text: `${r.station.label ?? r.station.stationId}` }),
      el('div', { class: 'serial', text: `${r.station.serial} · ${r.receiptId}` }),
      el('p', { style: 'margin-top:8px', text: `同发件：${r.sendRef.sendId}（源封 ${r.sendRef.sourceId} · 长支 ${r.sendRef.branchSerial} · 上限 ${r.sendRef.upperLimit} 合格=${r.sendRef.upperLimitQualified ? '是' : '否'}）` }),
      el('div', { class: 'clamp-window' }, r.windowReadings.map(w => el('div', { class: `read-chip ${w.meets58 ? 'pass' : 'fail'}` }, [
        el('small', { text: `实钟 ${w.tick}` }),
        document.createTextNode(`${fmt(w.pressure, 4)} ${w.meets58 ? '≥5.8 ✔' : '<5.8 ✘'}`),
      ]))),
      el('p', {}, [
        el('span', { class: `tag ${accepted ? 'ok' : 'comp'}`, text: accepted ? '接用 accepted' : '待补 pending-supplement' }),
        document.createTextNode(`　启动标实读：第 ${r.startupMarkTick} 钟；自标起首个不够压实钟：第 ${r.firstInsufficientTickFromStartup} 钟（${fmt(r.firstInsufficientReading, 4)}）`),
      ]),
      el('p', { class: 'mono' }, [
        el('a', { href: r.file, target: '_blank', text: '收件 JSON' }),
        document.createTextNode('　·　'),
        el('a', { href: r.file.replace('clamp-receipt-', 'clamp-readings-').replace('.json', '.csv'), target: '_blank', text: '逐钟读数 CSV' }),
      ]),
    ]);
    grid.append(card);
  }
  const thead = $('clamp-table').querySelector('thead');
  thead.replaceChildren(el('tr', {}, ['夹台', '序列号', '启动标', '窗口钟', '窗口读数', '双钟≥5.8', '结论', '首不够压钟', '同发件'].map(t => el('th', { text: t }))));
  const tbody = $('clamp-table').querySelector('tbody');
  tbody.replaceChildren();
  for (const r of H.clamps.receipts) {
    tbody.append(el('tr', {}, [
      el('td', { text: r.station.stationId }), el('td', { class: 'mono', text: r.station.serial }),
      el('td', { text: String(r.startupMarkTick) }),
      el('td', { text: r.windowTicks.join(',') }),
      el('td', { text: r.windowReadings.map(w => fmt(w.pressure, 3)).join(' / ') }),
      el('td', {}, [r.bothAtLeast58 ? el('span', { class: 'tag ok', text: '是' }) : el('span', { class: 'tag no', text: '否' })]),
      el('td', {}, [el('span', { class: `tag ${r.decision === 'accepted' ? 'ok' : 'comp'}`, text: r.decision })]),
      el('td', { text: String(r.firstInsufficientTickFromStartup) }),
      el('td', { class: 'mono', text: r.sendRef.sendId }),
    ]));
  }
}

// ---------------------------------------------------------------- canvas ---
function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.width, h = canvas.height; // logical (attribute) size
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

// Text with a dark pill so labels stay legible over pipes/lines.
function label(ctx, text, x, y, color = '#f7e6d6', size = 12, align = 'left', pill = true) {
  ctx.font = `${size}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  const tw = ctx.measureText(text).width;
  let rx = x;
  if (align === 'center') rx = x - tw / 2;
  else if (align === 'right') rx = x - tw;
  if (pill) {
    ctx.fillStyle = 'rgba(12,17,23,.82)';
    ctx.fillRect(rx - 4, y - size + 1, tw + 8, size + 6);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawTeeDiagram(row) {
  const canvas = $('tee-canvas');
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#17202a'; ctx.fillRect(0, 0, w, h);
  const node = { x: 300, y: 142 };
  const trunkEnd = { x: 44, y: 142 };
  const capS = { x: 688, y: 56 };
  const capL = { x: 688, y: 226 };
  const pipe = (p1, p2) => {
    ctx.strokeStyle = '#435364'; ctx.lineWidth = 16; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
  };
  pipe(trunkEnd, node); pipe(node, capS); pipe(node, capL);
  const capBar = (p) => {
    ctx.strokeStyle = '#c9d4e0'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(p.x, p.y - 22); ctx.lineTo(p.x, p.y + 22); ctx.stroke();
  };
  capBar(capS); capBar(capL);
  ctx.fillStyle = '#e9aa62'; ctx.beginPath(); ctx.arc(node.x, node.y, 11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#10161d'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center';
  ctx.fillText('TEE', node.x, node.y + 4);

  // Clock tag + critical-clock annotations on the open left side.
  label(ctx, `实钟 ${row.tick} / 21`, 14, 26, '#f7e6d6', 15, 'left', false);
  if (row.tick === 8 || row.tick === 9) label(ctx, '夹台甲窗口 (8,9) 双读 ≥5.8', 14, 48, '#9fe6bd', 12);
  if (row.tick === 9) label(ctx, '夹台乙启动标 = 第 9 钟', 14, 68, '#f3d29a', 12);
  if (row.tick === 10) label(ctx, '首个不够压实钟 → 长支 4.167', 14, 48, '#f0a9b4', 12);

  // Trunk labels.
  label(ctx, `干管入射 aM=${r4(row.aM)}`, 52, 112, '#e9aa62', 12);
  label(ctx, `返回干管 bM=${r4(row.bM)}（吸收不反射）`, 52, 172, '#68c4cc', 12);
  label(ctx, 'Y=1', 214, 132, '#b8c1cd', 11, 'center');
  label(ctx, `三通实压 ${fmt(row.teePressure, 3)}（各口连续）`, node.x, 116, '#e9aa62', 13, 'center');

  // Short branch labels (outer/upper side of the diagonal).
  label(ctx, '短支 Y=1 · 一程 1 钟', 470, 76, '#b8c1cd', 11, 'center');
  label(ctx, `aS回=${r4(row.aS)}  bS出=${r4(row.bS)}`, 470, 94, '#f7e6d6', 11, 'center');
  const sColor = row.tipShort >= 3 && row.tipShort <= 5.9 ? '#9fe6bd' : '#f0a9b4';
  label(ctx, `短帽末压 ${fmt(row.tipShort, 3)}`, capS.x, 24, sColor, 13, 'center');
  label(ctx, `qS=${r4(row.capInShort)}  r=+0.5`, capS.x, 98, '#b8c1cd', 10.5, 'center');

  // Long branch labels (outer/lower side).
  label(ctx, '长支 Y=1 · 一程 2 钟', 470, 206, '#b8c1cd', 11, 'center');
  label(ctx, `aL回=${r4(row.aL)}  bL出=${r4(row.bL)}`, 470, 224, '#f7e6d6', 11, 'center');
  const lColor = row.tipLong >= 3 && row.tipLong <= 6.1 ? '#9fe6bd' : '#f0a9b4';
  label(ctx, `长帽末压 ${fmt(row.tipLong, 3)}`, capL.x, 196, lColor, 13, 'center');
  label(ctx, `qL=${r4(row.capInLong)}`, capL.x, 262, '#b8c1cd', 10.5, 'center');
}

function drawPressureChart(canvas, rows, selectedTick = null, extra = {}) {
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#17202a'; ctx.fillRect(0, 0, w, h);
  const L = 48, R = 16, T = 18, B = 30;
  const yMin = 3, yMax = 6.45;
  const x = (t) => L + ((t - 1) / 20) * (w - L - R);
  const y = (p) => T + (1 - (p - yMin) / (yMax - yMin)) * (h - T - B);
  for (const p of [3, 4, 5, 6]) {
    ctx.strokeStyle = '#2a3746'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(L, y(p)); ctx.lineTo(w - R, y(p)); ctx.stroke();
    ctx.fillStyle = '#8b98a8'; ctx.font = '11px monospace'; ctx.textAlign = 'right';
    ctx.fillText(String(p), L - 6, y(p) + 4);
  }
  const hline = (p, color, dash = [], width = 1) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(L, y(p)); ctx.lineTo(w - R, y(p)); ctx.stroke();
    ctx.setLineDash([]);
  };
  hline(6.35, '#5d6b7d', [4, 4], 1);
  hline(6.1, '#d98a96', [7, 4], 1.4);
  hline(5.9, '#b48be0', [7, 4], 1.2);
  hline(5.8, '#e9aa62', [2, 3], 1.4);
  hline(3, '#5d6b7d', [4, 4], 1);
  ctx.fillStyle = '#8b98a8'; ctx.font = '10.5px monospace'; ctx.textAlign = 'center';
  for (const t of [1, 4, 6, 8, 9, 10, 13, 16, 21]) ctx.fillText(String(t), x(t), h - 10);
  if (selectedTick != null) {
    ctx.strokeStyle = 'rgba(247,230,214,.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x(selectedTick), T); ctx.lineTo(x(selectedTick), h - B); ctx.stroke();
  }
  const series = (key, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.beginPath();
    rows.forEach((r, i) => { const px = x(r.tick); const py = y(r[key]); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke();
    rows.forEach(r => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x(r.tick), y(r[key]), 2.6, 0, Math.PI * 2); ctx.fill(); });
  };
  series('tipShort', '#e9aa62');
  series('tipLong', '#68c4cc');
  for (const [t, color, rad] of [[8, '#9fe6bd', 5], [9, '#9fe6bd', 5], [10, '#e0687a', 6]]) {
    const r = rows.find(q => q.tick === t);
    if (r) { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x(t), y(r.tipLong), rad, 0, Math.PI * 2); ctx.stroke(); }
  }
  // Series legend (top-left).
  ctx.textAlign = 'left'; ctx.font = '12px monospace';
  ctx.fillStyle = '#e9aa62'; ctx.fillText('● 短支末压', L + 8, T + 14);
  ctx.fillStyle = '#68c4cc'; ctx.fillText('● 长支末压', L + 110, T + 14);
  // Reference-line legend (top-right pill box), staggered rows.
  const refs = [
    ['#5d6b7d', [4, 4], '通用带 3–6.35'],
    ['#d98a96', [7, 4], '长支收紧 6.10'],
    ['#b48be0', [7, 4], '短支收紧 5.90'],
    ['#e9aa62', [2, 3], '夹台阈 5.8'],
  ];
  ctx.font = '10.5px monospace';
  const boxW = 132, boxH = refs.length * 15 + 8;
  const bx = w - R - boxW, by = T + 2;
  ctx.fillStyle = 'rgba(12,17,23,.78)'; ctx.fillRect(bx, by, boxW, boxH);
  refs.forEach(([color, dash, text], i) => {
    const yy = by + 14 + i * 15;
    ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(bx + 8, yy - 3); ctx.lineTo(bx + 34, yy - 3); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.fillText(text, bx + 40, yy);
  });
  if (extra.title) {
    ctx.fillStyle = '#f7e6d6'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'right';
    ctx.fillText(extra.title, w - R, h - 26);
  }
}

function drawOfficial() {
  const row = H.adopted.rows[clock - 1];
  drawTeeDiagram(row);
  drawPressureChart($('chart-canvas'), H.adopted.rows, clock);
}

// ----------------------------------------------------------------- sim -----
function runSimulation() {
  const ys = Number($('sim-ys').value);
  const yl = Number($('sim-yl').value);
  const run = runTee({ witnessSeries: H.source.series, yShort: ys, yLong: yl });
  simRun = run;
  const m = run.metrics;
  const cls = m.compliant ? 'sim-good' : 'sim-bad';
  $('sim-result').replaceChildren(
    el('p', {}, [
      el('span', { class: `tag ${m.compliant ? 'ok' : 'no'}`, text: m.compliant ? '该组合基础合规' : '该组合不合规' }),
      document.createTextNode(` 预演 (Y短=${ys}, Y长=${yl})：短峰 ${fmt(m.tipShort.max, 3)}（谷 ${fmt(m.tipShort.min, 3)}），长峰 ${fmt(m.tipLong.max, 3)}（谷 ${fmt(m.tipLong.min, 3)}）；`),
    ]),
    el('p', {}, [
      document.createTextNode(`E短=${fmt(m.energyShort, 4)}，E长=${fmt(m.energyLong, 4)}（门槛2.5）；|bM|峰=${r4(m.returnPeak)}；收紧 ${m.tightShortOk ? '短✔' : '短✘'}/${m.tightLongOk ? '长✔' : '长✘'}。`),
    ]),
    el('p', { class: 'hint', text: '此为浏览器内同一物理模块的预演，不产生、也不替代检查点流程下的正式实钟记录。' }),
  );
  drawPressureChart($('sim-chart'), run.rows, null, { title: `rehearsal Ys=${ys} Yl=${yl}` });
}

// ----------------------------------------------------------- markdown -----
function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function inlineMd(s) {
  let out = esc(s);
  out = out.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/&lt;(https?:\/\/[^&]+?)&gt;/g, (_, u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return out;
}
function renderMarkdown(md) {
  const lines = md.split('\n');
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) { buf.push(lines[i]); i++; }
      i++;
      html.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    if (line.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
      const parseRow = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = parseRow(line);
      i += 2;
      const body = [];
      while (i < lines.length && lines[i].startsWith('|')) { body.push(parseRow(lines[i])); i++; }
      html.push('<table><thead><tr>' + head.map(h => `<th>${inlineMd(h)}</th>`).join('') + '</tr></thead><tbody>'
        + body.map(r => '<tr>' + r.map(c => `<td>${inlineMd(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { html.push(`<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*[-*]\s+/, '')); i++; }
      html.push('<ul>' + items.map(t => `<li>${inlineMd(t)}</li>`).join('') + '</ul>');
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*\d+\.\s+/, '')); i++; }
      html.push('<ol>' + items.map(t => `<li>${inlineMd(t)}</li>`).join('') + '</ol>');
      continue;
    }
    if (line.trim() === '') { i++; continue; }
    const para = [line];
    i++;
    while (i < lines.length && lines[i].trim() !== '' && !lines[i].startsWith('|') && !lines[i].startsWith('```')
      && !/^(#{1,4})\s+/.test(lines[i]) && !/^\s*[-*]\s+/.test(lines[i]) && !/^\s*\d+\.\s+/.test(lines[i])) {
      para.push(lines[i]); i++;
    }
    html.push(`<p>${inlineMd(para.join(' '))}</p>`);
  }
  return html.join('\n');
}

async function renderSheet() {
  try {
    const md = await (await fetch('records/tee-order-sheet.md', { cache: 'no-store' })).text();
    $('sheet-view').innerHTML = renderMarkdown(md);
  } catch (e) {
    $('sheet-view').textContent = `留单加载失败：${e.message}（请先用 node tools/tee-shift.mjs sheet 生成）`;
  }
}

// ---------------------------------------------------------------- wiring ---
function setClock(t) {
  clock = Math.max(1, Math.min(21, t));
  $('clk-now').textContent = String(clock);
  $('clk-range').value = String(clock);
  drawOfficial();
}
function stopPlay() { if (playTimer) { clearInterval(playTimer); playTimer = null; $('clk-play').textContent = '▶ 播放'; } }

$('clk-prev').addEventListener('click', () => setClock(clock - 1));
$('clk-next').addEventListener('click', () => setClock(clock + 1));
$('clk-range').addEventListener('input', (e) => setClock(Number(e.target.value)));
$('clk-first-return').addEventListener('click', () => setClock(6));
$('clk-play').addEventListener('click', () => {
  if (playTimer) { stopPlay(); return; }
  $('clk-play').textContent = '⏸ 暂停';
  playTimer = setInterval(() => { setClock(clock >= 21 ? 1 : clock + 1); }, 900);
});
$('sim-run').addEventListener('click', runSimulation);
window.addEventListener('resize', () => { drawOfficial(); if (simRun) drawPressureChart($('sim-chart'), simRun.rows); });

async function init() {
  try {
    [H, ENUM] = await Promise.all([getJson('records/handover.json'), getJson('records/combo-enumeration.json')]);
    renderBanner();
    renderAdoptedMetrics();
    renderSource();
    renderCombos();
    renderLedger();
    renderCheckpoint();
    renderClamps();
    renderSheet();
    drawOfficial();
    runSimulation(); // default (1,1) rehearsal chart supplements the page
  } catch (e) {
    $('banner').replaceChildren(chip(`记录加载失败：${e.message}`, 'bad'));
    console.error(e);
  }
}
init();
