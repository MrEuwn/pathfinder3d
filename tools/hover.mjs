// Verifies the in-world hover inspector: tooltip text, cell highlight, explore default.
import { withPage } from './cdp.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:4188/';

const { out, problems } = await withPage(URL, async ({ evalJs, shot, sleep }) => {
  const boot = await evalJs(`JSON.stringify({
    mode: document.querySelector('#mode-explore').className,
    labHidden: getComputedStyle(document.querySelector('#lab-section')).display,
    status: document.querySelector('#status').textContent,
    charVisible: window.__pf.character().visible,
  })`);

  const hover = await evalJs(`(async () => {
    const v = window.__pf.view, w = window.__pf.world;
    // hover a passable cell a few cells from the spawn
    let cell = -1;
    for (let i = 0; i < w.passable.length && cell < 0; i += 97) {
      const dx = Math.abs((i % 256) - (w.start % 256)), dy = Math.abs(((i / 256) | 0) - ((w.start / 256) | 0));
      if (w.passable[i] && dx + dy > 3 && dx + dy < 20) cell = i;
    }
    const p = v.screenOf(cell);
    const c = document.querySelector('#gl');
    c.dispatchEvent(new PointerEvent('pointermove', { clientX: p.x, clientY: p.y, bubbles: true, pointerId: 1 }));
    await new Promise(r => setTimeout(r, 400));
    const tip = document.querySelector('#tip');
    return JSON.stringify({ cell, hidden: tip.hidden, text: tip.textContent.replace(/\\s+/g, ' ').trim().slice(0, 220),
      hoverVisible: window.__pf.view.hover.visible });
  })()`);
  await shot('tools/hover.png');

  const run = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#btn-play').click();
    await new Promise(r => setTimeout(r, 3000));
    const v = window.__pf.view, w = window.__pf.world;
    const layer = v.overlays[window.__pf.S.algo];
    // hover a visited cell to read its order
    let cell = -1;
    for (let i = 0; i < w.passable.length && cell < 0; i += 41) {
      if (layer.data[i * 4] === 2 && v.screenOf(i)) cell = i;
    }
    const p = v.screenOf(cell);
    document.querySelector('#gl').dispatchEvent(new PointerEvent('pointermove', { clientX: p.x, clientY: p.y, bubbles: true, pointerId: 1 }));
    await new Promise(r => setTimeout(r, 500));
    return JSON.stringify({ status: $('#status').textContent, tip: document.querySelector('#tip').textContent.replace(/\\s+/g, ' ').slice(0, 200) });
  })()`);
  await sleep(300);
  await shot('tools/hover2.png');

  return { boot, hover, run };
}, { gpu: 'd3d11' });

console.log(JSON.stringify({ out, problems }, null, 2));
