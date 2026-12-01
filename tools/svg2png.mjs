// Rasterize an SVG file with headless Chrome so it can be eyeballed/inspected.
import { withPage } from './cdp.mjs';
import path from 'node:path';

const file = process.argv[2] || 'bench/chart.svg';
const out = process.argv[3] || 'bench/chart.png';
const url = 'file:///' + path.resolve(file).replace(/\\/g, '/');

const { problems } = await withPage(url, async ({ shot }) => {
  await shot(out);
  return 'ok';
}, { gpu: 'd3d11' });

console.log(JSON.stringify({ out, problems }));
