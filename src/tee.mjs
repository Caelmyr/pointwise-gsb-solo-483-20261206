// Three-port surge tee bench.
//
// Convention (same as the original pipe lab): all wave quantities are signed
// pressure perturbations around the datum `base` (4). At port p of the tee:
//   a_p = incident wave travelling TOWARDS the tee
//   b_p = outgoing wave launched FROM the tee into that pipe
//   wave pressure at the port = a_p + b_p
//   inflow into the tee       = Y_p * (a_p - b_p)
//
// The tee enforces equal real pressure on every port and directed flow
// conservation (sum of inflows into the tee is zero). Solving the two
// conditions gives the common junction perturbation:
//   pJ = 2 * sum(Y_p a_p) / sum(Y_p)
//   b_p = pJ - a_p
//
// Each branch is a pure delay line of `oneWay` clocks to its end cap. The cap
// applies a pressure reflection coefficient `capR` at the same clock the wave
// arrives; the reflected wave needs the same flight back, so a branch return
// reaches the tee after a full two-leg round trip (2 * oneWay). Waves returning
// from one branch are therefore genuinely re-routed by the junction into the
// other branch through the per-clock scattering above.
//
// The main (trunk) port is driven by the sealed remote trace: its incident
// wave is (sealed far pressure - base) on the filed clocks and zero outside
// the filed window. Waves the tee sends back into the trunk are absorbed by
// the trunk and never reflected (aM is exogenous).

export const TEE = Object.freeze({
  base: 4,
  horizon: 21,
  sourceClocks: 13,
  trunkAdmittance: 1,
  short: Object.freeze({ key: 'short', label: 'Short branch', serial: 'SB-483-S', oneWay: 1, capR: 0.5 }),
  long: Object.freeze({ key: 'long', label: 'Long branch', serial: 'LB-483-L', oneWay: 2, capR: 0.5 }),
  admittanceChoices: Object.freeze([0.25, 0.5, 0.75, 1]),
  pressureMin: 3,
  pressureMax: 6.35,
  energyMin: 2.5,
  // Tightened re-verification limits handed down by the next station: the
  // long piece taken by the clamp stations is qualified at 6.10 and the
  // short piece is re-checked at 5.90.
  tightMax: Object.freeze({ short: 5.9, long: 6.1 }),
  clampThreshold: 5.8,
});

export const CHECKPOINT_VERSION = 'surge-tee-checkpoint/v1';
const EPS = 1e-12;

export function r9(x) {
  if (typeof x !== 'number' || !Number.isFinite(x)) return x;
  return Math.round((x + Number.EPSILON) * 1e9) / 1e9;
}

export function fmt(x, digits = 4) {
  return Number(x).toFixed(digits);
}

export function sourceDriver(witnessSeries, { base = TEE.base, sourceClocks = TEE.sourceClocks, horizon = TEE.horizon } = {}) {
  if (!Array.isArray(witnessSeries)) throw new TypeError('A sealed witness series is required.');
  if (witnessSeries.length !== sourceClocks) throw new RangeError(`The sealed source must carry ${sourceClocks} real clocks.`);
  return Array.from({ length: horizon }, (_, i) => {
    const t = i + 1;
    return t <= sourceClocks ? witnessSeries[i] - base : 0;
  });
}

function zeros(n) { return new Array(n + 1).fill(0); } // 1-based clock indexing

/**
 * Walk one tee clock. `state` holds the 1-based wave arrays (index t is clock
 * t). The clock row returned carries full-precision values; the arrays are
 * updated in place so a sequential walk keeps exact history.
 */
export function teeClock(state, t, driverAtT, cfg) {
  const { yS, yL, short: sh, long: lo, yM = TEE.trunkAdmittance } = cfg;
  const { aM, bM, aS, bS, aL, bL } = state;
  const aMt = driverAtT;
  const aSt = t - 2 * sh.oneWay >= 1 ? sh.capR * bS[t - 2 * sh.oneWay] : 0;
  const aLt = t - 2 * lo.oneWay >= 1 ? lo.capR * bL[t - 2 * lo.oneWay] : 0;

  const ySum = yM + yS + yL;
  const pJ = (2 * (yM * aMt + yS * aSt + yL * aLt)) / ySum;
  const bMt = pJ - aMt;
  const bSt = pJ - aSt;
  const bLt = pJ - aLt;

  aM[t] = aMt; bM[t] = bMt;
  aS[t] = aSt; bS[t] = bSt;
  aL[t] = aLt; bL[t] = bLt;

  // Waves truly arriving at the branch caps this clock (one flight after launch).
  const qS = t - sh.oneWay >= 1 ? bS[t - sh.oneWay] : 0;
  const qL = t - lo.oneWay >= 1 ? bL[t - lo.oneWay] : 0;
  const cS = sh.capR * qS;
  const cL = lo.capR * qL;

  return {
    tick: t,
    aM: aMt, bM: bMt,
    aS: aSt, bS: bSt,
    aL: aLt, bL: bLt,
    teePressure: TEE.base + pJ,
    capInShort: qS, capReflShort: cS, tipShort: TEE.base + qS + cS,
    capInLong: qL, capReflLong: cL, tipLong: TEE.base + qL + cL,
  };
}

