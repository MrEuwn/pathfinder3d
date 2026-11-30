// Performance probe. Uses the real GPU when the host allows it (--use-angle=d3d11).
import { spawn } from 'node:child_process';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9455;
const URL = process.argv[2] || 'http://127.0.0.1:4173/';
const gpu = process.argv[3] || 'd3d11';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${process.env.TEMP}/pf3d-perf`,
  `--use-angle=${gpu}`,
  '--disable-frame-rate-limit',
  '--disable-gpu-vsync',
  '--window-size=1440,900',
  'about:blank',
], { stdio: 'ignore' });

try {
  let list = [];
  for (let i = 0; i < 60; i++) {
    try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (list.some(t => t.type === 'page')) break; } catch {}
    await sleep(250);
  }
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const waiting = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
  await new Promise(r => { ws.onopen = r; });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: URL });
  await sleep(7000);

  const probe = await send('Runtime.evaluate', {
    expression: `(async () => {
      const frame = () => new Promise(r => requestAnimationFrame(r));
      await frame(); await frame();
      const t0 = performance.now(); let n = 0;
      while (performance.now() - t0 < 3000) { await frame(); n++; }
      const fps = n / ((performance.now() - t0) / 1000);
      let gl = 'n/a';
      try {
        const dbg = window.__pf.view.renderer.getContext().getExtension('WEBGL_debug_renderer_info');
        gl = dbg ? window.__pf.view.renderer.getContext().getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'masked';
      } catch (e) { gl = 'err'; }
      return JSON.stringify({ fps: +fps.toFixed(1), gpu: gl, draw: window.__pf.info(), genMs: +(window.__pf.genMs() || 0).toFixed(0) });
    })()`,
    returnByValue: true,
    awaitPromise: true,
  });
  console.log(JSON.stringify(JSON.parse(probe.result.result.value), null, 2));
  ws.close();
} finally {
  spawn('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
}
