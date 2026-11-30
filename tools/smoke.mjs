// Headless smoke test: loads the built app in real Chrome, captures console errors,
// drives a search, and saves a screenshot. No test framework, no browser download.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const URL = process.argv[2] || 'http://127.0.0.1:4173/';
const OUT = process.argv[3] || 'tools/shot.png';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${process.env.TEMP}/pf3d-chrome`,
  '--enable-unsafe-swiftshader',
  '--use-angle=swiftshader',
  '--hide-scrollbars',
  '--window-size=1440,900',
  'about:blank',
], { stdio: 'ignore' });

async function targets() {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  return r.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const waiting = new Map();
    const handlers = [];
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && waiting.has(m.id)) {
        waiting.get(m.id)(m);
        waiting.delete(m.id);
      } else handlers.forEach((h) => h(m));
    };
    ws.onerror = reject;
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((r) => {
        const i = ++id;
        waiting.set(i, r);
        ws.send(JSON.stringify({ id: i, method, params }));
      }),
      on: (h) => handlers.push(h),
      close: () => ws.close(),
    });
  });
}

const problems = [];
try {
  let list = [];
  for (let i = 0; i < 40; i++) {
    try { list = await targets(); if (list.some((t) => t.type === 'page')) break; } catch {}
    await sleep(250);
  }
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no chrome page target');
  const c = await connect(page.webSocketDebuggerUrl);

  await c.send('Runtime.enable');
  await c.send('Log.enable');
  await c.send('Page.enable');
  c.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      problems.push('EXC: ' + (d.exception?.description || d.text));
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      problems.push('LOG: ' + m.params.entry.text);
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      problems.push('CONSOLE: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    }
  });

  await c.send('Page.navigate', { url: URL });
  await sleep(7000);

  const evalJs = async (expr, awaitPromise = false) => {
    const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
    if (r.result?.exceptionDetails) problems.push('EVAL: ' + JSON.stringify(r.result.exceptionDetails));
    return r.result?.result?.value;
  };

  const boot = await evalJs(`JSON.stringify({
    loading: document.querySelector('#loading').className,
    fps: document.querySelector('#fps').textContent,
    status: document.querySelector('#status').textContent,
    seed: document.querySelector('#seed').value,
    canvas: [document.querySelector('#gl').width, document.querySelector('#gl').height],
  })`);

  // drive: run BFS, jump to end, read stats
  const run = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('.algo[data-algo="bfs"]').click();
    $('.algo[data-algo="bfs"]').click(); // re-select resets
    $('#btn-play').click();
    await new Promise(r => setTimeout(r, 1500));
    $('#btn-jump').click();
    await new Promise(r => setTimeout(r, 600));
    return JSON.stringify({
      status: $('#status').textContent,
      visited: $('#st-visited').textContent,
      len: $('#st-len').textContent,
      cost: $('#st-cost').textContent,
      time: $('#st-time').textContent,
      cov: $('#st-cov').textContent,
      fps: $('#fps').textContent,
    });
  })()`, true);

  // compare mode
  const cmp = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#btn-compare').click();
    await new Promise(r => setTimeout(r, 1500));
    return JSON.stringify({ rows: [...document.querySelectorAll('#compare-table tbody tr')].map(t => t.textContent), status: $('#status').textContent });
  })()`, true);

  // lab paint + night + lens
  const misc = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#chk-lens').checked = true; $('#chk-lens').dispatchEvent(new Event('change'));
    $('#hour').value = 22; $('#hour').dispatchEvent(new Event('input'));
    $('.brush[data-brush="7"]').click();
    await new Promise(r => setTimeout(r, 400));
    return JSON.stringify({ clock: $('#clock').textContent, brushOn: $('.brush[data-brush="7"]').className });
  })()`, true);

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync('tools', { recursive: true });
  fs.writeFileSync(OUT, Buffer.from(shot.result.data, 'base64'));

  console.log(JSON.stringify({ boot, run, cmp, misc, problems }, null, 2));
  c.close();
} catch (e) {
  console.error('SMOKE FAILED', e);
  console.log(JSON.stringify({ problems }, null, 2));
} finally {
  chrome.kill();
}
