/**
 * Routage dans le magasin : grille 10×10 (viewBox 1000×1000) où les gondoles
 * sont des obstacles. Dijkstra avec pénalité de virage → le tracé passe dans
 * les allées, jamais à travers les rayons.
 */
export interface Point {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const CELL = 10;
const TURN_COST = 3;

export interface RouterOptions {
  width: number;
  height: number;
  /** zone où l'on peut marcher (le reste est dehors) */
  walkable: { x1: number; y1: number; x2: number; y2: number };
}

const DIRS: Array<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

class MinHeap {
  private a: Array<[number, number]> = [];
  get size() {
    return this.a.length;
  }
  push(cost: number, id: number) {
    const a = this.a;
    a.push([cost, id]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

export function createRouter(obstacles: Rect[], opts: RouterOptions) {
  const NX = Math.ceil(opts.width / CELL);
  const NY = Math.ceil(opts.height / CELL);
  const WALL = opts.walkable;
  const blocked = new Uint8Array(NX * NY);
  for (let cy = 0; cy < NY; cy++) {
    for (let cx = 0; cx < NX; cx++) {
      const px = cx * CELL + CELL / 2;
      const py = cy * CELL + CELL / 2;
      let b = px < WALL.x1 || px > WALL.x2 || py < WALL.y1 || py > WALL.y2;
      if (!b) {
        b = obstacles.some((r) => px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height);
      }
      blocked[cy * NX + cx] = b ? 1 : 0;
    }
  }

  const toCell = (p: Point) => ({
    cx: Math.max(0, Math.min(NX - 1, Math.floor(p.x / CELL))),
    cy: Math.max(0, Math.min(NY - 1, Math.floor(p.y / CELL))),
  });
  const center = (cx: number, cy: number): Point => ({ x: cx * CELL + CELL / 2, y: cy * CELL + CELL / 2 });

  /** Case libre la plus proche (anneaux croissants). */
  function snap(p: Point): Point {
    const { cx, cy } = toCell(p);
    for (let r = 0; r < Math.max(NX, NY); r++) {
      let best: { cx: number; cy: number; d: number } | null = null;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= NX || y >= NY || blocked[y * NX + x]) continue;
          const d = dx * dx + dy * dy;
          if (!best || d < best.d) best = { cx: x, cy: y, d };
        }
      }
      if (best) return center(best.cx, best.cy);
    }
    return p;
  }

  const cache = new Map<string, Point[]>();

  function findPath(a: Point, b: Point): Point[] {
    const key = `${a.x},${a.y}>${b.x},${b.y}`;
    const hit = cache.get(key);
    if (hit) return hit;

    const s = toCell(snap(a));
    const t = toCell(snap(b));
    const start = s.cy * NX + s.cx;
    const goal = t.cy * NX + t.cx;
    // état = cellule * 5 + direction (4 = aucune)
    const dist = new Float64Array(NX * NY * 5).fill(Infinity);
    const prev = new Int32Array(NX * NY * 5).fill(-1);
    const heap = new MinHeap();
    dist[start * 5 + 4] = 0;
    heap.push(0, start * 5 + 4);
    let endState = -1;

    while (heap.size > 0) {
      const [cost, state] = heap.pop();
      if (cost > dist[state]) continue;
      const cell = Math.floor(state / 5);
      const dir = state % 5;
      if (cell === goal) {
        endState = state;
        break;
      }
      const cx = cell % NX;
      const cy = Math.floor(cell / NX);
      for (let d = 0; d < 4; d++) {
        const nx = cx + DIRS[d][0];
        const ny = cy + DIRS[d][1];
        if (nx < 0 || ny < 0 || nx >= NX || ny >= NY) continue;
        const ncell = ny * NX + nx;
        if (blocked[ncell]) continue;
        const nc = cost + 1 + (dir !== 4 && dir !== d ? TURN_COST : 0);
        const ns = ncell * 5 + d;
        if (nc < dist[ns]) {
          dist[ns] = nc;
          prev[ns] = state;
          heap.push(nc, ns);
        }
      }
    }

    let pts: Point[];
    if (endState < 0) {
      pts = [a, b]; // inaccessible : ligne droite plutôt que rien
    } else {
      const cells: Point[] = [];
      for (let st = endState; st !== -1; st = prev[st]) {
        const cell = Math.floor(st / 5);
        cells.push(center(cell % NX, Math.floor(cell / NX)));
      }
      cells.reverse();
      // supprime les points alignés
      pts = cells.filter((p, i) => {
        if (i === 0 || i === cells.length - 1) return true;
        const q = cells[i - 1];
        const n = cells[i + 1];
        return !((q.x === p.x && p.x === n.x) || (q.y === p.y && p.y === n.y));
      });
    }
    cache.set(key, pts);
    return pts;
  }

  /** Polyligne complète passant par tous les points, dans l'ordre. */
  function route(points: Point[]): Point[] {
    const out: Point[] = [];
    for (let i = 0; i < points.length - 1; i++) {
      const seg = findPath(points[i], points[i + 1]);
      out.push(...(out.length ? seg.slice(1) : seg));
    }
    return out;
  }

  return { snap, route, isBlocked: (p: Point) => blocked[toCell(p).cy * NX + toCell(p).cx] === 1 };
}

/** Polyligne → chemin SVG avec angles arrondis. */
export function roundedPath(points: Point[], radius = 8): string {
  if (points.length === 0) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i - 1];
    const c = points[i];
    const n = points[i + 1];
    const l1 = Math.hypot(c.x - p.x, c.y - p.y);
    const l2 = Math.hypot(n.x - c.x, n.y - c.y);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    const a = { x: c.x - ((c.x - p.x) / l1) * r, y: c.y - ((c.y - p.y) / l1) * r };
    const b = { x: c.x + ((n.x - c.x) / l2) * r, y: c.y + ((n.y - c.y) / l2) * r };
    d += ` L ${a.x} ${a.y} Q ${c.x} ${c.y} ${b.x} ${b.y}`;
  }
  const last = points[points.length - 1];
  if (points.length > 1) d += ` L ${last.x} ${last.y}`;
  return d;
}
