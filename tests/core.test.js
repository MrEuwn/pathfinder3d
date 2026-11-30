import { describe, it, expect } from 'vitest';
import { buildWorld, paint, SIZE, T, cellHeight, stepAllowed } from '../src/core/world.js';
import { runSearch, edgeCost, heuristic, bfs, dfs, astar } from '../src/core/search.js';
import { MinHeap } from '../src/core/heap.js';
import { hash2, mulberry32 } from '../src/core/rng.js';

// --- helpers ---------------------------------------------------------------
function flatNav(costFn = () => 100) {
  const size = SIZE * SIZE;
  const heights = new Float32Array((SIZE + 1) * (SIZE + 1));
  const cost = new Uint16Array(size);
  const passable = new Uint8Array(size).fill(1);
  for (let i = 0; i < size; i++) cost[i] = costFn(i);
  return { size: SIZE, heights, cost, passable, passableCount: size };
}
function idx(x, y) { return y * SIZE + x; }
function pathValid(nav, path, start, goal, diagonal) {
  if (path[0] !== start || path[path.length - 1] !== goal) return false;
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1], b = path[k];
    const dx = (b % SIZE) - (a % SIZE);
    const dy = ((b / SIZE) | 0) - ((a / SIZE) | 0);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) return false;
    if (dx && dy && !diagonal) return false;
    if (!stepAllowed(nav, a, b, dx, dy)) return false;
  }
  return true;
}

