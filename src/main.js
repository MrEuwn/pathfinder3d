// UI shell: state machine (LOADING/IDLE/RUNNING/PAUSED/FINISHED), log replay, painting, compare.
import { View } from './render/scene.js';
import { SIZE, CELL, HALF, T, TYPE_NAME, paint, setCellType } from './core/world.js';
import { ALGO_LABEL } from './core/search.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const EXPLAIN = {
  bfs: {
    title: 'Breadth First Search',
    hl: 2,
    desc: 'Menjelajah melebar merata dari start. Menjamin jalur terpendek dalam jumlah langkah, tetapi mengabaikan biaya medan sehingga bisa menerobos rawa.',
    code: [
      'queue = [start]; visited = {start}',
      'while queue tidak kosong:',
      '  n = queue.dequeue(); VISIT(n)',
      '  if n == goal: return jalur',
      '  for m in tetangga(n):',
      '    if bisaDilewati(n,m) dan m belum visited:',
      '      visited.add(m); parent[m] = n; queue.enqueue(m)',
      'return TIDAK_ADA_JALUR',
    ],
  },
  dfs: {
    title: 'Depth First Search',
    hl: 2,
    desc: 'Menyusur satu lorong sampai mentok lalu mundur. Cepat sampai, tetapi jalurnya panjang dan berliku — tidak menjamin jalur terpendek.',
    code: [
      'stack = [start]; visited = {}',
      'while stack tidak kosong:',
      '  n = stack.pop(); if visited: continue',
      '  visited.add(n); VISIT(n)',
      '  if n == goal: return jalur',
      '  for m in tetangga(n) urutan terbalik:',
      '      parent[m] = n; stack.push(m)',
      'return TIDAK_ADA_JALUR',
    ],
  },
  astar: {
    title: 'A-star',
    hl: 2,
    desc: 'Menggabungkan biaya nyata g(n) dengan estimasi h(n) ke goal. Terarah, menghindari rawa, dan tetap optimal bila heuristiknya admissible.',
    code: [
      'open = heap{start}; g[start] = 0',
      'while open tidak kosong:',
      '  n = open.popMin(f = g + h); if closed: continue',
      '  closed.add(n); VISIT(n)',
      '  if n == goal: return jalur',
      '  for m in tetangga(n):',
      '    t = g[n] + biayaLangkah(n,m); if t < g[m]:',
      '      g[m] = t; parent[m] = n; open.push(m, t + h(m))',
      'return TIDAK_ADA_JALUR',
    ],
  },
};

const S = {
  mode: 'explore',
  algo: 'bfs',
  diagonal: false,
  useCost: true,
  speed: 4,
  brush: T.OBSTACLE,
  brushSize: 3,
  place: null, // 'start' | 'goal' when the Set Start / Set Goal tool is armed
  hour: 12,
  cycle: false,
  quality: 'medium',
  status: 'IDLE',
  seed: 20261130,
};

const canvas = $('#gl');
if (!document.createElement('canvas').getContext('webgl2')) {
  document.body.innerHTML = '<div style="padding:40px;font:16px system-ui;color:#e6e9ee">' +
    'Browser ini tidak mendukung WebGL2. PathFinder 3D memerlukan Chrome, Edge, Firefox, atau Safari terbaru.</div>';
  throw new Error('WebGL2 unavailable');
}

const view = new View(canvas);
let world = null;
let session = null;
let searchSeq = 0;
let comparing = false;

// ------------------------------------------------------------------ workers
const wgen = new Worker(new URL('./workers/worldgen.worker.js', import.meta.url), { type: 'module' });
const finder = new Worker(new URL('./workers/pathfinding.worker.js', import.meta.url), { type: 'module' });
const pending = new Map();
let reqSeq = 0;

finder.onmessage = (e) => {
  const m = e.data;
  if (m.type !== 'result') return;
  const resolve = pending.get(m.id);
  pending.delete(m.id);
  if (resolve) resolve(m);
};

function runAlgo(opts = {}) {
  return new Promise((resolve) => {
    const id = ++reqSeq;
    pending.set(id, resolve);
    finder.postMessage({
      type: 'run', id,
      start: world.start, goal: world.goal,
      diagonal: S.diagonal, useCost: S.useCost,
      ...opts,
    });
  });
}

