import { buildWorld } from '../core/world.js';

self.onmessage = (e) => {
  const m = e.data;
  if (m.type !== 'gen') return;
  const t0 = performance.now();
  const w = buildWorld(m.seed);
  const genMs = performance.now() - t0;
  self.postMessage(
    {
      type: 'world',
      seed: w.seed,
      heights: w.heights,
      types: w.types,
      cost: w.cost,
      passable: w.passable,
      moisture: w.moisture,
      origTypes: w.origTypes,
      spawn: w.spawn,
      start: w.start,
      goal: w.goal,
      componentSize: w.componentSize,
      passableCount: w.passableCount,
      genMs,
    },
    [w.heights.buffer, w.types.buffer, w.cost.buffer, w.passable.buffer, w.origTypes.buffer, w.moisture.buffer]
  );
};
