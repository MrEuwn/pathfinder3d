// Verifies the deployed GitHub Pages build: workers load, world generates, search runs.
import { withPage } from './cdp.mjs';

const URL = process.argv[2] || 'https://mreuwn.github.io/pathfinder3d/';

const { out, problems } = await withPage(URL, async ({ evalJs, shot }) => {
  const boot = await evalJs(`JSON.stringify({
    loading: document.querySelector('#loading')?.className,
    status: document.querySelector('#status')?.textContent,
    seed: document.querySelector('#seed')?.value,
    hasWorld: !!(window.__pf && window.__pf.world),
    assets: [...document.querySelectorAll('script')].map(s => s.src.split('/').pop()),
  })`);
  const run = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('.algo[data-algo="astar"]').click();
    $('#btn-play').click();
    await new Promise(r => setTimeout(r, 2500));
    $('#btn-jump').click();
    await new Promise(r => setTimeout(r, 2500));
    return JSON.stringify({ status: $('#status').textContent, visited: $('#st-visited').textContent,
      len: $('#st-len').textContent, time: $('#st-time').textContent, fps: $('#fps').textContent });
  })()`);
  await shot('tools/live.png');
  return { boot, run };
}, { gpu: 'd3d11' });

console.log(JSON.stringify({ out, problems }, null, 2));
