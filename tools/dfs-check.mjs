
import { buildWorld } from '../src/core/world.js';
import { runSearch } from '../src/core/search.js';
const w = buildWorld(20261130);
for (const algo of ['bfs','dfs','astar']) {
  const r = runSearch(w, w.start, w.goal, { algo });
  const p = Array.from(r.path);
  let legal = p.length > 1;
  for (let k=1;k<p.length;k++){
    const a=p[k-1], b=p[k];
    const dx=(b%256)-(a%256), dy=((b/256)|0)-((a/256)|0);
    if (Math.abs(dx)>1||Math.abs(dy)>1||(dx&&dy)) legal=false;
    if (!w.passable[b]) legal=false;
  }
  console.log(algo, JSON.stringify({found:r.found, visited:r.stats.visited, len:r.stats.pathLength, cost:r.stats.pathCost, ms:+r.stats.timeMs.toFixed(1), legal}));
}
console.log('start', w.start, 'goal', w.goal, 'passableCells', w.passableCount);
