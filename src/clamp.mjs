// Independent clamp (receiving) benches for the next station.
//
// A clamp only verifies a record of an actual sender output; it never writes
// back into the pipe and never changes the sender's pressures. Two clamp
// stations are independent receivers of the SAME actual long-branch send.
//
// Acceptance rule (handed down by the station): the clamp must read at least
// `threshold` (5.8) at `consecutive` (2) real clocks that INCLUDE its startup
// mark clock. The startup mark is read from the station's own marker card, so
// the two stations can be aligned to different source clocks (here 8 and 9).
// A failed alignment is kept as `pending-supplement` ("读数和源封不齐先待补");
// it is never turned into an accepted receipt.

export const CLAMP = Object.freeze({
  threshold: 5.8,
  consecutive: 2,
  candidateMarks: Object.freeze([8, 9]),
});

// Station marker cards: the startup mark is an instrument fact read by the
// runner through `readStartupMark`, not a choice made while evaluating.
export const clampStations = Object.freeze([
  Object.freeze({
    stationId: 'CLAMP-A-483',
    serial: 'JC-483-A',
    label: 'Clamp bench A (甲台)',
    startupMarkTick: 8,
    markKind: 'rising-plateau start marker',
  }),
  Object.freeze({
    stationId: 'CLAMP-B-483',
    serial: 'JC-483-B',
    label: 'Clamp bench B (乙台)',
    startupMarkTick: 9,
    markKind: 'confirmed-plateau start marker',
  }),
]);

export function readStartupMark(station, longRows) {
  if (!station || !CLAMP.candidateMarks.includes(station.startupMarkTick)) {
    throw new RangeError('A clamp station must carry a readable start marker at clock 8 or 9.');
  }
  const tick = station.startupMarkTick;
  const row = longRows.find(r => r.tick === tick);
  if (!row) throw new RangeError(`Clamp ${station.stationId} start mark clock ${tick} has no source reading.`);
  return {
    stationId: station.stationId,
    serial: station.serial,
    startupMarkTick: tick,
    markKind: station.markKind,
    readingAtMark: row.tipLong,
    readMethod: 'station marker read against the sealed send clock',
  };
}

function metAt(pressure) {
  return pressure + 1e-12 >= CLAMP.threshold;
}

/**
 * Produce one independent receipt for a clamp against the immutable adopted
 * long-branch rows. `send` is the same tee send record for both stations.
 */
export function receiveClamp({ station, send, now = null }) {
  if (!send?.rows?.length) throw new RangeError('A clamp needs the actual long-branch send record.');
  const mark = readStartupMark(station, send.rows);
  const readings = send.rows.map(r => ({
    tick: r.tick,
    pressure: r.tipLong,
    meets58: metAt(r.tipLong),
  }));
  const start = mark.startupMarkTick;
  const windowTicks = Array.from({ length: CLAMP.consecutive }, (_, i) => start + i);
  const windowReadings = windowTicks.map(tick => {
    const reading = readings.find(r => r.tick === tick);
    if (!reading) throw new RangeError(`Clamp window clock ${tick} is outside the send.`);
    return reading;
  });
  const windowAllMet = windowReadings.every(r => r.meets58);
  // First actual clock at/after the startup mark where the read is under 5.8.
  const firstInsufficient = readings.find(r => r.tick >= start && !r.meets58) ?? null;
  const firstInsufficientBeforePlateau = readings.find(r => !r.meets58) ?? null;

  const decision = windowAllMet ? 'accepted' : 'pending-supplement';
  return {
    kind: 'surge-clamp-receipt/v1',
    receiptId: `RCPT-${station.serial}-${send.sendId ?? send.runId ?? 'SEND'}`,
    issuedAt: now ?? new Date().toISOString(),
    station: {
      stationId: station.stationId,
      serial: station.serial,
      label: station.label,
    },
    sendRef: {
      sendId: send.sendId ?? null,
      runId: send.runId ?? null,
      sourceId: send.sourceId ?? null,
      branch: 'long',
      branchSerial: send.config?.long?.serial ?? 'LB-483-L',
      upperLimit: 6.1,
      upperLimitQualified: send.metrics?.tightLongOk ?? null,
    },
    rule: { threshold: CLAMP.threshold, consecutive: CLAMP.consecutive, includeStartup: true },
    startupMark: mark,
    window: {
      ticks: windowTicks,
      readings: windowReadings.map(r => ({ tick: r.tick, pressure: r.pressure, meets58: r.meets58 })),
      bothAtLeast58: windowAllMet,
    },
    firstInsufficientTickFromStartup: firstInsufficient ? firstInsufficient.tick : null,
    firstInsufficientReading: firstInsufficient ? firstInsufficient.pressure : null,
    firstInsufficientTickOverall: firstInsufficientBeforePlateau ? firstInsufficientBeforePlateau.tick : null,
    decision,
    disposition: decision === 'accepted'
      ? 'Two consecutive real clocks including the start mark read >= 5.8; the long output is received into use.'
      : 'The two-clock window straddles a sub-5.8 clock; readings are not aligned with the sealed source; hold for supplementation.',
    readings,
  };
}

export function clampCsv(receipt) {
  const lines = [
    ['receipt', 'station', 'sendId', 'startupMark', 'threshold', 'tick', 'pressure', 'meets58'].join(','),
    ...receipt.readings.map(r => [
      receipt.receiptId, receipt.station.serial, receipt.sendRef.sendId ?? '',
      receipt.startupMark.startupMarkTick, CLAMP.threshold, r.tick,
      Number(r.pressure).toFixed(6), r.meets58 ? 1 : 0,
    ].join(',')),
  ];
  return lines.join('\n') + '\n';
}
