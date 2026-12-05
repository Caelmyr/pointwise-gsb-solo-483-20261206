import {branches,inlet,pipe,reception} from './stock.mjs';

export function openReturn(witness,key) {
  if (!witness?.identity || witness.series?.length!==pipe.witnessClocks) throw new RangeError('Seal the source pipe before fitting a return.');
  if (!Object.hasOwn(branches,key)) throw new RangeError('Fit a calibrated return branch.');
  const {serial,distance,echo}=branches[key];
  return {key,witness,serial,distance,echo,rows:[]};
}

function packet(series,tick) {
  return (series[tick-1]??inlet.pressure)-inlet.pressure;
}

export function measure(receiver) {
  if (!receiver||receiver.rows.length>=reception.clocks) throw new RangeError('Fit an unfinished return branch first.');
  if (receiver.distance===null) throw new RangeError('Read the actual return ruler first.');
  const tick=receiver.rows.length+1;
  const returnedFrom=tick-2*receiver.distance;
  const direct=packet(receiver.witness.series,tick);
  const first=receiver.echo*packet(receiver.witness.series,returnedFrom);
  const row={tick,direct,first,returnedFrom,pressure:inlet.pressure+direct+first};
  return {...receiver,rows:[...receiver.rows,row]};
}

export function glance(receiver) {
  return receiver.rows.length===reception.clocks ? Math.max(...receiver.rows.map(row=>row.pressure)) : null;
}

export function returnCsv(receiver) {
  const keys=['tick','direct','first','returnedFrom','pressure'];
  const header=['source','return','distance','gain',...keys];
  const rows=receiver.rows.map(row=>[receiver.witness.identity,receiver.serial,receiver.distance,receiver.echo,...keys.map(key=>row[key])].join(','));
  return [header.join(','),...rows].join('\n')+'\n';
}