let navTimer = 0;
let navDirty = false;
function syncNav() {
  navDirty = false;
  if (!world) return;
  finder.postMessage({
    type: 'world',
    size: SIZE,
    heights: world.heights.slice(),
    cost: world.cost.slice(),
    passable: world.passable.slice(),
    passableCount: world.passableCount,
  });
}
function scheduleNavSync() {
  navDirty = true;
  clearTimeout(navTimer);
  navTimer = setTimeout(syncNav, 150);
}

// ------------------------------------------------------------------ worldgen
wgen.onmessage = (e) => {
  const m = e.data;
  if (m.type !== 'world') return;
  world = m;
  view.setWorld(world);
  view.setDay(S.hour);
  view.setQuality(S.quality);
  view.setLens($('#chk-lens').checked);
  if (S.mode === 'explore') view.placeCharacter(view.cellCenter(world.start));
  view.setExplore(S.mode === 'explore');
  syncNav();
  session = null;
  resetStats();
  renderExplain();
  $('#seed').value = world.seed;
  S.genMs = m.genMs;
  $('#loading').classList.add('off');
  toast(`Dunia ${world.seed} siap dalam ${m.genMs.toFixed(0)} ms`);
};

function generate(seed) {
  S.seed = seed >>> 0;
  searchSeq++;
  session = null;
  $('#loading').classList.remove('off');
  wgen.postMessage({ type: 'gen', seed: S.seed });
}

// ------------------------------------------------------------------ overlays
function applyEvent(algo, res, i) {
  const d = view.overlays[algo].data;
  const o = res.events.node[i] * 4;
  d[o] = res.events.type[i] === 1 ? 2 : 1; // 1 frontier, 2 visited
  d[o + 1] = Math.min(255, Math.round((i / res.events.count) * 255));
  d[o + 2] = 0;
  d[o + 3] = 255;
  const ord = view.overlays[algo].order;
  if (ord) ord[res.events.node[i]] = i;
}

function drawPath(sess) {
  const d = view.overlays[sess.algo].data;
  const p = sess.res.path;
  const n = Math.max(1, p.length - 1);
  for (let k = 0; k < p.length; k++) {
    const o = p[k] * 4;
    d[o] = 3;
    d[o + 1] = 255;
    d[o + 2] = Math.round((k / n) * 255);
    d[o + 3] = 255;
  }
  view.commitOverlay(sess.algo);
}

function applyAll(sess) {
  const ev = sess.res.events;
  for (let i = 0; i < ev.count; i++) applyEvent(sess.algo, sess.res, i);
  sess.cursor = ev.count;
  view.commitOverlay(sess.algo);
  drawPath(sess);
}

// ------------------------------------------------------------------ search
// In explore mode the search always starts where the avatar is standing.
function syncExploreStart() {
  if (S.mode !== 'explore' || !world) return;
  const p = view.character.position;
  const x = Math.floor((p.x + HALF) / CELL);
  const y = Math.floor((p.z + HALF) / CELL);
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const cell = y * SIZE + x;
  if (!world.passable[cell]) return;
  world.start = cell;
  view.setMarkers(world.start, world.goal);
}

async function startSearch({ play = true, autoWalk = false } = {}) {
  if (!world) return null;
  syncExploreStart();
  if (world.start === world.goal) {
    toast('Start dan goal berada di sel yang sama.');
    return null;
  }
  if (navDirty) syncNav();
  const mine = ++searchSeq;
  session = null;
  view.hideOverlays();
  view.setCompare(false);
  view.resetOverlays([S.algo]);
  view.setOverlayVisible(S.algo, true);
  S.status = 'RUNNING';
  setPlayLabel();
  $('#status').textContent = 'Menghitung di worker…';
  renderExplain();

  const res = await runAlgo({ algo: S.algo });
  if (mine !== searchSeq) return null;

  session = {
    algo: S.algo, res, cursor: 0, acc: 0,
    visited: 0, open: 0, peak: 0,
    playing: play && !autoWalk,
    autoWalk,
  };

  if (autoWalk) {
    applyAll(session);
    finishPlayback();
    return session;
  }
  S.status = play ? 'RUNNING' : 'PAUSED';
  if (play) $("#status").textContent = `${ALGO_LABEL[S.algo]} berjalan…`;
  setPlayLabel();
  if (!play) {
    $('#status').textContent = res.found
      ? `Siap: ${res.events.count} event. Tekan Step atau Play.`
      : 'Jalur tidak ditemukan.';
    if (!res.found) finishPlayback();
  }
  renderExplain();
  return session;
}