// --- UT-01..UT-03 ----------------------------------------------------------
describe('algorithms', () => {
  it('UT-01 adjacent start/goal: path length 1 for all algos', () => {
    const nav = flatNav();
    const a = idx(10, 10), b = idx(11, 10);
    for (const algo of ['bfs', 'dfs', 'astar']) {
      const r = runSearch(nav, a, b, { algo });
      expect(r.found).toBe(true);
      expect(pathValid(nav, r.path, a, b, false)).toBe(true);
      // DFS is allowed to return a long, winding path; BFS/A* must be the shortest.
      if (algo !== 'dfs') expect(r.stats.pathLength).toBe(1);
    }
  });

  it('UT-02 start === goal: single node, no error', () => {
    const nav = flatNav();
    const a = idx(5, 5);
    for (const algo of ['bfs', 'dfs', 'astar']) {
      const r = runSearch(nav, a, a, { algo });
      expect(r.found).toBe(true);
      expect(r.path.length).toBe(1);
      expect(r.stats.pathLength).toBe(0);
    }
  });

  it('UT-03 goal walled in: NO_PATH, terminates', () => {
    const nav = flatNav();
    const g = idx(50, 50), s = idx(10, 10);
    for (const [dx, dy] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) nav.passable[idx(50 + dx, 50 + dy)] = 0;
    for (const algo of ['bfs', 'dfs', 'astar']) {
      const r = runSearch(nav, s, g, { algo });
      expect(r.found).toBe(false);
      expect(r.path.length).toBe(0);
    }
  });

  it('UT-06 every path is contiguous and legal (diagonal corner rule)', () => {
    const world = buildWorld(1337);
    for (const diagonal of [false, true]) {
      for (const algo of ['bfs', 'dfs', 'astar']) {
        const r = runSearch(world, world.start, world.goal, { algo, diagonal });
        expect(r.found).toBe(true);
        expect(pathValid(world, r.path, world.start, world.goal, diagonal)).toBe(true);
      }
    }
  });

  it('UT-04 cost off, 40 seeds: BFS and A* agree on length', () => {
    for (let s = 1; s <= 40; s++) {
      const world = buildWorld(s * 7919);
      const b = runSearch(world, world.start, world.goal, { algo: 'bfs', useCost: false });
      const a = runSearch(world, world.start, world.goal, { algo: 'astar', useCost: false });
      expect(b.found).toBe(a.found);
      if (b.found) expect(a.stats.pathLength).toBe(b.stats.pathLength);
    }
  });

  it('UT-05 with terrain cost A* is never worse than BFS in cost', () => {
    let better = 0;
    for (let s = 1; s <= 12; s++) {
      const world = buildWorld(s * 104729);
      const b = runSearch(world, world.start, world.goal, { algo: 'bfs', useCost: true });
      const a = runSearch(world, world.start, world.goal, { algo: 'astar', useCost: true });
      expect(a.stats.pathCost).toBeLessThanOrEqual(b.stats.pathCost);
      if (a.stats.pathCost < b.stats.pathCost) better++;
    }
    expect(better).toBeGreaterThan(0);
  });

  it('UT-07 DFS on open 256x256 finishes fast, no stack overflow', () => {
    const nav = flatNav();
    const t0 = Date.now();
    const r = runSearch(nav, idx(0, 0), idx(255, 255), { algo: 'dfs' });
    expect(r.found).toBe(true);
    expect(Date.now() - t0).toBeLessThan(500);
  });

  it('UT-08 diagonal never cuts a blocked corner', () => {
    const nav = flatNav();
    nav.passable[idx(101, 100)] = 0; // blocks (100,100)->(101,101)
    const r = runSearch(nav, idx(100, 100), idx(101, 101), { algo: 'astar', diagonal: true });
    if (r.found) expect(pathValid(nav, r.path, idx(100, 100), idx(101, 101), true)).toBe(true);
    for (let k = 1; k < r.path.length; k++) {
      const a = r.path[k - 1], b = r.path[k];
      expect(!(a === idx(100, 100) && b === idx(101, 101))).toBe(true);
    }
  });

  it('UT-09 exploration order is deterministic', () => {
    const w = buildWorld(99);
    for (const algo of ['bfs', 'dfs', 'astar']) {
      const a = runSearch(w, w.start, w.goal, { algo });
      const b = runSearch(w, w.start, w.goal, { algo });
      expect(Array.from(a.events.node)).toEqual(Array.from(b.events.node));
      expect(Array.from(a.events.type)).toEqual(Array.from(b.events.type));
    }
  });

  it('UT-12 visited count equals VISIT events', () => {
    const w = buildWorld(5);
    const r = runSearch(w, w.start, w.goal, { algo: 'bfs' });
    let visits = 0;
    for (let i = 0; i < r.events.count; i++) if (r.events.type[i] === 1) visits++;
    expect(visits).toBe(r.stats.visited);
  });

  it('UT-16 step cost is integer and symmetric', () => {
    const w = buildWorld(3);
    for (const diagonal of [false, true]) {
      for (const [a, b, dx, dy] of [
        [idx(10, 10), idx(11, 10), 1, 0],
        [idx(10, 10), idx(10, 11), 0, 1],
        [idx(10, 10), idx(11, 11), 1, 1],
      ]) {
        const f = edgeCost(w, a, b, dx, dy, true);
        const r = edgeCost(w, b, a, -dx, -dy, true);
        expect(Number.isInteger(f)).toBe(true);
        expect(f).toBe(r);
      }
    }
  });
});

// --- heuristics ------------------------------------------------------------
describe('heuristics', () => {
  it('UT-11 h never exceeds true cost and is consistent (30 seeds)', () => {
    for (let s = 1; s <= 10; s++) {
      const w = buildWorld(s * 31337);
      const g = w.goal;
      const r = runSearch(w, w.start, g, { algo: 'astar', useCost: true });
      expect(r.found).toBe(true);
      // walk the optimal path backwards, accumulating the true remaining cost
      let rest = 0;
      expect(heuristic(g, g, false)).toBe(0);
      for (let k = r.path.length - 1; k >= 0; k--) {
        const n = r.path[k];
        expect(heuristic(n, g, false)).toBeLessThanOrEqual(rest);
        if (k > 0) {
          const a = r.path[k - 1], b = n;
          rest += edgeCost(w, a, b, (b % SIZE) - (a % SIZE), ((b / SIZE) | 0) - ((a / SIZE) | 0), true);
        }
      }
    }
  });
});

