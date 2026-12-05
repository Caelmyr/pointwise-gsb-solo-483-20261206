import test from 'node:test';
import assert from 'node:assert/strict';
import {branches,caps,inlet,pipe,reception,strokes} from '../src/stock.mjs';
import {advance,slice} from '../src/wave.mjs';
import {exposure,mount,rated,step,witness} from '../src/bench.mjs';
import {drawOld,legacy,oldPoints,orderReport,pipeCsv} from '../src/record.mjs';
import {perform,reopen,serialize,start} from '../src/archive.mjs';
import {glance,measure,openReturn,returnCsv} from '../src/return.mjs';
const slow=[1,1,1,1], middle=[1.5,1,1.5,0], fast=[2,2,0,0];
function run(word,cap='hard',clocks=13){return Array.from({length:clocks},(_,i)=>word[i]??0).reduce(step,mount(cap));}
function full(word=slow){return Array.from({length:13},(_,i)=>['step',word[i]??0]).reduce(perform,start('hard','tap-7'));}
function receive(key,count=17){return Array.from({length:count}).reduce(value=>measure(value),openReturn(witness(run(slow),'tap-7'),key));}

// Mounting standards and independent rulers.
test('stock | source datum and reflection are independent',()=>assert.deepEqual(inlet,{pressure:4,reflection:-.5}));
test('stock | caps have equal magnitude and opposite sign',()=>assert.deepEqual([caps.hard.reflection,caps.relief.reflection],[.5,-.5]));
test('stock | all five half-step settings including wait',()=>assert.deepEqual(strokes,[0,.5,1,1.5,2]));
test('stock | three clock flight and finite source window',()=>assert.deepEqual([pipe.cells,pipe.feedClocks,pipe.witnessClocks],[3,4,13]));
test('stock | same echo gain with real different branch dimensions',()=>{assert.equal(branches.short.echo,branches.long.echo);assert.equal(branches.short.distance,1);assert.equal(branches.long.distance,2);assert.notEqual(branches.short.serial,branches.long.serial);assert.equal(reception.clocks,17);});

// Physical delays and signed readings at physical sockets.
test('wave | no far wave can exist before flight has elapsed',()=>{const x=run([2]);assert.deepEqual(x.rows.slice(0,4).map(row=>row.far),[4,4,4,7]);});
test('wave | the signed echo changes both inlet and later far readings',()=>{const a=run([2]),b=run([2],'relief');assert.deepEqual([a.rows[6].source,b.rows[6].source,a.rows[9].far,b.rows[9].far],[4.5,3.5,3.25,4.25]);});
test('wave | four real pipe positions show advancing pulse',()=>{const a=run([2],'hard',3);assert.deepEqual([0,1,2,3].map(x=>slice(a.rows,x).pressure),[4,4,6,4]);});
test('wave | same clock independent source and far pressure',()=>{const a=run([2],'hard',4);assert.equal(slice(a.rows,0).pressure,a.rows.at(-1).source);assert.equal(slice(a.rows,3).pressure,a.rows.at(-1).far);});
test('wave | bad cap and bad gauge address are refused',()=>{assert.throws(()=>advance([],2,'loose'),RangeError);assert.throws(()=>slice([],1.5),RangeError);});

// Real feed, front costs and complete source.
test('bench | half step and an empty clock preserve last true feed',()=>{const a=run([.5,0],'hard',2);assert.equal(a.volume,.5);assert.equal(a.lastFeed,1);});
test('bench | reject invalid fractional and out-of-window feed',()=>{assert.throws(()=>step(mount('hard'),.25),RangeError);assert.throws(()=>step(run([],'hard',4),1),/first four/);});
test('bench | named tradeoff routes keep true distinct peak and last clock',()=>{const actual=[fast,middle,slow].map(word=>run(word));assert.ok(actual.every(rated));assert.deepEqual(actual.map(a=>[exposure(a).lastFeed,exposure(a).peak]),[[2,7],[3,6.25],[4,5.5]]);});
test('bench | named witness needs both total quantity and true completed horizon',()=>{assert.equal(rated(run([2])),false);assert.equal(rated(run(slow,'hard',12)),false);assert.throws(()=>witness(run(slow,'hard',12),'fake'),RangeError);});
test('bench | witness preserves actual last far echo and named identity',()=>{const w=witness(run(slow),'bench-W');assert.equal(w.identity,'bench-W');assert.equal(w.series.length,13);assert.deepEqual(w.series.slice(9),[3.625,3.625,3.625,3.625]);});

