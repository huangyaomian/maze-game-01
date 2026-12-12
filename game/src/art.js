// art.js — all of the garden is drawn with canvas paths: layered hedge
// foliage, worn stone slabs, flower beds, the exit gazebo, the cartographer
// and her bees. No images; per-tile hashes keep decoration stable.
(function (global) {
  'use strict';
  const R = global.DC.rng;
  const hash = R.tileHash;

  const FLOWER_COLORS = ['#f6a8c1', '#f9d976', '#ffffff', '#c39bd3', '#f1948a', '#f5b7d0'];
  const GREENS = ['#2e5d33', '#356b3a', '#3f7d42', '#4c8f4a', '#5da653'];

  function circle(ctx, x, y, r) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  function ellipse(ctx, x, y, rx, ry, rot) {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot || 0, 0, Math.PI * 2);
    ctx.fill();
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

  // ---- ground -------------------------------------------------------------
  // One worn stone slab: warm base varied by hash, bevel light, moss, cracks.
  function drawStoneSlab(ctx, px, py, s, tx, ty) {
    const h = hash(tx, ty, 3);
    const warm = 0.92 + h * 0.16;
    const rC = Math.round(226 * warm), gC = Math.round(204 * warm), bC = Math.round(160 * warm);
    ctx.fillStyle = 'rgb(' + rC + ',' + gC + ',' + bC + ')';
    ctx.fillRect(px, py, s + 1, s + 1);
    // bevel: light top-left, shade bottom-right
    ctx.fillStyle = 'rgba(255,250,230,0.35)';
    ctx.fillRect(px, py, s + 1, Math.max(1, s * 0.07));
    ctx.fillRect(px, py, Math.max(1, s * 0.07), s + 1);
    ctx.fillStyle = 'rgba(120,95,60,0.28)';
    ctx.fillRect(px, py + s - Math.max(1, s * 0.08), s + 1, Math.max(1, s * 0.08));
    ctx.fillRect(px + s - Math.max(1, s * 0.08), py, Math.max(1, s * 0.08), s + 1);
    // speckles + moss in the joints
    for (let i = 0; i < 4; i++) {
      const hx = hash(tx, ty, 10 + i), hy = hash(tx, ty, 20 + i);
      ctx.fillStyle = i < 2 ? 'rgba(110,140,80,0.35)' : 'rgba(150,125,90,0.35)';
      circle(ctx, px + hx * s, py + hy * s, Math.max(0.8, s * 0.035));
    }
    if (h > 0.82) { // a hairline crack
      ctx.strokeStyle = 'rgba(110,88,60,0.45)';
      ctx.lineWidth = Math.max(1, s * 0.03);
      ctx.beginPath();
      ctx.moveTo(px + s * 0.2, py + s * 0.75);
      ctx.lineTo(px + s * 0.45, py + s * 0.5);
      ctx.lineTo(px + s * 0.72, py + s * 0.58);
      ctx.stroke();
    }
    if (hash(tx, ty, 31) > 0.9) { // fallen petals
      ctx.fillStyle = 'rgba(246,168,193,0.8)';
      ellipse(ctx, px + s * 0.3, py + s * 0.65, s * 0.09, s * 0.05, 0.6);
      ellipse(ctx, px + s * 0.62, py + s * 0.38, s * 0.08, s * 0.045, -0.4);
    }
  }

  // Soft hedge shadow spilling onto the path (drawn after slabs).
  function drawHedgeShadow(ctx, px, py, s) {
    ctx.fillStyle = 'rgba(38,66,38,0.30)';
    roundRect(ctx, px + s * 0.14, py + s * 0.30, s * 0.98, s * 0.92, s * 0.34);
    ctx.fill();
    ctx.fillStyle = 'rgba(38,66,38,0.18)';
    roundRect(ctx, px + s * 0.26, py + s * 0.46, s * 0.98, s * 0.86, s * 0.38);
    ctx.fill();
  }

  // One hedge tile: a dark body, overlapping foliage puffs lit from the
  // upper-left (dawn), leaf speckles and the odd blossom.
  function drawHedge(ctx, px, py, s, tx, ty, neighbours) {
    const cx = px + s / 2, cy = py + s / 2;
    ctx.fillStyle = '#274d2c';
    roundRect(ctx, px - s * 0.06, py - s * 0.06, s * 1.12, s * 1.12, s * 0.30);
    ctx.fill();
    const puffs = [
      [0, 0, 0.46], [-0.26, -0.14, 0.34], [0.26, -0.16, 0.35],
      [-0.24, 0.22, 0.33], [0.25, 0.2, 0.34], [0, -0.3, 0.33], [0, 0.3, 0.32],
    ];
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      const h = hash(tx, ty, 40 + i);
      const grad = ctx.createRadialGradient(
        cx + p[0] * s - s * 0.12, cy + p[1] * s - s * 0.14, s * 0.04,
        cx + p[0] * s, cy + p[1] * s, s * p[2]);
      grad.addColorStop(0, GREENS[4]);
      grad.addColorStop(0.55, GREENS[2 + (h > 0.5 ? 1 : 0)]);
      grad.addColorStop(1, GREENS[0]);
      ctx.fillStyle = grad;
      circle(ctx, cx + p[0] * s, cy + p[1] * s, s * p[2] * (0.92 + h * 0.16));
    }
    // leaf speckles catching the light
    for (let i = 0; i < 7; i++) {
      const hx = hash(tx, ty, 60 + i), hy = hash(tx, ty, 70 + i);
      ctx.fillStyle = i % 3 ? 'rgba(190,230,160,0.5)' : 'rgba(255,246,200,0.55)';
      ellipse(ctx, px + (0.14 + hx * 0.72) * s, py + (0.12 + hy * 0.66) * s,
        Math.max(1, s * 0.045), Math.max(0.7, s * 0.028), hx * 3);
    }
    // blossoms sprinkled through the hedge
    const blossom = hash(tx, ty, 81);
    if (blossom > 0.55) {
      const n = blossom > 0.85 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const fx = px + (0.2 + hash(tx, ty, 90 + i) * 0.6) * s;
        const fy = py + (0.18 + hash(tx, ty, 95 + i) * 0.55) * s;
        drawFlower(ctx, fx, fy, s * 0.085,
          FLOWER_COLORS[Math.floor(hash(tx, ty, 99 + i) * FLOWER_COLORS.length)]);
      }
    }
    // a tree rises from some interior hedges
    if (neighbours && neighbours.all && hash(tx, ty, 111) > 0.86) {
      drawTree(ctx, cx, cy - s * 0.1, s * 0.95, tx, ty);
    }
  }

  function drawFlower(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      circle(ctx, x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85, r * 0.72);
    }
    ctx.fillStyle = '#f7c948';
    circle(ctx, x, y, r * 0.55);
  }

  function drawTree(ctx, x, y, s, tx, ty) {
    ctx.fillStyle = 'rgba(30,50,30,0.35)';
    ellipse(ctx, x + s * 0.16, y + s * 0.42, s * 0.42, s * 0.16, 0);
    ctx.fillStyle = '#6d4c2f';
    ctx.fillRect(x - s * 0.05, y + s * 0.05, s * 0.1, s * 0.38);
    const blobs = [[0, -0.28, 0.46], [-0.3, -0.05, 0.34], [0.3, -0.06, 0.35], [0, 0.02, 0.38]];
    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      const grad = ctx.createRadialGradient(
        x + b[0] * s - s * 0.14, y + b[1] * s - s * 0.16, s * 0.05,
        x + b[0] * s, y + b[1] * s, s * b[2]);
      grad.addColorStop(0, '#7fb069');
      grad.addColorStop(0.6, '#4c8f4a');
      grad.addColorStop(1, '#2e5d33');
      ctx.fillStyle = grad;
      circle(ctx, x + b[0] * s, y + b[1] * s, s * b[2] * (0.92 + hash(tx, ty, 120 + i) * 0.15));
    }
    for (let i = 0; i < 4; i++) { // fruit / blossom dots
      ctx.fillStyle = i % 2 ? '#f6a8c1' : '#f9d976';
      circle(ctx, x + (hash(tx, ty, 130 + i) - 0.5) * s * 0.8,
        y - s * 0.15 + (hash(tx, ty, 135 + i) - 0.5) * s * 0.6, Math.max(1.2, s * 0.045));
    }
  }

  // ---- set pieces ---------------------------------------------------------
  // The exit: a white gazebo with a terracotta dome and a rose gate.
  // `open` 0..1 animates the gate swinging wide; `t` drives the glow.
  function drawGazebo(ctx, cx, cy, s, open, t) {
    const glow = ctx.createRadialGradient(cx, cy, s * 0.1, cx, cy, s * 2.1);
    glow.addColorStop(0, 'rgba(255,214,120,' + (0.34 + 0.1 * Math.sin(t * 2.4)) + ')');
    glow.addColorStop(1, 'rgba(255,214,120,0)');
    ctx.fillStyle = glow;
    circle(ctx, cx, cy, s * 2.1);
    // plinth
    ctx.fillStyle = '#e8dcc0';
    ellipse(ctx, cx, cy + s * 0.42, s * 0.62, s * 0.22, 0);
    ctx.fillStyle = '#d9c9a3';
    ellipse(ctx, cx, cy + s * 0.38, s * 0.58, s * 0.2, 0);
    // pillars
    ctx.fillStyle = '#fdf8ec';
    for (const side of [-1, 1]) {
      ctx.fillRect(cx + side * s * 0.42 - s * 0.055, cy - s * 0.34, s * 0.11, s * 0.72);
      ctx.fillStyle = '#e5d9bd';
      ctx.fillRect(cx + side * s * 0.42 + s * 0.02, cy - s * 0.34, s * 0.035, s * 0.72);
      ctx.fillStyle = '#fdf8ec';
    }
    // arch of light inside
    const arch = ctx.createLinearGradient(cx, cy - s * 0.4, cx, cy + s * 0.4);
    arch.addColorStop(0, 'rgba(255,240,190,0.95)');
    arch.addColorStop(1, 'rgba(255,196,110,0.75)');
    ctx.fillStyle = arch;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.34, cy + s * 0.38);
    ctx.lineTo(cx - s * 0.34, cy - s * 0.05);
    ctx.arc(cx, cy - s * 0.05, s * 0.34, Math.PI, 0);
    ctx.lineTo(cx + s * 0.34, cy + s * 0.38);
    ctx.closePath(); ctx.fill();
    // rose gate: two leafy doors that part as `open` grows
    for (const side of [-1, 1]) {
      const gx = cx + side * (s * 0.17 + open * s * 0.3);
      ctx.fillStyle = '#356b3a';
      roundRect(ctx, gx - s * 0.17, cy - s * 0.3, s * 0.34, s * 0.68, s * 0.14);
      ctx.fill();
      ctx.fillStyle = '#4c8f4a';
      circle(ctx, gx - s * 0.06, cy - s * 0.14, s * 0.13);
      circle(ctx, gx + s * 0.07, cy + s * 0.08, s * 0.12);
      drawFlower(ctx, gx - s * 0.07, cy - s * 0.16, s * 0.07, '#e75480');
      drawFlower(ctx, gx + s * 0.08, cy + s * 0.02, s * 0.06, '#f6a8c1');
      drawFlower(ctx, gx - s * 0.02, cy + s * 0.22, s * 0.055, '#ffffff');
    }
    // dome roof + finial
    const dome = ctx.createLinearGradient(cx - s * 0.6, cy - s * 0.9, cx + s * 0.6, cy - s * 0.3);
    dome.addColorStop(0, '#e08a5a');
    dome.addColorStop(0.55, '#c96f4a');
    dome.addColorStop(1, '#a8542f');
    ctx.fillStyle = dome;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.62, cy - s * 0.34);
    ctx.quadraticCurveTo(cx - s * 0.5, cy - s * 0.92, cx, cy - s * 0.98);
    ctx.quadraticCurveTo(cx + s * 0.5, cy - s * 0.92, cx + s * 0.62, cy - s * 0.34);
    ctx.quadraticCurveTo(cx, cy - s * 0.2, cx - s * 0.62, cy - s * 0.34);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,60,35,0.5)';
    ctx.lineWidth = Math.max(1, s * 0.03);
    for (const f of [-0.36, -0.18, 0, 0.18, 0.36]) {
      ctx.beginPath();
      ctx.moveTo(cx + f * s, cy - s * 0.94 + Math.abs(f) * s * 0.35);
      ctx.quadraticCurveTo(cx + f * s * 1.5, cy - s * 0.6, cx + f * s * 1.65, cy - s * 0.32);
      ctx.stroke();
    }
    ctx.fillStyle = '#f7c948';
    circle(ctx, cx, cy - s * 1.02, s * 0.07);
    ctx.fillRect(cx - s * 0.015, cy - s * 1.14, s * 0.03, s * 0.12);
    // hanging sign
    ctx.fillStyle = '#7a5230';
    roundRect(ctx, cx - s * 0.3, cy - s * 0.52, s * 0.6, s * 0.2, s * 0.05);
    ctx.fill();
    ctx.fillStyle = '#ffe9b8';
    ctx.font = 'bold ' + Math.max(7, s * 0.15) + 'px Georgia, serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('EXIT', cx, cy - s * 0.415);
  }

  // A bubbling fountain: stepping in grants a burst of speed.
  function drawFountain(ctx, cx, cy, s, t) {
    ctx.fillStyle = 'rgba(38,66,38,0.3)';
    ellipse(ctx, cx + s * 0.08, cy + s * 0.3, s * 0.46, s * 0.18, 0);
    ctx.fillStyle = '#cfd8dc';
    ellipse(ctx, cx, cy + s * 0.16, s * 0.48, s * 0.3, 0);
    ctx.fillStyle = '#eceff1';
    ellipse(ctx, cx, cy + s * 0.1, s * 0.48, s * 0.3, 0);
    const water = ctx.createRadialGradient(cx - s * 0.1, cy, s * 0.05, cx, cy + s * 0.08, s * 0.42);
    water.addColorStop(0, '#b3e5fc');
    water.addColorStop(1, '#4fa3c4');
    ctx.fillStyle = water;
    ellipse(ctx, cx, cy + s * 0.08, s * 0.4, s * 0.24, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 3; i++) {
      const phase = ((t * 0.7 + i / 3) % 1 + 1) % 1;
      ctx.lineWidth = Math.max(1, s * 0.03 * (1 - phase));
      ctx.beginPath();
      ctx.ellipse(cx, cy + s * 0.08, s * 0.4 * phase, s * 0.24 * phase, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#eceff1';
    ctx.fillRect(cx - s * 0.05, cy - s * 0.34, s * 0.1, s * 0.42);
    ellipse(ctx, cx, cy - s * 0.34, s * 0.2, s * 0.09, 0);
    ctx.strokeStyle = 'rgba(179,229,252,0.9)';
    ctx.lineWidth = Math.max(1.2, s * 0.045);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.42);
      ctx.quadraticCurveTo(cx + side * s * 0.3, cy - s * 0.5, cx + side * s * 0.34, cy + s * 0.05);
      ctx.stroke();
    }
    ctx.fillStyle = '#b3e5fc';
    circle(ctx, cx, cy - s * 0.46, s * 0.06);
  }

  // ---- pickups ------------------------------------------------------------
  function drawFragment(ctx, cx, cy, s, t) {
    const bob = Math.sin(t * 2.6 + cx * 0.05) * s * 0.06;
    const y = cy + bob;
    const glow = ctx.createRadialGradient(cx, y, s * 0.05, cx, y, s * 0.62);
    glow.addColorStop(0, 'rgba(255,226,150,0.55)');
    glow.addColorStop(1, 'rgba(255,226,150,0)');
    ctx.fillStyle = glow; circle(ctx, cx, y, s * 0.62);
    ctx.fillStyle = 'rgba(60,45,25,0.3)';
    ellipse(ctx, cx, cy + s * 0.3, s * 0.26, s * 0.09, 0);
    ctx.save();
    ctx.translate(cx, y);
    ctx.rotate(Math.sin(t * 1.8 + cx * 0.03) * 0.1);
    // parchment sheet with rolled edges
    ctx.fillStyle = '#f3e2b3';
    roundRect(ctx, -s * 0.3, -s * 0.24, s * 0.6, s * 0.48, s * 0.06); ctx.fill();
    ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = Math.max(1, s * 0.035);
    roundRect(ctx, -s * 0.3, -s * 0.24, s * 0.6, s * 0.48, s * 0.06); ctx.stroke();
    ctx.fillStyle = '#e2c98d';
    roundRect(ctx, -s * 0.36, -s * 0.27, s * 0.12, s * 0.54, s * 0.06); ctx.fill();
    roundRect(ctx, s * 0.24, -s * 0.27, s * 0.12, s * 0.54, s * 0.06); ctx.fill();
    // inked route squiggle + X marks the spot
    ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = Math.max(1.2, s * 0.045);
    ctx.beginPath();
    ctx.moveTo(-s * 0.18, s * 0.14);
    ctx.quadraticCurveTo(-s * 0.05, -s * 0.12, s * 0.06, s * 0.02);
    ctx.quadraticCurveTo(s * 0.12, s * 0.1, s * 0.17, -s * 0.08);
    ctx.stroke();
    ctx.strokeStyle = '#c0392b';
    ctx.beginPath();
    ctx.moveTo(s * 0.12, -s * 0.14); ctx.lineTo(s * 0.22, -s * 0.04);
    ctx.moveTo(s * 0.22, -s * 0.14); ctx.lineTo(s * 0.12, -s * 0.04);
    ctx.stroke();
    ctx.restore();
  }

  function drawKey(ctx, cx, cy, s, t) {
    const bob = Math.sin(t * 3 + 1.3) * s * 0.07;
    const y = cy + bob;
    const glow = ctx.createRadialGradient(cx, y, s * 0.05, cx, y, s * 0.66);
    glow.addColorStop(0, 'rgba(255,215,90,0.6)');
    glow.addColorStop(1, 'rgba(255,215,90,0)');
    ctx.fillStyle = glow; circle(ctx, cx, y, s * 0.66);
    ctx.fillStyle = 'rgba(60,45,25,0.3)';
    ellipse(ctx, cx, cy + s * 0.32, s * 0.24, s * 0.08, 0);
    ctx.save();
    ctx.translate(cx, y);
    ctx.rotate(-0.6 + Math.sin(t * 2) * 0.12);
    ctx.strokeStyle = '#d9a521'; ctx.lineWidth = s * 0.11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(-s * 0.2, 0, s * 0.16, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-s * 0.05, 0); ctx.lineTo(s * 0.34, 0); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s * 0.2, 0); ctx.lineTo(s * 0.2, s * 0.16);
    ctx.moveTo(s * 0.34, 0); ctx.lineTo(s * 0.34, s * 0.2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,180,0.9)'; ctx.lineWidth = s * 0.04;
    ctx.beginPath(); ctx.arc(-s * 0.2, 0, s * 0.16, Math.PI * 0.9, Math.PI * 1.7); ctx.stroke();
    ctx.restore();
  }

  function drawInkPot(ctx, cx, cy, s, t) {
    const bob = Math.sin(t * 2.4 + 2.1) * s * 0.05;
    const y = cy + bob;
    const glow = ctx.createRadialGradient(cx, y, s * 0.05, cx, y, s * 0.56);
    glow.addColorStop(0, 'rgba(120,170,255,0.5)');
    glow.addColorStop(1, 'rgba(120,170,255,0)');
    ctx.fillStyle = glow; circle(ctx, cx, y, s * 0.56);
    ctx.fillStyle = 'rgba(60,45,25,0.3)';
    ellipse(ctx, cx, cy + s * 0.3, s * 0.22, s * 0.08, 0);
    ctx.fillStyle = '#2c4a7c';
    roundRect(ctx, cx - s * 0.2, y - s * 0.08, s * 0.4, s * 0.36, s * 0.1); ctx.fill();
    ctx.fillStyle = '#3d639e';
    roundRect(ctx, cx - s * 0.2, y - s * 0.08, s * 0.16, s * 0.36, s * 0.08); ctx.fill();
    ctx.fillStyle = '#1b2f4f';
    ellipse(ctx, cx, y - s * 0.08, s * 0.15, s * 0.07, 0);
    ctx.fillStyle = '#101c30';
    ellipse(ctx, cx, y - s * 0.09, s * 0.11, s * 0.05, 0);
    // quill
    ctx.strokeStyle = '#f5f0e0'; ctx.lineWidth = Math.max(1.4, s * 0.05); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.02, y - s * 0.1);
    ctx.quadraticCurveTo(cx + s * 0.3, y - s * 0.42, cx + s * 0.42, y - s * 0.5);
    ctx.stroke();
    ctx.fillStyle = 'rgba(245,240,224,0.9)';
    ellipse(ctx, cx + s * 0.3, y - s * 0.4, s * 0.16, s * 0.06, -0.7);
  }

  function drawChest(ctx, cx, cy, s, t, opened) {
    ctx.fillStyle = 'rgba(60,45,25,0.32)';
    ellipse(ctx, cx, cy + s * 0.3, s * 0.36, s * 0.11, 0);
    if (!opened) {
      const glow = ctx.createRadialGradient(cx, cy, s * 0.05, cx, cy, s * 0.7);
      glow.addColorStop(0, 'rgba(255,215,120,' + (0.3 + 0.12 * Math.sin(t * 3)) + ')');
      glow.addColorStop(1, 'rgba(255,215,120,0)');
      ctx.fillStyle = glow; circle(ctx, cx, cy, s * 0.7);
    }
    ctx.fillStyle = '#8a5a33';
    roundRect(ctx, cx - s * 0.34, cy - s * 0.05, s * 0.68, s * 0.36, s * 0.05); ctx.fill();
    ctx.fillStyle = opened ? '#6d4525' : '#a06a3c';
    ctx.beginPath();
    if (opened) {
      ctx.moveTo(cx - s * 0.34, cy - s * 0.05);
      ctx.quadraticCurveTo(cx - s * 0.5, cy - s * 0.5, cx - s * 0.12, cy - s * 0.52);
      ctx.lineTo(cx - s * 0.05, cy - s * 0.2);
      ctx.lineTo(cx - s * 0.2, cy - s * 0.05);
    } else {
      ctx.moveTo(cx - s * 0.34, cy - s * 0.05);
      ctx.quadraticCurveTo(cx, cy - s * 0.48, cx + s * 0.34, cy - s * 0.05);
    }
    ctx.closePath(); ctx.fill();
    if (opened) { // gold inside
      ctx.fillStyle = '#f7c948';
      ellipse(ctx, cx + s * 0.05, cy - s * 0.06, s * 0.26, s * 0.09, 0);
      ctx.fillStyle = '#ffe082';
      circle(ctx, cx - s * 0.08, cy - s * 0.1, s * 0.06);
      circle(ctx, cx + s * 0.14, cy - s * 0.11, s * 0.05);
    }
    ctx.fillStyle = '#d9a521';
    ctx.fillRect(cx - s * 0.05, cy - s * 0.14, s * 0.1, s * 0.24);
    circle(ctx, cx, cy - s * 0.02, s * 0.055);
    ctx.fillStyle = 'rgba(90,58,30,0.6)';
    ctx.fillRect(cx - s * 0.34, cy + s * 0.12, s * 0.68, s * 0.045);
  }

  // ---- characters ---------------------------------------------------------
  // The cartographer: teal cloak, straw hat, coral scarf, map satchel.
  // `walk` is a phase in radians; `facing` is -1 or 1.
  function drawCartographer(ctx, cx, cy, s, facing, walk, moving, stunT) {
    const bob = moving ? Math.abs(Math.sin(walk)) * s * 0.07 : Math.sin(walk * 0.4) * s * 0.015;
    const y = cy - bob;
    ctx.fillStyle = 'rgba(40,55,35,0.35)';
    ellipse(ctx, cx, cy + s * 0.42, s * 0.3, s * 0.11, 0);
    ctx.save();
    ctx.translate(cx, y);
    ctx.scale(facing, 1);
    if (stunT > 0) ctx.rotate(Math.sin(stunT * 30) * 0.08);
    const swing = moving ? Math.sin(walk) : 0;
    // boots
    ctx.fillStyle = '#5d4037';
    ellipse(ctx, swing * s * 0.16 - s * 0.08, s * 0.4, s * 0.11, s * 0.06, 0);
    ellipse(ctx, -swing * s * 0.16 + s * 0.08, s * 0.4, s * 0.11, s * 0.06, 0);
    // cloak
    const cloak = ctx.createLinearGradient(0, -s * 0.3, 0, s * 0.42);
    cloak.addColorStop(0, '#2a9d8f');
    cloak.addColorStop(1, '#1d6f65');
    ctx.fillStyle = cloak;
    ctx.beginPath();
    ctx.moveTo(-s * 0.1, -s * 0.28);
    ctx.quadraticCurveTo(-s * 0.34, s * 0.1, -s * 0.3 + swing * s * 0.05, s * 0.4);
    ctx.quadraticCurveTo(0, s * 0.48, s * 0.3 - swing * s * 0.05, s * 0.4);
    ctx.quadraticCurveTo(s * 0.34, s * 0.1, s * 0.1, -s * 0.28);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.moveTo(-s * 0.05, -s * 0.26);
    ctx.quadraticCurveTo(-s * 0.2, s * 0.12, -s * 0.16, s * 0.38);
    ctx.lineTo(-s * 0.02, s * 0.4);
    ctx.quadraticCurveTo(-s * 0.06, s * 0.1, s * 0.03, -s * 0.26);
    ctx.closePath(); ctx.fill();
    // satchel with a rolled map
    ctx.fillStyle = '#a06a3c';
    roundRect(ctx, -s * 0.36, s * 0.02, s * 0.24, s * 0.26, s * 0.05); ctx.fill();
    ctx.fillStyle = '#8a5a33';
    roundRect(ctx, -s * 0.36, s * 0.02, s * 0.24, s * 0.1, s * 0.05); ctx.fill();
    ctx.save();
    ctx.translate(-s * 0.3, -s * 0.04); ctx.rotate(0.5);
    ctx.fillStyle = '#f3e2b3';
    roundRect(ctx, -s * 0.05, -s * 0.2, s * 0.1, s * 0.24, s * 0.04); ctx.fill();
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(-s * 0.05, -s * 0.06, s * 0.1, s * 0.05);
    ctx.restore();
    // arm swinging, holding a compass
    ctx.strokeStyle = '#1d6f65'; ctx.lineWidth = s * 0.13; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s * 0.16, -s * 0.12);
    ctx.lineTo(s * 0.3 + swing * s * 0.1, s * 0.14);
    ctx.stroke();
    ctx.fillStyle = '#f2c49b';
    circle(ctx, s * 0.31 + swing * s * 0.1, s * 0.16, s * 0.075);
    ctx.fillStyle = '#d9a521';
    circle(ctx, s * 0.36 + swing * s * 0.1, s * 0.2, s * 0.07);
    ctx.fillStyle = '#fdf6e0';
    circle(ctx, s * 0.36 + swing * s * 0.1, s * 0.2, s * 0.045);
    // scarf
    ctx.fillStyle = '#e76f51';
    ellipse(ctx, 0, -s * 0.26, s * 0.17, s * 0.09, 0);
    ctx.beginPath();
    ctx.moveTo(-s * 0.12, -s * 0.24);
    ctx.quadraticCurveTo(-s * 0.3 - swing * s * 0.06, -s * 0.05, -s * 0.24, s * 0.12);
    ctx.lineTo(-s * 0.1, s * 0.06);
    ctx.closePath(); ctx.fill();
    // head
    ctx.fillStyle = '#f2c49b';
    circle(ctx, s * 0.02, -s * 0.42, s * 0.19);
    ctx.fillStyle = '#6d4c2f'; // hair under the hat
    ctx.beginPath();
    ctx.arc(s * 0.02, -s * 0.44, s * 0.19, Math.PI * 0.95, Math.PI * 1.95);
    ctx.quadraticCurveTo(-s * 0.16, -s * 0.2, -s * 0.1, -s * 0.28);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#33302a'; // eye + smile
    circle(ctx, s * 0.12, -s * 0.42, Math.max(1.1, s * 0.028));
    ctx.strokeStyle = '#a85f3d'; ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.beginPath(); ctx.arc(s * 0.1, -s * 0.36, s * 0.06, 0.15, Math.PI * 0.75); ctx.stroke();
    ctx.fillStyle = 'rgba(244,140,140,0.55)';
    circle(ctx, s * 0.16, -s * 0.35, s * 0.045);
    // straw hat
    ctx.fillStyle = '#e9c46a';
    ellipse(ctx, s * 0.02, -s * 0.56, s * 0.34, s * 0.1, -0.06);
    ctx.fillStyle = '#f4d58a';
    ctx.beginPath();
    ctx.ellipse(s * 0.02, -s * 0.56, s * 0.2, s * 0.16, 0, Math.PI, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2a9d8f';
    ctx.fillRect(-s * 0.18, -s * 0.6, s * 0.4, s * 0.055);
    drawFlower(ctx, s * 0.2, -s * 0.6, s * 0.055, '#f6a8c1');
    ctx.restore();
    if (stunT > 0) { // dizzy stars
      ctx.fillStyle = '#f7c948';
      for (let i = 0; i < 3; i++) {
        const a = stunT * 6 + (i / 3) * Math.PI * 2;
        drawStar(ctx, cx + Math.cos(a) * s * 0.34, cy - s * 0.78 + Math.sin(a) * s * 0.08, s * 0.09);
      }
    }
  }

  function drawStar(ctx, x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
      const rad = i % 2 ? r * 0.45 : r;
      const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }

  // A patrol bee: striped, wing-blurred, mildly offended.
  function drawBee(ctx, cx, cy, s, facing, t, phase) {
    const hover = Math.sin(t * 9 + phase) * s * 0.05;
    const y = cy - s * 0.28 + hover;
    ctx.fillStyle = 'rgba(40,55,35,0.28)';
    ellipse(ctx, cx, cy + s * 0.34, s * 0.2, s * 0.07, 0);
    ctx.save();
    ctx.translate(cx, y);
    ctx.scale(facing, 1);
    // wings
    const flap = Math.sin(t * 46 + phase) * 0.5;
    ctx.fillStyle = 'rgba(230,245,255,0.75)';
    ellipse(ctx, -s * 0.05, -s * 0.26, s * 0.24, s * 0.1, -0.7 + flap * 0.4);
    ellipse(ctx, s * 0.1, -s * 0.28, s * 0.2, s * 0.09, -0.35 - flap * 0.4);
    // body
    const body = ctx.createLinearGradient(0, -s * 0.22, 0, s * 0.22);
    body.addColorStop(0, '#ffd93d');
    body.addColorStop(1, '#e8a812');
    ctx.fillStyle = body;
    ellipse(ctx, 0, 0, s * 0.32, s * 0.24, 0);
    ctx.save();
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.32, s * 0.24, 0, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#3a3230';
    ctx.fillRect(-s * 0.2, -s * 0.26, s * 0.13, s * 0.52);
    ctx.fillRect(s * 0.02, -s * 0.26, s * 0.13, s * 0.52);
    ctx.restore();
    // stinger
    ctx.fillStyle = '#3a3230';
    ctx.beginPath();
    ctx.moveTo(-s * 0.3, -s * 0.06);
    ctx.lineTo(-s * 0.46, 0);
    ctx.lineTo(-s * 0.3, s * 0.06);
    ctx.closePath(); ctx.fill();
    // face
    ctx.fillStyle = '#33302a';
    circle(ctx, s * 0.2, -s * 0.05, Math.max(1.2, s * 0.04));
    ctx.strokeStyle = '#33302a'; ctx.lineWidth = Math.max(1.2, s * 0.04); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(s * 0.13, -s * 0.16); ctx.lineTo(s * 0.26, -s * 0.11); ctx.stroke();
    ctx.fillStyle = 'rgba(244,140,140,0.6)';
    circle(ctx, s * 0.24, s * 0.05, s * 0.05);
    // antennae
    ctx.strokeStyle = '#3a3230'; ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.beginPath();
    ctx.moveTo(s * 0.14, -s * 0.2);
    ctx.quadraticCurveTo(s * 0.2, -s * 0.36, s * 0.3, -s * 0.38);
    ctx.stroke();
    ctx.fillStyle = '#3a3230';
    circle(ctx, s * 0.31, -s * 0.38, s * 0.04);
    ctx.restore();
  }

  // ---- panels & buttons ---------------------------------------------------
  function drawParchmentPanel(ctx, x, y, w, h, alpha) {
    ctx.save();
    if (alpha != null) ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(43,32,18,0.35)';
    roundRect(ctx, x + 4, y + 6, w, h, 16); ctx.fill();
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#fdf3d8');
    grad.addColorStop(0.5, '#f7e8c3');
    grad.addColorStop(1, '#efdcb2');
    ctx.fillStyle = grad;
    roundRect(ctx, x, y, w, h, 16); ctx.fill();
    ctx.strokeStyle = '#a67c44'; ctx.lineWidth = 2.5;
    roundRect(ctx, x, y, w, h, 16); ctx.stroke();
    ctx.strokeStyle = 'rgba(166,124,68,0.55)'; ctx.lineWidth = 1.2;
    roundRect(ctx, x + 6, y + 6, w - 12, h - 12, 12); ctx.stroke();
    ctx.restore();
  }

  function drawButton(ctx, b, hover, t) {
    const grad = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
    if (b.primary) {
      grad.addColorStop(0, hover ? '#3aa655' : '#2f9250');
      grad.addColorStop(1, hover ? '#2a7d42' : '#24703a');
    } else if (b.selected) {
      grad.addColorStop(0, '#f7d774');
      grad.addColorStop(1, '#eab543');
    } else {
      grad.addColorStop(0, hover ? '#fff6dd' : '#f3e2b3');
      grad.addColorStop(1, hover ? '#f0dcab' : '#e6cf97');
    }
    ctx.fillStyle = 'rgba(43,32,18,0.3)';
    roundRect(ctx, b.x, b.y + 3, b.w, b.h, 10); ctx.fill();
    ctx.fillStyle = grad;
    roundRect(ctx, b.x, b.y, b.w, b.h, 10); ctx.fill();
    ctx.strokeStyle = b.primary ? '#1c5a2e' : '#a67c44';
    ctx.lineWidth = b.selected ? 2.6 : 1.6;
    roundRect(ctx, b.x, b.y, b.w, b.h, 10); ctx.stroke();
    ctx.fillStyle = b.primary ? '#ffffff' : '#5a4020';
    ctx.font = (b.primary ? 'bold ' : '') + (b.fontSize || 16) + 'px Georgia, serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
    if (b.primary && t != null) { // gentle sheen sweep
      ctx.save();
      roundRect(ctx, b.x, b.y, b.w, b.h, 10); ctx.clip();
      const sx = b.x + ((t * 0.14) % 1.6 - 0.3) * b.w;
      const sheen = ctx.createLinearGradient(sx - 30, b.y, sx + 30, b.y);
      sheen.addColorStop(0, 'rgba(255,255,255,0)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0.28)');
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.restore();
    }
  }

  global.DC = global.DC || {};
  global.DC.art = {
    circle, ellipse, roundRect, drawStoneSlab, drawHedgeShadow, drawHedge,
    drawFlower, drawTree, drawGazebo, drawFountain, drawFragment, drawKey,
    drawInkPot, drawChest, drawCartographer, drawBee, drawStar,
    drawParchmentPanel, drawButton, FLOWER_COLORS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