function applyOneEvent(sess) {
  const ev = sess.res.events;
  if (sess.cursor >= ev.count) return false;
  const isVisit = ev.type[sess.cursor] === 1;
  applyEvent(sess.algo, sess.res, sess.cursor);
  if (isVisit) {
    sess.visited++;
    sess.open = Math.max(0, sess.open - 1);
  } else {
    sess.open++;
    if (sess.open > sess.peak) sess.peak = sess.open;
  }
  sess.cursor++;
  return true;
}

function finishPlayback() {
  if (!session) return;
  drawPath(session);
  const st = session.res.stats;
  setStats(st);
  S.status = 'FINISHED';
  setPlayLabel();
  if (!session.res.found) {
    $('#status').textContent = 'Jalur tidak ditemukan.';
    toast('Jalur tidak ditemukan. Pindahkan goal atau hapus penghalang.');
  } else {
    $('#status').textContent =
      `${ALGO_LABEL[session.algo]}: ${st.visited} node, ${st.pathLength} langkah, biaya ${st.pathCost}.`;
    if (session.autoWalk && S.mode === 'explore') view.startWalk(session.res.path, world);
  }
  renderExplain();
}

function resetSearch(msg) {
  searchSeq++;
  session = null;
  S.status = 'IDLE';
  setPlayLabel();
  view.resetOverlays();
  view.hideOverlays();
  view.setCompare(false);
  view.walkPath = null;
  resetStats();
  $('#status').textContent = msg || 'Hover sel untuk penjelasan, klik untuk menandai tujuan.';
  $('#compare-table tbody').innerHTML = '';
  renderExplain();
}

function togglePlay() {
  if (session && S.status === 'RUNNING') {
    session.playing = false;
    S.status = 'PAUSED';
    setPlayLabel();
    return;
  }
  if (session && S.status === 'PAUSED') {
    session.playing = true;
    S.status = 'RUNNING';
    setPlayLabel();
    return;
  }
  if (session && S.status === 'FINISHED') {
    view.resetOverlays([session.algo]);
    session.cursor = 0;
    session.acc = 0;
    session.visited = 0;
    session.open = 0;
    session.peak = 0;
    session.playing = true;
    S.status = 'RUNNING';
    setPlayLabel();
    return;
  }
  startSearch({ play: true });
}

async function stepOne() {
  if (!session) {
    await startSearch({ play: false });
    return;
  }
  session.playing = false;
  if (S.status === 'RUNNING') S.status = 'PAUSED';
  const any = applyOneEvent(session);
  view.commitOverlay(session.algo);
  updateLiveStats();
  if (!any || session.cursor >= session.res.events.count) finishPlayback();
  setPlayLabel();
}

async function jumpEnd() {
  if (!session) await startSearch({ play: false });
  if (!session) return;
  session.playing = false;
  applyAll(session);
  finishPlayback();
}

