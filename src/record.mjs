import {exposure} from './bench.mjs';
import {inlet,pipe} from './stock.mjs';
import {slice} from './wave.mjs';

export const legacy = Object.freeze({width:378,height:216,readings:6});
const scale=[2.75,7.25];
const graph={paper:'#17202a',line:'#435364',amber:'#e9aa62',blue:'#68c4cc',text:'#f7e6d6'};

export function oldPoints(state,width,height) {
  if (state.rows.length<legacy.readings) throw new RangeError('Clock six real inlet reads before exporting the old strip.');
  return state.rows.slice(0,legacy.readings).map((row,i)=>[34+i*(width-68)/(legacy.readings-1),
    height-34-(row.source-scale[0])/(scale[1]-scale[0])*(height-65)]);
}

export function drawOld(canvas,bench) {
  const {width,height}=canvas;
  const points=oldPoints(bench,width,height);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle=graph.paper;ctx.fillRect(0,0,width,height);
  ctx.strokeStyle=graph.line;ctx.lineWidth=1;
  for(const [x] of points){ctx.beginPath();ctx.moveTo(x,23);ctx.lineTo(x,height-27);ctx.stroke();}
  ctx.strokeStyle=graph.amber;ctx.lineWidth=3;ctx.beginPath();
  points.forEach(([x,y],index)=>{if(index===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);});ctx.stroke();
  ctx.fillStyle=graph.text;ctx.font='14px monospace';ctx.fillText('INLET / FIRST 6 CLOCKS',34,height-9);
  return points;
}

export function drawLive(canvas,bench) {
  const {width,height}=canvas;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle=graph.paper;ctx.fillRect(0,0,width,height);
  const mid=height*.52;
  const left=56;
  const length=width-left*2;
  const span=length/pipe.cells;
  ctx.strokeStyle=graph.line;ctx.lineWidth=15;ctx.beginPath();ctx.moveTo(left,mid);ctx.lineTo(width-left,mid);ctx.stroke();
  for(let station=0;station<=pipe.cells;station++){
    const {forward,backward,pressure}=slice(bench.rows,station);
    const x=left+station*span;
    ctx.fillStyle=graph.line;ctx.fillRect(x-1,mid-58,2,116);
    ctx.fillStyle=graph.amber;ctx.fillRect(x-11,mid-22-Math.max(0,forward*15),8,Math.abs(forward)*15);
    ctx.fillStyle=graph.blue;ctx.fillRect(x+3,mid+20-Math.max(0,backward*15),8,Math.abs(backward)*15);
    ctx.fillStyle=graph.text;ctx.font='14px monospace';ctx.textAlign='center';
    ctx.fillText(`x${station}`,x,mid-70);ctx.fillText(pressure.toFixed(2),x,mid+75);
  }
  ctx.textAlign='start';ctx.font='14px monospace';ctx.fillStyle=graph.amber;ctx.fillText('→ FORWARD',left,24);
  ctx.fillStyle=graph.blue;ctx.fillText('← RETURNING',left+140,24);
}

export function pipeCsv(bench) {
  const keys=['tick','command','forward','backward','direct','reflected','source','far'];
  return [['cap',...keys].join(','),...bench.rows.map(row=>[bench.cap,...keys.map(key=>row[key])].join(','))].join('\n')+'\n';
}

export function orderReport(bench) {
  return {cap:bench.cap,clocks:bench.rows.length,volume:bench.volume,datum:inlet.pressure,...exposure(bench)};
}
