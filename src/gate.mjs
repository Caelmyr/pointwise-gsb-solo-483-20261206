// Piston generator passage — self-contained teaching game engine.
//
// Declared rule (normalized clock length 1, implicit midpoint discrete
// mechanics; NOT a claim about arbitrary continuous fluids):
//   m = 1, spring k = .5, wave impedance Z = 1.
//   x is vertical displacement upward from the preloaded equilibrium;
//   x and v start at 0; dead weight is balanced by preload.
//   Mechanical energy E = v^2/2 + x^2/4.
//
// At clock t (1..30), with u_t the archived feed command (the replayed
// Hard-cap source gives u_1..u_4 = 1 and u_5..u_30 = 0):
//   a_t = f_(t-3)                         (incident at the piston)
//   vm  = (2 v + 2 a_t - x/2) / (3.25 + c) (midpoint piston velocity)
//   v'  = 2 vm - v                         (new piston velocity)
//   x'  = x + vm                            (new piston displacement)
//   b_t = a_t - vm                          (actual piston return wave)
//   f_t = u_t - b_(t-3) / 2                (inlet emission, inlet r = -1/2)
//   gen = c vm^2                            (generation added to battery)
// Every wave value before the window is zero. The per-clock identity
//   (E' - E) + gen = a_t^2 - b_t^2
// holds for the real feedback loop (never an old hard-cap fixed return).

export const GATE_VERSION = 'surge-pipe/gate/v1';
export const SOURCE_VERSION = 'surge-pipe/bench/v1';

export const GATE = Object.freeze({
  clocks: 30,
  flight: 3,
  feedClocks: 4,
  feed: 1,
  mass: 1,
  spring: 0.5,
  impedance: 1,
  midpointDenominatorBase: 3.25,
  cMin: 0,
  cMax: 4,
  innerGate: 2.4,        // common inner-gate travel that a winning swing must have reached
  mechTravel: 2.75,      // current-x condition for opening the mechanical door
  elecCost: 2.7,         // one-time deduction when the electric door is really opened
});