export function mountTee(cfg) {
  const H = cfg.horizon ?? TEE.horizon;
  return {
    config: { ...cfg, horizon: H },
    rows: [],
    aM: zeros(H), bM: zeros(H),
    aS: zeros(H), bS: zeros(H),
    aL: zeros(H), bL: zeros(H),
  };
}

export function stepTee(bench, driver) {
  const H = bench.config.horizon;
  const t = bench.rows.length + 1;
  if (t > H) throw new RangeError('The 21-clock tee window is complete.');
  if (!Array.isArray(driver) || driver.length !== H) throw new RangeError(`Driver must have ${H} clocks.`);
  const row = teeClock(bench, t, driver[t - 1], bench.config);
  return { ...bench, rows: [...bench.rows, row] };
}

/** Walk clocks 1..stopTick and return the bench plus driver. */
export function walkTo(witnessSeries, cfg, stopTick, options = {}) {
  const H = options.horizon ?? TEE.horizon;
  const sourceClocks = options.sourceClocks ?? TEE.sourceClocks;
  const driver = sourceDriver(witnessSeries, { horizon: H, sourceClocks });
  const fullCfg = { yM: TEE.trunkAdmittance, short: TEE.short, long: TEE.long, ...cfg, horizon: H };
  let bench = mountTee(fullCfg);
  for (let t = 1; t <= stopTick; t++) bench = stepTee(bench, driver);
  return { bench, driver };
}

export function runTee({ witnessSeries, yShort, yLong, horizon = TEE.horizon, sourceClocks = TEE.sourceClocks, sourceId = null, now = null }) {
  const cfg = { yM: TEE.trunkAdmittance, yS: yShort, yL: yLong, short: TEE.short, long: TEE.long, horizon };
  const { bench, driver } = walkTo(witnessSeries, cfg, horizon, { horizon, sourceClocks });
  const run = {
    kind: 'surge-tee-run/v1',
    runId: null,
    sendId: null,
    sourceId,
    base: TEE.base,
    config: bench.config,
    driver,
    rows: bench.rows,
    createdAt: now ?? new Date().toISOString(),
    checkpoint: null,
  };
  run.metrics = metrics(run);
  return run;
}

/** Energy and compliance metrics for a completed tee run. */
export function metrics(run) {
  const rows = run.rows;
  const H = rows.length;
  const tipS = rows.map(r => r.tipShort);
  const tipL = rows.map(r => r.tipLong);
  // Energy is counted only from incident waves that really reached the caps
  // inside this 21-clock shift; the cap reflects r^2 of the wave energy.
  const keepFraction = capR => 1 - capR * capR;
  let eS = 0, eL = 0;
  for (const r of rows) {
    eS += run.config.yS * r.capInShort * r.capInShort * keepFraction(TEE.short.capR);
    eL += run.config.yL * r.capInLong * r.capInLong * keepFraction(TEE.long.capR);
  }
  const retPeak = Math.max(...rows.map(r => Math.abs(r.bM)));
  const tip = (arr) => ({ min: Math.min(...arr), max: Math.max(...arr) });
  const mS = tip(tipS), mL = tip(tipL);
  const inBand = mS.min >= TEE.pressureMin - EPS && mS.max <= TEE.pressureMax + EPS
    && mL.min >= TEE.pressureMin - EPS && mL.max <= TEE.pressureMax + EPS;
  const energyOk = eS + EPS >= TEE.energyMin && eL + EPS >= TEE.energyMin;
  return {
    horizon: H,
    yShort: run.config.yS, yLong: run.config.yL,
    returnPeak: retPeak,
    mainReturnPeakAbs: retPeak,
    tipShort: mS, tipLong: mL,
    energyShort: eS, energyLong: eL,
    weakEnergy: Math.min(eS, eL),
    inBand21: inBand,
    energyMeet: energyOk,
    compliant: inBand && energyOk,
    tightShortOk: mS.max <= TEE.tightMax.short + EPS && mS.min >= TEE.pressureMin - EPS,
    tightLongOk: mL.max <= TEE.tightMax.long + EPS && mL.min >= TEE.pressureMin - EPS,
  };
}

/** First clock at which a wave launched by a branch cap returns to the tee. */
export function firstBranchReturnClock(run) {
  for (const r of run.rows) {
    if (Math.abs(r.aS) > EPS || Math.abs(r.aL) > EPS) {
      return { tick: r.tick, port: Math.abs(r.aS) >= Math.abs(r.aL) ? 'short' : 'long', aShort: r.aS, aLong: r.aL };
    }
  }
  return null;
}

/**
 * Ordered actual wave-route ledger for the handover sheet: every clock records
 * the exogenous trunk incident, the two returns arriving at the tee, the three
 * outgoing waves, and the cap arrivals/reflections. Cross-branch routing is
 * visible because b_branch is recomputed from all current incidents.
 */
