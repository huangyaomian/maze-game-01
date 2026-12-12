// game.js — The Dawn Cartographer: a hedge-maze atlas adventure.
//
// You are a mapmaker let into the royal gardens at dawn. Chart each hedge
// maze by walking it (the parchment atlas fills in as you explore), gather
// the scattered map fragments and the brass key, dodge the patrol bees,
// sip from fountains for speed, and slip out through the rose gate of the
// exit gazebo. Three gardens, each larger and thornier than the last.
//
// Controls: WASD / arrow keys to walk, mouse click to chart a route,
// Shift to hurry, P pause, R restart, M mute, 1-3 pick a garden.
(function () {
  'use strict';
  const R = window.DC.rng;
  const MZ = window.DC.maze;
  const AU = window.DC.audio;
  const ART = window.DC.art;

  const W = 1280, H = 720;
  const MAZE_AREA = { x: 30, y: 30, w: 820, h: 660 };
  const PANEL = { x: 874, y: 30, w: 376, h: 660 };

  const LEVELS = [
    { name: 'Level 1 · Rose Court', cols: 13, rows: 10, fragments: 4, need: 3, bees: 1, par: 80, seed: 1201, braid: 0.16 },
    { name: 'Level 2 · Fountain Walk', cols: 17, rows: 13, fragments: 5, need: 4, bees: 2, par: 125, seed: 2402, braid: 0.13 },
    { name: 'Level 3 · The Grand Hedge', cols: 21, rows: 16, fragments: 6, need: 5, bees: 3, par: 180, seed: 3603, braid: 0.11 },
  ];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  // Screenshot mode: ?shot=start|play|map|end&seed=N renders a deterministic
  // mid-game state (a real simulated walk, not a mock-up) for the cover art.
  const params = new URLSearchParams(window.location.search);
  const SHOT = params.get('shot');
  const SHOT_SEED = parseInt(params.get('seed') || '7', 10) || 7;

  const G = {
    state: 'title',           // title | play | pause | win
    levelIndex: 0,
    level: null, maze: null,
    tile: 24, originX: 0, originY: 0,
    player: { x: 1.5, y: 1.5, facing: 1, walk: 0, moving: false, stun: 0, invuln: 0, boost: 0 },
    path: [], clickMark: null,
    bees: [], items: [],
    startTile: null, exitTile: null,
    explored: new Set(), exploredPaths: 0, totalPaths: 1,
    fragments: 0, hasKey: false, chestOpened: false, inkReveal: false, gateOpen: false, gateAnim: 0,
    time: 0, steps: 0, stings: 0, penalty: 0,
    lastTileKey: '', fountainCooldown: 0,
    toast: null, particles: [], shake: 0, stingFlash: 0,
    stars: 0, finalScore: 0, best: [0, 0, 0], earnedStars: [0, 0, 0],
    animT: 0, hover: null, mouse: { x: 0, y: 0 },
    staticLayer: document.createElement('canvas'),
  };
  G.staticLayer.width = W; G.staticLayer.height = H;

  const keys = {};
  let footstepTimer = 0, bumpTimer = 0, buzzTimer = 0;

  // ---- level construction -------------------------------------------------
  function loadLevel(index, seedOverride) {
    const level = LEVELS[index];
    G.levelIndex = index;
    G.level = level;
    const seed = seedOverride != null ? seedOverride : level.seed;
    G.maze = MZ.generateMaze(level.cols, level.rows, seed, level.braid);
    const maze = G.maze;
    G.tile = Math.floor(Math.min(MAZE_AREA.w / maze.W, MAZE_AREA.h / maze.H));
    G.originX = MAZE_AREA.x + (MAZE_AREA.w - G.tile * maze.W) / 2;
    G.originY = MAZE_AREA.y + (MAZE_AREA.h - G.tile * maze.H) / 2;
    G.startTile = MZ.cellTile(0, level.rows - 1);
    G.exitTile = MZ.cellTile(level.cols - 1, 0);
    G.totalPaths = MZ.pathTileCount(maze);

    // Distances with the rose gate shut: everything the player needs must
    // be reachable without passing through the locked gazebo tile (the
    // exit room can be a bridge to a far corner of the garden).
    const dist = MZ.distanceField(maze, G.startTile.x, G.startTile.y,
      new Set([keyOf(G.exitTile)]));
    const distAt = (t) => dist[t.y * maze.W + t.x];
    const rng = R.makeRng(seed * 31 + 7);
    const used = new Set([keyOf(G.startTile), keyOf(G.exitTile)]);
    const claim = (t) => { used.add(keyOf(t)); return t; };

    // Dead ends, farthest first: the best hiding places in the garden.
    const ends = MZ.deadEnds(maze)
      .filter((t) => !used.has(keyOf(t)) && distAt(t) >= 0)
      .sort((a, b) => distAt(b) - distAt(a));
    const farCells = [];
    for (let cy = 0; cy < level.rows; cy++) {
      for (let cx = 0; cx < level.cols; cx++) {
        const t = MZ.cellTile(cx, cy);
        if (!used.has(keyOf(t)) && distAt(t) >= 0) farCells.push(t);
      }
    }
    farCells.sort((a, b) => distAt(b) - distAt(a));

    G.items = [];
    // The brass key hides in the deepest dead end.
    if (ends.length) G.items.push({ kind: 'key', tile: claim(ends.shift()), taken: false });
    // Map fragments: dead ends first, then far rooms, kept apart.
    const fragTiles = [];
    const spaced = (t) => fragTiles.every((f) => Math.abs(f.x - t.x) + Math.abs(f.y - t.y) >= 6);
    for (const pool of [ends, farCells]) {
      for (const t of pool) {
        if (fragTiles.length >= level.fragments) break;
        if (used.has(keyOf(t)) || !spaced(t)) continue;
        fragTiles.push(claim(t));
      }
    }
    for (const t of fragTiles) G.items.push({ kind: 'fragment', tile: t, taken: false });
    // A treasure chest rewards one more wrong turn.
    const chestTile = ends.find((t) => !used.has(keyOf(t))) ||
      farCells.find((t) => !used.has(keyOf(t)));
    if (chestTile) G.items.push({ kind: 'chest', tile: claim(chestTile), taken: false });
    // Ink pots reveal the atlas around you.
    const inkCount = index === 0 ? 1 : 2;
    for (let i = 0; i < inkCount; i++) {
      const pool = farCells.filter((t) => !used.has(keyOf(t)));
      if (!pool.length) break;
      const t = pool[Math.floor(pool.length * (0.35 + rng() * 0.4))];
      G.items.push({ kind: 'ink', tile: claim(t), taken: false });
    }
    // Fountains sit on junctions near the middle of the garden.
    const junctions = farCells.filter((t) => {
      if (used.has(keyOf(t))) return false;
      let n = 0;
      for (const d of MZ.DIRS) if (MZ.isPath(maze, t.x + d.dx, t.y + d.dy)) n++;
      const mid = Math.abs(t.x - maze.W / 2) + Math.abs(t.y - maze.H / 2);
      return n >= 3 && mid < maze.W * 0.45;
    });
    const fountainCount = index === 2 ? 2 : 1;
    for (let i = 0; i < fountainCount && junctions.length; i++) {
      const t = junctions.splice(Math.floor(rng() * junctions.length), 1)[0];
      G.items.push({ kind: 'fountain', tile: claim(t), taken: false });
    }

    // Patrol bees start far from the entrance.
    G.bees = [];
    const beeRng = R.makeRng(seed * 17 + 3);
    const beeSpawns = farCells.filter((t) => distAt(t) > maze.W * 0.7);
    for (let i = 0; i < level.bees && beeSpawns.length; i++) {
      const t = beeSpawns.splice(Math.floor(beeRng() * beeSpawns.length), 1)[0];
      G.bees.push({
        x: t.x + 0.5, y: t.y + 0.5, path: [], facing: 1,
        phase: beeRng() * 10, cooldown: 0, rng: R.makeRng(seed + 900 + i * 37),
      });
    }

    // Reset the run.
    G.player = {
      x: G.startTile.x + 0.5, y: G.startTile.y + 0.5,
      facing: 1, walk: 0, moving: false, stun: 0, invuln: 0, boost: 0,
    };
    G.path = []; G.clickMark = null;
    G.explored = new Set(); G.exploredPaths = 0;
    G.fragments = 0; G.hasKey = false; G.chestOpened = false;
    G.inkReveal = false; G.gateOpen = false; G.gateAnim = 0;
    G.time = 0; G.steps = 0; G.stings = 0; G.penalty = 0;
    G.lastTileKey = keyOf(G.startTile);
    G.fountainCooldown = 0; G.toast = null; G.particles = [];
    G.shake = 0; G.stingFlash = 0; G.stars = 0; G.finalScore = 0;
    markExplored(G.player.x, G.player.y, 2.4);
    renderStaticLayer();
  }

  function keyOf(t) { return t.x + ',' + t.y; }
  function tileCenter(t) { return { x: t.x + 0.5, y: t.y + 0.5 }; }
  function toPx(tx, ty) {
    return { x: G.originX + tx * G.tile, y: G.originY + ty * G.tile };
  }

  function markExplored(cx, cy, radius) {
    const r = Math.ceil(radius);
    for (let y = Math.floor(cy) - r; y <= Math.floor(cy) + r; y++) {
      for (let x = Math.floor(cx) - r; x <= Math.floor(cx) + r; x++) {
        if (x < 0 || y < 0 || x >= G.maze.W || y >= G.maze.H) continue;
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > radius * radius) continue;
        const idx = y * G.maze.W + x;
        if (!G.explored.has(idx)) {
          G.explored.add(idx);
          if (G.maze.tiles[idx] === 0) G.exploredPaths++;
        }
      }
    }
  }
  function isExplored(tx, ty) { return G.explored.has(ty * G.maze.W + tx); }
  function chartedPct() { return Math.round((G.exploredPaths / G.totalPaths) * 100); }
  function exitRevealed() { return G.fragments >= G.level.need || G.inkReveal || G.gateOpen; }

  // ---- scoring ------------------------------------------------------------
  function liveScore() {
    return Math.max(0, Math.round(
      600 + G.levelIndex * 500 + G.fragments * 150 + (G.hasKey ? 200 : 0)
      + (G.chestOpened ? 300 : 0)
      - G.time - G.steps * 0.5 - G.stings * 75));
  }
  function finishLevel() {
    const timeBonus = Math.max(0, Math.round((G.level.par * 1.7 - G.time) * 5));
    const allFrags = G.fragments >= G.level.fragments;
    G.finalScore = liveScore() + timeBonus + (allFrags ? 250 : 0) + 400;
    G.stars = 1
      + (G.time <= G.level.par * 1.15 ? 1 : 0)
      + (allFrags && G.stings === 0 ? 1 : 0);
    if (G.stars > 3) G.stars = 3;
    G.best[G.levelIndex] = Math.max(G.best[G.levelIndex], G.finalScore);
    G.earnedStars[G.levelIndex] = Math.max(G.earnedStars[G.levelIndex], G.stars);
    G.state = 'win';
    AU.winFanfare();
  }

  function showToast(text, seconds) {
    G.toast = { text, until: G.animT + (seconds || 2.6), born: G.animT };
  }

  // ---- pickups & gate -----------------------------------------------------
  function collectAt(tileX, tileY, silent) {
    for (const item of G.items) {
      if (item.taken || item.tile.x !== tileX || item.tile.y !== tileY) continue;
      if (item.kind === 'fountain') continue;
      item.taken = true;
      const c = tileCenter(item.tile);
      if (item.kind === 'fragment') {
        G.fragments++;
        if (!silent) { AU.collectFragment(G.fragments); burst(c.x, c.y, '#f7d774', 16); }
        if (G.fragments === G.level.need) {
          showToast('Enough fragments — the compass now points to the gazebo!');
        } else if (G.fragments < G.level.need) {
          showToast('Map fragment found — ' + G.fragments + ' of ' + G.level.need + ' needed.');
        } else {
          showToast('Every fragment charted. The atlas is whole!');
        }
      } else if (item.kind === 'key') {
        G.hasKey = true;
        if (!silent) { AU.collectKey(); burst(c.x, c.y, '#ffd93d', 20); }
        showToast('The brass key! It fits the rose gate of the gazebo.');
      } else if (item.kind === 'ink') {
        G.inkReveal = true;
        markExplored(G.player.x, G.player.y, 6.5);
        if (!silent) { AU.collectInk(); burst(c.x, c.y, '#7fb2f0', 18); }
        showToast('Fresh ink — the atlas blooms around you.');
      } else if (item.kind === 'chest') {
        G.chestOpened = true;
        if (!silent) { AU.openChest(); burst(c.x, c.y, '#ffe082', 26); }
        showToast('A gardener\'s treasure chest! +300 points.');
      }
      checkGate(silent);
    }
  }

  function checkGate(silent) {
    if (!G.gateOpen && G.hasKey && G.fragments >= G.level.need) {
      G.gateOpen = true;
      if (!silent) AU.gateOpens();
      showToast('The rose gate swings open — reach the gazebo!', 3.4);
    }
  }

  function burst(tx, ty, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 2.2;
      G.particles.push({
        x: tx, y: ty, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.2,
        life: 0, maxLife: 0.55 + Math.random() * 0.5, color,
        size: 2 + Math.random() * 3,
      });
    }
  }

  // ---- movement -----------------------------------------------------------
  function isSolidTile(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= G.maze.W || ty >= G.maze.H) return true;
    if (G.maze.tiles[ty * G.maze.W + tx] === 1) return true;
    if (!G.gateOpen && tx === G.exitTile.x && ty === G.exitTile.y) return true;
    return false;
  }
  function collides(x, y) {
    const r = 0.3;
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r);
    const y0 = Math.floor(y - r), y1 = Math.floor(y + r);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!isSolidTile(tx, ty)) continue;
        const nx = R.clamp(x, tx, tx + 1), ny = R.clamp(y, ty, ty + 1);
        const dx = x - nx, dy = y - ny;
        if (dx * dx + dy * dy < r * r) return true;
      }
    }
    return false;
  }

  function movePlayer(dx, dy, dt) {
    const p = G.player;
    const speed = (p.boost > 0 ? 6.4 : 4.7) * (keys.shift ? 1.35 : 1);
    const len = Math.hypot(dx, dy);
    if (len < 0.001) { p.moving = false; return; }
    dx = (dx / len) * speed * dt;
    dy = (dy / len) * speed * dt;
    let moved = false;
    if (!collides(p.x + dx, p.y)) { p.x += dx; moved = true; }
    if (!collides(p.x, p.y + dy)) { p.y += dy; moved = true; }
    p.moving = moved;
    if (Math.abs(dx) > 0.001) p.facing = dx > 0 ? 1 : -1;
    if (moved) {
      p.walk += dt * speed * 2.6;
      footstepTimer -= dt;
      if (footstepTimer <= 0) { AU.footstep(!!keys.shift || p.boost > 0); footstepTimer = 0.3; }
    } else if (bumpTimer <= 0) {
      AU.bump(); bumpTimer = 0.35;
    }
  }

  function updatePlayer(dt) {
    const p = G.player;
    if (p.stun > 0) { p.stun -= dt; p.moving = false; }
    else {
      let dx = 0, dy = 0;
      if (keys.left) dx -= 1;
      if (keys.right) dx += 1;
      if (keys.up) dy -= 1;
      if (keys.down) dy += 1;
      if (dx || dy) {
        G.path = []; G.clickMark = null;
        movePlayer(dx, dy, dt);
      } else if (G.path.length) {
        const target = G.path[0];
        const tx = target.x + 0.5 - p.x, ty = target.y + 0.5 - p.y;
        if (Math.hypot(tx, ty) < 0.08) G.path.shift();
        else movePlayer(tx, ty, dt);
        if (!G.path.length) G.clickMark = null;
      } else {
        p.moving = false;
      }
    }
    if (p.invuln > 0) p.invuln -= dt;
    if (p.boost > 0) p.boost -= dt;
    if (G.fountainCooldown > 0) G.fountainCooldown -= dt;

    const tileX = Math.floor(p.x), tileY = Math.floor(p.y);
    const tileKey = tileX + ',' + tileY;
    if (tileKey !== G.lastTileKey) {
      G.lastTileKey = tileKey;
      G.steps++;
      markExplored(p.x, p.y, 2.4);
      collectAt(tileX, tileY, false);
      // Fountain splash: a burst of speed, then it needs to refill.
      const fountain = G.items.find((i) => i.kind === 'fountain' &&
        i.tile.x === tileX && i.tile.y === tileY);
      if (fountain && G.fountainCooldown <= 0) {
        p.boost = 4;
        G.fountainCooldown = 12;
        AU.fountainSplash();
        burst(p.x, p.y, '#b3e5fc', 22);
        showToast('Fountain water! Swift feet for a few seconds.');
      }
      if (G.gateOpen && tileX === G.exitTile.x && tileY === G.exitTile.y) {
        finishLevel();
      }
    }
  }

  function updateBees(dt) {
    const p = G.player;
    for (const bee of G.bees) {
      if (bee.cooldown > 0) bee.cooldown -= dt;
      if (!bee.path.length) {
        // Wander to a room a few cells away.
        const cx = R.clamp(Math.floor(bee.x / 2) + Math.floor(bee.rng() * 9) - 4, 0, G.level.cols - 1);
        const cy = R.clamp(Math.floor(bee.y / 2) + Math.floor(bee.rng() * 9) - 4, 0, G.level.rows - 1);
        const target = MZ.cellTile(cx, cy);
        const path = MZ.findPath(G.maze, Math.floor(bee.x), Math.floor(bee.y), target.x, target.y, null);
        if (path && path.length > 1) bee.path = path.slice(1);
      }
      if (bee.path.length) {
        const target = bee.path[0];
        const tx = target.x + 0.5 - bee.x, ty = target.y + 0.5 - bee.y;
        const d = Math.hypot(tx, ty);
        const speed = 1.9 + G.levelIndex * 0.3;
        if (d < 0.09) bee.path.shift();
        else {
          bee.x += (tx / d) * speed * dt;
          bee.y += (ty / d) * speed * dt;
          if (Math.abs(tx) > 0.05) bee.facing = tx > 0 ? 1 : -1;
        }
      }
      const pd = Math.hypot(bee.x - p.x, bee.y - p.y);
      if (pd < 2.6 && buzzTimer <= 0) { AU.beeBuzzNear(); buzzTimer = 0.9; }
      if (pd < 0.52 && bee.cooldown <= 0 && p.invuln <= 0 && p.boost <= 0) {
        // Sting! Costs time, dignity, and a few steps back.
        bee.cooldown = 2.6;
        p.invuln = 1.4;
        p.stun = 0.55;
        G.stings++;
        G.penalty += 5;
        G.time += 5;
        G.shake = 0.35;
        G.stingFlash = 0.5;
        G.path = []; G.clickMark = null;
        AU.sting();
        burst(p.x, p.y, '#ffd93d', 14);
        showToast('Stung by a patrol bee! +5 seconds.', 2.2);
        const kx = (p.x - bee.x) / (pd || 1) * 0.55;
        const ky = (p.y - bee.y) / (pd || 1) * 0.55;
        if (!collides(p.x + kx, p.y + ky)) { p.x += kx; p.y += ky; }
        bee.path = [];
      }
    }
    if (buzzTimer > 0) buzzTimer -= dt;
  }

  function update(dt) {
    if (G.gateOpen && G.gateAnim < 1) G.gateAnim = Math.min(1, G.gateAnim + dt * 0.8);
    if (G.shake > 0) G.shake -= dt;
    if (G.stingFlash > 0) G.stingFlash -= dt;
    for (const pt of G.particles) {
      pt.life += dt;
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      pt.vy += 3.2 * dt;
    }
    G.particles = G.particles.filter((pt) => pt.life < pt.maxLife);
    if (G.state === 'play') {
      G.time += dt;
      if (bumpTimer > 0) bumpTimer -= dt;
      updatePlayer(dt);
      if (G.state === 'play') updateBees(dt);
    }
  }

  // ---- static garden layer --------------------------------------------------
  function renderStaticLayer() {
    const c = G.staticLayer.getContext('2d');
    const s = G.tile, maze = G.maze;
    c.clearRect(0, 0, W, H);
    // slabs everywhere (hedges sit on top of their own slab)
    for (let y = 0; y < maze.H; y++) {
      for (let x = 0; x < maze.W; x++) {
        const px = G.originX + x * s, py = G.originY + y * s;
        ART.drawStoneSlab(c, px, py, s, x, y);
      }
    }
    // golden inlay under the gazebo, compass rose at the entrance
    const ex = toPx(G.exitTile.x, G.exitTile.y);
    c.fillStyle = 'rgba(247,201,72,0.35)';
    ART.circle(c, ex.x + s / 2, ex.y + s / 2, s * 0.52);
    drawCompassRose(c, G.startTile);
    // hedge shadows, then hedges back-to-front
    for (let y = 0; y < maze.H; y++) {
      for (let x = 0; x < maze.W; x++) {
        if (maze.tiles[y * maze.W + x] === 1) {
          ART.drawHedgeShadow(c, G.originX + x * s, G.originY + y * s, s);
        }
      }
    }
    for (let y = 0; y < maze.H; y++) {
      for (let x = 0; x < maze.W; x++) {
        if (maze.tiles[y * maze.W + x] !== 1) continue;
        const all = MZ.DIRS.every((d) => {
          const nx = x + d.dx, ny = y + d.dy;
          return nx >= 0 && ny >= 0 && nx < maze.W && ny < maze.H &&
            maze.tiles[ny * maze.W + nx] === 1;
        });
        ART.drawHedge(c, G.originX + x * s, G.originY + y * s, s, x, y, { all });
      }
    }
    // flower beds tucked against some hedges
    for (let y = 0; y < maze.H; y++) {
      for (let x = 0; x < maze.W; x++) {
        if (maze.tiles[y * maze.W + x] !== 0) continue;
        if (x === G.startTile.x && y === G.startTile.y) continue;
        if (x === G.exitTile.x && y === G.exitTile.y) continue;
        const h = R.tileHash(x, y, 201);
        if (h < 0.9) continue;
        const px = G.originX + x * s, py = G.originY + y * s;
        c.fillStyle = 'rgba(90,64,40,0.55)';
        ART.ellipse(c, px + s * 0.5, py + s * 0.82, s * 0.4, s * 0.16, 0);
        for (let i = 0; i < 4; i++) {
          ART.drawFlower(c,
            px + s * (0.24 + R.tileHash(x, y, 210 + i) * 0.52),
            py + s * (0.68 + R.tileHash(x, y, 215 + i) * 0.24),
            s * 0.075,
            ART.FLOWER_COLORS[Math.floor(R.tileHash(x, y, 220 + i) * ART.FLOWER_COLORS.length)]);
        }
      }
    }
  }

  function drawCompassRose(c, tile) {
    const s = G.tile;
    const cx = G.originX + (tile.x + 0.5) * s;
    const cy = G.originY + (tile.y + 0.5) * s;
    c.save();
    c.translate(cx, cy);
    c.fillStyle = 'rgba(138,90,51,0.8)';
    ART.circle(c, 0, 0, s * 0.42);
    c.fillStyle = '#f3e2b3';
    ART.circle(c, 0, 0, s * 0.36);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const len = i % 2 ? s * 0.2 : s * 0.33;
      c.fillStyle = i % 2 ? '#a67c44' : '#c0392b';
      c.beginPath();
      c.moveTo(Math.cos(a) * len, Math.sin(a) * len);
      c.lineTo(Math.cos(a + 0.32) * s * 0.09, Math.sin(a + 0.32) * s * 0.09);
      c.lineTo(Math.cos(a - 0.32) * s * 0.09, Math.sin(a - 0.32) * s * 0.09);
      c.closePath(); c.fill();
    }
    c.fillStyle = '#8a5a33';
    ART.circle(c, 0, 0, s * 0.07);
    c.restore();
  }

  // ---- rendering ------------------------------------------------------------
  function drawBackground(t) {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#3d6442');
    grad.addColorStop(0.45, '#2a4d31');
    grad.addColorStop(1, '#18301f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    // dawn sun glow, upper left
    const sun = ctx.createRadialGradient(120, -40, 20, 120, -40, 620);
    sun.addColorStop(0, 'rgba(255,224,160,0.75)');
    sun.addColorStop(0.35, 'rgba(255,205,130,0.28)');
    sun.addColorStop(1, 'rgba(255,205,130,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, W, H);
    // distant hedge silhouettes along the bottom
    ctx.fillStyle = 'rgba(16,36,22,0.55)';
    for (let i = 0; i < 26; i++) {
      const x = i * 52 + R.tileHash(i, 3, 7) * 30;
      const r = 34 + R.tileHash(i, 5, 9) * 40;
      ART.circle(ctx, x, H + 18, r);
    }
    drawAmbientPetals(t);
  }

  function drawAmbientPetals(t) {
    for (let i = 0; i < 34; i++) {
      const seedA = R.tileHash(i, 11, 3), seedB = R.tileHash(i, 13, 5);
      const speed = 14 + seedB * 22;
      const x = ((seedA * W + t * speed + Math.sin(t * 0.9 + i) * 26) % (W + 40)) - 20;
      const y = ((seedB * H + t * (6 + seedA * 10)) % (H + 30)) - 15;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * (0.6 + seedA) + i);
      ctx.fillStyle = i % 3 ? 'rgba(246,198,216,0.65)' : 'rgba(255,240,200,0.6)';
      ART.ellipse(ctx, 0, 0, 5.5, 3, 0);
      ctx.restore();
    }
  }

  function drawMazeFrame() {
    const a = MAZE_AREA;
    ctx.fillStyle = 'rgba(20,36,24,0.45)';
    ART.roundRect(ctx, a.x - 8, a.y - 4, a.w + 16, a.h + 16, 20); ctx.fill();
    const border = ctx.createLinearGradient(a.x, a.y, a.x, a.y + a.h);
    border.addColorStop(0, '#8a6a42');
    border.addColorStop(1, '#66492a');
    ctx.strokeStyle = border;
    ctx.lineWidth = 7;
    ART.roundRect(ctx, a.x - 5, a.y - 5, a.w + 10, a.h + 10, 18); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,232,180,0.5)';
    ctx.lineWidth = 1.6;
    ART.roundRect(ctx, a.x - 1, a.y - 1, a.w + 2, a.h + 2, 15); ctx.stroke();
    // corner blossoms on the frame
    const corners = [[a.x - 10, a.y - 10], [a.x + a.w + 12, a.y - 12],
      [a.x - 10, a.y + a.h + 10], [a.x + a.w + 10, a.y + a.h + 10]];
    corners.forEach((c, i) => {
      ART.drawFlower(ctx, c[0], c[1], 9, ART.FLOWER_COLORS[i % ART.FLOWER_COLORS.length]);
      ART.drawFlower(ctx, c[0] + (i % 2 ? -16 : 16), c[1] + (i < 2 ? 8 : -8), 6.5, '#ffffff');
    });
  }

  function drawGarden(t) {
    const s = G.tile, maze = G.maze;
    ctx.save();
    ART.roundRect(ctx, MAZE_AREA.x, MAZE_AREA.y, MAZE_AREA.w, MAZE_AREA.h, 14);
    ctx.clip();
    if (G.shake > 0) {
      ctx.translate((Math.random() - 0.5) * G.shake * 14, (Math.random() - 0.5) * G.shake * 14);
    }
    ctx.drawImage(G.staticLayer, 0, 0);

    // fountains under the fog check, items only once charted
    for (const item of G.items) {
      if (!isExplored(item.tile.x, item.tile.y)) continue;
      const c = toPx(item.tile.x + 0.5, item.tile.y + 0.5);
      if (item.kind === 'fountain') ART.drawFountain(ctx, c.x, c.y, s, t);
    }
    // dawn mist over uncharted ground
    ctx.fillStyle = 'rgba(30,54,60,0.33)';
    for (let y = 0; y < maze.H; y++) {
      for (let x = 0; x < maze.W; x++) {
        if (isExplored(x, y)) continue;
        ctx.fillRect(G.originX + x * s - 0.5, G.originY + y * s - 0.5, s + 1, s + 1);
      }
    }
    // charted route dots
    if (G.path.length) {
      ctx.fillStyle = 'rgba(217,165,33,0.85)';
      for (const stepTile of G.path) {
        const c = toPx(stepTile.x + 0.5, stepTile.y + 0.5);
        ART.circle(ctx, c.x, c.y, Math.max(2, s * 0.09));
      }
    }
    if (G.clickMark) {
      const c = toPx(G.clickMark.x + 0.5, G.clickMark.y + 0.5);
      ctx.strokeStyle = 'rgba(217,165,33,0.9)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(c.x, c.y, s * (0.3 + 0.07 * Math.sin(t * 6)), 0, Math.PI * 2);
      ctx.stroke();
    }
    // pickups (sorted by row so overlaps read correctly)
    const visible = G.items
      .filter((i) => i.kind !== 'fountain' && isExplored(i.tile.x, i.tile.y))
      .sort((a, b) => a.tile.y - b.tile.y);
    for (const item of visible) {
      const c = toPx(item.tile.x + 0.5, item.tile.y + 0.5);
      if (item.kind === 'fragment' && !item.taken) ART.drawFragment(ctx, c.x, c.y, s, t);
      else if (item.kind === 'key' && !item.taken) ART.drawKey(ctx, c.x, c.y, s, t);
      else if (item.kind === 'ink' && !item.taken) ART.drawInkPot(ctx, c.x, c.y, s, t);
      else if (item.kind === 'chest') ART.drawChest(ctx, c.x, c.y, s, t, item.taken);
    }
    // the gazebo is a landmark: always visible, glowing brighter once found
    const exitC = toPx(G.exitTile.x + 0.5, G.exitTile.y + 0.5);
    ART.drawGazebo(ctx, exitC.x, exitC.y, s * 1.15, G.gateAnim, t);
    if (exitRevealed() && G.state === 'play') {
      ctx.fillStyle = '#f7c948';
      const bounce = Math.sin(t * 4) * 4;
      ART.drawStar(ctx, exitC.x, Math.max(MAZE_AREA.y + 16, exitC.y - s * 1.55 + bounce), s * 0.3);
    }
    // bees, then the cartographer
    for (const bee of G.bees) {
      if (!isExplored(Math.floor(bee.x), Math.floor(bee.y))) continue;
      const c = toPx(bee.x, bee.y);
      ART.drawBee(ctx, c.x, c.y, s * 1.18, bee.facing, t, bee.phase);
    }
    const p = G.player;
    const pc = toPx(p.x, p.y);
    const blink = p.invuln > 0 && Math.floor(t * 14) % 2 === 0;
    // golden ring so the cartographer is always easy to spot
    ctx.strokeStyle = 'rgba(247,201,72,0.9)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(pc.x, pc.y + s * 0.42, s * (0.42 + 0.05 * Math.sin(t * 4)), s * 0.17, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (!blink) {
      ART.drawCartographer(ctx, pc.x, pc.y, s * 1.3, p.facing,
        p.moving ? p.walk : t * 2, p.moving, p.stun > 0 ? p.stun : 0);
    }
    // golden chevron toward the gazebo once the compass knows
    if (exitRevealed() && G.state === 'play') {
      const ang = Math.atan2(G.exitTile.y + 0.5 - p.y, G.exitTile.x + 0.5 - p.x);
      const ax = pc.x + Math.cos(ang) * s * 0.95;
      const ay = pc.y + Math.sin(ang) * s * 0.95 - s * 0.5 + Math.sin(t * 3.4) * 2;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(247,201,72,0.95)';
      ctx.beginPath();
      ctx.moveTo(s * 0.22, 0); ctx.lineTo(-s * 0.14, -s * 0.16); ctx.lineTo(-s * 0.14, s * 0.16);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(138,90,51,0.8)'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.restore();
    }
    // sparkle particles
    for (const pt of G.particles) {
      const c = toPx(pt.x, pt.y);
      ctx.globalAlpha = 1 - pt.life / pt.maxLife;
      ctx.fillStyle = pt.color;
      ART.drawStar(ctx, c.x, c.y, pt.size);
    }
    ctx.globalAlpha = 1;
    // warm light around the cartographer + dawn rays
    const light = ctx.createRadialGradient(pc.x, pc.y, s * 0.4, pc.x, pc.y, s * 4.4);
    light.addColorStop(0, 'rgba(255,236,190,0.20)');
    light.addColorStop(1, 'rgba(255,236,190,0)');
    ctx.fillStyle = light;
    ctx.fillRect(MAZE_AREA.x, MAZE_AREA.y, MAZE_AREA.w, MAZE_AREA.h);
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = '#ffe9b8';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      const rx = MAZE_AREA.x + 60 + i * 240 + Math.sin(t * 0.24 + i) * 18;
      ctx.moveTo(rx, MAZE_AREA.y);
      ctx.lineTo(rx + 130, MAZE_AREA.y);
      ctx.lineTo(rx + 380, MAZE_AREA.y + MAZE_AREA.h);
      ctx.lineTo(rx + 170, MAZE_AREA.y + MAZE_AREA.h);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    if (G.stingFlash > 0) {
      const flash = ctx.createRadialGradient(pc.x, pc.y, 60, pc.x, pc.y, 460);
      flash.addColorStop(0, 'rgba(220,60,40,0)');
      flash.addColorStop(1, 'rgba(220,60,40,' + (G.stingFlash * 0.55) + ')');
      ctx.fillStyle = flash;
      ctx.fillRect(MAZE_AREA.x, MAZE_AREA.y, MAZE_AREA.w, MAZE_AREA.h);
    }
    ctx.restore();
    drawMazeFrame();
  }

  function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function objectiveText() {
    if (G.state === 'win') return 'Garden charted — the atlas grows.';
    if (G.gateOpen) return 'The rose gate is open. Reach the glowing gazebo!';
    const parts = [];
    if (G.fragments < G.level.need) {
      parts.push((G.level.need - G.fragments) + ' more fragment' +
        (G.level.need - G.fragments === 1 ? '' : 's'));
    }
    if (!G.hasKey) parts.push('the brass key');
    return 'Find ' + parts.join(' + ') + ' for the rose gate.';
  }

  // ---- HUD panel ------------------------------------------------------------
  function drawMinimap(x, y, w, h, t) {
    const maze = G.maze;
    ctx.fillStyle = 'rgba(90,64,40,0.35)';
    ART.roundRect(ctx, x + 3, y + 4, w, h, 10); ctx.fill();
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#ecd9a8');
    grad.addColorStop(1, '#dec48c');
    ctx.fillStyle = grad;
    ART.roundRect(ctx, x, y, w, h, 10); ctx.fill();
    ctx.strokeStyle = '#a67c44'; ctx.lineWidth = 2;
    ART.roundRect(ctx, x, y, w, h, 10); ctx.stroke();
    const cell = Math.min((w - 16) / maze.W, (h - 16) / maze.H);
    const ox = x + (w - cell * maze.W) / 2;
    const oy = y + (h - cell * maze.H) / 2;
    for (let ty = 0; ty < maze.H; ty++) {
      for (let tx = 0; tx < maze.W; tx++) {
        const px = ox + tx * cell, py = oy + ty * cell;
        if (!isExplored(tx, ty)) {
          ctx.fillStyle = 'rgba(140,110,70,0.13)';
          ctx.fillRect(px, py, cell, cell);
        } else if (maze.tiles[ty * maze.W + tx] === 1) {
          ctx.fillStyle = '#3f7d42';
          ART.roundRect(ctx, px + cell * 0.08, py + cell * 0.08, cell * 0.84, cell * 0.84, cell * 0.3);
          ctx.fill();
        } else {
          ctx.fillStyle = '#fff9e6';
          ctx.fillRect(px, py, cell, cell);
        }
      }
    }
    const dot = (tx, ty) => ({ x: ox + (tx + 0.5) * cell, y: oy + (ty + 0.5) * cell });
    // entrance flag
    const st = dot(G.startTile.x, G.startTile.y);
    ctx.fillStyle = '#2a9d8f';
    ART.circle(ctx, st.x, st.y, Math.max(2.4, cell * 0.3));
    for (const item of G.items) {
      if (item.taken && item.kind !== 'chest') continue;
      const known = isExplored(item.tile.x, item.tile.y) || G.inkReveal;
      if (!known) continue;
      const c = dot(item.tile.x, item.tile.y);
      if (item.kind === 'fragment') {
        ctx.fillStyle = '#d9a521';
        ART.drawStar(ctx, c.x, c.y, Math.max(3, cell * 0.42));
      } else if (item.kind === 'key') {
        ctx.fillStyle = '#b8860b';
        ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(Math.PI / 4);
        ctx.fillRect(-cell * 0.3, -cell * 0.3, cell * 0.6, cell * 0.6);
        ctx.restore();
      } else if (item.kind === 'fountain') {
        ctx.fillStyle = '#4fa3c4';
        ART.circle(ctx, c.x, c.y, Math.max(2.4, cell * 0.32));
      } else if (item.kind === 'chest' && !item.taken) {
        ctx.fillStyle = '#8a5a33';
        ctx.fillRect(c.x - cell * 0.3, c.y - cell * 0.24, cell * 0.6, cell * 0.48);
      }
    }
    if (exitRevealed()) {
      const c = dot(G.exitTile.x, G.exitTile.y);
      ctx.fillStyle = '#e76f51';
      ART.drawStar(ctx, c.x, c.y, Math.max(4.5, cell * 0.62) + Math.sin(t * 4) * 1.2);
      ctx.strokeStyle = 'rgba(231,111,81,0.7)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(7, cell * 0.85), 0, Math.PI * 2); ctx.stroke();
    }
    for (const bee of G.bees) {
      if (!isExplored(Math.floor(bee.x), Math.floor(bee.y))) continue;
      const c = dot(Math.floor(bee.x), Math.floor(bee.y));
      ctx.fillStyle = '#c0392b';
      ART.circle(ctx, c.x, c.y, Math.max(2.2, cell * 0.28));
    }
    // the cartographer, pulsing
    const pc = { x: ox + G.player.x * cell, y: oy + G.player.y * cell };
    ctx.strokeStyle = 'rgba(42,157,143,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pc.x, pc.y, Math.max(5, cell * 0.6) + Math.sin(t * 5) * 1.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#1d6f65';
    ART.circle(ctx, pc.x, pc.y, Math.max(3, cell * 0.38));
    ctx.fillStyle = '#ffffff';
    ART.circle(ctx, pc.x, pc.y, Math.max(1.4, cell * 0.17));
  }

  function drawCompass(cx, cy, r, t) {
    ctx.fillStyle = '#8a5a33';
    ART.circle(ctx, cx, cy, r + 3);
    ctx.fillStyle = '#fdf6dd';
    ART.circle(ctx, cx, cy, r);
    ctx.strokeStyle = 'rgba(166,124,68,0.7)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, r - 4, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#8a6d3b';
    ctx.font = 'bold 10px Georgia, serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', cx, cy - r + 9);
    ctx.fillText('S', cx, cy + r - 9);
    ctx.fillText('E', cx + r - 9, cy);
    ctx.fillText('W', cx - r + 9, cy);
    if (exitRevealed()) {
      const ang = Math.atan2(G.exitTile.y + 0.5 - G.player.y, G.exitTile.x + 0.5 - G.player.x);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang + Math.PI / 2);
      ctx.fillStyle = '#c0392b';
      ctx.beginPath();
      ctx.moveTo(0, -r + 13); ctx.lineTo(5, 0); ctx.lineTo(-5, 0);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#a67c44';
      ctx.beginPath();
      ctx.moveTo(0, r - 13); ctx.lineTo(5, 0); ctx.lineTo(-5, 0);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = '#b09a6a';
      ctx.font = 'bold 20px Georgia, serif';
      ctx.fillText('?', cx, cy + 1);
    }
    ctx.fillStyle = '#8a5a33';
    ART.circle(ctx, cx, cy, 3.4);
  }

  function hudButtons() {
    const y = PANEL.y + 528;
    const labels = [
      { id: 'pause', label: G.state === 'pause' ? 'Resume' : 'Pause' },
      { id: 'restart', label: 'Restart' },
      { id: 'sound', label: AU.isMuted() ? 'Sound: Off' : 'Sound: On' },
      { id: 'menu', label: 'Menu' },
    ];
    return labels.map((b, i) => ({
      id: b.id, label: b.label,
      x: PANEL.x + 22 + i * 86, y, w: 80, h: 38, fontSize: 14.5,
    }));
  }

  function drawPanel(t) {
    ART.drawParchmentPanel(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h);
    const cx = PANEL.x + PANEL.w / 2;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#5a4020';
    ctx.font = 'bold 21px Georgia, serif';
    ctx.fillText('The Dawn Cartographer', cx, PANEL.y + 30);
    // level ribbon
    const ribbonW = 250;
    ctx.fillStyle = '#2f9250';
    ART.roundRect(ctx, cx - ribbonW / 2, PANEL.y + 46, ribbonW, 26, 13); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14.5px Georgia, serif';
    ctx.fillText(G.level.name, cx, PANEL.y + 59.5);

    drawMinimap(PANEL.x + 24, PANEL.y + 84, PANEL.w - 48, 228, t);
    ctx.fillStyle = '#5a4020';
    ctx.font = 'italic 15px Georgia, serif';
    ctx.fillText('Parchment atlas — ' + chartedPct() + '% charted', cx, PANEL.y + 328);

    // time / steps / score
    const stats = [
      { label: 'TIME', value: formatTime(G.time) },
      { label: 'STEPS', value: String(G.steps) },
      { label: 'SCORE', value: String(G.state === 'win' ? G.finalScore : liveScore()) },
    ];
    stats.forEach((st, i) => {
      const sx = PANEL.x + 62 + i * 126;
      ctx.fillStyle = '#8a6d3b';
      ctx.font = 'bold 11.5px Georgia, serif';
      ctx.fillText(st.label, sx, PANEL.y + 356);
      ctx.fillStyle = '#43301a';
      ctx.font = 'bold 27px Georgia, serif';
      ctx.fillText(st.value, sx, PANEL.y + 382);
    });
    if (G.penalty > 0) {
      ctx.fillStyle = '#c0392b';
      ctx.font = 'italic 12.5px Georgia, serif';
      ctx.fillText('includes +' + G.penalty + 's of bee stings', PANEL.x + 62, PANEL.y + 404);
    }

    // fragments + key row
    const rowY = PANEL.y + 428;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#5a4020';
    ctx.font = 'bold 14px Georgia, serif';
    ctx.fillText('Fragments', PANEL.x + 26, rowY);
    for (let i = 0; i < G.level.fragments; i++) {
      const ix = PANEL.x + 112 + i * 30;
      if (i < G.fragments) {
        ART.drawFragment(ctx, ix, rowY, 26, t + i);
      } else {
        ctx.strokeStyle = 'rgba(166,124,68,0.55)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ART.roundRect(ctx, ix - 10, rowY - 8, 20, 16, 4);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (i === G.level.need - 1 && G.level.need < G.level.fragments) {
        ctx.strokeStyle = 'rgba(166,124,68,0.8)'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(ix + 15, rowY - 13); ctx.lineTo(ix + 15, rowY + 13);
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#5a4020';
    ctx.font = 'bold 14px Georgia, serif';
    ctx.fillText(G.fragments + '/' + G.level.fragments,
      PANEL.x + 112 + G.level.fragments * 30 + 6, rowY);
    const keyY = PANEL.y + 462;
    ctx.fillText('Brass key', PANEL.x + 26, keyY);
    ctx.globalAlpha = G.hasKey ? 1 : 0.3;
    ART.drawKey(ctx, PANEL.x + 126, keyY, 30, t);
    ctx.globalAlpha = 1;
    ctx.fillStyle = G.hasKey ? '#24703a' : '#8a6d3b';
    ctx.font = 'italic 14px Georgia, serif';
    ctx.fillText(G.hasKey ? 'in your satchel' : 'still hidden…', PANEL.x + 152, keyY);
    drawCompass(PANEL.x + PANEL.w - 52, PANEL.y + 446, 34, t);

    // objective
    ctx.fillStyle = 'rgba(166,124,68,0.16)';
    ART.roundRect(ctx, PANEL.x + 22, PANEL.y + 486, PANEL.w - 44, 34, 9); ctx.fill();
    ctx.fillStyle = '#5a4020';
    ctx.font = 'italic 14.5px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(objectiveText(), cx, PANEL.y + 503.5);

    for (const b of hudButtons()) {
      ART.drawButton(ctx, b, G.hover === b.id, null);
    }
    ctx.fillStyle = '#8a6d3b';
    ctx.font = '13px Georgia, serif';
    ctx.fillText('WASD / arrows walk · click charts a route · Shift hurries', cx, PANEL.y + 592);
    ctx.fillText('P pause · R restart · M mute · bees cost +5s', cx, PANEL.y + 612);
    ctx.font = 'italic 12.5px Georgia, serif';
    ctx.fillText('Dead ends hide treasure. Fountains lend swift feet.', cx, PANEL.y + 636);
  }

  function drawToast(t) {
    if (!G.toast || t > G.toast.until) return;
    const fadeIn = Math.min(1, (t - G.toast.born) / 0.18);
    const fadeOut = Math.min(1, (G.toast.until - t) / 0.35);
    const alpha = Math.min(fadeIn, fadeOut);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = 'bold 17px Georgia, serif';
    const w = ctx.measureText(G.toast.text).width + 44;
    const x = MAZE_AREA.x + (MAZE_AREA.w - w) / 2;
    const y = MAZE_AREA.y + 18 - (1 - fadeIn) * 8;
    ctx.fillStyle = 'rgba(43,32,18,0.82)';
    ART.roundRect(ctx, x, y, w, 38, 19); ctx.fill();
    ctx.strokeStyle = 'rgba(247,201,72,0.85)'; ctx.lineWidth = 1.6;
    ART.roundRect(ctx, x, y, w, 38, 19); ctx.stroke();
    ctx.fillStyle = '#ffe9b8';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(G.toast.text, x + w / 2, y + 20);
    ctx.restore();
  }

  // ---- screens --------------------------------------------------------------
  function levelCards() {
    return LEVELS.map((level, i) => ({
      id: 'level' + i, index: i,
      x: 168 + i * 196, y: 386, w: 182, h: 104,
    }));
  }
  function titleButtons() {
    return [{ id: 'start', label: 'Begin Charting', x: 330, y: 512, w: 220, h: 50, primary: true, fontSize: 19 }];
  }

  function drawTitle(t) {
    ctx.fillStyle = 'rgba(18,36,24,0.22)';
    ctx.fillRect(MAZE_AREA.x, MAZE_AREA.y, MAZE_AREA.w, MAZE_AREA.h);
    ART.drawParchmentPanel(ctx, 118, 92, 644, 500, 0.97);
    const cx = 440;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8a6d3b';
    ctx.font = 'italic 15px Georgia, serif';
    ctx.fillText('· a hedge-maze atlas adventure ·', cx, 128);
    ctx.fillStyle = '#43301a';
    ctx.font = 'bold 47px Georgia, serif';
    ctx.fillText('The Dawn Cartographer', cx, 170);
    // flourish divider
    ctx.strokeStyle = '#a67c44'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(cx - 210, 202); ctx.lineTo(cx - 26, 202); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + 26, 202); ctx.lineTo(cx + 210, 202); ctx.stroke();
    ART.drawFlower(ctx, cx, 202, 9, '#f6a8c1');
    ctx.fillStyle = '#5a4020';
    ctx.font = '16.5px Georgia, serif';
    ctx.fillText('At first light the royal gardens open to one mapmaker: you.', cx, 232);
    ctx.fillText('Chart each hedge maze as you walk it, gather the scattered map', cx, 256);
    ctx.fillText('fragments and the brass key, mind the patrol bees — and slip', cx, 280);
    ctx.fillText('out through the rose gate before the garden wakes.', cx, 304);
    // legend row
    const legend = [
      { draw: (x, y) => ART.drawFragment(ctx, x, y, 30, t), label: 'fragments' },
      { draw: (x, y) => ART.drawKey(ctx, x, y, 32, t), label: 'brass key' },
      { draw: (x, y) => ART.drawBee(ctx, x, y + 8, 30, 1, t, 1), label: 'patrol bees' },
      { draw: (x, y) => ART.drawFountain(ctx, x, y, 34, t), label: 'fountain' },
      { draw: (x, y) => ART.drawGazebo(ctx, x, y + 6, 34, 1, t), label: 'exit gazebo' },
    ];
    legend.forEach((entry, i) => {
      const lx = cx - 248 + i * 124;
      entry.draw(lx, 338);
      ctx.fillStyle = '#8a6d3b';
      ctx.font = 'italic 13px Georgia, serif';
      ctx.fillText(entry.label, lx, 368);
    });
    // level cards
    for (const card of levelCards()) {
      const level = LEVELS[card.index];
      const selected = card.index === G.levelIndex;
      const hover = G.hover === card.id;
      ART.drawButton(ctx, { ...card, label: '', selected }, hover, null);
      ctx.fillStyle = '#43301a';
      ctx.font = 'bold 16.5px Georgia, serif';
      ctx.fillText('Level ' + (card.index + 1), card.x + card.w / 2, card.y + 22);
      ctx.font = 'italic 14px Georgia, serif';
      ctx.fillStyle = '#5a4020';
      ctx.fillText(level.name.split('· ')[1], card.x + card.w / 2, card.y + 44);
      ctx.font = '12.5px Georgia, serif';
      ctx.fillStyle = '#8a6d3b';
      ctx.fillText(level.cols + '×' + level.rows + ' · ' +
        level.fragments + ' fragments · ' + level.bees + (level.bees === 1 ? ' bee' : ' bees'),
        card.x + card.w / 2, card.y + 66);
      for (let sIdx = 0; sIdx < 3; sIdx++) {
        ctx.fillStyle = sIdx < G.earnedStars[card.index] ? '#f7c948' : 'rgba(166,124,68,0.35)';
        ART.drawStar(ctx, card.x + card.w / 2 - 22 + sIdx * 22, card.y + 88, 8.5);
      }
    }
    for (const b of titleButtons()) ART.drawButton(ctx, b, G.hover === b.id, t);
    ctx.fillStyle = '#8a6d3b';
    ctx.font = '13.5px Georgia, serif';
    ctx.fillText('WASD / arrow keys walk · click to chart a route · Shift hurries · P pauses', cx, 582 - 8);
  }

  function winButtons() {
    const last = G.levelIndex >= LEVELS.length - 1;
    return [
      { id: 'next', label: last ? 'Chart Again' : 'Next Garden', x: 252, y: 512, w: 168, h: 46, primary: true, fontSize: 17 },
      { id: 'replay', label: 'Replay', x: 436, y: 512, w: 118, h: 46, fontSize: 16 },
      { id: 'menu', label: 'Menu', x: 570, y: 512, w: 118, h: 46, fontSize: 16 },
    ];
  }

  function drawWin(t) {
    ctx.fillStyle = 'rgba(18,36,24,0.24)';
    ctx.fillRect(MAZE_AREA.x, MAZE_AREA.y, MAZE_AREA.w, MAZE_AREA.h);
    // falling petals celebration
    for (let i = 0; i < 70; i++) {
      const seedA = R.tileHash(i, 31, 3), seedB = R.tileHash(i, 37, 5);
      const x = MAZE_AREA.x + ((seedA * MAZE_AREA.w + Math.sin(t * 1.6 + i) * 22) % MAZE_AREA.w);
      const y = MAZE_AREA.y + ((seedB + t * (0.07 + seedA * 0.08)) % 1) * MAZE_AREA.h;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * (1 + seedB) + i);
      ctx.fillStyle = ART.FLOWER_COLORS[i % ART.FLOWER_COLORS.length];
      ctx.globalAlpha = 0.85;
      ART.ellipse(ctx, 0, 0, 6, 3.4, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ART.drawParchmentPanel(ctx, 196, 118, 488, 472, 0.98);
    const cx = 440;
    const last = G.levelIndex >= LEVELS.length - 1;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8a6d3b';
    ctx.font = 'italic 15px Georgia, serif';
    ctx.fillText(G.level.name + ' — charted', cx, 152);
    ctx.fillStyle = '#43301a';
    ctx.font = 'bold 38px Georgia, serif';
    ctx.fillText(last ? 'The Atlas Is Complete!' : 'Garden Charted!', cx, 192);
    for (let i = 0; i < 3; i++) {
      const sx = cx - 64 + i * 64;
      const earned = i < G.stars;
      ctx.fillStyle = 'rgba(166,124,68,0.25)';
      ART.drawStar(ctx, sx, 242, 27);
      if (earned) {
        const pop = 1 + 0.08 * Math.sin(t * 3.4 + i * 1.2);
        ctx.fillStyle = '#f7c948';
        ART.drawStar(ctx, sx, 242, 27 * pop);
        ctx.strokeStyle = '#c99612'; ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }
    const rows = [
      ['Time', formatTime(G.time) + (G.penalty ? '  (+' + G.penalty + 's stings)' : '')],
      ['Steps', String(G.steps)],
      ['Fragments', G.fragments + ' / ' + G.level.fragments],
      ['Garden charted', chartedPct() + '%'],
      ['Bee stings', String(G.stings)],
    ];
    rows.forEach((row, i) => {
      const ry = 292 + i * 34;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#8a6d3b';
      ctx.font = '15px Georgia, serif';
      ctx.fillText(row[0], cx - 150, ry);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#43301a';
      ctx.font = 'bold 17px Georgia, serif';
      ctx.fillText(row[1], cx + 150, ry);
      ctx.strokeStyle = 'rgba(166,124,68,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - 150, ry + 16); ctx.lineTo(cx + 150, ry + 16); ctx.stroke();
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8a6d3b';
    ctx.font = 'italic 14px Georgia, serif';
    ctx.fillText('Score', cx, 464);
    ctx.fillStyle = '#24703a';
    ctx.font = 'bold 34px Georgia, serif';
    ctx.fillText(String(G.finalScore), cx, 492);
    for (const b of winButtons()) ART.drawButton(ctx, b, G.hover === b.id, t);
  }

  function drawPause() {
    ctx.fillStyle = 'rgba(18,36,24,0.5)';
    ctx.fillRect(MAZE_AREA.x, MAZE_AREA.y, MAZE_AREA.w, MAZE_AREA.h);
    ART.drawParchmentPanel(ctx, 300, 262, 280, 176, 0.98);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#43301a';
    ctx.font = 'bold 30px Georgia, serif';
    ctx.fillText('Paused', 440, 308);
    ctx.fillStyle = '#5a4020';
    ctx.font = 'italic 15px Georgia, serif';
    ctx.fillText('The garden holds its breath…', 440, 342);
    ART.drawButton(ctx,
      { id: 'resume', label: 'Resume', x: 365, y: 366, w: 150, h: 44, primary: true, fontSize: 17 },
      G.hover === 'resume', G.animT);
  }

  function render() {
    const t = G.animT;
    drawBackground(t);
    drawGarden(t);
    drawPanel(t);
    drawToast(t);
    if (G.state === 'title') drawTitle(t);
    else if (G.state === 'win') drawWin(t);
    else if (G.state === 'pause') drawPause();
  }

  // ---- actions --------------------------------------------------------------
  function startLevel(index) {
    loadLevel(index);
    G.state = 'play';
    showToast(G.level.name + ' — find ' + G.level.need +
      ' fragments and the brass key.', 3.2);
  }
  function toTitle(index) {
    loadLevel(index == null ? G.levelIndex : index);
    simulatePreview();
    G.state = 'title';
  }
  function handleButton(id) {
    AU.ensureAudio();
    AU.click();
    if (id === 'start') startLevel(G.levelIndex);
    else if (id.startsWith('level')) {
      const idx = parseInt(id.slice(5), 10);
      if (idx !== G.levelIndex) toTitle(idx);
    } else if (id === 'pause' || id === 'resume') {
      if (G.state === 'play') G.state = 'pause';
      else if (G.state === 'pause') G.state = 'play';
    } else if (id === 'restart') startLevel(G.levelIndex);
    else if (id === 'sound') AU.setMuted(!AU.isMuted());
    else if (id === 'menu') toTitle();
    else if (id === 'next') {
      startLevel(G.levelIndex >= LEVELS.length - 1 ? 0 : G.levelIndex + 1);
    } else if (id === 'replay') startLevel(G.levelIndex);
  }

  function allButtons() {
    const list = [...hudButtons()];
    if (G.state === 'title') list.push(...levelCards(), ...titleButtons());
    else if (G.state === 'win') list.push(...winButtons());
    else if (G.state === 'pause') {
      list.push({ id: 'resume', x: 365, y: 366, w: 150, h: 44 });
    }
    return list;
  }
  function buttonAt(x, y) {
    const list = allButtons();
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    }
    return null;
  }

  // ---- input ------------------------------------------------------------------
  function canvasPos(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (W / rect.width),
      y: (event.clientY - rect.top) * (H / rect.height),
    };
  }
  canvas.addEventListener('mousemove', (event) => {
    const pos = canvasPos(event);
    G.mouse = pos;
    const b = buttonAt(pos.x, pos.y);
    G.hover = b ? b.id : null;
    canvas.style.cursor = b ? 'pointer' : (G.state === 'play' ? 'crosshair' : 'default');
  });
  canvas.addEventListener('mousedown', (event) => {
    AU.ensureAudio();
    const pos = canvasPos(event);
    const b = buttonAt(pos.x, pos.y);
    if (b) { handleButton(b.id); return; }
    if (G.state !== 'play') return;
    // Click-to-chart: route the cartographer to the clicked path tile.
    const tx = Math.floor((pos.x - G.originX) / G.tile);
    const ty = Math.floor((pos.y - G.originY) / G.tile);
    let target = null;
    if (MZ.isPath(G.maze, tx, ty)) target = { x: tx, y: ty };
    else {
      // Snap to the nearest path tile within two tiles of the click.
      let best = 1e9;
      for (let y = ty - 2; y <= ty + 2; y++) {
        for (let x = tx - 2; x <= tx + 2; x++) {
          if (!MZ.isPath(G.maze, x, y)) continue;
          const d = (x - tx) * (x - tx) + (y - ty) * (y - ty);
          if (d < best) { best = d; target = { x, y }; }
        }
      }
    }
    if (!target) return;
    const blocked = G.gateOpen ? null : new Set([keyOf(G.exitTile)]);
    const path = MZ.findPath(G.maze, Math.floor(G.player.x), Math.floor(G.player.y),
      target.x, target.y, blocked);
    if (path && path.length > 1) {
      G.path = path.slice(1);
      G.clickMark = target;
      AU.click();
    } else if (target.x === G.exitTile.x && target.y === G.exitTile.y && !G.gateOpen) {
      showToast('The rose gate is shut — fragments and the brass key first.');
    } else if (!path) {
      showToast('No way through yet — that corner lies beyond the rose gate.');
    }
  });

  const KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  };
  window.addEventListener('keydown', (event) => {
    AU.ensureAudio();
    if (KEYMAP[event.code]) {
      keys[KEYMAP[event.code]] = true;
      event.preventDefault();
    }
    if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') keys.shift = true;
    if (event.repeat) return;
    if (event.code === 'KeyP' || event.code === 'Escape') {
      if (G.state === 'play') G.state = 'pause';
      else if (G.state === 'pause') G.state = 'play';
    } else if (event.code === 'KeyR' && G.state !== 'title') {
      startLevel(G.levelIndex);
    } else if (event.code === 'KeyM') {
      AU.setMuted(!AU.isMuted());
    } else if (event.code === 'Enter' || event.code === 'Space') {
      if (G.state === 'title') startLevel(G.levelIndex);
      else if (G.state === 'win') handleButton('next');
      event.preventDefault();
    } else if (['Digit1', 'Digit2', 'Digit3'].includes(event.code) && G.state === 'title') {
      toTitle(parseInt(event.code.slice(5), 10) - 1);
    }
  });
  window.addEventListener('keyup', (event) => {
    if (KEYMAP[event.code]) keys[KEYMAP[event.code]] = false;
    if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') keys.shift = false;
  });

  function fitCanvas() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    canvas.style.width = Math.floor(W * scale) + 'px';
    canvas.style.height = Math.floor(H * scale) + 'px';
  }
  window.addEventListener('resize', fitCanvas);
  fitCanvas();

  // ---- simulated walks (title preview + screenshot scenes) -------------------
  // Walks the cartographer along real BFS routes, collecting for real, so the
  // atlas, counters and HUD show a genuine mid-run state.
  function walkTiles(tiles, secondsPerTile) {
    for (const tile of tiles) {
      const dx = tile.x + 0.5 - G.player.x;
      if (Math.abs(dx) > 0.01) G.player.facing = dx > 0 ? 1 : -1;
      G.player.x = tile.x + 0.5;
      G.player.y = tile.y + 0.5;
      G.player.walk += 0.62;
      G.steps++;
      G.time += secondsPerTile;
      markExplored(G.player.x, G.player.y, 2.4);
      collectAt(tile.x, tile.y, true);
    }
    G.lastTileKey = Math.floor(G.player.x) + ',' + Math.floor(G.player.y);
  }
  function routeTo(target, blocked) {
    const path = MZ.findPath(G.maze, Math.floor(G.player.x), Math.floor(G.player.y),
      target.x, target.y, blocked || null);
    return path ? path.slice(1) : [];
  }
  function nearestItemTiles(kind) {
    return G.items.filter((i) => i.kind === kind && !i.taken).map((i) => i.tile);
  }
  function visitNearest(kind, count, secondsPerTile) {
    for (let n = 0; n < count; n++) {
      const tiles = nearestItemTiles(kind);
      if (!tiles.length) return;
      let best = null, bestPath = null;
      for (const tile of tiles) {
        const path = routeTo(tile, new Set([keyOf(G.exitTile)]));
        if (path.length && (!bestPath || path.length < bestPath.length)) {
          best = tile; bestPath = path;
        }
      }
      if (!bestPath) return;
      walkTiles(bestPath, secondsPerTile);
    }
  }
  function simulatePreview() {
    // A gentle first stroll so the title atlas is already filling in.
    visitNearest('fragment', Math.max(1, G.level.need - 1), 0.78);
    const toward = routeTo(G.exitTile, new Set([keyOf(G.exitTile)]));
    walkTiles(toward.slice(0, Math.floor(toward.length * 0.35)), 0.78);
    G.toast = null;
  }

  function setupShot(kind) {
    const seedFor = (idx) => LEVELS[idx].seed + SHOT_SEED * 101;
    if (kind === 'start') {
      loadLevel(0, seedFor(0));
      simulatePreview();
      G.state = 'title';
    } else if (kind === 'play') {
      loadLevel(1, seedFor(1));
      G.state = 'play';
      visitNearest('fragment', G.level.need, 0.72);
      const keyTile = nearestItemTiles('key')[0];
      if (keyTile) {
        const toward = routeTo(keyTile, new Set([keyOf(G.exitTile)]));
        walkTiles(toward.slice(0, Math.floor(toward.length * 0.55)), 0.72);
      }
      placeBeesNearPlayer();
      showToast('Enough fragments — the compass points to the gazebo!', 99);
      G.toast.born = G.animT - 1;
    } else if (kind === 'map') {
      loadLevel(2, seedFor(2));
      G.state = 'play';
      // A thorough run: fragments and key first, then wander until the
      // atlas is mostly charted, ending on the way to the gazebo.
      visitNearest('fragment', G.level.need, 0.55);
      visitNearest('key', 1, 0.55);
      const rng = R.makeRng(SHOT_SEED * 7 + 1);
      let guard = 0;
      while (chartedPct() < 76 && guard++ < 80) {
        // Head for the nearest uncharted room, as a mapmaker would.
        let bestPath = null;
        for (let sample = 0; sample < 28; sample++) {
          const cx = Math.floor(rng() * G.level.cols);
          const cy = Math.floor(rng() * G.level.rows);
          const tile = MZ.cellTile(cx, cy);
          if (isExplored(tile.x, tile.y)) continue;
          const path = routeTo(tile, new Set([keyOf(G.exitTile)]));
          if (path.length && (!bestPath || path.length < bestPath.length)) {
            bestPath = path;
          }
        }
        if (!bestPath) break;
        walkTiles(bestPath, 0.5);
      }
      const toward = routeTo(G.exitTile, null);
      walkTiles(toward.slice(0, Math.floor(toward.length * 0.4)), 0.55);
      placeBeesNearPlayer();
      showToast(G.gateOpen
        ? 'The rose gate is open — reach the gazebo!'
        : 'The atlas is nearly whole…', 99);
      G.toast.born = G.animT - 1;
    } else if (kind === 'end') {
      loadLevel(1, seedFor(1));
      G.state = 'play';
      visitNearest('fragment', G.level.fragments, 0.52);
      visitNearest('key', 1, 0.52);
      walkTiles(routeTo(G.exitTile, null), 0.52);
      G.gateAnim = 1;
      finishLevel();
      G.toast = null;
    }
    G.player.moving = kind === 'play' || kind === 'map';
    G.animT = 4.2;
  }
  function placeBeesNearPlayer() {
    // Park patrol bees on charted path tiles a few steps away, in view.
    const offsets = [[3, -2], [-4, 1], [2, 3]];
    G.bees.forEach((bee, i) => {
      const off = offsets[i % offsets.length];
      for (let radius = 0; radius < 6; radius++) {
        const tx = Math.floor(G.player.x) + off[0] + radius;
        const ty = Math.floor(G.player.y) + off[1];
        if (MZ.isPath(G.maze, tx, ty) && isExplored(tx, ty)) {
          bee.x = tx + 0.5; bee.y = ty + 0.5;
          bee.facing = tx > G.player.x ? -1 : 1;
          bee.path = [];
          return;
        }
      }
    });
  }

  // ---- boot + main loop -------------------------------------------------------
  if (SHOT) {
    setupShot(SHOT);
  } else {
    loadLevel(0);
    simulatePreview();
    G.state = 'title';
  }

  let lastNow = performance.now();
  let shotReadySet = false;
  function frame(now) {
    const dt = Math.max(0, Math.min(0.05, (now - lastNow) / 1000));
    lastNow = now;
    if (SHOT) {
      G.animT = 4.2; // frozen, deterministic screenshot frame
    } else {
      G.animT += dt;
      update(dt);
    }
    render();
    if (SHOT && !shotReadySet) {
      shotReadySet = true;
      window.__shotReady = true;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Exposed for local logic tests and debugging.
  window.__dawnCartographer = { G, LEVELS, loadLevel, startLevel, setupShot };
})();
