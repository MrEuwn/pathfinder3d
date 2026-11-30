// World generation: heightmap -> biome -> navgrid -> connectivity.
// Pure data, no three.js, no DOM: testable in Node.
import { fbm2 } from './noise.js';

export const SIZE = 256; // nav cells per side
export const CORNERS = SIZE + 1; // height samples per side
export const CELL = 4; // metres per cell
export const WORLD = SIZE * CELL; // 1024 m
export const HALF = WORLD / 2;
export const MAX_SLOPE = 0.8;
export const SQRT2 = Math.SQRT2;

export const T = { GRASS: 0, SAND: 1, FOREST: 2, SWAMP: 3, SHALLOW: 4, DEEP: 5, CLIFF: 6, OBSTACLE: 7 };
export const TYPE_COST = [100, 150, 250, 500, 400, 0, 0, 0];
export const WALKABLE = [1, 1, 1, 1, 1, 0, 0, 0];
export const TYPE_NAME = ['Rumput', 'Pasir', 'Hutan', 'Rawa', 'Air dangkal', 'Air dalam', 'Tebing', 'Penghalang'];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function cellHeight(heights, i) {
  const x = i % SIZE, y = (i / SIZE) | 0;
  return (heights[y * CORNERS + x] + heights[y * CORNERS + x + 1] +
          heights[(y + 1) * CORNERS + x] + heights[(y + 1) * CORNERS + x + 1]) * 0.25;
}

export function cellSlope(heights, x, y) {
  const h = heights[y * CORNERS + x];
  let s = 0;
  if (x < SIZE) s = Math.max(s, Math.abs(heights[y * CORNERS + x + 1] - h) / CELL);
  if (x > 0) s = Math.max(s, Math.abs(heights[y * CORNERS + x - 1] - h) / CELL);
  if (y < SIZE) s = Math.max(s, Math.abs(heights[(y + 1) * CORNERS + x] - h) / CELL);
  if (y > 0) s = Math.max(s, Math.abs(heights[(y - 1) * CORNERS + x] - h) / CELL);
  return s;
}

export function setCellType(world, i, t) {
  world.types[i] = t;
  world.cost[i] = TYPE_COST[t];
  world.passable[i] = WALKABLE[t];
}

// Slope rule shared by navgrid connectivity and the search algorithms.
export function stepAllowed(nav, a, b, dx, dy) {
  if (!nav.passable[b]) return false;
  if (dx && dy) {
    // no corner cutting through a blocked cell
    if (!nav.passable[a + dx] || !nav.passable[a + dy * SIZE]) return false;
  }
  const ha = cellHeight(nav.heights, a), hb = cellHeight(nav.heights, b);
  const dist = dx && dy ? CELL * SQRT2 : CELL;
  return Math.abs(hb - ha) <= MAX_SLOPE * dist;
}