// The one and only source timing accepted from the original Hard-cap export:
// four real Feed 1 strokes followed by nine Wait-one-clock zeros (13 clocks).
export const CANONICAL_COMMANDS = Object.freeze([1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

export class GateError extends RangeError {}
export class GateTamperError extends Error {}

export function isC(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= GATE.cMin && v <= GATE.cMax;
}

export function feedAt(source, tick) {
  if (!source || !Array.isArray(source.commands)) throw new GateError('缺少原档送料时序。');
  return tick <= source.commands.length ? Number(source.commands[tick - 1]) : 0;
}

// Validate an original Export run descriptor (already replayed/parsed or raw
// descriptor). Only the canonical Hard-cap four-1-then-nine-0 trace is collected.
export function validateSource(source) {
  if (!source || typeof source !== 'object') throw new GateError('原档无效。');
  if (source.version !== SOURCE_VERSION) throw new GateError('请载入 Surge Pipe「Export run」导出的十三钟原档。');
  if (source.cap !== 'hard') throw new GateError('新关只复演普通入口的 Hard cap（硬帽）十三钟原档；请先在原工作台装 Hard cap。');
  if (typeof source.id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(source.id)) {
    throw new GateError('原档缺少具名身份（run id）。');
  }
  const commands = Array.isArray(source.commands) ? source.commands.map(Number) : null;
  if (!commands || commands.length !== CANONICAL_COMMANDS.length) {
    throw new GateError('原档必须是完整十三钟：四次 Feed 1 加九次 Wait one clock。');
  }
  for (let i = 0; i < CANONICAL_COMMANDS.length; i += 1) {
    if (commands[i] !== CANONICAL_COMMANDS[i]) {
      throw new GateError('新关只收「四拍各 1 后零送料」的真实时序；该原档送料序列不符。');
    }
  }
  return {
    version: SOURCE_VERSION,
    id: source.id,
    cap: 'hard',
    commands: [...CANONICAL_COMMANDS],
    ...(Array.isArray(source.originActions) ? { originActions: source.originActions.map(a => [...a]) } : {}),
  };
}

// Build a gate source from a replayed original bench session (archive.start/perform shape).
export function sourceFromBenchSession(session) {
  const bench = session?.bench;
  if (!bench || bench.cap !== 'hard') throw new GateError('当前普通入口不是 Hard cap；请先装 Hard cap 并完成原档。');
  if (!Array.isArray(bench.rows) || bench.rows.length !== CANONICAL_COMMANDS.length) {
    throw new GateError('请先在原工作台真实走满十三钟（四次 Feed 1，再九次 Wait one clock）并 Export run。');
  }
  const commands = bench.rows.map(row => row.command);
  return validateSource({
    version: SOURCE_VERSION,
    id: session.id,
    cap: bench.cap,
    commands,
    originActions: Array.isArray(session.actions) ? session.actions : [],
  });
}

export function createGate(source, c = 0.7) {
  const src = validateSource(source);
  if (!isC(c)) throw new GateError('阻尼 c 必须是 [0,4] 内的有限连续数。');
  return {
    version: GATE_VERSION,
    source: src,
    c,
    t: 0,
    x: 0,
    v: 0,
    generated: 0,          // cumulative generation (never reduced)
    spent: 0,             // total actually deducted for electric doors
    maxX: 0,              // historical maximum actual displacement
    maxXTick: 0,
    rows: [],             // one evidence row per completed clock
    doors: { mech: false, elec: false },
    doorHistory: [],      // {tick, door, op, ...facts}
    player: { pos: 'cabin', exit: null, arriveTick: null },
    actions: [],          // authoritative operation log for replay
  };
}

export function balanceOf(s) {
  return s.generated - s.spent;
}

export function innerReached(s) {
  return s.maxX >= GATE.innerGate; // threshold includes equality; raw value, no display rounding
}

export function isWon(s) {
  return s.player.pos !== 'cabin' && innerReached(s);
}

export function positionLabel(s) {
  if (s.player.pos === 'mech') return `机械走廊（第 ${s.player.arriveTick} 钟到达）`;
  if (s.player.pos === 'elec') return `电走廊（第 ${s.player.arriveTick} 钟到达）`;
  return '起舱（尚未穿门）';
}

export function gateSlice(rows, station) {
  if (!Number.isInteger(station) || station < 0 || station > GATE.flight) {
    throw new GateError('波位必须是 0..3 的标记位置。');
  }
  const tick = rows.length;
  const read = (atTick, key) => rows[atTick - 1]?.[key] ?? 0;
  const forward = read(tick - station, 'f');
  const backward = read(tick - (GATE.flight - station), 'b');
  return { station, forward, backward };
}

function tickWave(rows, atTick, key) {
  return atTick >= 1 ? (rows[atTick - 1]?.[key] ?? 0) : 0;
}

function stepClock(s) {
  if (s.t >= GATE.clocks) throw new GateError('三十钟窗口已走完，不能再走钟。');
  const tick = s.t + 1;
  const u = feedAt(s.source, tick);
  const a = tickWave(s.rows, tick - GATE.flight, 'f');       // a_t = f_(t-3)
  const bOld = tickWave(s.rows, tick - GATE.flight, 'b');      // b_(t-3)
  const denom = GATE.midpointDenominatorBase + s.c;            // 3.25 + c
  const vm = (2 * s.v + 2 * a - s.x / 2) / denom;
  const v = 2 * vm - s.v;
  const x = s.x + vm;
  const b = a - vm;                                            // real piston return
  const gen = s.c * vm * vm;                                   // c vm^2
  const f = u - bOld / 2;                                      // inlet emission
  const generated = s.generated + gen;
  const maxX = Math.max(s.maxX, x);
  const maxXTick = x > s.maxX ? tick : s.maxXTick;
  const row = { tick, u, a, vm, x, v, b, f, gen, generated };
  return {
    ...s,
    t: tick,
    x,
    v,
    generated,
    maxX,
    maxXTick,
    rows: [...s.rows, row],
  };
}

function openMech(s) {
  if (s.player.pos !== 'cabin') throw new GateError('玩家已穿过一门并承诺出口，不能再操作机械门。');
  if (s.doors.mech) throw new GateError('机械门已开：单向棘爪已保持，不能重复开。');
  if (!(s.x >= GATE.mechTravel)) {
    throw new GateError(`机械门拒绝：当前实际行程 x=${fmt(s.x)} 未达 ${GATE.mechTravel}（只认当前实况，不按历史最大 x 补开）。`);
  }
  return {
    ...s,
    doors: { ...s.doors, mech: true },
    doorHistory: [...s.doorHistory, { tick: s.t, door: 'mech', op: 'open', x: s.x }],
  };
}

function openElec(s) {
  if (s.player.pos !== 'cabin') throw new GateError('玩家已穿过一门并承诺出口，不能再操作电门。');
  if (s.doors.elec) throw new GateError('电门已开：2.7 已一次扣清，不能再扣或重复发奖。');
  const balance = balanceOf(s);
  if (!(balance >= GATE.elecCost)) {
    throw new GateError(`电门拒绝：当前实际电池余额 ${fmt(balance)} < ${GATE.elecCost}（发电累计 ${fmt(s.generated)} 与余额分开计）。`);
  }
  return {
    ...s,
    doors: { ...s.doors, elec: true },
    spent: s.spent + GATE.elecCost,
    doorHistory: [...s.doorHistory, {
      tick: s.t, door: 'elec', op: 'open', cost: GATE.elecCost,
      generated: s.generated, balanceBefore: balance, balanceAfter: balance - GATE.elecCost,
    }],
  };
}

function passMech(s) {
  if (s.player.pos !== 'cabin') throw new GateError('同一玩家不能再穿另一门或重写已走路径。');
  if (!s.doors.mech) throw new GateError('机械门尚未真正打开；开门与穿门是两种操作。');
  return { ...s, player: { pos: 'mech', exit: 'mech', arriveTick: s.t } };
}

function passElec(s) {
  if (s.player.pos !== 'cabin') throw new GateError('同一玩家不能再穿另一门或重写已走路径。');
  if (!s.doors.elec) throw new GateError('电门尚未真正打开并扣电；开门与穿门是两种操作。');
  return { ...s, player: { pos: 'elec', exit: 'elec', arriveTick: s.t } };
}

// Apply one validated operation. Rejected operations throw and the caller keeps
// the previous state (no clock/wave/battery/door/position change).
export function performGate(state, action) {
  if (!state || state.version !== GATE_VERSION) throw new GateError('不是有效的活塞局状态。');
  if (!Array.isArray(action) || action.length !== 1) throw new GateError('未知活塞局操作。');
  const [op] = action;
  let next;
  switch (op) {
    case 'step': next = stepClock(state); break;
    case 'openMech': next = openMech(state); break;
    case 'openElec': next = openElec(state); break;
    case 'passMech': next = passMech(state); break;
    case 'passElec': next = passElec(state); break;
    default: throw new GateError(`未知活塞局操作：${String(op)}`);
  }
  if (next.actions.length >= 400) throw new GateError('本局操作记录已满。');
  return { ...next, actions: [...state.actions, [...action]] };
}

// Change c only before the first clock; afterwards the run is locked.
export function setGateC(state, c) {
  if (state.t > 0) throw new GateError('首次走钟后阻尼 c 已锁定，不能重置本局。');
  if (!isC(c)) throw new GateError('阻尼 c 必须是 [0,4] 内的有限连续数。');
  return { ...state, c };
}

export function cloneGate(s) {
  return {
    ...s,
    source: { ...s.source, commands: [...s.source.commands], originActions: s.source.originActions?.map(a => [...a]) },
    doors: { ...s.doors },
    player: { ...s.player },
    rows: s.rows.map(r => ({ ...r })),
    doorHistory: s.doorHistory.map(h => ({ ...h })),
    actions: s.actions.map(a => [...a]),
  };
}

// ---------- Strategy workbench ----------
// Policies are live, rule-based planners over the CURRENT reality. They contain
// no fixed candidate table and no unified weights: every decision reads the
// current x / balance / door latch / player position and the clock window.

export const POLICIES = Object.freeze({
  'mech-first': Object.freeze({
    id: 'mech-first',
    name: '默认策略 · 机械先行·实况资格',
    description: '逐钟推进；每钟后只按当前实况判断：当前 x≥2.75 立即真开机械门，棘爪保持后立即穿门并承诺机械出口；机械行程在本局不可达时，若当前电池余额≥2.7 则真扣 2.7 开电门并穿电门。',
    plan: planMechFirst,
  }),
  'elec-wait': Object.freeze({
    id: 'elec-wait',
    name: '另一策略 · 同源电门等待',
    description: '复用同一十三钟原档与同一个连续 c；完全不碰机械门，逐钟推进到当前电池余额首次≥2.7，真扣 2.7 开电门并穿电门。c=.7 时第 26 钟才达到，保留这条合法电出口分支。',
    plan: planElecWait,
  }),
});

export function planAction(s, policyId = 'mech-first') {
  const policy = POLICIES[policyId];
  if (!policy) throw new GateError('未知策略。');
  return policy.plan(s);
}

function planMechFirst(s) {
  if (s.player.pos !== 'cabin') return null;            // already committed to an exit
  if (s.t >= GATE.clocks) return null;                  // window complete
  if (s.doors.mech) return ['passMech'];                // latched open -> walk through
  if (s.x >= GATE.mechTravel) return ['openMech'];       // current travel qualifies NOW
  if (!s.doors.elec && balanceOf(s) >= GATE.elecCost) return ['openElec'];
  if (s.doors.elec) return ['passElec'];
  return ['step'];
}

function planElecWait(s) {
  if (s.player.pos !== 'cabin') return null;
  if (s.t >= GATE.clocks) return null;
  if (s.doors.elec) return ['passElec'];
  if (balanceOf(s) >= GATE.elecCost) return ['openElec'];
  return ['step'];
}

// Execute a policy to completion through the same validated action path the UI
// uses (so strategy execution is real clock-by-clock operation, not an offline
// boolean). Returns the final state plus the ordered action list.
export function executePolicy(state, policyId) {
  const s0 = cloneGate(state);
  const planned = [];
  let s = s0;
  for (let guard = 0; guard < 500; guard += 1) {
    const action = planAction(s, policyId);
    if (!action) break;
    s = performGate(s, action);
    planned.push([...action]);
  }
  return { state: s, planned, outcome: outcomeOf(s) };
}

export function outcomeOf(s) {
  return {
    pos: s.player.pos,
    exit: s.player.exit,
    arriveTick: s.player.arriveTick,
    won: isWon(s),
    innerReached: innerReached(s),
    maxX: s.maxX,
    maxXTick: s.maxXTick,
    t: s.t,
    generated: s.generated,
    spent: s.spent,
    balance: balanceOf(s),
    mechOpen: s.doors.mech,
    elecOpen: s.doors.elec,
  };
}

export function outcomeText(o) {
  if (o.pos === 'cabin') {
    return `未穿门：走钟到第 ${o.t}/30，峰值 x=${fmt(o.maxX)}（内闸2.4${o.innerReached ? '已达' : '未达'}），余额 ${fmt(o.balance)}。`;
  }
  const door = o.pos === 'mech' ? '机械出口' : '电出口';
  const verdict = o.won ? '胜' : '已进门但未胜（真实摆程未到共同内闸 2.4）';
  return `${door} · 第 ${o.arriveTick} 钟到达 · ${verdict}；峰值 x=${fmt(o.maxX)}@${o.maxXTick}，发电累计 ${fmt(o.generated)}，扣电 ${fmt(o.spent)}，余额 ${fmt(o.balance)}。`;
}

// ---------- Serialization, cold reopen and tamper rejection ----------

export function compactSnapshot(s) {
  return {
    t: s.t,
    x: s.x,
    v: s.v,
    generated: s.generated,
    spent: s.spent,
    balance: balanceOf(s),
    maxX: s.maxX,
    maxXTick: s.maxXTick,
    mech: s.doors.mech,
    elec: s.doors.elec,
    pos: s.player.pos,
    exit: s.player.exit,
    arriveTick: s.player.arriveTick,
    won: isWon(s),
    innerReached: innerReached(s),
  };
}

function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function digestPayload(payload) {
  return fnv1a(JSON.stringify({ source: payload.source, c: payload.c, actions: payload.actions, snapshot: payload.snapshot }));
}

export function serializeGate(s, now = () => new Date().toISOString()) {
  const snapshot = compactSnapshot(s);
  const payload = {
    version: GATE_VERSION,
    kind: 'surge-pipe-piston-passage',
    savedAt: now(),
    source: s.source,
    c: s.c,
    actions: s.actions,
    snapshot,
  };
  payload.digest = digestPayload(payload);
  return JSON.stringify(payload, null, 2) + '\n';
}

function numClose(a, b) {
  if (a === b) return true;
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

function snapshotMatches(fileSnap, rebuilt) {
  if (!fileSnap || typeof fileSnap !== 'object') return false;
  const want = compactSnapshot(rebuilt);
  const numeric = ['t', 'x', 'v', 'generated', 'spent', 'balance', 'maxX', 'maxXTick', 'arriveTick'];
  for (const key of numeric) {
    if (key === 'arriveTick') {
      if (fileSnap[key] !== want[key]) return false;
    } else if (!numClose(fileSnap[key], want[key])) {
      return false;
    }
  }
  const exact = ['mech', 'elec', 'pos', 'exit', 'won', 'innerReached'];
  for (const key of exact) {
    if (fileSnap[key] !== want[key]) return false;
  }
  return true;
}

// Cold-open a gate save. The authoritative truth is source + c + action log;
// all derived battery/doors/position are rebuilt by replay and compared with
// the embedded snapshot. Tampered derived values are rejected outright.
export function reopenGate(text) {
  let info;
  try {
    info = JSON.parse(text);
  } catch {
    throw new GateError('文件不是有效的 JSON 活塞局存档。');
  }
  if (info?.version !== GATE_VERSION) {
    throw new GateError('请打开「活塞发电通行」下载的本局存档（surge-pipe/gate/v1）。');
  }
  if (!Array.isArray(info.actions) || info.actions.length > 400) {
    throw new GateError('活塞局操作记录缺失或过长。');
  }
  const source = validateSource(info.source);
  if (!isC(info.c)) throw new GateError('存档中的阻尼 c 非法（必须在 [0,4]）。');
  let state = createGate(source, info.c);
  for (const action of info.actions) state = performGate(state, action);
  if (info.digest && digestPayload(info) !== info.digest) {
    throw new GateTamperError('存档完整性校验失败：源、c 或操作日志被改动，已拒绝该局。');
  }
  if (!snapshotMatches(info.snapshot, state)) {
    throw new GateTamperError('存档衍生状态（电量/开门史/玩家位置/通关）与操作重演不一致，疑似篡改，已拒绝并保留当前有效局。');
  }
  return state;
}

export function fmt(n, digits = 6) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 1000) return n.toFixed(0);
  return n.toFixed(digits);
}