async function compareAll() {
  if (!world || comparing) return;
  syncExploreStart();
  comparing = true;
  $('#btn-compare').closest('details').open = true;
  toast('Menjalankan BFS, DFS, dan A-star pada start/goal yang sama…');
  const algos = ['bfs', 'dfs', 'astar'];
  const results = await Promise.all(algos.map((algo) => runAlgo({ algo })));
  const tbody = $('#compare-table tbody');
  tbody.innerHTML = '';
  view.hideOverlays();
  for (const r of results) {
    const sess = { algo: r.algo, res: r, cursor: 0 };
    view.resetOverlays([r.algo]);
    applyAll(sess);
    view.setOverlayVisible(r.algo, layerOn(r.algo));
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${ALGO_LABEL[r.algo]}</td><td>${r.stats.visited}</td>` +
      `<td>${r.stats.pathLength}</td><td>${r.stats.pathCost}</td><td>${r.stats.timeMs.toFixed(1)}</td>`;
    tbody.appendChild(tr);
  }
  // one clean map by default; tick another algorithm to stack its path on top
  $$('#layer-toggles input').forEach((cb) => {
    cb.checked = cb.dataset.layer === S.algo;
    view.setOverlayVisible(cb.dataset.layer, cb.checked);
  });
  updateCompareMode();
  const shown = results.find((r) => r.algo === S.algo) || results[2];
  setStats(shown.stats);
  session = null;
  S.status = 'FINISHED';
  comparing = false;
  $('#status').textContent = 'Perbandingan selesai. Centang algoritma lain untuk menumpuk jalurnya.';
  renderExplain();
}

function updateCompareMode() {
  const shown = ['bfs', 'dfs', 'astar'].filter(layerOn);
  view.setCompare(shown.length > 1 ? 2 : 1);
}

function layerOn(algo) {
  const cb = $(`#layer-toggles input[data-layer="${algo}"]`);
  return cb ? cb.checked : true;
}

// ------------------------------------------------------------------ stats
function resetStats() {
  for (const id of ['st-visited', 'st-frontier', 'st-peak', 'st-cost', 'st-time']) $(`#${id}`).textContent = '0';
  $('#st-len').textContent = '0 sel';
  $('#st-cov').textContent = '0%';
}

function setStats(st) {
  $('#st-visited').textContent = st.visited;
  $('#st-frontier').textContent = st.frontier;
  $('#st-peak').textContent = st.frontierPeak;
  $('#st-len').textContent = `${st.pathLength} sel (${(st.pathLength * 4).toLocaleString('id-ID')} m)`;
  $('#st-cost').textContent = st.pathCost;
  $('#st-time').textContent = `${st.timeMs.toFixed(1)} ms`;
  $('#st-cov').textContent = `${st.coveragePct.toFixed(2)}%`;
}

function updateLiveStats() {
  if (!session) return;
  $('#st-visited').textContent = session.visited;
  $('#st-frontier').textContent = session.open;
  $('#st-peak').textContent = Math.max(session.peak, session.open);
  const pct = session.res.stats.coveragePct * (session.cursor / Math.max(1, session.res.events.count));
  $('#st-cov').textContent = `${pct.toFixed(2)}%`;
}

// ------------------------------------------------------------------ explain
function renderExplain() {
  const e = EXPLAIN[S.algo];
  $('#explain-title').textContent = e.title;
  $('#explain-desc').textContent = e.desc;
  const active = S.status === 'RUNNING';
  $('#explain-code').innerHTML = e.code
    .map((line, i) => (active && i === e.hl ? `<span class="hl">${line}</span>` : line))
    .join('\n');
}

// ------------------------------------------------------------------ interaction
let down = null;
let dragTarget = null;

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  if (!world) return;
  down = { x: e.clientX, y: e.clientY, btn: e.button };
  dragTarget = null;
  if (S.mode === 'lab') {
    // screen-space grab radius: the pillar is easier to hit than its exact cell
    const hit = (cell) => {
      const p = view.screenOf(cell);
      return p && Math.hypot(p.x - e.clientX, p.y - e.clientY) <= 18;
    };
    if (hit(world.start)) dragTarget = 'start';
    else if (hit(world.goal)) dragTarget = 'goal';
    if (dragTarget) {
      view.controls.enabled = false; // don't orbit the camera while dragging a marker
      return;
    }
  }
  if (S.mode === 'lab' && e.button === 2) paintAt(view.pick(e.clientX, e.clientY), -1);
});

