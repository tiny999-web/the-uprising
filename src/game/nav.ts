import { WORLD } from './config';

export type Obstacle = { minX: number; maxX: number; minZ: number; maxZ: number; tag?: string };

const CELL = 1.0;

/** Navigation grid: obstacle raster + A* + line-of-sight. */
export class NavGrid {
  readonly half = WORLD.size / 2;
  readonly cells = Math.ceil(WORLD.size / CELL);
  private readonly blocked: Uint8Array;
  readonly obstacles: Obstacle[] = [];

  constructor() {
    this.blocked = new Uint8Array(this.cells * this.cells);
  }

  private idx(cx: number, cz: number): number {
    return cz * this.cells + cx;
  }

  private inBounds(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.cells && cz < this.cells;
  }

  /** Mark an axis-aligned obstacle into the grid (with an agent-radius margin). */
  addObstacle(o: Obstacle, margin = 0.45): void {
    this.obstacles.push(o);
    const c0 = Math.floor((o.minX - margin + this.half) / CELL);
    const c1 = Math.floor((o.maxX + margin + this.half) / CELL);
    const r0 = Math.floor((o.minZ - margin + this.half) / CELL);
    const r1 = Math.floor((o.maxZ + margin + this.half) / CELL);
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        if (this.inBounds(c, r)) this.blocked[this.idx(c, r)] = 1;
      }
    }
  }

  isBlockedWorld(x: number, z: number): boolean {
    const c = Math.floor((x + this.half) / CELL);
    const r = Math.floor((z + this.half) / CELL);
    if (!this.inBounds(c, r)) return true;
    return this.blocked[this.idx(c, r)] === 1;
  }

  /** Nearest walkable world point to (x,z) via a small spiral search. */
  nearestWalkable(x: number, z: number): { x: number; z: number } {
    if (!this.isBlockedWorld(x, z)) return { x, z };
    for (let ring = 1; ring < 24; ring += 1) {
      for (let dz = -ring; dz <= ring; dz += 1) {
        for (let dx = -ring; dx <= ring; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const nx = x + dx * CELL;
          const nz = z + dz * CELL;
          if (!this.isBlockedWorld(nx, nz)) return { x: nx, z: nz };
        }
      }
    }
    return { x: 0, z: 0 };
  }

  /**
   * A* on the navigation grid. Returns world-space waypoints (cell centers),
   * excluding the start cell. Falls back to a straight line if unreachable.
   */
  findPath(sx: number, sz: number, tx: number, tz: number): Array<{ x: number; z: number }> {
    const start = this.toCell(sx, sz);
    const goal = this.toCell(tx, tz);
    if (!this.inBounds(goal.c, goal.r)) return [{ x: tx, z: tz }];
    if (this.blocked[this.idx(goal.c, goal.r)] === 1) {
      const fix = this.nearestWalkable(tx, tz);
      return this.findPath(sx, sz, fix.x, fix.z);
    }

    const total = this.cells * this.cells;
    const gScore = new Float32Array(total).fill(Infinity);
    const fScore = new Float32Array(total).fill(Infinity);
    const cameFrom = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);

    const sIdx = this.idx(start.c, start.r);
    const gIdx = this.idx(goal.c, goal.r);
    gScore[sIdx] = 0;
    fScore[sIdx] = this.heuristic(start.c, start.r, goal.c, goal.r);

    // Binary-ish open set via array + sort is fine at 60x60 with infrequent replans.
    const open: number[] = [sIdx];

    const neighbors = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414],
    ];

    let iterations = 0;
    while (open.length > 0 && iterations < 8000) {
      iterations += 1;
      // Pick lowest fScore.
      let bestAt = 0;
      for (let i = 1; i < open.length; i += 1) {
        if (fScore[open[i]] < fScore[open[bestAt]]) bestAt = i;
      }
      const current = open[bestAt];
      open[bestAt] = open[open.length - 1];
      open.pop();

      if (current === gIdx) return this.reconstruct(cameFrom, current, sx, sz);

      closed[current] = 1;
      const cc = current % this.cells;
      const cr = Math.floor(current / this.cells);

      for (const [dc, dr, cost] of neighbors) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (!this.inBounds(nc, nr)) continue;
        const nIdx = this.idx(nc, nr);
        if (this.blocked[nIdx] === 1 || closed[nIdx] === 1) continue;
        // Prevent diagonal corner-cutting through blocked cells.
        if (dc !== 0 && dr !== 0) {
          if (this.blocked[this.idx(cc + dc, cr)] === 1 || this.blocked[this.idx(cc, cr + dr)] === 1) continue;
        }
        const tentative = gScore[current] + cost;
        if (tentative < gScore[nIdx]) {
          cameFrom[nIdx] = current;
          gScore[nIdx] = tentative;
          fScore[nIdx] = tentative + this.heuristic(nc, nr, goal.c, goal.r);
          if (!open.includes(nIdx)) open.push(nIdx);
        }
      }
    }

    // Unreachable: walk straight toward the goal (caller clamps against obstacles).
    return [{ x: tx, z: tz }];
  }

  private reconstruct(cameFrom: Int32Array, endIdx: number, sx: number, sz: number): Array<{ x: number; z: number }> {
    const path: Array<{ x: number; z: number }> = [];
    let cur = endIdx;
    while (cur !== -1) {
      const c = cur % this.cells;
      const r = Math.floor(cur / this.cells);
      path.push(this.cellCenter(c, r));
      cur = cameFrom[cur];
    }
    path.reverse();
    if (path.length > 0) path[0] = { x: sx, z: sz };
    return this.smooth(path);
  }

  /** Drop collinear waypoints so guards move in straight, non-overlapping segments. */
  private smooth(path: Array<{ x: number; z: number }>): Array<{ x: number; z: number }> {
    if (path.length < 3) return path;
    const out: Array<{ x: number; z: number }> = [path[0]];
    let anchor = 0;
    for (let i = 2; i < path.length; i += 1) {
      if (!this.clearLine(path[anchor], path[i])) {
        out.push(path[i - 1]);
        anchor = i - 1;
      }
    }
    out.push(path[path.length - 1]);
    return out;
  }

  toCell(x: number, z: number): { c: number; r: number } {
    return {
      c: Math.floor((x + this.half) / CELL),
      r: Math.floor((z + this.half) / CELL),
    };
  }

  cellCenter(c: number, r: number): { x: number; z: number } {
    return { x: c * CELL + CELL / 2 - this.half, z: r * CELL + CELL / 2 - this.half };
  }

  private heuristic(c: number, r: number, gc: number, gr: number): number {
    const dx = Math.abs(c - gc);
    const dz = Math.abs(r - gr);
    return (dx + dz) + (1.414 - 2) * Math.min(dx, dz);
  }

  /** Sampled line-of-sight against the blocked grid (buildings occlude). */
  clearLine(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dz);
    const steps = Math.ceil(dist / (CELL * 0.5));
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps;
      if (this.isBlockedWorld(a.x + dx * t, a.z + dz * t)) return false;
    }
    return true;
  }
}
