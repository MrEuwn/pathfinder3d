// Functional checks in real Chrome: explore click->walk, brush painting, seed determinism, layers.
import { withPage } from './cdp.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:4173/';

const { out, problems } = await withPage(URL, async ({ evalJs, shot }) => {
  // helpers live inside the page so every step is a real user gesture
  await evalJs(`window.T = {
    hash() {
      const w = window.__pf.world;
      let h = 0;
      for (let i = 0; i < w.heights.length; i++) h = (h * 31 + Math.round(w.heights[i] * 100)) % 2147483647;
      for (let i = 0; i < w.types.length; i += 97) h = (h * 31 + w.types[i]) % 2147483647;
      return h;
    },
    waitSeed(seed) {
      return new Promise((res) => {
        const t0 = performance.now();
        const tick = () => {
          const w = window.__pf.world;
          if (w && w.seed === seed && document.querySelector('#loading').classList.contains('off')) return res(true);
          if (performance.now() - t0 > 15000) return res(false);
          setTimeout(tick, 100);
        };
        tick();
      });
    },
    pointer(type, x, y, button) {
      const c = document.querySelector('#gl');
      c.dispatchEvent(new PointerEvent(type, {
        clientX: x, clientY: y, button: button || 0,
        buttons: button === 2 ? 2 : 1, bubbles: true, pointerId: 1, isPrimary: true,
      }));
    },
  }; 'ok'`);

  const seed1 = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    const h1 = T.hash();
    $('#seed').value = '7'; $('#btn-seed').click();
    const ok1 = await T.waitSeed(7);
    const h2 = T.hash();
    $('#seed').value = '20261130'; $('#btn-seed').click();
    const ok2 = await T.waitSeed(20261130);
    const h3 = T.hash();
    return JSON.stringify({ same: h1 === h3, different: h1 !== h2, ok1, ok2, h1, h2, h3 });
  })()`);

  const paint = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    const v = window.__pf.view, w = window.__pf.world;
    const before = w.types.filter(t => t === 7).length;
    const b = $('.brush[data-brush="7"]');
    if (!b.classList.contains('on')) b.click();
    // click a passable cell well away from the markers so painting isn't a marker grab
    let cell = -1;
    for (let i = 0; i < w.passable.length; i += 137) {
      const dx = Math.abs((i % 256) - (w.start % 256)), dy = Math.abs(((i / 256) | 0) - ((w.start / 256) | 0));
      if (w.passable[i] && dx + dy > 45) { cell = i; break; }
    }
    const p = v.screenOf(cell);
    T.pointer('pointerdown', p.x, p.y, 0);
    T.pointer('pointerup', p.x, p.y, 0);
    await new Promise(r2 => setTimeout(r2, 400));
    const after = w.types.filter(t => t === 7).length;
    return JSON.stringify({ before, after, added: after - before, cell: v.pick(p.x, p.y), status: $('#status').textContent });
  })()`);
  await shot('tools/shot-paint.png');

  const explore = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#mode-explore').click();
    await new Promise(r2 => setTimeout(r2, 800));
    const startChar = window.__pf.character();
    const goalBefore = window.__pf.world.goal;
    // click a passable cell 12..40 cells away from the start (framing-independent)
    const v = window.__pf.view, w = window.__pf.world;
    let target = -1;
    for (let i = 0; i < w.passable.length && target < 0; i += 53) {
      const dx = Math.abs((i % 256) - (w.start % 256)), dy = Math.abs(((i / 256) | 0) - ((w.start / 256) | 0));
      if (w.passable[i] && dx + dy > 12 && dx + dy < 60 && v.screenOf(i)) target = i;
    }
    const tp = v.screenOf(target);
    T.pointer('pointerdown', tp.x, tp.y, 0);
    T.pointer('pointerup', tp.x, tp.y, 0);
    await new Promise(r2 => setTimeout(r2, 1500));
    const mid = window.__pf.character();
    await new Promise(r2 => setTimeout(r2, 2500));
    return JSON.stringify({
      moved: Math.hypot(mid.x - startChar.x, mid.z - startChar.z) > 0.5 ||
             Math.hypot(window.__pf.character().x - startChar.x, window.__pf.character().z - startChar.z) > 0.5,
      mid,
      goalMoved: window.__pf.world.goal !== goalBefore,
      status: $('#status').textContent,
      found: window.__pf.session ? window.__pf.session.res.found : null,
      walking: window.__pf.view.walking,
      char0: startChar,
      char1: window.__pf.character(),
    });
  })()`);
  await shot('tools/shot-explore2.png');

  // marker placement: explicit tool + drag
  const place = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#mode-lab').click();
    await new Promise(r => setTimeout(r, 300));
    const v = window.__pf.view, w = window.__pf.world;
    let target = -1;
    for (let i = 0; i < w.passable.length; i += 211) {
      if (w.passable[i] && i !== w.start && i !== w.goal && v.screenOf(i)) { target = i; break; }
    }
    const p = v.screenOf(target);
    const expected = v.pick(p.x, p.y);
    $('#btn-place-start').click();
    T.pointer('pointerdown', p.x, p.y, 0);
    T.pointer('pointerup', p.x, p.y, 0);
    await new Promise(r => setTimeout(r, 300));
    const placed = expected >= 0 && w.start === expected;

    let dest = -1;
    for (let i = target + 4000; i < w.passable.length; i += 97) {
      if (w.passable[i] && i !== w.start && i !== w.goal) { dest = i; break; }
    }
    const a = v.screenOf(w.start), b = v.screenOf(dest);
    T.pointer('pointerdown', a.x, a.y, 0);
    T.pointer('pointermove', b.x, b.y, 0);
    T.pointer('pointerup', b.x, b.y, 0);
    await new Promise(r => setTimeout(r, 300));
    const dropped = v.pick(b.x, b.y);
    return JSON.stringify({ target, expected, placed, dropped, dragged: w.start === dropped, start: w.start, status: $('#status').textContent });
  })()`);

  const keys = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    const body = document.body;
    body.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
    await new Promise(r2 => setTimeout(r2, 200));
    const algo = $('.algo.on').dataset.algo;
    body.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
    await new Promise(r2 => setTimeout(r2, 200));
    const lens = $('#chk-lens').checked;
    return JSON.stringify({ algo, lens, status: $('#status').textContent });
  })()`);

  const compare = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#mode-lab').click();
    $('#btn-compare').click();
    await new Promise(r2 => setTimeout(r2, 7000));
    const rows = [...document.querySelectorAll('#compare-table tbody tr')].map(t => [...t.children].map(c => c.textContent).join(' | '));
    $('input[data-layer="dfs"]').checked = false;
    $('input[data-layer="dfs"]').dispatchEvent(new Event('change'));
    const dfsVisible = window.__pf.view.overlays.dfs.mesh.visible;
    return JSON.stringify({ rows, dfsVisible, algo: $('.algo.on').dataset.algo });
  })()`);
  await shot('tools/shot-compare.png');

  return { seed1, paint, place, explore, keys, compare };
}, { gpu: 'd3d11' });

console.log(JSON.stringify({ out, problems }, null, 2));