canvas.addEventListener('pointermove', (e) => {
  if (!down || !world) return;
  if (e.buttons === 0) { down = null; dragTarget = null; view.controls.enabled = true; return; }
  if (dragTarget) {
    const cell = view.pick(e.clientX, e.clientY);
    if (cell >= 0 && cell !== world.start && cell !== world.goal && world.passable[cell]) {
      world[dragTarget] = cell;
      view.setMarkers(world.start, world.goal);
      resetSearch(`${dragTarget === 'start' ? 'Start' : 'Goal'} dipindahkan.`);
    }
    return;
  }
  if (S.mode === 'lab' && S.brush !== null && down.btn === 0) {
    paintAt(view.pick(e.clientX, e.clientY), S.brush);
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  const wasDrag = !!dragTarget;
  down = null;
  dragTarget = null;
  view.controls.enabled = true;
  if (moved > 6 || wasDrag) return;
  const cell = view.pick(e.clientX, e.clientY);
  if (cell < 0) return;
  if (e.button === 2) { if (S.mode === 'lab') paintAt(cell, -1); return; }

  if (S.mode === 'lab' && S.place) {
    if (!world.passable[cell]) { toast(`Tidak bisa: ${TYPE_NAME[world.types[cell]]}`); return; }
    if (cell === world.start || cell === world.goal) { toast('Start dan goal harus di sel berbeda.'); return; }
    world[S.place] = cell;
    view.setMarkers(world.start, world.goal);
    resetSearch(`${S.place === 'start' ? 'Start' : 'Goal'} dipindahkan ke sel baru.`);
    setPlace(null);
    return;
  }

  if (S.mode === 'lab' && S.brush !== null) { paintAt(cell, S.brush); return; }

  if (!world.passable[cell]) {
    toast(`Sel tidak bisa dilewati: ${TYPE_NAME[world.types[cell]]}`);
    return;
  }
  if (cell === world.start) return;
  world.goal = cell;
  view.setMarkers(world.start, world.goal);
  resetSearch('Tujuan ditandai.');
  if (S.mode === 'explore') startSearch({ play: true, autoWalk: true });
});

function setPlace(kind) {
  S.place = kind;
  $('#btn-place-start').classList.toggle('on', kind === 'start');
  $('#btn-place-goal').classList.toggle('on', kind === 'goal');
  if (kind) {
    // painting would fight the marker tool
    $$('.brush').forEach((b) => b.classList.remove('on'));
    S.brush = null;
    toast(`Klik sel yang bisa dilewati untuk menaruh ${kind === 'start' ? 'start' : 'goal'}.`);
  }
}

const TIPS = {
  bfs: 'BFS melebar seperti cincin: semua tetangga dulu, baru masuk lebih dalam. Jalur terpendek dalam jumlah langkah, biaya medan diabaikan.',
  dfs: 'DFS menyusuri satu arah sampai buntu lalu mundur. Bisa cepat sampai, tapi jalurnya panjang dan berliku — bukan yang terpendek.',
  astar: 'A-star memilih sel dengan f = g + h terkecil: pencarian mengarah ke goal dan cenderung menghindari rawa serta air dangkal.',
};

const tip = $('#tip');
let hoverCell = -1;
let hoverAt = 0;

function tipFor(cell) {
  const x = cell % SIZE, y = (cell / SIZE) | 0;
  const cost = world.cost[cell];
  const layer = view.overlays[S.algo];
  const state = layer ? layer.data[cell * 4] : 0;
  const order = layer && layer.order ? layer.order[cell] : -1;
  const labels = { 1: 'frontier, menunggu di antrian', 2: 'sudah dijelajah', 3: 'bagian dari jalur akhir' };
  return `<div class="t-head">${TYPE_NAME[world.types[cell]]} <span class="t-dim">sel ${x},${y}</span></div>
    <div class="t-row">Biaya sel: <b>${cost ? (cost / 100).toFixed(1) + '×' : 'tidak bisa dilewati'}</b></div>
    <div class="t-row">${ALGO_LABEL[S.algo]}: <b>${labels[state] || 'belum tersentuh'}</b>${order >= 0 ? ` <b>#${order + 1}</b>` : ''}</div>
    <div class="t-note">${TIPS[S.algo]}</div>`;
}

function placeTip(e) {
  const pad = 16;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - pad;
  if (y + h > window.innerHeight - 8) y = e.clientY - h - pad;
  tip.style.left = `${Math.max(8, x)}px`;
  tip.style.top = `${Math.max(8, y)}px`;
}

function hideTip() {
  tip.hidden = true;
  hoverCell = -1;
  view.setHover(null);
}

canvas.addEventListener('pointermove', (e) => {
  if (down) { if (!tip.hidden) hideTip(); return; }
  if (!world) return;
  const now = performance.now();
  if (now - hoverAt < 70) { if (!tip.hidden) placeTip(e); return; }
  hoverAt = now;
  const cell = view.pick(e.clientX, e.clientY);
  hoverCell = cell;
  view.setHover(cell);
  if (cell < 0) { tip.hidden = true; return; }
  tip.innerHTML = tipFor(cell);
  tip.hidden = false;
  placeTip(e);
});

canvas.addEventListener('pointerleave', () => hideTip());
canvas.addEventListener('pointerdown', () => { tip.hidden = true; });

function paintAt(cell, type) {
  if (!world || S.mode !== 'lab' || cell < 0) return;
  const x = cell % SIZE, y = (cell / SIZE) | 0;
  const changed = paint(world, x, y, S.brushSize, type);
  if (!changed) return;
  view.refreshTypes();
  resetSearch();
  scheduleNavSync();
}

// ------------------------------------------------------------------ movement
const keys = new Set();

function moveCharacter(dt) {
  if (!world || S.mode !== 'explore' || !view.character.visible) return;
  let f = 0, s = 0;
  if (keys.has('w')) f += 1;
  if (keys.has('s')) f -= 1;
  if (keys.has('d')) s += 1;
  if (keys.has('a')) s -= 1;
  if (!f && !s) return;

  const cam = view.camera.position, tgt = view.controls.target;
  let fx = tgt.x - cam.x, fz = tgt.z - cam.z;
  const len = Math.hypot(fx, fz) || 1;
  fx /= len; fz /= len;
  const rx = -fz, rz = fx;

  const speed = (keys.has('shift') ? 8 : 5) * dt;
  const nx = view.character.position.x + (fx * f + rx * s) * speed;
  const nz = view.character.position.z + (fz * f + rz * s) * speed;
  const cx = Math.floor((nx + (SIZE * 4) / 2) / 4);
  const cz = Math.floor((nz + (SIZE * 4) / 2) / 4);
  if (cx < 0 || cz < 0 || cx >= SIZE || cz >= SIZE) return;
  const cell = cz * SIZE + cx;
  if (!world.passable[cell]) return;
  view.character.position.set(nx, view.heightAt(nx, nz), nz);
  view.walkPath = null;
}

const names = { bfs: 'BFS', dfs: 'DFS', astar: 'A-star' };

function selectAlgo(algo) {
  if (!names[algo]) return;
  S.algo = algo;
  $$('.algo').forEach((b) => b.classList.toggle('on', b.dataset.algo === algo));
  resetSearch(`Algoritma: ${names[algo]}. Pilih goal lalu Play.`);
}

function setMode(mode) {
  S.mode = mode;
  if (mode === 'explore' && world) view.placeCharacter(view.cellCenter(world.start));
  view.setExplore(mode === 'explore');
  $('#mode-explore').classList.toggle('on', mode === 'explore');
  $('#mode-lab').classList.toggle('on', mode === 'lab');
  $('#lab-section').style.display = mode === 'lab' ? '' : 'none';
  toast(mode === 'explore' ? 'Mode Eksplorasi: WASD jalan, klik tujuan.' : 'Mode Lab: lukis medan, atur start dan goal.');
}

function setPlayLabel() {
  $('#btn-play').textContent = S.status === 'RUNNING' ? 'Pause' : 'Play';
}

let toastTimer = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2600);
}

function applyHour() {
  view.setDay(S.hour);
  const h = Math.floor(S.hour), m = Math.floor((S.hour - h) * 60);
  $('#clock').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  $('#hour-val').textContent = $('#clock').textContent;
}

// ------------------------------------------------------------------ wiring
$('#btn-play').onclick = () => togglePlay();
$('#btn-step').onclick = () => stepOne();
$('#btn-jump').onclick = () => jumpEnd();
$('#btn-reset').onclick = () => resetSearch();
$('#btn-compare').onclick = () => compareAll();
$('#btn-help').onclick = () => $('#help').showModal();
$('#help-close').onclick = () => $('#help').close();

$$('.algo').forEach((b) => { b.onclick = () => selectAlgo(b.dataset.algo); });

$('#btn-place-start').onclick = () => setPlace(S.place === 'start' ? null : 'start');
$('#btn-place-goal').onclick = () => setPlace(S.place === 'goal' ? null : 'goal');

$$('.brush').forEach((b) => {
  b.onclick = () => {
    const type = Number(b.dataset.brush);
    const already = b.classList.contains('on');
    $$('.brush').forEach((x) => x.classList.remove('on'));
    if (already) { S.brush = null; toast('Kuas mati: klik dunia untuk memilih goal.'); return; }
    b.classList.add('on');
    S.brush = type;
  };
});

$('#brush').oninput = (e) => {
  S.brushSize = Number(e.target.value);
  $('#brush-val').textContent = S.brushSize;
};

$('#btn-clear').onclick = () => {
  if (!world) return;
  for (let i = 0; i < world.types.length; i++) setCellType(world, i, world.origTypes[i]);
  view.refreshTypes();
  resetSearch('Lukisan dihapus.');
  scheduleNavSync();
};

$('#speed').oninput = (e) => {
  S.speed = Number(e.target.value);
  $('#speed-val').textContent = `${S.speed}x`;
};

$('#chk-diagonal').onchange = (e) => { S.diagonal = e.target.checked; resetSearch('Mode diagonal berubah.'); };
$('#chk-cost').onchange = (e) => { S.useCost = e.target.checked; resetSearch(e.target.checked ? 'Biaya medan aktif.' : 'Biaya medan nonaktif: semua langkah seragam.'); };
$('#chk-lens').onchange = (e) => {
  view.setLens(e.target.checked);
  $('#lens-key').hidden = !e.target.checked;
};
$('#chk-cycle').onchange = (e) => { S.cycle = e.target.checked; };

$('#hour').oninput = (e) => { S.hour = Number(e.target.value); applyHour(); };
$('#quality').onchange = (e) => { S.quality = e.target.value; view.setQuality(S.quality); toast(`Kualitas: ${S.quality}`); };

$('#btn-seed').onclick = () => generate(Number($('#seed').value) || 0);
$('#seed').onkeydown = (e) => { if (e.key === 'Enter') generate(Number(e.target.value) || 0); };
$('#btn-random').onclick = () => generate((Math.random() * 0xffffffff) >>> 0);
$('#btn-presets').onclick = () => {
  const presets = [20261130, 7, 424242];
  const cur = presets.indexOf(S.seed);
  generate(presets[(cur + 1) % presets.length]);
};

$$('#layer-toggles input').forEach((cb) => {
  cb.onchange = () => {
    view.setOverlayVisible(cb.dataset.layer, cb.checked);
    updateCompareMode();
  };
});

$('#mode-explore').onclick = () => setMode('explore');
$('#mode-lab').onclick = () => setMode('lab');

window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea, dialog')) return;
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if (k === 'n') stepOne();
  else if (k === 'r') resetSearch();
  else if (k === '1') selectAlgo('bfs');
  else if (k === '2') selectAlgo('dfs');
  else if (k === '3') selectAlgo('astar');
  else if (k === 'tab') { e.preventDefault(); setMode(S.mode === 'lab' ? 'explore' : 'lab'); }
  else if (k === 't') view.topDown();
  else if (k === 'c') { const c = $('#chk-lens'); c.checked = !c.checked; view.setLens(c.checked); }
  else if (k === 'b') compareAll();
  else if (k === 'h') $('#help').showModal();
  else if (k === 'escape') { if ($('#help').open) $('#help').close(); }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
window.addEventListener('resize', () => view.resize());

// ------------------------------------------------------------------ loop
let last = performance.now();
let fpsFrames = 0, fpsTime = last;

function frame(now) {
  const real = (now - last) / 1000;
  const dt = Math.min(0.05, real);
  last = now;

  if (session && session.playing && S.status === 'RUNNING') {
    const ev = session.res.events;
    session.acc += Math.min(0.25, real) * 300 * S.speed; // 1x = 300 events/second
    let n = Math.floor(session.acc);
    session.acc -= n;
    while (n-- > 0 && applyOneEvent(session));
    view.commitOverlay(session.algo);
    updateLiveStats();
    if (session.cursor >= ev.count) finishPlayback();
  }

  if (S.cycle) {
    S.hour = (S.hour + dt * (24 / 600)) % 24;
    $('#hour').value = S.hour;
    applyHour();
  }

  moveCharacter(dt);
  const wasWalking = view.walking;
  view.updateCharacter(dt, view.walking || keys.has('w') || keys.has('a') || keys.has('s') || keys.has('d'));
  view.updateWalk(dt);
  if (wasWalking && !view.walking) {
    S.status = 'IDLE';
    $('#status').textContent = 'Karakter sampai di tujuan.';
    toast('Sampai di tujuan.');
  }
  if (S.mode === 'explore') view.followCharacter(dt);

  view.render(now / 1000);

  fpsFrames++;
  if (now - fpsTime >= 500) {
    const fps = Math.round((fpsFrames * 1000) / (now - fpsTime));
    if (fps > 0) $('#fps').textContent = `${fps} FPS`; // keep the last value if a frame stalls
    fpsFrames = 0;
    fpsTime = now;
  }
  requestAnimationFrame(frame);
}

// debug hook for the headless smoke tests (harmless in production)
window.__pf = {
  S,
  view,
  get world() { return world; },
  get session() { return session; },
  info: () => ({ ...view.renderer.info.render, programs: view.renderer.info.programs.length }),
  genMs: () => S.genMs,
  character: () => {
    const p = view.character.position;
    return { x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: +p.z.toFixed(1), visible: view.character.visible };
  },
};

// ------------------------------------------------------------------ boot
applyHour();
view.setQuality(S.quality);
setMode('explore');
generate(S.seed);
requestAnimationFrame(frame);
