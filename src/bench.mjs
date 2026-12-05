import {caps,inlet,pipe,strokes} from './stock.mjs';
import {advance} from './wave.mjs';

export function mount(cap) {
  if (!Object.hasOwn(caps,cap)) throw new RangeError('Unknown cap.');
  return {cap,volume:0,lastFeed:0,rows:[]};
}

export function step(state,command) {
  if (!strokes.includes(command)) throw new RangeError('Use a calibrated half-step stroke.');
  if (state.rows.length>=pipe.witnessClocks) throw new RangeError('The calibrated witness window is complete.');
  if (state.rows.length>=pipe.feedClocks&&command!==0) throw new RangeError('Only the first four clocks can feed.');
  const row=advance(state.rows,command,state.cap);
  return {...state,volume:state.volume+command,lastFeed:command>0?row.tick:state.lastFeed,rows:[...state.rows,row]};
}

export function exposure(state) {
  const values=state.rows.map(row=>row.far);
  return {lastFeed:state.lastFeed,peak:Math.max(inlet.pressure,...values),minimum:Math.min(inlet.pressure,...values)};
}

export function rated(state) {
  const {peak,minimum}=exposure(state);
  return state.rows.length===pipe.witnessClocks && state.volume===pipe.volume && peak<=pipe.max && minimum>=pipe.min;
}

export function witness(bench,identity) {
  if (!rated(bench)) throw new RangeError('Complete the 13-clock rated pressure trace first.');
  return {identity,cap:bench.cap,volume:bench.volume,series:bench.rows.map(row=>row.far)};
}