export function buildWorld(seed) {
  const sd = seed >>> 0;
  const heights = new Float32Array(CORNERS * CORNERS);

  // Island: fBm elevation x radial falloff, warped so the coast is not a circle.
  for (let y = 0; y <= SIZE; y++) {
    for (let x = 0; x <= SIZE; x++) {
      const n = fbm2(x / 64, y / 64, sd, 5);
      const warp = 0.82 + 0.36 * fbm2(x / 90, y / 90, sd ^ 0x5f3a, 3);
      const dx = (x - SIZE / 2) / (SIZE * 0.42);
      const dy = (y - SIZE / 2) / (SIZE * 0.42);
      const d = Math.sqrt(dx * dx + dy * dy) * warp;
      const mask = clamp01(1 - (d - 0.35) / 0.65);
      heights[y * CORNERS + x] = mask * (n - 0.34) * 95 - 7 * (1 - mask);
    }
  }

  const size = SIZE * SIZE;
  const types = new Uint8Array(size);
  const cost = new Uint16Array(size);
  const passable = new Uint8Array(size);
  const moisture = new Float32Array(size);
  const world = { seed: sd, size: SIZE, heights, types, cost, passable, moisture };

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const h = cellHeight(heights, i);
      const slope = cellSlope(heights, x, y);
      const m = clamp01(fbm2(x / 42, y / 42, sd + 771, 4) * 1.25 - 0.1 + (h < 3 ? 0.22 : 0));
      moisture[i] = m;
      let t;
      if (h < -1) t = T.DEEP;
      else if (h < 0) t = T.SHALLOW;
      else if (slope > MAX_SLOPE) t = T.CLIFF;
      else if (h < 1.2) t = T.SAND;
      else if (m > 0.66) t = T.SWAMP;
      else if (m > 0.44) t = T.FOREST;
      else t = T.GRASS;
      setCellType(world, i, t);
    }
  }

  // Connected components over the walkable graph; keep the largest.
  const comp = new Int32Array(size).fill(-1);
  const stack = new Int32Array(size);
  let compId = 0, best = -1, bestSize = 0, passableCount = 0;
  for (let i = 0; i < size; i++) if (passable[i]) passableCount++;

  for (let i = 0; i < size; i++) {
    if (!passable[i] || comp[i] !== -1) continue;
    let top = 0, count = 0;
    stack[top++] = i;
    comp[i] = compId;
    while (top) {
      const n = stack[--top];
      count++;
      const nx = n % SIZE, ny = (n / SIZE) | 0;
      for (let k = 0; k < 4; k++) {
        const dx = k === 1 ? 1 : k === 3 ? -1 : 0;
        const dy = k === 0 ? -1 : k === 2 ? 1 : 0;
        const mx = nx + dx, my = ny + dy;
        if (mx < 0 || my < 0 || mx >= SIZE || my >= SIZE) continue;
        const m = my * SIZE + mx;
        if (comp[m] !== -1 || !passable[m]) continue;
        if (!stepAllowed(world, n, m, dx, dy)) continue;
        comp[m] = compId;
        stack[top++] = m;
      }
    }
    if (count > bestSize) { bestSize = count; best = compId; }
    compId++;
  }
  world.comp = comp;
  world.origTypes = types.slice(); // eraser restores these

  // Spawn near the island centre inside the largest component, on dry land if possible.
  let spawn = -1;
  for (const landOnly of [true, false]) {
    let bestD = Infinity;
    for (let i = 0; i < size; i++) {
      if (comp[i] !== best) continue;
      if (landOnly && (types[i] === T.SHALLOW || cellHeight(heights, i) < 0.5)) continue;
      const x = i % SIZE, y = (i / SIZE) | 0;
      const d = (x - SIZE / 2) ** 2 + (y - SIZE / 2) ** 2;
      if (d < bestD) { bestD = d; spawn = i; }
    }
    if (spawn >= 0) break;
  }
  let goal = spawn, far = -1;
  if (spawn >= 0) {
    const sx = spawn % SIZE, sy = (spawn / SIZE) | 0;
    for (let i = 0; i < size; i++) {
      if (comp[i] !== best) continue;
      const x = i % SIZE, y = (i / SIZE) | 0;
      const d = (x - sx) ** 2 + (y - sy) ** 2;
      if (d > far) { far = d; goal = i; }
    }
  }
  world.spawn = spawn;
  world.start = spawn;
  world.goal = goal;
  world.componentSize = bestSize;
  world.passableCount = passableCount;
  return world;
}

// Lab brush. Returns the number of cells actually changed.
// type < 0 restores the generator's original terrain. Start and goal are never overwritten.
export function paint(world, cx, cy, radius, type) {
  let changed = 0;
  const r = radius * radius;
  for (let y = cy - radius; y <= cy + radius; y++) {
    if (y < 0 || y >= SIZE) continue;
    for (let x = cx - radius; x <= cx + radius; x++) {
      if (x < 0 || x >= SIZE) continue;
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy > r) continue;
      const i = y * SIZE + x;
      if (i === world.start || i === world.goal) continue;
      const t = type < 0 ? world.origTypes[i] : type;
      if (world.types[i] === t) continue;
      setCellType(world, i, t);
      changed++;
    }
  }
  return changed;
}
