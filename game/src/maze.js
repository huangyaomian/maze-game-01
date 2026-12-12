// maze.js — hedge-maze generation and grid queries.
// A maze is a cols x rows lattice of garden "rooms" (cells) joined by carved
// passages. It is stored as a tile grid of (2*cols+1) x (2*rows+1) where
// 1 = hedge and 0 = stone path, which is what rendering and collision use.
(function (global) {
  'use strict';
  const R = (global.DC && global.DC.rng) ||
    (typeof require !== 'undefined' ? require('./rng.js') : null);

  const DIRS = [
    { dx: 1, dy: 0 }, { dx: -1, dy: 0 },
    { dx: 0, dy: 1 }, { dx: 0, dy: -1 },
  ];

  // Recursive-backtracker carving, then "braiding": a few extra walls are
  // knocked through so the garden has loops — a wrong turn costs time and
  // steps, but never traps the player in a single-file corridor.
  function generateMaze(cols, rows, seed, braidChance) {
    const rng = R.makeRng(seed);
    const W = cols * 2 + 1, H = rows * 2 + 1;
    const tiles = new Uint8Array(W * H).fill(1);
    const visited = new Uint8Array(cols * rows);
    const at = (x, y) => y * W + x;
    const stack = [{ cx: 0, cy: rows - 1 }];
    visited[(rows - 1) * cols] = 1;
    tiles[at(1, (rows - 1) * 2 + 1)] = 0;

    while (stack.length) {
      const cur = stack[stack.length - 1];
      const options = [];
      for (const d of DIRS) {
        const nx = cur.cx + d.dx, ny = cur.cy + d.dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        if (!visited[ny * cols + nx]) options.push({ nx, ny, d });
      }
      if (!options.length) { stack.pop(); continue; }
      const pick = options[Math.floor(rng() * options.length)];
      // Carve the hedge tile between the rooms, then the room itself.
      tiles[at(cur.cx * 2 + 1 + pick.d.dx, cur.cy * 2 + 1 + pick.d.dy)] = 0;
      tiles[at(pick.nx * 2 + 1, pick.ny * 2 + 1)] = 0;
      visited[pick.ny * cols + pick.nx] = 1;
      stack.push({ cx: pick.nx, cy: pick.ny });
    }

    // Braid: open some interior hedge tiles that separate two paths.
    const braid = braidChance == null ? 0.14 : braidChance;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        if (tiles[at(x, y)] !== 1) continue;
        const horiz = tiles[at(x - 1, y)] === 0 && tiles[at(x + 1, y)] === 0;
        const vert = tiles[at(x, y - 1)] === 0 && tiles[at(x, y + 1)] === 0;
        if ((horiz || vert) && rng() < braid) tiles[at(x, y)] = 0;
      }
    }
    return { cols, rows, W, H, tiles, seed };
  }

  function isPath(maze, x, y) {
    return x >= 0 && y >= 0 && x < maze.W && y < maze.H &&
      maze.tiles[y * maze.W + x] === 0;
  }

  function cellTile(cx, cy) { return { x: cx * 2 + 1, y: cy * 2 + 1 }; }

  // Breadth-first distances over path tiles from a start tile (-1 = hedge).
  function distanceField(maze, sx, sy, blocked) {
    const dist = new Int32Array(maze.W * maze.H).fill(-1);
    const queue = [sx, sy];
    dist[sy * maze.W + sx] = 0;
    for (let head = 0; head < queue.length; head += 2) {
      const x = queue[head], y = queue[head + 1];
      const d = dist[y * maze.W + x];
      for (const dir of DIRS) {
        const nx = x + dir.dx, ny = y + dir.dy;
        if (blocked && blocked.has(nx + ',' + ny)) continue;
        if (isPath(maze, nx, ny) && dist[ny * maze.W + nx] === -1) {
          dist[ny * maze.W + nx] = d + 1;
          queue.push(nx, ny);
        }
      }
    }
    return dist;
  }

  // Shortest tile path (inclusive of both ends) or null when unreachable.
  // `blocked` is an optional Set of "x,y" keys treated as hedges (the locked
  // flower gate), so click-to-walk never routes through a locked exit.
  function findPath(maze, sx, sy, tx, ty, blocked) {
    if (!isPath(maze, tx, ty)) return null;
    if (blocked && blocked.has(tx + ',' + ty)) return null;
    const W = maze.W;
    const prev = new Int32Array(W * maze.H).fill(-2);
    const queue = [sx, sy];
    prev[sy * W + sx] = -1;
    for (let head = 0; head < queue.length; head += 2) {
      const x = queue[head], y = queue[head + 1];
      if (x === tx && y === ty) break;
      for (const dir of DIRS) {
        const nx = x + dir.dx, ny = y + dir.dy;
        if (!isPath(maze, nx, ny) || prev[ny * W + nx] !== -2) continue;
        if (blocked && blocked.has(nx + ',' + ny)) continue;
        prev[ny * W + nx] = y * W + x;
        queue.push(nx, ny);
      }
    }
    if (prev[ty * W + tx] === -2) return null;
    const path = [];
    let cur = ty * W + tx;
    while (cur !== -1) {
      path.push({ x: cur % W, y: Math.floor(cur / W) });
      cur = prev[cur];
    }
    path.reverse();
    return path;
  }

  // Path tiles with exactly one path neighbour — dead ends worth rewarding.
  function deadEnds(maze) {
    const out = [];
    for (let y = 1; y < maze.H - 1; y++) {
      for (let x = 1; x < maze.W - 1; x++) {
        if (!isPath(maze, x, y)) continue;
        let n = 0;
        for (const d of DIRS) if (isPath(maze, x + d.dx, y + d.dy)) n++;
        if (n === 1) out.push({ x, y });
      }
    }
    return out;
  }

  function pathTileCount(maze) {
    let n = 0;
    for (let i = 0; i < maze.tiles.length; i++) if (maze.tiles[i] === 0) n++;
    return n;
  }

  const api = { generateMaze, isPath, cellTile, distanceField, findPath, deadEnds, pathTileCount, DIRS };
  global.DC = global.DC || {};
  global.DC.maze = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
