// Scenario check: day view, A* animation mid-flight, explore mode, rAF health.
import { withPage } from './cdp.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:4173/';

const { out, problems } = await withPage(URL, async ({ evalJs, shot, sleep }) => {
  const boot = await evalJs(`JSON.stringify({
    loading: document.querySelector('#loading').className,
    fps: document.querySelector('#fps').textContent,
    status: document.querySelector('#status').textContent,
  })`);

  // does requestAnimationFrame actually tick?
  const raf = await evalJs(`Promise.race([
    new Promise(r => { let n = 0; const t0 = performance.now();
      (function tick(){ n++; if (performance.now() - t0 > 700) r('raf ticks: ' + n); else requestAnimationFrame(tick); })(); }),
    new Promise(r => setTimeout(() => r('raf STALLED'), 3000)),
  ])`);

  const day = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#hour').value = 10; $('#hour').dispatchEvent(new Event('input'));
    $('#chk-lens').checked = false; $('#chk-lens').dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 500));
    return 'ok';
  })()`);
  await sleep(600);
  await shot('tools/shot-day.png');

  const astar = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('.algo[data-algo="astar"]').click();
    $('#btn-play').click();
    await new Promise(r => setTimeout(r, 2500));
    return JSON.stringify({
      status: $('#status').textContent, visited: $('#st-visited').textContent,
      frontier: $('#st-frontier').textContent, fps: $('#fps').textContent,
      play: $('#btn-play').textContent,
    });
  })()`);
  await shot('tools/shot-astar.png');

  const runStats = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#btn-jump').click();
    await new Promise(r => setTimeout(r, 400));
    return JSON.stringify({ status: $('#status').textContent, visited: $('#st-visited').textContent,
      len: $('#st-len').textContent, cost: $('#st-cost').textContent, time: $('#st-time').textContent });
  })()`);
  await shot('tools/shot-astar-end.png');

  const explore = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#mode-explore').click();
    await new Promise(r => setTimeout(r, 1200));
    const char = window.__pf ? window.__pf.character() : null;
    return JSON.stringify({ mode: $('#mode-explore').className, char });
  })()`);
  await shot('tools/shot-explore.png');

  return { boot, raf, day, astar, runStats, explore };
}, { gpu: 'd3d11' });

console.log(JSON.stringify({ out, problems }, null, 2));
