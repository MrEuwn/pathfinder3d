// Verifies the search starts from where the avatar is standing.
import { withPage } from './cdp.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:4189/';

const { out, problems } = await withPage(URL, async ({ evalJs, shot, sleep }) => {
  const r = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    const v = window.__pf.view, w = window.__pf.world;
    const cellOf = (p) => {
      const x = Math.floor((p.x + 512) / 4), y = Math.floor((p.z + 512) / 4);
      return { x, y, cell: y * 256 + x };
    };
    const before = { start: w.start, pos: { ...v.character.position }, cell: cellOf(v.character.position) };

    // walk north for ~1.2 s
    const body = document.body;
    body.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
    await new Promise(r => setTimeout(r, 1200));
    body.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true }));
    await new Promise(r => setTimeout(r, 200));

    const afterWalk = { pos: { ...v.character.position }, cell: cellOf(v.character.position) };

    // click a passable cell ~18 cells away
    let target = -1;
    for (let i = 0; i < w.passable.length && target < 0; i += 61) {
      const dx = Math.abs((i % 256) - afterWalk.cell.x), dy = Math.abs(((i / 256) | 0) - afterWalk.cell.y);
      if (w.passable[i] && dx + dy > 14 && dx + dy < 45 && v.screenOf(i)) target = i;
    }
    const p = v.screenOf(target);
    v.renderer.domElement.dispatchEvent(new PointerEvent('pointerdown', { clientX: p.x, clientY: p.y, button: 0, buttons: 1, bubbles: true, pointerId: 1 }));
    v.renderer.domElement.dispatchEvent(new PointerEvent('pointerup', { clientX: p.x, clientY: p.y, button: 0, bubbles: true, pointerId: 1 }));
    await new Promise(r => setTimeout(r, 1200));

    const sess = window.__pf.session;
    return JSON.stringify({
      before,
      afterWalk,
      startAfter: w.start,
      startMatchesFeet: w.start === afterWalk.cell.cell,
      goal: w.goal,
      goalMatchesClick: w.goal === target,
      pathStartsAtFeet: sess ? sess.res.path[0] === afterWalk.cell.cell : null,
      found: sess ? sess.res.found : null,
      status: $('#status').textContent,
      moved: { x: +(afterWalk.pos.x - before.pos.x).toFixed(2), z: +(afterWalk.pos.z - before.pos.z).toFixed(2) },
    });
  })()`);
  await sleep(400);
  await shot('tools/start-from-avatar.png');
  return r;
}, { gpu: 'd3d11' });

console.log(JSON.stringify({ out, problems }, null, 2));
