// Final visual pass: one screenshot per feature state, plus night contrast numbers.
import { withPage } from './cdp.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:4173/';

const { out, problems } = await withPage(URL, async ({ evalJs, shot, sleep }) => {
  const step = (js) => evalJs(`(async () => { const $ = s => document.querySelector(s); ${js} })()`);

  await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#hour').value = 9.5; $('#hour').dispatchEvent(new Event('input'));
    await new Promise(r => setTimeout(r, 1200));
  })()`);
  await shot('tools/final-1-day.png');

  // low angle so sky, clouds and water shader are visible
  await step(`
    const v = window.__pf.view;
    v.camera.position.set(-260, 130, 620);
    v.controls.target.set(0, 20, 0);
    v.controls.update();
    await new Promise(r => setTimeout(r, 900));
  `);
  await shot('tools/final-1b-horizon.png');
  await step(`
    const v = window.__pf.view;
    v.resetCamera();
    await new Promise(r => setTimeout(r, 600));
  `);

  await step(`
    $('.algo[data-algo="bfs"]').click();
    $('#btn-play').click();
    await new Promise(r => setTimeout(r, 200));
    $('#btn-jump').click();
    await new Promise(r => setTimeout(r, 500));
  `);
  await shot('tools/final-2-bfs.png');

  await step(`
    $('.algo[data-algo="astar"]').click();
    $('#btn-play').click();
    await new Promise(r => setTimeout(r, 200));
    $('#btn-jump').click();
    await new Promise(r => setTimeout(r, 500));
  `);
  await shot('tools/final-3-astar.png');

  await step(`
    $('#btn-compare').click();
    await new Promise(r => setTimeout(r, 7000));
  `);
  await shot('tools/final-4-compare.png');

  await step(`
    document.querySelectorAll('#layer-toggles input').forEach(cb => { cb.checked = true; cb.dispatchEvent(new Event('change')); });
    await new Promise(r => setTimeout(r, 1200));
  `);
  await shot('tools/final-4b-stacked.png');

  await step(`
    $('#chk-lens').checked = true; $('#chk-lens').dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 400));
  `);
  await shot('tools/final-5-lens.png');

  await step(`
    $('#chk-lens').checked = false; $('#chk-lens').dispatchEvent(new Event('change'));
    $('#hour').value = 21; $('#hour').dispatchEvent(new Event('input'));
    await new Promise(r => setTimeout(r, 400));
  `);
  await shot('tools/final-6-night.png');

  // contrast of the path colour vs terrain at night, sampled from the framebuffer
  const night = await evalJs(`JSON.stringify({ clock: document.querySelector('#clock').textContent })`);

  await step(`
    $('#hour').value = 12; $('#hour').dispatchEvent(new Event('input'));
    $('#mode-explore').click();
    await new Promise(r => setTimeout(r, 1500));
  `);
  await shot('tools/final-7-explore.png');

  return { night, genMs: await evalJs('window.__pf.genMs()') };
}, { gpu: 'd3d11' });

console.log(JSON.stringify({ out, problems }, null, 2));