export function routeLedger(run) {
  return run.rows.map(r => ({ ...r }));
}

export function enumerateCombos(witnessSeries) {
  const out = [];
  for (const yS of TEE.admittanceChoices) {
    for (const yL of TEE.admittanceChoices) {
      const run = runTee({ witnessSeries, yShort: yS, yLong: yL });
      out.push({ combo: { short: yS, long: yL }, yShort: yS, yLong: yL, ...metrics(run) });
    }
  }
  return out;
}

/**
 * Pareto front for the two handover objectives among compliant combos:
 * minimize main-return peak |bM| and maximize the weaker branch energy.
 * A combo is dominated when another is no worse on both and strictly better
 * on at least one.
 */
export function paretoFront(combos, { onlyCompliant = true } = {}) {
  const pool = onlyCompliant ? combos.filter(c => c.compliant) : combos;
  return pool.filter(c => !pool.some(d =>
    d.returnPeak <= c.returnPeak + EPS
    && d.weakEnergy >= c.weakEnergy - EPS
    && (d.returnPeak < c.returnPeak - EPS || d.weakEnergy > c.weakEnergy + EPS)));
}

// ---------------------------------------------------------------------------
// Checkpoint / reopen: the real shift stops immediately after the first branch
// wave has walked back to the tee (clock 6 for the adopted 1/1 combo), saves
// the complete wave history, and a later process reopens it and finishes.
// ---------------------------------------------------------------------------

export function makeCheckpoint({ bench, driver, sourceId, sourceFingerprint, createdAt, stopTick }) {
  return {
    version: CHECKPOINT_VERSION,
    kind: 'surge-tee-checkpoint',
    createdAt: createdAt ?? new Date().toISOString(),
    sourceId,
    sourceFingerprint: sourceFingerprint ?? null,
    config: bench.config,
    driver,
    stopTick,
    nextTick: stopTick + 1,
    rows: bench.rows,
    waves: {
      aM: bench.aM, bM: bench.bM,
      aS: bench.aS, bS: bench.bS,
      aL: bench.aL, bL: bench.bL,
    },
    firstReturn: firstBranchReturnClock({ rows: bench.rows }),
  };
}

export function serializeCheckpoint(checkpoint) {
  return JSON.stringify(checkpoint, null, 2) + '\n';
}

export function reopenCheckpoint(text) {
  const ck = typeof text === 'string' ? JSON.parse(text) : text;
  if (ck?.version !== CHECKPOINT_VERSION || ck.kind !== 'surge-tee-checkpoint') {
    throw new TypeError('Open a Surge tee checkpoint file.');
  }
  if (!Array.isArray(ck.rows) || ck.rows.length !== ck.stopTick) {
    throw new RangeError('Checkpoint history is incomplete.');
  }
  const H = ck.config?.horizon ?? TEE.horizon;
  const bench = {
    config: ck.config,
    rows: ck.rows,
    ...Object.fromEntries(Object.entries(ck.waves).map(([key, arr]) => [key, Array.from(arr)])),
  };
  for (const key of ['aM', 'bM', 'aS', 'bS', 'aL', 'bL']) {
    if (!Array.isArray(bench[key]) || bench[key].length !== H + 1) {
      throw new RangeError(`Checkpoint wave array ${key} is malformed.`);
    }
  }
  return { checkpoint: ck, bench, driver: ck.driver };
}

/** Continue a reopened checkpoint through clock H and finalize the run. */
export function continueCheckpoint({ checkpoint, bench, driver, runId = null, sendId = null, now = null }) {
  const H = bench.config.horizon;
  while (bench.rows.length < H) bench = stepTee(bench, driver);
  const run = {
    kind: 'surge-tee-run/v1',
    runId,
    sendId,
    sourceId: checkpoint.sourceId,
    base: TEE.base,
    config: bench.config,
    driver,
    rows: bench.rows,
    createdAt: now ?? new Date().toISOString(),
    checkpoint: {
      file: checkpoint.file ?? null,
      version: checkpoint.version,
      stopTick: checkpoint.stopTick,
      nextTick: checkpoint.nextTick,
      firstReturn: checkpoint.firstReturn,
      sourceFingerprint: checkpoint.sourceFingerprint ?? null,
      reopenedAt: now ?? new Date().toISOString(),
    },
  };
  run.metrics = metrics(run);
  return run;
}

/** Presentation copy of a run/table with rounded numbers for JSON/CSV/HTML. */
export function displayRun(run) {
  return {
    ...run,
    driver: run.driver.map(r9),
    rows: run.rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? r9(v) : v]))),
    metrics: displayMetrics(run.metrics),
  };
}

export function displayMetrics(m) {
  const out = { ...m };
  for (const k of ['returnPeak', 'mainReturnPeakAbs', 'energyShort', 'energyLong', 'weakEnergy']) out[k] = r9(m[k]);
  out.tipShort = { min: r9(m.tipShort.min), max: r9(m.tipShort.max) };
  out.tipLong = { min: r9(m.tipLong.min), max: r9(m.tipLong.max) };
  return out;
}
