import { runSearch } from '../core/search.js';

// Holds its own copy of the navgrid: the UI thread never blocks on a search.
let nav = null;

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'world') {
    nav = {
      size: m.size,
      heights: m.heights,
      cost: m.cost,
      passable: m.passable,
      passableCount: m.passableCount,
    };
    return;
  }
  if (m.type !== 'run' || !nav) return;

  const r = runSearch(nav, m.start, m.goal, {
    algo: m.algo,
    diagonal: m.diagonal,
    useCost: m.useCost,
  });
  self.postMessage(
    {
      type: 'result',
      id: m.id,
      algo: m.algo,
      found: r.found,
      truncated: r.truncated,
      path: r.path,
      events: r.events,
      stats: r.stats,
    },
    [r.path.buffer, r.events.node.buffer, r.events.type.buffer]
  );
};
