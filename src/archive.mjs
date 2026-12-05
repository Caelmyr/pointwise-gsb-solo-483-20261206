import {mount,rated,step,witness} from './bench.mjs';
import {measure,openReturn} from './return.mjs';
export const storage='surge-pipe/bench/v1';

export function start(cap,id) {
  if (typeof id!=='string'||!/^[a-zA-Z0-9-]{1,64}$/.test(id)) throw new TypeError('Use a valid pipe identity.');
  return {id,cap,bench:mount(cap),out:null,receiver:null,actions:[]};
}

export function perform(session,action) {
  if (!Array.isArray(action)||action.length!==(action[0]==='step'||action[0]==='dock'?2:1)||session.actions.length>=160) {
    throw new TypeError('Invalid bench action or full record.');
  }
  const [operation,value]=action;
  let next;
  if (operation==='step') next={...session,bench:step(session.bench,value),out:null,receiver:null};
  if (operation==='seal') {
    if (!rated(session.bench)) throw new RangeError('Complete the rated source trace.');
    next={...session,out:witness(session.bench,session.id),receiver:null};
  }
  if (operation==='dock') next={...session,receiver:openReturn(session.out,value)};
  if (operation==='read') next={...session,receiver:measure(session.receiver)};
  if (!next) throw new RangeError('Unknown bench action.');
  return {...next,actions:[...session.actions,[...action]]};
}

export function serialize(session) {
  return JSON.stringify({version:storage,cap:session.cap,id:session.id,actions:session.actions},null,2)+'\n';
}
export function reopen(text) {
  const info=JSON.parse(text);
  if (info?.version!==storage||!Array.isArray(info.actions)||info.actions.length>160) throw new TypeError('Open a Surge Pipe bench file.');
  return info.actions.reduce(perform,start(info.cap,info.id));
}
