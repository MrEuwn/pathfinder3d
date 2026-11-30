// Close-up of the avatar: camera parked 3 m away, plus a structural dump.
import { withPage } from './cdp.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:4184/';

const { out, problems } = await withPage(URL, async ({ evalJs, shot, sleep }) => {
  const info = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    const v = window.__pf.view, w = window.__pf.world;
    $('#mode-explore').click();
    await new Promise(r => setTimeout(r, 800));
    const c = v.character;
    const parts = [];
    c.traverse(o => {
      if (o.isMesh) {
        const b = new (o.geometry.boundingBox?.constructor || Object)();
        o.geometry.computeBoundingBox();
        parts.push({
          geo: o.geometry.type,
          mat: Array.isArray(o.material) ? o.material.length + ' mats' : o.material.color?.getHexString(),
          y: +o.getWorldPosition(new (o.position.constructor)()).y.toFixed(2),
          h: +(o.geometry.boundingBox.max.y - o.geometry.boundingBox.min.y).toFixed(2),
        });
      }
    });
    // park the camera in front of the avatar
    const p = c.position;
    v.controls.target.set(p.x, p.y + 1.4, p.z);
    v.camera.position.set(p.x + 2.6, p.y + 2.6, p.z + 4.6);
    v.controls.update();
    await new Promise(r => setTimeout(r, 900));
    return JSON.stringify({ parts, visible: c.visible, pos: { x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: +p.z.toFixed(1) } });
  })()`);
  await sleep(600);
  await shot('tools/avatar.png');
  return info;
}, { gpu: 'd3d11', size: '900,700' });

console.log(JSON.stringify({ out, problems }, null, 2));
