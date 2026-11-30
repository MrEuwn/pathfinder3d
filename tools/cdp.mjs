// Minimal CDP driver: launches headless Chrome, opens one page, lets a scenario drive it.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function withPage(url, fn, { port = 9200 + Math.floor(Math.random() * 300), size = '1440,900', gpu = 'swiftshader' } = {}) {
  const gpuFlags = gpu === 'swiftshader'
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    : [`--use-angle=${gpu}`, '--disable-frame-rate-limit', '--disable-gpu-vsync'];
  const chrome = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${process.env.TEMP}/pf3d-chrome-${port}`,
    ...gpuFlags,
    '--hide-scrollbars',
    `--window-size=${size}`,
    'about:blank',
  ], { stdio: 'ignore' });

  const problems = [];
  try {
    let list = [];
    for (let i = 0; i < 60; i++) {
      try {
        list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        if (list.some((t) => t.type === 'page')) break;
      } catch {}
      await sleep(250);
    }
    const page = list.find((t) => t.type === 'page');
    if (!page) throw new Error('no page target');

    const ws = new WebSocket(page.webSocketDebuggerUrl);
    let id = 0;
    const waiting = new Map();
    const handlers = [];
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
      else handlers.forEach((h) => h(m));
    };
    await Promise.race([
      new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }),
      sleep(10000).then(() => { throw new Error('devtools socket did not open'); }),
    ]);

    const send = (method, params = {}) => new Promise((r) => {
      const i = ++id;
      waiting.set(i, r);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    handlers.push((m) => {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        problems.push('EXC: ' + (d.exception?.description || d.text));
      } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
        if (!/favicon/.test(m.params.entry.url || '')) problems.push('LOG: ' + m.params.entry.text);
      } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        problems.push('CONSOLE: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
      }
    });

    await send('Runtime.enable');
    await send('Log.enable');
    await send('Page.enable');
    await send('Page.navigate', { url });
    await sleep(9000);

    const evalJs = async (expr, awaitPromise = true) => {
      const r = await Promise.race([
        send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise }),
        sleep(90000).then(() => { problems.push('EVAL TIMEOUT: ' + expr.slice(0, 80)); return { result: {} }; }),
      ]);
      if (r.result?.exceptionDetails) problems.push('EVAL: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
      return r.result?.result?.value;
    };
    const shot = async (path) => {
      const s = await send('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(path.split('/').slice(0, -1).join('/') || '.', { recursive: true });
      fs.writeFileSync(path, Buffer.from(s.result.data, 'base64'));
    };

    const out = await fn({ evalJs, shot, send, sleep });
    ws.close();
    return { out, problems };
  } finally {
    // kill the whole tree, otherwise the helper processes keep the profile locked
    try { spawn('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  }
}
