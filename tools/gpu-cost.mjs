// Isolates render cost per object: measures ms/frame with different layers hidden.
import { withPage } from './cdp.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:4184/';

const { out, problems } = await withPage(URL, async ({ evalJs }) => {
  const r = await evalJs(`(async () => {
    const v = window.__pf.view;
    const gl = v.renderer.getContext();
    const cost = (n = 12) => {
      v.render(1);
      gl.finish();
      const t0 = performance.now();
      for (let i = 0; i < n; i++) v.render(1 + i * 0.016);
      gl.finish();
      return +((performance.now() - t0) / n).toFixed(2);
    };
    const raf = () => new Promise(res => {
      let n = 0; const t0 = performance.now();
      const tick = () => { n++; if (performance.now() - t0 > 2000) res(+(n / ((performance.now() - t0) / 1000)).toFixed(1)); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });

    const all = cost();
    const rafFps = await raf();

    v.sky.visible = false;
    const noSky = cost();
    v.water.visible = false;
    const noWater = cost();
    v.terrain.visible = false;
    const noTerrain = cost();
    for (const k of Object.keys(v.overlays)) v.overlays[k].mesh.visible = false;
    const nothing = cost();

    v.sky.visible = true; v.water.visible = true; v.terrain.visible = true;
    v.globals.uNight.value = 0.0;
    return JSON.stringify({ all, rafFps, noSky, noWater, noTerrain, nothing,
      res: gl.getParameter(gl.SAMPLES) });
  })()`);
  return r;
}, { gpu: 'd3d11' });

console.log(JSON.stringify({ out, problems }, null, 2));
