// Binary min-heap for A*. Order: f, then h, then insertion order (FIFO tie-break).
function less(x, y) {
  if (x.f !== y.f) return x.f < y.f;
  if (x.h !== y.h) return x.h < y.h;
  return x.seq < y.seq;
}

export class MinHeap {
  constructor() {
    this.a = [];
    this.n = 0;
  }

  get size() {
    return this.n;
  }

  push(f, h, node, seq) {
    const a = this.a;
    const item = { f, h, node, seq };
    let i = this.n++;
    a[i] = item;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(a[i], a[p])) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }

  pop() {
    const a = this.a;
    const top = a[0];
    const last = a[--this.n];
    if (this.n > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let s = i;
        if (l < this.n && less(a[l], a[s])) s = l;
        if (r < this.n && less(a[r], a[s])) s = r;
        if (s === i) break;
        [a[i], a[s]] = [a[s], a[i]];
        i = s;
      }
    }
    return [top.f, top.h, top.node];
  }
}