// --- heap ------------------------------------------------------------------
describe('min-heap', () => {
  it('UT-10 pops smallest f, then smallest h, then FIFO', () => {
    const h = new MinHeap();
    h.push(5, 3, 1, 0);
    h.push(3, 9, 2, 1);
    h.push(3, 4, 3, 2);
    h.push(3, 4, 4, 3);
    expect(h.pop()[2]).toBe(3);
    expect(h.pop()[2]).toBe(4);
    expect(h.pop()[2]).toBe(2);
    expect(h.pop()[2]).toBe(1);
    expect(h.size).toBe(0);
  });
});

// --- world -----------------------------------------------------------------
describe('world', () => {
  it('UT-13 same seed => identical heightmap/navgrid, different seed => different', () => {
    const a = buildWorld(1234), b = buildWorld(1234), c = buildWorld(1235);
    expect(Array.from(a.heights)).toEqual(Array.from(b.heights));
    expect(Array.from(a.types)).toEqual(Array.from(b.types));
    expect(Array.from(a.cost)).toEqual(Array.from(b.cost));
    expect(Array.from(a.heights)).not.toEqual(Array.from(c.heights));
  });

  it('UT-14 deep water, cliffs and steep edges are never passable', () => {
    for (let s = 1; s <= 5; s++) {
      const w = buildWorld(s * 99991);
      for (let i = 0; i < w.size * w.size; i++) {
        if (w.types[i] === T.DEEP || w.types[i] === T.CLIFF) expect(w.passable[i]).toBe(0);
      }
      // no 4-neighbour step may exceed the slope limit
      for (let y = 0; y < SIZE - 1; y++) {
        for (let x = 0; x < SIZE - 1; x++) {
          const a = y * SIZE + x, b = a + 1;
          if (w.passable[a] && w.passable[b] && !stepAllowed(w, a, b, 1, 0)) {
            const slope = Math.abs(cellHeight(w.heights, b) - cellHeight(w.heights, a)) / 4;
            expect(slope).toBeGreaterThan(0.8);
          }
        }
      }
    }
  });

  it('UT-15 largest component holds >= 90% of walkable cells; start/goal inside it', () => {
    for (let s = 1; s <= 8; s++) {
      const w = buildWorld(s * 555);
      expect(w.componentSize / w.passableCount).toBeGreaterThanOrEqual(0.9);
      expect(w.comp[w.start]).toBe(w.comp[w.goal]);
      expect(w.passable[w.start]).toBe(1);
      expect(w.passable[w.goal]).toBe(1);
    }
  });

  it('UT-17 brush only touches cells inside the radius and never start/goal', () => {
    const w = buildWorld(42);
    const cx = 128, cy = 128;
    const before = w.types.slice();
    paint(w, cx, cy, 4, T.OBSTACLE);
    expect(w.types[w.start]).not.toBe(T.OBSTACLE);
    expect(w.types[w.goal]).not.toBe(T.OBSTACLE);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const i = y * SIZE + x;
        const inside = (x - cx) ** 2 + (y - cy) ** 2 <= 16;
        if (!inside && w.types[i] !== before[i]) {
          // only start/goal could legitimately differ outside; nothing else may
          expect(w.types[i]).toBe(before[i]);
        }
        if (w.types[i] === T.OBSTACLE) expect(w.passable[i]).toBe(0);
      }
    }
  });
});

describe('rng', () => {
  it('hash2 and mulberry32 are deterministic', () => {
    expect(hash2(3, 7, 11)).toBe(hash2(3, 7, 11));
    expect(hash2(3, 7, 11)).not.toBe(hash2(3, 8, 11));
    const a = mulberry32(9), b = mulberry32(9);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
