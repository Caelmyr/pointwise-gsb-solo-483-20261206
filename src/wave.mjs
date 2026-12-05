import {caps,inlet,pipe} from './stock.mjs';

function read(rows,tick,key) {
  return rows[tick-1]?.[key]??0;
}

export function advance(rows,command,cap) {
  if (!Object.hasOwn(caps,cap)) throw new RangeError('Install a named cap.');
  const tick=rows.length+1;
  const direct=read(rows,tick-pipe.cells,'forward');
  const reflected=read(rows,tick-pipe.cells,'backward');
  const forward=command+inlet.reflection*reflected;
  const backward=caps[cap].reflection*direct;
  const source=inlet.pressure+forward+reflected;
  const far=inlet.pressure+direct+backward;
  return {tick,command,forward,backward,direct,reflected,source,far};
}

export function slice(rows,station) {
  if (!Number.isInteger(station)||station<0||station>pipe.cells) throw new RangeError('Use a marked position on the pipe.');
  const tick=rows.length;
  const forward=read(rows,tick-station,'forward');
  const backward=read(rows,tick-(pipe.cells-station),'backward');
  return {station,forward,backward,pressure:inlet.pressure+forward+backward};
}
