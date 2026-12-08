// DOM wiring for the piston generator passage added to the ordinary homepage.
// All game truth lives in src/gate.mjs; this module only renders and relays
// user operations (including the clock-by-clock strategy executor).
import {
  GATE, POLICIES, createGate, performGate, setGateC, reopenGate, serializeGate,
  sourceFromBenchSession, isC, balanceOf, isWon, positionLabel, outcomeOf, outcomeText,
  executePolicy, planAction, cloneGate, fmt,
} from './gate.mjs';
import { reopen as reopenBench } from './archive.mjs';
import { drawGateScene } from './gate-draw.mjs';

const $ = id => document.getElementById(id);
const GATE_STORAGE = 'surge-pipe/gate/v1';

let gate = null;
let adoptedPolicy = 'mech-first';
let busy = false;
let stopRequested = false;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function gateStatus(message, tone = 'info') {
  const el = $('gate-status');
  if (el) {
    el.textContent = message;
    el.dataset.tone = tone === 'error' ? 'error' : tone === 'ok' ? 'ok' : '';
  }
}

function downloadBytes(bytes, mime, name) {
  const href = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a');
  a.href = href; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(href), 3000);
}

async function readTextFile(file, maxBytes = 200000) {
  if (file.size > maxBytes) throw new RangeError('文件过大（上限 200KB）。');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('文件读取失败。'));
    reader.readAsText(file);
  });
}

function selectedPolicy() {
  const checked = document.querySelector('input[name="gate-strategy"]:checked');
  return checked?.value || 'mech-first';
}

function mountFromSourceSession(session, message) {
  const source = sourceFromBenchSession(session); // validates Hard + canonical timing
  const cInput = $('gate-c');
  const c = isC(Number(cInput.value)) ? Number(cInput.value) : 0.7;
  cInput.value = String(c);
  gate = createGate(source, c);
  adoptedPolicy = selectedPolicy();
  renderGate();
  gateStatus(message || `新管已装：复演原档 ${source.id} 的四拍 Feed 1 + 九拍 Wait 时序；c=${c}，首钟后锁定。`);
}

function renderRows() {
  const body = $('gate-rows');
  const fragment = document.createDocumentFragment();
  for (const r of gate?.rows ?? []) {
    const tr = document.createElement('tr');
    if (r.tick === 4) tr.className = 'anchor-row';
    const values = [r.tick, r.u, fmt(r.a), fmt(r.vm), fmt(r.x), fmt(r.v), fmt(r.b), fmt(r.f), fmt(r.gen), fmt(r.generated)];
    for (const value of values) {
      const td = document.createElement('td');
      td.textContent = typeof value === 'number' ? value.toFixed(6) : String(value);
      tr.append(td);
    }
    fragment.append(tr);
  }
  body.replaceChildren(fragment);
}

function renderPreview() {
  const el = $('gate-preview');
  if (!el) return;
  if (!gate) {
    el.textContent = '载入原档后，这里给出两条策略从当前实况出发的同源复验预演；预演只在副本上计算，不走钟、不开门、不穿门、不计通行。';
    return;
  }
  const lines = Object.values(POLICIES).map(policy => {
    const { outcome } = executePolicy(cloneGate(gate), policy.id);
    return `【${policy.name}】${outcomeText(outcome)}`;
  });
  el.replaceChildren(...lines.map(line => {
    const p = document.createElement('p');
    p.className = 'preview-line';
    p.textContent = line;
    return p;
  }));
}

