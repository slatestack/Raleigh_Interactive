// Road and footpath networks built from campus.json polylines (Overture segments meet at
// shared end points), with nearest-node lookup and A* routing. Map metres: x east, y north.

const SNAP = 0.6;

export class Network {
  /** roads: campus.json road items to include; cost(item) scales edge length. */
  constructor(roads, cost = () => 1) {
    this.nodes = [];          // {x, y, edges: [edgeIndex]}
    this.edges = [];          // {a, b, pts:[x,y,...], len, item, cost}
    const key = new Map();
    const node = (x, y) => {
      const k = `${Math.round(x / SNAP)},${Math.round(y / SNAP)}`;
      let i = key.get(k);
      if (i === undefined) { i = this.nodes.length; this.nodes.push({ x, y, edges: [] }); key.set(k, i); }
      return i;
    };
    for (const { r, p } of splitAtJunctions(roads)) {
      if (p.length < 4) continue;
      let len = 0;
      for (let i = 0; i < p.length - 2; i += 2) len += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      if (len < 0.5) continue;
      const a = node(p[0], p[1]), b = node(p[p.length - 2], p[p.length - 1]);
      if (a === b) continue;
      const e = this.edges.length;
      this.edges.push({ a, b, pts: p, len, item: r, cost: len * cost(r) });
      this.nodes[a].edges.push(e);
      this.nodes[b].edges.push(e);
    }
    this.markComponents();
    this.buildGrid();
  }

  markComponents() {
    const comp = new Int32Array(this.nodes.length).fill(-1);
    const sizes = [];
    for (let s = 0; s < this.nodes.length; s++) {
      if (comp[s] >= 0) continue;
      const id = sizes.length;
      let size = 0;
      const stack = [s];
      comp[s] = id;
      while (stack.length) {
        const n = stack.pop();
        size++;
        for (const e of this.nodes[n].edges) {
          const o = this.other(e, n);
          if (comp[o] < 0) { comp[o] = id; stack.push(o); }
        }
      }
      sizes.push(size);
    }
    this.comp = comp;
    this.main = sizes.indexOf(Math.max(...sizes, 0));
  }

  buildGrid() {
    this.cell = 40;
    this.grid = new Map();
    this.nodes.forEach((n, i) => {
      if (this.comp[i] !== this.main) return;
      const k = `${Math.floor(n.x / this.cell)},${Math.floor(n.y / this.cell)}`;
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(i);
    });
    this.mainNodes = this.nodes.map((_, i) => i).filter((i) => this.comp[i] === this.main);
  }

  other(e, n) { const E = this.edges[e]; return E.a === n ? E.b : E.a; }

