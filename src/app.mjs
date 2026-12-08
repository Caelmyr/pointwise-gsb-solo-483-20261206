import {branches,caps,pipe,reception,strokes} from './stock.mjs';
import {rated} from './bench.mjs';
import {drawLive,drawOld,legacy,orderReport,pipeCsv} from './record.mjs';
import {glance,returnCsv} from './return.mjs';
import {perform,reopen,serialize,start,storage} from './archive.mjs';
const $=id=>document.getElementById(id);
let session=start('hard',crypto.randomUUID());

function rows(id,values) {
  const batch=document.createDocumentFragment();
  for(const valuesRow of values){
    const row=document.createElement('tr');
    for(const value of valuesRow){const cell=document.createElement('td');cell.textContent=value;row.append(cell);}
    batch.append(row);
  }
  $(id).replaceChildren(batch);
}

const buttons=[];
for(const stroke of strokes){
  const control=document.createElement('button');control.dataset.stroke=stroke;
  control.textContent=stroke===0?'Wait one clock':`Feed ${stroke}`;
  control.onclick=()=>attempt(()=>{session=perform(session,['step',stroke]);});
  $('strokes').append(control);buttons.push(control);
}

function render() {
  const {bench,out,receiver}=session;
  const summary=orderReport(bench);
  drawLive($('pipe'),bench);
  $('cap').value=bench.cap;
  $('clock').textContent=`${summary.clocks}/${pipe.witnessClocks}`;
  $('volume').textContent=summary.volume;
  $('last').textContent=summary.lastFeed;
  $('peak').textContent=summary.peak.toFixed(3);
  $('mount-label').textContent=`${caps[bench.cap].label} · Rated ${pipe.min}–${pipe.max} at x${pipe.cells}`;
  for(const control of buttons){const stroke=Number(control.dataset.stroke);
    control.disabled=summary.clocks===pipe.witnessClocks||(summary.clocks>=pipe.feedClocks&&stroke!==0);
  }
  $('old').disabled=summary.clocks<legacy.readings;
  $('export').disabled=summary.clocks===0;
  $('seal').disabled=!rated(bench);
  $('seal-key').textContent=out?.identity??'No source trace sealed';
  $('dock').disabled=!out;
  $('read').disabled=!receiver||receiver.distance===null||receiver.rows.length===reception.clocks;
  $('return-csv').disabled=!receiver||receiver.rows.length===0;
  rows('pipe-rows',bench.rows.map(row=>[row.tick,row.command,row.forward,row.backward,row.source,row.far]));
  if(receiver){
    const {key,serial,distance}=receiver;
    $('branch').value=key;
    const max=glance(receiver);
    $('return-status').textContent=`${branches[key].label} ${serial} · ${distance===null?'Ruler unread':`One way ${distance} clock${distance===1?'':'s'}`} · ${receiver.rows.length}/${reception.clocks} · ${max===null?'Peak pending':`Peak ${max.toFixed(3)}`}`;
    rows('return-rows',receiver.rows.map(row=>[row.tick,row.direct,row.first,row.pressure]));
  }else{
    $('return-status').textContent='Fit an independent return to a sealed source trace.';rows('return-rows',[]);
  }
}

function attempt(operation,message='') {
  try{operation();$('status').textContent=message;render();}
  catch(error){$('status').textContent=error.message;}
}

function download(bytes,mime,name){
  const href=URL.createObjectURL(new Blob([bytes],{type:mime}));
  const a=document.createElement('a');a.href=href;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(href),3000);
}

$('mount').onclick=()=>attempt(()=>{session=start($('cap').value,crypto.randomUUID());$('branch').value='short';},'Pipe remounted.');
$('old').onclick=()=>{
  const canvas=document.createElement('canvas');canvas.width=legacy.width;canvas.height=legacy.height;
  drawOld(canvas,session.bench);canvas.toBlob(blob=>download(blob,'image/png','old-inlet.png'));
};
$('export').onclick=()=>download(pipeCsv(session.bench),'text/csv','surge-pipe.csv');
$('save').onclick=()=>attempt(()=>localStorage.setItem(storage,serialize(session)),'Pipe saved.');
$('reopen').onclick=()=>attempt(()=>{
  const raw=localStorage.getItem(storage);if(!raw)throw new RangeError('No pipe bench has been saved.');
  session=reopen(raw);$('branch').value=session.receiver?.key??'short';
},'Saved pipe reopened.');
$('file').onclick=()=>download(serialize(session),'application/json','surge-pipe-run.json');
$('open').onchange=async()=>{
  const file=$('open').files[0];if(!file)return;
  try{
    if(file.size>64000)throw new RangeError('Pipe file is too large.');
    const raw=await file.text();attempt(()=>{session=reopen(raw);$('branch').value=session.receiver?.key??'short';},'Pipe file reopened.');
  }catch(error){$('status').textContent=error.message;}
  finally{$('open').value='';}
};
$('seal').onclick=()=>attempt(()=>{session=perform(session,['seal']);},'Rated source trace sealed.');
$('dock').onclick=()=>attempt(()=>{session=perform(session,['dock',$('branch').value]);});
$('read').onclick=()=>attempt(()=>{session=perform(session,['read']);});
$('return-csv').onclick=()=>download(returnCsv(session.receiver),'text/csv','return-trace.csv');
render();

// Read-only bridge so the piston gate can reuse the exact Hard-cap trace the
// operator just ran in this same ordinary homepage (the exported file path is
// the primary source; this is the in-page equivalent).
window.SurgePipeBench=Object.freeze({getSession:()=>session});
