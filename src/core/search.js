// BFS, DFS and A* as generators that yield { type: 'VISIT' | 'FRONTIER', node }.
// Deterministic: neighbour order is always Up, Right, Down, Left (then diagonals).
import { MinHeap } from './heap.js';
import { SIZE, CELL, SQRT2, stepAllowed, cellHeight } from './world.js';

const NB4 = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const NB8 = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];

export function edgeCost(nav, a, b, dx, dy, useCost = true) {
  const d = dx && dy ? SQRT2 : 1;
  // Terrain cost off => every step costs 100*d, so BFS and A* must agree on length.
  if (!useCost) return Math.round(100 * d);
  const slope = Math.abs(cellHeight(nav.heights, b) - cellHeight(nav.heights, a)) / (d * CELL);
  return Math.round(((nav.cost[a] + nav.cost[b]) * 0.5) * d * (1 + 2 * slope));
}

export function heuristic(a, b, diagonal = false) {
  const dx = Math.abs((a % SIZE) - (b % SIZE));
  const dy = Math.abs(((a / SIZE) | 0) - ((b / SIZE) | 0));
  return diagonal
    ? Math.round(100 * (Math.max(dx, dy) + 0.41421356 * Math.min(dx, dy)))
    : 100 * (dx + dy);
}

function trace(parent, start, goal) {
  const path = [];
  for (let n = goal; n !== -1; n = parent[n]) {
    path.push(n);
    if (n === start) break;
    if (path.length > SIZE * SIZE) return []; // safety
  }
  path.reverse();
  return path[0] === start ? path : [];
}

function* neighbours(nav, n, diagonal) {
  const list = diagonal ? NB8 : NB4;
  const x = n % SIZE, y = (n / SIZE) | 0;
  for (let k = 0; k < list.length; k++) {
    const dx = list[k][0], dy = list[k][1];
    const mx = x + dx, my = y + dy;
    if (mx < 0 || my < 0 || mx >= SIZE || my >= SIZE) continue;
    const m = my * SIZE + mx;
    if (!stepAllowed(nav, n, m, dx, dy)) continue;
    yield [m, dx, dy];
  }
}

export function* bfs(nav, start, goal, o = {}) {
  const diagonal = !!o.diagonal;
  const visited = new Uint8Array(SIZE * SIZE);
  const parent = new Int32Array(SIZE * SIZE).fill(-1);
  const queue = new Int32Array(SIZE * SIZE);
  let head = 0, tail = 0;
  visited[start] = 1;
  queue[tail++] = start;
  yield { type: 'FRONTIER', node: start };

  while (head < tail) {
    const n = queue[head++];
    yield { type: 'VISIT', node: n };
    if (n === goal) return { found: true, path: trace(parent, start, goal) };
    for (const [m] of neighbours(nav, n, diagonal)) {
      if (visited[m]) continue;
      visited[m] = 1;
      parent[m] = n;
      queue[tail++] = m;
      yield { type: 'FRONTIER', node: m };
    }
  }
  return { found: false, path: [] };
}

export function* dfs(nav, start, goal, o = {}) {
  const diagonal = !!o.diagonal;
  const visited = new Uint8Array(SIZE * SIZE);
  const parent = new Int32Array(SIZE * SIZE).fill(-1);
  const stack = [start];
  // ponytail: plain array as stack, DFS may push a node more than once (visited on pop,
  // as in the PRD pseudocode). Bounded by edges, no overflow.
  yield { type: 'FRONTIER', node: start };

  while (stack.length) {
    const n = stack.pop();
    if (visited[n]) continue;
    visited[n] = 1;
    yield { type: 'VISIT', node: n };
    if (n === goal) return { found: true, path: trace(parent, start, goal) };
    const list = diagonal ? NB8 : NB4;
    // Push reversed so the pop order stays Up, Right, Down, Left.
    const x = n % SIZE, y = (n / SIZE) | 0;
    for (let k = list.length - 1; k >= 0; k--) {
      const dx = list[k][0], dy = list[k][1];
      const mx = x + dx, my = y + dy;
      if (mx < 0 || my < 0 || mx >= SIZE || my >= SIZE) continue;
      const m = my * SIZE + mx;
      if (visited[m] || !stepAllowed(nav, n, m, dx, dy)) continue;
      parent[m] = n;
      stack.push(m);
      yield { type: 'FRONTIER', node: m };
    }
  }
  return { found: false, path: [] };
}

export function* astar(nav, start, goal, o = {}) {
  const diagonal = !!o.diagonal;
  const useCost = o.useCost !== false;
  const total = SIZE * SIZE;
  const g = new Float64Array(total).fill(Infinity);
  const closed = new Uint8Array(total);
  const parent = new Int32Array(total).fill(-1);
  const open = new MinHeap();
  let seq = 0;

  g[start] = 0;
  open.push(heuristic(start, goal, diagonal), heuristic(start, goal, diagonal), start, seq++);
  yield { type: 'FRONTIER', node: start };

  while (open.size) {
    const [, , n] = open.pop();
    if (closed[n]) continue;
    closed[n] = 1;
    yield { type: 'VISIT', node: n };
    if (n === goal) return { found: true, path: trace(parent, start, goal) };

    for (const [m, dx, dy] of neighbours(nav, n, diagonal)) {
      if (closed[m]) continue;
      const t = g[n] + edgeCost(nav, n, m, dx, dy, useCost);
      if (t >= g[m]) continue;
      g[m] = t;
      parent[m] = n;
      const h = heuristic(m, goal, diagonal);
      open.push(t + h, h, m, seq++);
      yield { type: 'FRONTIER', node: m };
    }
  }
  return { found: false, path: [] };
}

export const ALGOS = { bfs, dfs, astar };
export const ALGO_LABEL = { bfs: 'BFS', dfs: 'DFS', astar: 'A-star' };

// Drain a search generator into typed-array logs for the worker -> main-thread replay.
export function runSearch(nav, start, goal, opts = {}) {
  const { algo = 'astar', diagonal = false, useCost = true, maxEvents = 400000 } = opts;
  const t0 = performance.now();
  const node = [], type = [];
  let open = 0, peak = 0, visited = 0, truncated = false;
  let result = { found: false, path: [] };

  const it = ALGOS[algo](nav, start, goal, { diagonal, useCost });
  for (;;) {
    const step = it.next();
    if (step.done) { result = step.value || result; break; }
    if (node.length >= maxEvents) { truncated = true; break; }
    const ev = step.value;
    node.push(ev.node);
    type.push(ev.type === 'VISIT' ? 1 : 0);
    if (ev.type === 'VISIT') {
      visited++;
      open = Math.max(0, open - 1);
    } else if (++open > peak) peak = open;
  }

  const path = result.found ? result.path : [];
  let pathCost = 0;
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1], b = path[k];
    const dx = (b % SIZE) - (a % SIZE);
    const dy = ((b / SIZE) | 0) - ((a / SIZE) | 0);
    pathCost += edgeCost(nav, a, b, dx, dy, useCost);
  }
  const timeMs = performance.now() - t0;

  return {
    found: result.found,
    truncated,
    path: Int32Array.from(path),
    events: { node: Int32Array.from(node), type: Uint8Array.from(type), count: node.length },
    stats: {
      visited,
      frontier: open,
      frontierPeak: peak,
      pathLength: Math.max(0, path.length - 1),
      pathCost,
      timeMs,
      coveragePct: nav.passableCount ? (visited / nav.passableCount) * 100 : 0,
    },
  };
}