  /** Nearest node in the main connected component, within maxDist metres (or -1). */
  nearest(x, y, maxDist = 120) {
    const r = Math.ceil(maxDist / this.cell);
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    let best = -1, bd = maxDist;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const a = this.grid.get(`${cx + dx},${cy + dy}`);
      if (!a) continue;
      for (const i of a) {
        const d = Math.hypot(this.nodes[i].x - x, this.nodes[i].y - y);
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best;
  }

  /** Polyline points along edge e, starting at node `from`. */
  edgePoints(e, from) {
    const E = this.edges[e];
    const p = E.pts;
    if (E.a === from) return p;
    const out = [];
    for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i], p[i + 1]);
    return out;
  }

  /** A* from node s to node t; returns a flat [x,y,...] polyline or null. */
  route(s, t) {
    if (s < 0 || t < 0) return null;
    if (s === t) return [this.nodes[s].x, this.nodes[s].y];
    const N = this.nodes, T = N[t];
    const g = new Map([[s, 0]]), came = new Map();
    const open = new Heap();
    open.push(s, Math.hypot(N[s].x - T.x, N[s].y - T.y));
    const closed = new Set();
    let guard = 0;
    while (open.size && guard++ < 60000) {
      const n = open.pop();
      if (n === t) break;
      if (closed.has(n)) continue;
      closed.add(n);
      for (const e of N[n].edges) {
        const o = this.other(e, n);
        const ng = g.get(n) + this.edges[e].cost;
        if (ng < (g.get(o) ?? Infinity)) {
          g.set(o, ng); came.set(o, [n, e]);
          open.push(o, ng + Math.hypot(N[o].x - T.x, N[o].y - T.y));
        }
      }
    }
    if (!came.has(t)) return null;
    const steps = [];
    for (let n = t; n !== s;) { const [p, e] = came.get(n); steps.push([p, e]); n = p; }
    steps.reverse();
    const out = [];
    for (const [from, e] of steps) {
      const pts = this.edgePoints(e, from);
      for (let i = out.length ? 2 : 0; i < pts.length; i += 2) out.push(pts[i], pts[i + 1]);
    }
    return out;
  }
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (v[p] <= v[i]) break;
      [k[p], k[i]] = [k[i], k[p]]; [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop() {
    const k = this.k, v = this.v;
    const top = k[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      k[0] = lk; v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < k.length && v[l] < v[m]) m = l;
        if (r < k.length && v[r] < v[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]]; [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Walk along a flat polyline: returns [x, y, dirX, dirY] at distance s. */
export function pointAlong(p, s) {
  for (let i = 0; i < p.length - 2; i += 2) {
    const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1];
    const l = Math.hypot(dx, dy);
    if (s <= l || i >= p.length - 4) {
      const t = l > 0 ? Math.min(1, Math.max(0, s / l)) : 0;
      return [p[i] + dx * t, p[i + 1] + dy * t, l > 0 ? dx / l : 1, l > 0 ? dy / l : 0];
    }
    s -= l;
  }
  return [p[0], p[1], 1, 0];
}

export function polyLength(p) {
  let l = 0;
  for (let i = 0; i < p.length - 2; i += 2) l += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
  return l;
}

/**
 * Map lines often meet mid-line (a path joining the middle of another) or stop just short.
 * Split every line at vertices it shares with another line, and snap loose ends within
 * TOL metres onto the nearest other line (splitting it there), so the graph is connected.
 */
function splitAtJunctions(roads, TOL = 2.0) {
  const lines = roads.filter((r) => r.p.length >= 4).map((r) => ({ r, p: r.p.slice(), cuts: new Map() }));
  const vkey = (x, y) => `${Math.round(x / SNAP)},${Math.round(y / SNAP)}`;
  const count = new Map();
  for (const L of lines) {
    const seen = new Set();
    for (let i = 0; i < L.p.length; i += 2) {
      const k = vkey(L.p[i], L.p[i + 1]);
      if (seen.has(k)) continue;
      seen.add(k);
      count.set(k, (count.get(k) || 0) + 1);
    }
  }
  // segment grid for T-junction snapping
  const C = 20, grid = new Map();
  lines.forEach((L, li) => {
    for (let i = 0; i < L.p.length - 2; i += 2) {
      const x0 = Math.min(L.p[i], L.p[i + 2]) - TOL, x1 = Math.max(L.p[i], L.p[i + 2]) + TOL;
      const y0 = Math.min(L.p[i + 1], L.p[i + 3]) - TOL, y1 = Math.max(L.p[i + 1], L.p[i + 3]) + TOL;
      for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gy = Math.floor(y0 / C); gy <= Math.floor(y1 / C); gy++) {
        const k = `${gx},${gy}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push([li, i]);
      }
    }
  });
  lines.forEach((L, li) => {
    for (const end of [0, L.p.length - 2]) {
      const x = L.p[end], y = L.p[end + 1];
      if ((count.get(vkey(x, y)) || 0) > 1) continue; // already shared
      let best = null, bd = TOL;
      for (const [lj, i] of grid.get(`${Math.floor(x / C)},${Math.floor(y / C)}`) || []) {
        if (lj === li) continue;
        const q = lines[lj].p;
        const ax = q[i], ay = q[i + 1], bx = q[i + 2], by = q[i + 3];
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
        const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px - x, py - y);
        if (d < bd) { bd = d; best = [lj, i, t, px, py]; }
      }
      if (!best) continue;
      const [lj, i, t, px, py] = best;
      L.p[end] = px; L.p[end + 1] = py;                      // move the loose end onto the other line
      const cuts = lines[lj].cuts;
      if (!cuts.has(i)) cuts.set(i, []);
      cuts.get(i).push([t, px, py]);                          // and split that line there
      const k = vkey(px, py);
      count.set(k, (count.get(k) || 0) + 2);
    }
  });
  const out = [];
  for (const L of lines) {
    // rebuild the point list with inserted cut points, remembering which indices are junctions
    const pts = [], junction = [];
    for (let i = 0; i < L.p.length; i += 2) {
      pts.push(L.p[i], L.p[i + 1]);
      junction.push((count.get(vkey(L.p[i], L.p[i + 1])) || 0) > 1);
      const cuts = L.cuts.get(i);
      if (cuts && i < L.p.length - 2) {
        cuts.sort((a, b) => a[0] - b[0]);
        for (const [t, px, py] of cuts) {
          if (t <= 0.001 || t >= 0.999) { junction[junction.length - (t <= 0.001 ? 1 : 0)] = true; continue; }
          pts.push(px, py); junction.push(true);
        }
      }
    }
    let start = 0;
    for (let v = 1; v < junction.length; v++) {
      if (junction[v] || v === junction.length - 1) {
        if (v > start) out.push({ r: L.r, p: pts.slice(start * 2, v * 2 + 2) });
        start = v;
      }
    }
  }
  return out;
}