function renderControls() {
  const has = !!gate;
  const locked = has && gate.t > 0;
  const running = busy;
  $('gate-step').disabled = !has || gate.t >= GATE.clocks || running;
  // c is a continuous input the user may set before loading a source or before
  // the first clock; it only locks after the first real clock.
  $('gate-c').disabled = locked || running;
  document.querySelectorAll('.c-preset').forEach(btn => { btn.disabled = locked || running; });
  for (const id of ['gate-open-mech', 'gate-pass-mech', 'gate-open-elec', 'gate-pass-elec']) {
    $(id).disabled = !has || running;
  }
  $('gate-run-strategy').disabled = !has || running;
  $('gate-stop-strategy').disabled = !running;
  $('gate-save').disabled = !has || running;
  $('gate-reset').disabled = !has || running;
  $('gate-local-save').disabled = !has || running;
  $('gate-local-open').disabled = running;
  $('gate-source-file').disabled = running;
  $('gate-open-file').disabled = running;
  document.querySelectorAll('input[name="gate-strategy"]').forEach(radio => { radio.disabled = running; });
  document.querySelectorAll('.strategy-card').forEach(card => {
    card.classList.toggle('adopted', card.dataset.policy === adoptedPolicy);
  });
  $('gate-adopt').disabled = running;
}

function renderGate() {
  drawGateScene($('gate-canvas'), gate);
  if (!gate) {
    for (const id of ['gate-clock', 'gate-c-metric', 'gate-x', 'gate-v', 'gate-g', 'gate-balance', 'gate-maxx']) {
      $(id).textContent = '—';
    }
    $('gate-player').textContent = '玩家：未装管';
    $('gate-verdict').textContent = '状态：等待原档';
    $('gate-mech-state').textContent = '未装管';
    $('gate-elec-state').textContent = '未装管';
    $('gate-source-label').textContent = '尚未载入十三钟原档';
    $('gate-strategy-status').textContent = `当前采用：${POLICIES[adoptedPolicy].name}（采用不执行任何操作）`;
    renderRows();
    renderControls();
    renderPreview();
    return;
  }
  $('gate-source-label').textContent = `原档 ${gate.source.id} · Hard cap · 13 钟真实时序（四 1 后零）`;
  $('gate-clock').textContent = `${gate.t}/${GATE.clocks}`;
  $('gate-c-metric').textContent = gate.t > 0 ? `${gate.c}（已锁定）` : `${gate.c}（首钟后锁定）`;
  $('gate-x').textContent = fmt(gate.x, 6);
  $('gate-v').textContent = fmt(gate.v, 6);
  $('gate-g').textContent = fmt(gate.generated, 6);
  $('gate-balance').textContent = fmt(balanceOf(gate), 6);
  $('gate-maxx').textContent = `${fmt(gate.maxX, 6)} @${gate.maxXTick}（内闸2.4 ${isWon(gate) || gate.maxX >= GATE.innerGate ? '已达' : '未达'}）`;
  $('gate-player').textContent = `玩家：${positionLabel(gate)}`;
  const won = isWon(gate);
  $('gate-verdict').textContent = gate.player.pos === 'cabin'
    ? (gate.t >= GATE.clocks ? '状态：三十钟走完，未穿门' : '状态：进行中（起舱）')
    : (won ? `状态：胜（${gate.player.exit === 'mech' ? '机械' : '电'}出口）` : '状态：已进门但未满足内闸2.4，未胜');

  const mechOpenTick = gate.doorHistory.find(h => h.door === 'mech' && h.op === 'open')?.tick;
  $('gate-mech-state').textContent = gate.doors.mech
    ? `已开 · 单向棘爪保持（第 ${mechOpenTick} 钟开）· 开门后活塞回落也不关闭`
    : `未开 · 当前 x=${fmt(gate.x, 4)}（门槛 2.75，现在${gate.x >= GATE.mechTravel ? '满足，可请求开' : '不足，请求将被拒绝'}）`;
  const elecOpen = gate.doorHistory.find(h => h.door === 'elec' && h.op === 'open');
  $('gate-elec-state').textContent = gate.doors.elec
    ? `已开 · 第 ${elecOpen?.tick ?? '?'} 钟真扣 2.7（扣后余额 ${fmt(balanceOf(gate), 6)}）· 不可再扣`
    : `未开 · 当前余额 ${fmt(balanceOf(gate), 4)}（门槛 2.7，现在${balanceOf(gate) >= GATE.elecCost ? '满足，可请求开' : '不足，请求将被拒绝'}）`;

  $('gate-strategy-status').textContent = `当前采用：${POLICIES[adoptedPolicy].name}（采用仅声明；执行才逐钟发生）`;
  renderRows();
  renderControls();
  renderPreview();
}

