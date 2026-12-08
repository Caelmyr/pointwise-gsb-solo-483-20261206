// Canvas scene for the piston generator passage. Everything here is a view of
// the authoritative gate state in src/gate.mjs; it never drives the simulation.
import { GATE, balanceOf, fmt, gateSlice, isWon } from './gate.mjs';

const C = {
  paper: '#121a24', panel: '#1a2430', panel2: '#16202b', line: '#465567',
  rail: '#394757', grid: '#2a3746', amber: '#e9aa62', amberDark: '#8a6230',
  blue: '#68c4cc', green: '#7fd08a', greenDark: '#2f6b41', red: '#e07a6b',
  text: '#f7e6d6', soft: '#aeb9c7', violet: '#b3a7ff',
};

function font(size, weight = 600) {
  return `${weight} ${size}px system-ui, -apple-system, "Segoe UI", "Noto Sans CJK SC", sans-serif`;
}

function pill(ctx, x, y, label, color, bg = 'rgba(16,22,29,.85)', size = 10) {
  ctx.font = font(size, 700);
  const w = ctx.measureText(label).width + 12;
  const h = size + 9;
  ctx.fillStyle = bg;
  roundRect(ctx, x - w / 2, y - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + 0.5);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  return w;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawPlayer(ctx, x, y, r, ring) {
  ctx.save();
  ctx.fillStyle = '#ffe9c9';
  ctx.strokeStyle = ring || '#2a1f12';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y + r * 0.55, r * 0.62, Math.PI * 0.08, Math.PI * 0.92, true);
  ctx.lineTo(x + r * 0.62, y + r * 1.25);
  ctx.lineTo(x - r * 0.62, y + r * 1.25);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - r * 0.35, r * 0.48, 0, Math.PI * 2);
  ctx.fillStyle = '#f2c9a0';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function drawGateScene(canvas, s) {
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1, 2);
  const W = Math.max(300, Math.round(canvas.clientWidth || 720));
  const H = Math.round(W * 0.8);
  canvas.style.height = `${H}px`;
  const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
  if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const mounted = !!s;
  const st = s || {
    t: 0, c: null, x: 0, v: 0, generated: 0, spent: 0, maxX: 0, rows: [],
    doors: { mech: false, elec: false }, player: { pos: 'cabin', arriveTick: null },
  };
  const balance = balanceOf(st);

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#151e29');
  bg.addColorStop(1, C.paper);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const fs = Math.max(9, Math.round(W * 0.0165));
  const fsS = Math.max(8, Math.round(W * 0.0145));
  const fsL = Math.max(11, Math.round(W * 0.020));

  // ---- Header strip: title left, live clock/c right (own band, no collision) ----
  ctx.font = font(fsL, 800);
  ctx.fillStyle = C.amber;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('活塞发电通行', W * 0.02, H * 0.052);
  ctx.font = font(fs, 700);
  ctx.fillStyle = C.soft;
  ctx.textAlign = 'right';
  ctx.fillText(mounted ? `钟 ${st.t}/${GATE.clocks} · c=${Number(st.c).toString()}` : '等待载入十三钟原档', W * 0.985, H * 0.052);
  ctx.textAlign = 'left';

  // ---- Wave pipe band ----
  const py = H * 0.30;                 // pipe center
  const px0 = W * 0.07;                 // inlet socket
  const pxP = W * 0.575;                // piston column (far socket)
  const span = pxP - px0;
  const tw = Math.max(9, H * 0.026);
  const k = H * 0.062;                  // px per x unit (fits x up to ~3.8, e.g. c=0)
  const waveBase = H * 0.185;           // zero line for signed wave stems

  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  ctx.beginPath(); ctx.moveTo(px0, waveBase); ctx.lineTo(pxP, waveBase); ctx.stroke();
  ctx.setLineDash([]);

  // Tube
  ctx.strokeStyle = C.line;
  ctx.lineWidth = tw;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(px0 - 6, py); ctx.lineTo(pxP - 12, py); ctx.stroke();
  ctx.strokeStyle = '#5a6b80';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(px0 - 6, py - tw * 0.28); ctx.lineTo(pxP - 12, py - tw * 0.28); ctx.stroke();
  ctx.lineCap = 'butt';

  // Inlet flange (the x0 station mark labels the inlet socket below).
  ctx.fillStyle = C.rail;
  roundRect(ctx, px0 - 12, py - tw * 0.9, 10, tw * 1.8, 3); ctx.fill();

  // Stations + signed wave bars (real slice of current history)
  const ws = H * 0.135;
  const barW = Math.max(5, W * 0.011);
  for (let i = 0; i <= GATE.flight; i += 1) {
    const sx = px0 + (i * span) / GATE.flight;
    ctx.strokeStyle = C.rail;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sx, py - tw * 0.7); ctx.lineTo(sx, py + tw * 0.7); ctx.stroke();
    ctx.fillStyle = C.soft;
    ctx.font = font(fsS, 700);
    ctx.textAlign = 'center';
    ctx.fillText(`x${i}`, sx, py + tw / 2 + fsS + 5);
    if (mounted && st.rows.length > 0) {
      const sl = gateSlice(st.rows, i);
      const drawStem = (value, bx, color) => {
        const len = Math.max(-H * 0.17, Math.min(H * 0.17, value * ws));
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.92;
        if (len >= 0) ctx.fillRect(bx, waveBase - len, barW, len + 1);
        else ctx.fillRect(bx, waveBase, barW, -len + 1);
        ctx.globalAlpha = 1;
      };
      drawStem(sl.forward, sx - barW - 3, C.amber);
      drawStem(sl.backward, sx + 3, C.blue);
    }
  }

  // Wave legend sits under the station marks (keeps the peak piston band clear).
  const legY = py + tw / 2 + fsS + 21;
  ctx.font = font(fsS, 700);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.amber;
  ctx.fillRect(W * 0.02, legY - 4, 10, 4);
  ctx.fillText('→ 入口发射 f / 到端入射 a', W * 0.02 + 14, legY);
  ctx.fillStyle = C.blue;
  ctx.fillRect(W * 0.40, legY - 4, 10, 4);
  ctx.fillText('← 活塞返波 b', W * 0.40 + 14, legY);

  // ---- Piston guide, travel gates ----
  const railTop = py - 3.35 * k;
  const railBot = py + 1.2 * k;
  ctx.strokeStyle = C.rail;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(pxP - 15, railTop); ctx.lineTo(pxP - 15, railBot); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(pxP + 15, railTop); ctx.lineTo(pxP + 15, railBot); ctx.stroke();

  const yOfX = x => py - x * k;
  const haloText = (label, x, y, color, align = 'left') => {
    ctx.font = font(fsS, 800);
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(12,18,26,.92)';
    ctx.strokeText(label, x, y);
    ctx.fillStyle = color;
    ctx.fillText(label, x, y);
  };
  const guideLine = (xValue, color, label, labelRight) => {
    const y = yOfX(xValue);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(pxP - 26, y); ctx.lineTo(pxP + 12, y); ctx.stroke();
    ctx.setLineDash([]);
    // Value labels sit to the LEFT of the rail; the inner-gate label is
    // staggered further left so the 2.4/2.75 pair never stacks onto each other.
    haloText(label, labelRight, y + fsS * 0.35, color, 'right');
  };
  guideLine(GATE.innerGate, C.green, '内闸 2.4', pxP - 88);
  guideLine(GATE.mechTravel, C.amber, '机械 2.75', pxP - 30);
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 4]);
  ctx.beginPath(); ctx.moveTo(pxP - 26, py); ctx.lineTo(pxP + 12, py); ctx.stroke();
  ctx.setLineDash([]);

  const yH = yOfX(st.x);
  const headW = Math.max(18, W * 0.028);
  const headH = Math.max(12, H * 0.046);

  // Fixed spring anchor with hatching
  ctx.fillStyle = C.rail;
  roundRect(ctx, pxP - 18, railTop - 7, 36, 7, 2); ctx.fill();
  ctx.strokeStyle = C.soft;
  ctx.lineWidth = 1;
  for (let hx = pxP - 16; hx <= pxP + 14; hx += 6) {
    ctx.beginPath(); ctx.moveTo(hx, railTop - 7); ctx.lineTo(hx - 4, railTop - 12); ctx.stroke();
  }

  // Spring coil between anchor and piston head
  const headTop = yH - headH / 2;
  const springTop = railTop - 1;
  const springBot = headTop - 2;
  if (springBot > springTop + 3) {
    ctx.strokeStyle = '#d9a05b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const coils = 7;
    const seg = (springBot - springTop) / coils;
    ctx.moveTo(pxP, springTop);
    for (let cIdx = 0; cIdx < coils; cIdx += 1) {
      const y0 = springTop + cIdx * seg;
      ctx.lineTo(pxP + (cIdx % 2 === 0 ? 8 : -8), y0 + seg * 0.35);
      ctx.lineTo(pxP + (cIdx % 2 === 0 ? -8 : 8), y0 + seg * 0.7);
      ctx.lineTo(pxP, y0 + seg);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = C.soft;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(pxP, headTop); ctx.lineTo(pxP, Math.max(headTop, springBot)); ctx.stroke();

  // Piston head — the visible actual vertical motion
  const headGrad = ctx.createLinearGradient(pxP - headW / 2, 0, pxP + headW / 2, 0);
  headGrad.addColorStop(0, '#c98a3e');
  headGrad.addColorStop(0.5, C.amber);
  headGrad.addColorStop(1, '#b97a35');
  ctx.fillStyle = headGrad;
  roundRect(ctx, pxP - headW / 2, yH - headH / 2, headW, headH, 4);
  ctx.fill();
  ctx.strokeStyle = C.amberDark;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = 'rgba(20,16,10,.55)';
  ctx.fillRect(pxP - headW / 2 + 3, yH - 2, headW - 6, 4);

  // Live x readout beside the moving head (haloed so it stays legible over rails).
  haloText(`x=${fmt(st.x, 3)}`, pxP + headW / 2 + 7, yH + fsS * 0.35, C.amber, 'left');

  // ---- Generator + battery instrument (top-right corner, own zone) ----
  const genW = W * 0.15, genH = H * 0.115;
  const gx = W * 0.86 - genW / 2;
  const gy = H * 0.095;
  ctx.fillStyle = C.panel;
  roundRect(ctx, gx, gy, genW, genH, 8); ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = C.violet;
  const lx = gx + genW * 0.24, ly = gy + genH * 0.5;
  ctx.beginPath();
  ctx.moveTo(lx + 4, ly - 11); ctx.lineTo(lx - 5, ly + 2); ctx.lineTo(lx + 1, ly + 2);
  ctx.lineTo(lx - 4, ly + 12); ctx.lineTo(lx + 7, ly - 3); ctx.lineTo(lx + 1, ly - 3);
  ctx.closePath(); ctx.fill();
  const bX = gx + genW * 0.52, bY = gy + genH * 0.30, bW = genW * 0.40, bH = genH * 0.42;
  ctx.strokeStyle = C.soft; ctx.lineWidth = 1.6;
  roundRect(ctx, bX, bY, bW, bH, 3); ctx.stroke();
  ctx.fillStyle = C.soft; ctx.fillRect(bX + bW, bY + bH * 0.32, 3, bH * 0.36);
  const ratio = Math.max(0, Math.min(1, balance / GATE.elecCost));
  ctx.fillStyle = balance >= GATE.elecCost ? C.green : C.amber;
  if (ratio > 0) { roundRect(ctx, bX + 2, bY + 2, Math.max(0, (bW - 4) * ratio), bH - 4, 2); ctx.fill(); }
  ctx.font = font(fsS, 800);
  ctx.fillStyle = balance >= GATE.elecCost ? C.green : C.soft;
  ctx.textAlign = 'center';
  ctx.fillText(`电池余额 ${fmt(balance, 2)}`, gx + genW / 2, gy + genH + fsS + 4);
  ctx.textAlign = 'left';

  // ---- Passage map: cabin, two doors, two distinct exits, one player ----
  const zy = H * 0.45;
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(W * 0.02, zy); ctx.lineTo(W * 0.98, zy); ctx.stroke();

  const cab = { x: W * 0.035, y: H * 0.50, w: W * 0.19, h: H * 0.42 };
  ctx.fillStyle = C.panel;
  roundRect(ctx, cab.x, cab.y, cab.w, cab.h, 10); ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.font = font(fsL, 800);
  ctx.fillStyle = C.text;
  ctx.textAlign = 'center';
  ctx.fillText('起舱', cab.x + cab.w / 2, cab.y + fsL + 7);
  ctx.font = font(fsS, 600);
  ctx.fillStyle = C.soft;
  ctx.fillText('玩家只有一件', cab.x + cab.w / 2, cab.y + cab.h - 9);

  const laneM = H * 0.62;
  const laneE = H * 0.88;
  const trackX0 = W * 0.245;
  const trackX1 = W * 0.985;
  const doorX = W * 0.35;
  const exitX = W * 0.925;

  const drawLane = (laneY, color, doorName, exitName, cond, open, posHere, arriveTick) => {
    ctx.fillStyle = C.panel2;
    roundRect(ctx, trackX0, laneY - 13, trackX1 - trackX0, 26, 8); ctx.fill();
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.strokeStyle = C.rail; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(trackX0 + 6, laneY - 8); ctx.lineTo(trackX1 - 6, laneY - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(trackX0 + 6, laneY + 8); ctx.lineTo(trackX1 - 6, laneY + 8); ctx.stroke();

    if (posHere) {
      ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(cab.x + cab.w / 2, H * 0.75);
      ctx.lineTo(doorX, laneY);
      ctx.lineTo(exitX, laneY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Real visible exit corridor mouth with its own name.
    const exW = W * 0.125, exH = 30;
    ctx.fillStyle = posHere ? 'rgba(127,208,138,.16)' : C.panel;
    roundRect(ctx, exitX - exW / 2, laneY - exH / 2, exW, exH, 7); ctx.fill();
    ctx.strokeStyle = posHere ? C.green : C.line; ctx.lineWidth = posHere ? 2 : 1.3; ctx.stroke();
    ctx.font = font(fsS, 800);
    ctx.fillStyle = posHere ? C.green : C.soft;
    ctx.textAlign = 'center';
    ctx.fillText(exitName, exitX, laneY - 2);
    ctx.font = font(Math.max(7, fsS - 1), 700);
    ctx.fillText(posHere ? `第${arriveTick}钟到达` : '真实出口', exitX, laneY + 10);

    // Door across the lane (rising mechanical gate / energy electric barrier).
    const gateW = Math.max(16, W * 0.026);
    const gateH = Math.max(26, H * 0.115);
    const nameY = laneY - gateH / 2 - 10;
    if (open) {
      if (doorName === '机械门') {
        // Green doorway frame; amber gate lifted into the top of the opening
        // and caught by a green pawl latch (the latch keeps it open).
        ctx.strokeStyle = C.green; ctx.lineWidth = 2.5;
        roundRect(ctx, doorX - gateW / 2 - 3, laneY - gateH / 2 - 4, gateW + 6, gateH + 8, 5); ctx.stroke();
        const raisedH = gateH * 0.52;
        const raisedY = laneY - gateH / 2 + 2;
        ctx.fillStyle = C.amber;
        roundRect(ctx, doorX - gateW / 2, raisedY, gateW, raisedH, 3); ctx.fill();
        ctx.strokeStyle = C.amberDark; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = C.green;
        const pwX = doorX + gateW / 2 + 5, pwY = raisedY + raisedH * 0.5;
        ctx.beginPath(); ctx.moveTo(pwX - 2, pwY - 6); ctx.lineTo(pwX + 8, pwY); ctx.lineTo(pwX - 2, pwY + 6); ctx.closePath(); ctx.fill();
      } else {
        // Retracted energy barrier: dashed cyan frame with a green approval mark.
        ctx.strokeStyle = C.blue; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.8;
        roundRect(ctx, doorX - gateW / 2, laneY - gateH / 2, gateW, gateH, 4); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = C.green; ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(doorX - 4, laneY + 2); ctx.lineTo(doorX - 1, laneY + 6); ctx.lineTo(doorX + 6, laneY - 4);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.9;
      roundRect(ctx, doorX - gateW / 2, laneY - gateH / 2, gateW, gateH, 4); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(10,14,20,.6)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.strokeStyle = '#10161d'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(doorX, laneY - 2, 4, Math.PI, 0); ctx.stroke();
      ctx.fillStyle = '#10161d';
      roundRect(ctx, doorX - 5, laneY - 2, 10, 8, 2); ctx.fill();
    }
    // Door name at one fixed height; the state-aware condition line below
    // carries latch / one-time deduction facts.
    ctx.font = font(fs, 800);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(doorName, doorX, nameY);
    ctx.font = font(fsS - 1, 600);
    ctx.fillStyle = C.soft;
    ctx.fillText(cond, doorX, laneY + gateH / 2 + 13);
    ctx.textAlign = 'left';
  };

  const mechHere = st.player.pos === 'mech';
  const elecHere = st.player.pos === 'elec';
  drawLane(laneM, C.amber, '机械门', '机械出口',
    st.doors.mech ? '棘爪已保持 · 活塞回落门仍开' : '当前 x≥2.75 才开',
    st.doors.mech, mechHere, st.player.arriveTick);
  drawLane(laneE, C.blue, '电门', '电出口',
    st.doors.elec ? '已真扣 2.7 · 不可再扣' : '余额≥2.7 开 · 扣2.7',
    st.doors.elec, elecHere, st.player.arriveTick);

  // The single player piece: cabin unless it really passed a door.
  const pr = Math.max(7, W * 0.020);
  if (st.player.pos === 'cabin') {
    drawPlayer(ctx, cab.x + cab.w / 2, H * 0.72, pr, C.amber);
  } else if (mechHere) {
    drawPlayer(ctx, exitX, laneM - 2, pr, C.green);
  } else if (elecHere) {
    drawPlayer(ctx, exitX, laneE - 2, pr, C.green);
  }

  // Verdict banner
  if (mounted && st.player.pos !== 'cabin') {
    const won = isWon(st);
    const name = mechHere ? '机械出口' : '电出口';
    const text = won
      ? `通行成功 · ${name} 第 ${st.player.arriveTick} 钟到达 · 内闸2.4已达`
      : `已进${name} · 但真实摆程未到内闸2.4，未胜`;
    pill(ctx, W * 0.52, H * 0.475, text, won ? C.green : C.red, 'rgba(16,22,29,.92)', fsS);
  } else if (!mounted) {
    ctx.font = font(fsL, 800);
    ctx.fillStyle = C.soft;
    ctx.textAlign = 'center';
    ctx.fillText('先在上方原工作台装 Hard cap，四次 Feed 1、九次 Wait，Export run 后在此载入原档', W / 2, H * 0.40);
  }

  canvas.setAttribute('aria-label', mounted
    ? `活塞局第 ${st.t} 钟，c=${st.c}，活塞 x=${fmt(st.x)}、v=${fmt(st.v)}，发电累计 ${fmt(st.generated)}，余额 ${fmt(balance)}，机械门${st.doors.mech ? '已开' : '未开'}，电门${st.doors.elec ? '已开' : '未开'}，玩家在${st.player.pos === 'cabin' ? '起舱' : st.player.pos === 'mech' ? '机械走廊' : '电走廊'}。`
    : '活塞发电通行场景：尚未载入原档。');
}
