// Probes one rendered pixel with the cost lens off vs on (proves the uniform/texture path works).
import { withPage } from './cdp.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:4173/';

const { out, problems } = await withPage(URL, async ({ evalJs }) => {
  const probe = await evalJs(`(() => {
    const v = window.__pf.view;
    const gl = v.renderer.getContext();
    const px = (x, y) => {
      v.render();
      const b = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
      return Array.from(b);
    };
    v.setLens(false); const off = px(520, 420);
    v.setLens(true);  const on = px(520, 420);
    v.setLens(false);
    return JSON.stringify({
      lensBefore: v._uniforms.uLens.value,
      off, on,
      changed: off.join() !== on.join(),
      costSample: Array.from(v._costData.slice(32800, 32812)),
      uniforms: Object.keys(v.terrainMat.uniforms),
    });
  })()`);
  return { probe };
});

console.log(JSON.stringify({ out, problems }, null, 2));