function guarded(operation) {
  try {
    operation();
    renderGate();
  } catch (error) {
    gateStatus(error.message || String(error), 'error');
  }
}

// ---- Source: in-page bridge to the ordinary bench the user just ran ----
$('gate-use-bench').onclick = () => guarded(() => {
  const benchSession = window.SurgePipeBench?.getSession?.();
  if (!benchSession) throw new Error('原工作台会话不可用。');
  mountFromSourceSession(benchSession, '已直接复用当前普通入口的 Hard 十三钟原档装新管（未使用旧帽远端压力或旧返波）。');
});

// ---- Source: the Export run JSON downloaded from the ordinary header ----
$('gate-source-file').onchange = async event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    const raw = await readTextFile(file);
    let benchSession = null;
    try { benchSession = reopenBench(raw); } catch { benchSession = null; }
    if (!benchSession) {
      throw new Error('该文件不是原工作台「Export run」的十三钟原档（surge-pipe/bench/v1）。请在原工作台走完后用 Export run 下载，再用本入口载入。');
    }
    mountFromSourceSession(benchSession, `已复演原档 ${benchSession.id}：只取四拍 Feed 1 后零送料的真实时序；新管反馈全部来自活塞自身。`);
  } catch (error) {
    gateStatus(error.message, 'error');
  }
};

// ---- Gate save cold open ----
$('gate-open-file').onchange = async event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    const raw = await readTextFile(file);
    const restored = reopenGate(raw); // replays source+c+actions; rejects tampered derived state
    gate = restored;
    adoptedPolicy = selectedPolicy();
    renderGate();
    gateStatus(`冷开成功：独立页面已按操作重演恢复第 ${gate.t} 钟实况——原源 ${gate.source.id}、c=${gate.c}、逐钟波与活塞、电池、开门史和玩家位置均在。`);
  } catch (error) {
    gateStatus(`冷开被拒绝：${error.message} 当前有效局保持不变。`, 'error');
  }
};

// ---- Download / local save-open ----
$('gate-save').onclick = () => guarded(() => {
  if (!gate) throw new Error('请先载入原档并装新管。');
  downloadBytes(serializeGate(gate), 'application/json', 'piston-passage-run.json');
  gateStatus('本局存档已下载：含原源、c、逐钟波与活塞、电池、开门史和玩家位置；可在独立 390px 冷页面用「冷开活塞局存档」打开继续。');
});

$('gate-local-save').onclick = () => guarded(() => {
  if (!gate) throw new Error('请先载入原档并装新管。');
  localStorage.setItem(GATE_STORAGE, serializeGate(gate));
  gateStatus('活塞局已存入本机浏览器（同一浏览器可「开本机存局」）。');
});

$('gate-local-open').onclick = () => guarded(() => {
  const raw = localStorage.getItem(GATE_STORAGE);
  if (!raw) throw new Error('本机还没有活塞局存档。');
  gate = reopenGate(raw);
  renderGate();
  gateStatus(`本机存局已恢复：第 ${gate.t} 钟，玩家在${positionLabel(gate)}。`);
});

$('gate-reset').onclick = () => guarded(() => {
  if (!gate?.source) throw new Error('还没有原档；请先载入十三钟原档。');
  const c = isC(Number($('gate-c').value)) ? Number($('gate-c').value) : gate.c;
  $('gate-c').value = String(c);
  gate = createGate(gate.source, c); // same source -> a brand new game
  renderGate();
  gateStatus(`已用同一原档 ${gate.source.id} 另开新局；c=${c} 可在首次走钟前修改。`);
});