// Old and new exported views.
test('record | old inlet points equal despite actual opposite far pressure',()=>{const a=run([2]),b=run([2],'relief');assert.deepEqual(oldPoints(a,legacy.width,legacy.height),oldPoints(b,legacy.width,legacy.height));assert.notEqual(a.rows[3].far,b.rows[3].far);});
test('record | five clocks cannot masquerade as the six clock strip',()=>assert.throws(()=>oldPoints(run([],'hard',5),378,216),/six real/));
test('record | draw calls receive six points and fixed old heading',()=>{const strokes=[];const c={...legacy,getContext:()=>new Proxy({},{get:(_,key)=>(...args)=>strokes.push([key,args])})};assert.equal(drawOld(c,run([2])).length,6);assert.ok(strokes.some(([key,args])=>key==='fillText'&&args[0]==='INLET / FIRST 6 CLOCKS'));});
test('record | pressure CSV keeps signed return and clock alongside old source',()=>{const lines=pipeCsv(run([2],'relief')).split('\n');assert.match(lines[0],/forward,backward,direct,reflected,source,far$/);assert.equal(lines[4],'relief,4,0,0,-1,2,0,4,5');});
test('record | order report retains whole witness window and half-step total',()=>{const a=orderReport(run(middle));assert.deepEqual([a.clocks,a.volume,a.lastFeed,a.peak],[13,4,3,6.25]);});

// Reopen and same-file provenance.
test('archive | partial pump run opens and continues same echoes',()=>{let a=perform(start('hard','tap-7'),['step',1]);a=reopen(serialize(a));for(let n=2;n<=13;n++) a=perform(a,['step',n<=4?1:0]);assert.deepEqual(a,full());});
test('archive | same source can attach two real branches without changing witness',()=>{let a=perform(full(),['seal']);a=perform(a,['dock','short']);const current=perform(a,['dock','long']);assert.equal(current.out.identity,a.out.identity);assert.notEqual(current.receiver.serial,a.receiver.serial);});
test('archive | saved branch before first return resumes the actual direct wave',()=>{let a=perform(perform(full(),['seal']),['dock','short']);for(let i=0;i<5;i++) a=perform(a,['read']);const b=reopen(serialize(a));assert.deepEqual(a,b);assert.equal(perform(b,['read']).receiver.rows.at(-1).first,.75);});
test('archive | neither dock nor read is allowed without actual source actions',()=>{const a=start('hard','tap-7');assert.throws(()=>perform(a,['dock','short']),RangeError);assert.throws(()=>perform(a,['read']),RangeError);});
test('archive | wrong version and invented operation do not replay',()=>{assert.throws(()=>reopen('{"version":"old","actions":[]}'),TypeError);const a=serialize({...full(),actions:[['simulate']]});assert.throws(()=>reopen(a),/Unknown/);});

// Independent first echo load.
test('return | same actual 13 clock witness has different 17 clock return peaks',()=>{const a=receive('short'),b=receive('long');assert.equal(a.witness.identity,b.witness.identity);assert.equal(glance(a),6.25);assert.equal(glance(b),5.5);assert.equal(a.rows.reduce((x,c)=>x+c.first,0),b.rows.reduce((x,c)=>x+c.first,0));});
test('return | direct wave outside filed window is zero while actual echoes can still arrive',()=>{const a=receive('long');assert.equal(a.rows[16].direct,0);assert.equal(a.rows[16].first,-.1875);});
test('return | unread branch ruler stays unknown and cannot issue clocks',()=>{const a=openReturn(witness(run(slow),'tap-7'),'unknown');assert.equal(a.distance,null);assert.equal(glance(a),null);assert.throws(()=>measure(a),/actual return ruler/);});
test('return | partial clocks have raw evidence but no complete peak',()=>{const a=receive('short',6);assert.equal(a.rows.at(-1).pressure,6.25);assert.equal(glance(a),null);assert.match(returnCsv(a),/tap-7,SR-103,1,0.5,6,1.5,0.75,4,6.25/);});
test('return | two distinct delayed echoes appear at their own actual clocks',()=>{const a=receive('short'),b=receive('long');assert.deepEqual([a.rows.find(r=>r.first).tick,b.rows.find(r=>r.first).tick],[6,8]);});
