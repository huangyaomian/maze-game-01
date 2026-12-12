// Logic tests for the maze core (no browser needed): generation is
// connected and deterministic, pathfinding reaches the exit, dead ends and
// the locked-gate block behave. Run: node tools/test.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const maze = require('../game/src/maze.js');
const rng = require('../game/src/rng.js');

let failures = 0;
function check(name, ok) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name);
  if (!ok) failures++;
}

const LEVELS = [
  { cols: 13, rows: 10, seed: 1201 },
  { cols: 17, rows: 13, seed: 2402 },
  { cols: 21, rows: 16, seed: 3603 },
];

for (const level of LEVELS) {
  for (const seed of [level.seed, level.seed + 707, 42, 9999]) {
    const m = maze.generateMaze(level.cols, level.rows, seed, 0.13);
    const start = maze.cellTile(0, level.rows - 1);
    const exit = maze.cellTile(level.cols - 1, 0);
    const dist = maze.distanceField(m, start.x, start.y);
    // Every path tile reachable from the start (fully connected garden).
    let unreachable = 0;
    for (let y = 0; y < m.H; y++) {
      for (let x = 0; x < m.W; x++) {
        if (m.tiles[y * m.W + x] === 0 && dist[y * m.W + x] === -1) unreachable++;
      }
    }
    check(`connected ${level.cols}x${level.rows} seed=${seed}`, unreachable === 0);
    const path = maze.findPath(m, start.x, start.y, exit.x, exit.y, null);
    check(`exit reachable seed=${seed}`, !!path && path.length > level.cols);
    check(`path length = distance+1 seed=${seed}`,
      path.length === dist[exit.y * m.W + exit.x] + 1);
    // Locked gate: routing to the exit tile itself is refused.
    const blocked = new Set([exit.x + ',' + exit.y]);
    check(`locked gate blocks seed=${seed}`,
      maze.findPath(m, start.x, start.y, exit.x, exit.y, blocked) === null);
    check(`dead ends exist seed=${seed}`, maze.deadEnds(m).length >= 4);
    // Border is all hedge.
    let borderOpen = 0;
    for (let x = 0; x < m.W; x++) {
      if (m.tiles[x] === 0 || m.tiles[(m.H - 1) * m.W + x] === 0) borderOpen++;
    }
    check(`border sealed seed=${seed}`, borderOpen === 0);
  }
}

// Determinism: same seed, same garden; different seed, different garden.
const a = maze.generateMaze(17, 13, 2402, 0.13);
const b = maze.generateMaze(17, 13, 2402, 0.13);
const c = maze.generateMaze(17, 13, 2403, 0.13);
check('same seed same maze', Buffer.from(a.tiles).equals(Buffer.from(b.tiles)));
check('different seed different maze', !Buffer.from(a.tiles).equals(Buffer.from(c.tiles)));

// RNG sanity: range and repeatability.
const r1 = rng.makeRng(7), r2 = rng.makeRng(7);
let inRange = true, same = true;
for (let i = 0; i < 1000; i++) {
  const v = r1();
  if (v < 0 || v >= 1) inRange = false;
  if (v !== r2()) same = false;
}
check('rng in [0,1)', inRange);
check('rng repeatable', same);

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);
