import { withPage } from './cdp.mjs';
const URL = process.argv[2] || 'http://127.0.0.1:4173/';
const { out, problems } = await withPage(URL, async ({ evalJs }) => {
  const r = await evalJs(`(async () => {
    const $ = s => document.querySelector(s);
    $('#btn-compare').click();
    await new Promise(r2 => setTimeout(r2, 2500));
    const o = window.__pf.view.overlays;
    return JSON.stringify({
      u: Object.fromEntries(Object.keys(o).map(k => [k, o[k].mat.uniforms.uCompare.value])),
      vis: Object.fromEntries(Object.keys(o).map(k => [k, o[k].mesh.visible])),
      checked: [...document.querySelectorAll('#layer-toggles input')].map(c => [c.dataset.layer, c.checked]),
      rows: document.querySelectorAll('#compare-table tbody tr').length,
    });
  })()`);
  return r;
});
console.log(JSON.stringify({ out, problems }, null, 2));