// ---- c continuous input (locked after first clock) ----
$('gate-c').addEventListener('input', () => {
  if (!gate || gate.t > 0) return;
  const value = Number($('gate-c').value);
  if (isC(value)) gate = setGateC(gate, value);
});
$('gate-c').addEventListener('change', () => {
  if (!gate) return;
  const value = Number($('gate-c').value);
  if (gate.t === 0) {
    if (!isC(value)) {
      $('gate-c').value = String(gate.c);
      gateStatus(`阻尼 c 必须是 [0,4] 内的连续数；已保持 c=${gate.c}。`);
    } else {
      gate = setGateC(gate, value);
    }
  } else {
    $('gate-c').value = String(gate.c);
    gateStatus('首次走钟后 c 已锁定，不能通过改 c 重置实波、电池或玩家。');
  }
  renderGate();
});
document.querySelectorAll('.c-preset').forEach(btn => {
  btn.addEventListener('click', () => {
    const value = Number(btn.dataset.c);
    $('gate-c').value = String(value);
    if (gate && gate.t === 0) {
      gate = setGateC(gate, value);
      renderGate();
      gateStatus(`c 设为 ${value}（普通连续阻尼的快捷输入，仍可键入任意 [0,4] 小数）；首钟后锁定。`);
    } else if (gate) {
      gateStatus('c 已在首次走钟后锁定，快捷值不能改变本局。');
    }
  });
});

// ---- Manual clock and separate open/pass operations ----
$('gate-step').onclick = () => guarded(() => { gate = performGate(gate, ['step']); });
$('gate-open-mech').onclick = () => guarded(() => { gate = performGate(gate, ['openMech']); });
$('gate-pass-mech').onclick = () => guarded(() => { gate = performGate(gate, ['passMech']); });
$('gate-open-elec').onclick = () => guarded(() => { gate = performGate(gate, ['openElec']); });
$('gate-pass-elec').onclick = () => guarded(() => { gate = performGate(gate, ['passElec']); });

// ---- Strategy workbench ----
document.querySelectorAll('input[name="gate-strategy"]').forEach(radio => {
  radio.addEventListener('change', () => {
    adoptedPolicy = selectedPolicy();
    renderGate();
  });
});
$('gate-adopt').onclick = () => {
  adoptedPolicy = selectedPolicy();
  renderGate();
  gateStatus(`已采用《${POLICIES[adoptedPolicy].name}》。采用只是声明：尚未走钟、开门或穿门；点「逐钟执行策略」才依当前实况逐钟发生。`);
};

$('gate-stop-strategy').onclick = () => { stopRequested = true; };

$('gate-run-strategy').onclick = async () => {
  if (!gate) { gateStatus('请先载入十三钟原档并装新管。'); return; }
  if (busy) return;
  adoptedPolicy = selectedPolicy();
  busy = true;
  stopRequested = false;
  renderControls();
  try {
    for (let guard = 0; guard < 220; guard += 1) {
      if (stopRequested) {
        gateStatus('策略已停止：已发生的钟、波、电池、门和位置全部保留，可继续手工操作。');
        break;
      }
      const action = planAction(gate, adoptedPolicy);
      if (!action) {
        gateStatus(`策略执行结束：${outcomeText(outcomeOf(gate))}`);
        break;
      }
      gate = performGate(gate, action);
      renderGate();
      await sleep(action[0] === 'step' ? 150 : 340);
    }
  } catch (error) {
    gateStatus(`策略执行中断（实况保留）：${error.message}`, 'error');
  } finally {
    busy = false;
    renderGate();
  }
};

// Live scene follows container width (including the 390px cold page).
if ('ResizeObserver' in window) {
  new ResizeObserver(() => drawGateScene($('gate-canvas'), gate)).observe($('gate-canvas'));
}
window.addEventListener('resize', () => drawGateScene($('gate-canvas'), gate));

// Small test/automation hook (read-only state plus the same validated operations).
window.SurgeGate = Object.freeze({
  get state() { return gate; },
  create: (source, c) => { gate = createGate(source, c); renderGate(); return gate; },
  perform: action => { gate = performGate(gate, action); renderGate(); return gate; },
  reopen: raw => { gate = reopenGate(raw); renderGate(); return gate; },
  serialize: () => serializeGate(gate),
  execute: policyId => executePolicy(gate, policyId),
});

renderGate();
