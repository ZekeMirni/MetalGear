/** Map reading, collision, line of sight and path finding on a grid of one-metre tiles. */

export interface Vec { x: number; z: number }

export type ItemKind = "yellow" | "blue" | "valve" | "ammo";

export interface PhoneData { at: number[]; lines: string[] }
export interface ItemData { kind: ItemKind; at: number[]; rounds?: number; /** Said when it is picked up. */ lines?: string[] }
export interface CameraData { at: number[]; facing: number }

export interface LevelData {
  map: string;
  /** Ordered from south to north. Each area runs from its row down to the one before it. */
  areas: { name: string; fromRow: number; indoors?: boolean }[];
  start: number[];
  gauge: number[];
  phones: PhoneData[];
  brandt: number[];
  items: ItemData[];
  guards: { route: number[][] }[];
  /** Facing is in degrees: 0 is north (up), 90 is east. */
  cameras: CameraData[];
}

/** Height in metres of each solid tile. Anything under 1.5 can be seen and shot over. */
export const SOLID_HEIGHT: Record<string, number> = {
  "#": 3, L: 2.4, H: 2.5, T: 3.5, R: 1.9, C: 2.6, M: 2.6, o: 2, Y: 2.5, B: 2.5, c: 1.1, t: 0.9, v: 1.1, "~": 0,
};

/** How far the floor of the drain channel lies below everything else. "w" is the channel, "s" the steps at its ends. */
export const CHANNEL_DEPTH = 1.2;

export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.z - b.z);
export const centre = (tile: number[]): Vec => ({ x: tile[0] + 0.5, z: tile[1] + 0.5 });

const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class Level {
  readonly width: number;
  readonly height: number;
  /** Whether the drain channel is full. Guards keep out of the water. */
  flooded = true;
  private readonly tiles: string[][];

  constructor(readonly data: LevelData) {
    this.tiles = data.map.trimEnd().split(/\r?\n/).map((row) => [...row]);
    this.width = this.tiles[0].length;
    this.height = this.tiles.length;
  }

  tile(x: number, z: number): string {
    return this.tiles[Math.floor(z)]?.[Math.floor(x)] ?? "#";
  }

  solid(x: number, z: number): boolean {
    return this.tile(x, z) in SOLID_HEIGHT;
  }

  /** Height of the ground. Only the drain channel and its steps are lower than the rest. */
  ground(x: number, z: number): number {
    const tile = this.tile(x, z);
    if (tile === "w") return -CHANNEL_DEPTH;
    if (tile !== "s") return 0;
    const along = z - Math.floor(z);
    return -CHANNEL_DEPTH * (this.tile(x, z + 1) === "w" ? along : 1 - along);
  }

  inWater(at: Vec): boolean {
    return this.flooded && this.tile(at.x, at.z) === "w";
  }

  /** Whether a tile stops someone standing on another kind of tile. The channel is only entered by its steps. */
  private stops(x: number, z: number, from: string, swims: boolean): boolean {
    if (this.solid(x, z)) return true;
    const tile = this.tile(x, z);
    if (tile === "w") return (from !== "w" && from !== "s") || (this.flooded && !swims);
    return from === "w" && tile !== "s";
  }

  /** Whether someone can step from one tile to the next one beside it. */
  passable(x: number, z: number, toX: number, toZ: number, swims: boolean): boolean {
    return !this.stops(toX, toZ, this.tile(x, z), swims);
  }

  area(at: Vec): LevelData["areas"][number] {
    return this.data.areas.find((area) => at.z >= area.fromRow) ?? this.data.areas[this.data.areas.length - 1];
  }

  /** Opens every door of one colour. Opened doors become floor. */
  openDoors(kind: "Y" | "B", near: Vec): { x: number; z: number }[] {
    const opened: { x: number; z: number }[] = [];
    for (let z = Math.floor(near.z) - 2; z <= near.z + 2; z++) {
      for (let x = Math.floor(near.x) - 2; x <= near.x + 2; x++) {
        if (this.tiles[z]?.[x] === kind) {
          this.tiles[z][x] = ",";
          opened.push({ x, z });
        }
      }
    }
    return opened;
  }

  /** Nearest tile of this kind whose centre is within reach. */
  findNear(kind: string, at: Vec, reach: number): Vec | null {
    let best: Vec | null = null;
    for (let z = Math.floor(at.z) - 2; z <= at.z + 2; z++) {
      for (let x = Math.floor(at.x) - 2; x <= at.x + 2; x++) {
        const middle = { x: x + 0.5, z: z + 0.5 };
        if (this.tiles[z]?.[x] === kind && dist(middle, at) < reach) {
          reach = dist(middle, at);
          best = middle;
        }
      }
    }
    return best;
  }

  circleFits(at: Vec, radius: number, swims = true, from = this.tile(at.x, at.z)): boolean {
    for (let z = Math.floor(at.z - radius); z <= at.z + radius; z++) {
      for (let x = Math.floor(at.x - radius); x <= at.x + radius; x++) {
        if (!this.stops(x, z, from, swims)) continue;
        const dx = at.x - Math.max(x, Math.min(at.x, x + 1));
        const dz = at.z - Math.max(z, Math.min(at.z, z + 1));
        if (dx * dx + dz * dz < radius * radius) return false;
      }
    }
    return true;
  }

  /** Moves a circle and slides it along whatever it touches. */
  slide(from: Vec, dx: number, dz: number, radius: number): Vec {
    const to = { x: from.x + dx, z: from.z + dz };
    const kind = this.tile(from.x, from.z);
    for (let pass = 0; pass < 2; pass++) {
      for (let z = Math.floor(to.z - radius); z <= to.z + radius; z++) {
        for (let x = Math.floor(to.x - radius); x <= to.x + radius; x++) {
          if (!this.stops(x, z, kind, true)) continue;
          const px = to.x - Math.max(x, Math.min(to.x, x + 1));
          const pz = to.z - Math.max(z, Math.min(to.z, z + 1));
          const gap = Math.hypot(px, pz);
          if (gap > 0 && gap < radius) {
            to.x += (px / gap) * (radius - gap);
            to.z += (pz / gap) * (radius - gap);
          }
        }
      }
    }
    return this.circleFits(to, radius - 0.01, true, kind) ? to : from;
  }

  /**
   * How far a straight line gets before something stands in the way, from 0 to 1.
   * Lines have a height at both ends, so a guard sees over a crate but not through it.
   */
  trace(from: Vec, fromHeight: number, to: Vec, toHeight: number): number {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    let x = Math.floor(from.x);
    let z = Math.floor(from.z);
    const stepX = Math.sign(dx);
    const stepZ = Math.sign(dz);
    const perX = stepX ? Math.abs(1 / dx) : Infinity;
    const perZ = stepZ ? Math.abs(1 / dz) : Infinity;
    let nextX = stepX ? ((stepX > 0 ? x + 1 - from.x : from.x - x) * perX) : Infinity;
    let nextZ = stepZ ? ((stepZ > 0 ? z + 1 - from.z : from.z - z) * perZ) : Infinity;
    let enter = 0;
    while (enter < 1) {
      const leave = Math.min(nextX, nextZ, 1);
      const tall = SOLID_HEIGHT[this.tile(x, z)] ?? ("ws".includes(this.tile(x, z)) ? -CHANNEL_DEPTH : 0);
      const low = fromHeight + (toHeight - fromHeight) * (toHeight < fromHeight ? leave : enter);
      if (tall > low) return enter;
      if (nextX < nextZ) {
        x += stepX;
        enter = nextX;
        nextX += perX;
      } else {
        z += stepZ;
        enter = nextZ;
        nextZ += perZ;
      }
    }
    return 1;
  }

  clear(from: Vec, fromHeight: number, to: Vec, toHeight: number): boolean {
    return this.trace(from, fromHeight, to, toHeight) >= 1;
  }

  /** Path for a guard, ending as close to the goal as open doors and water allow. */
  findPath(from: Vec, goal: Vec): Vec[] {
    const width = this.width;
    // A guard caught by rising water may wade out of it.
    const swims = this.inWater(from);
    const start = Math.floor(from.z) * width + Math.floor(from.x);
    const gx = Math.floor(goal.x);
    const gz = Math.floor(goal.z);
    const guess = (node: number): number => {
      const ax = Math.abs((node % width) - gx);
      const az = Math.abs(Math.floor(node / width) - gz);
      return Math.max(ax, az) + 0.414 * Math.min(ax, az);
    };
    const cost = new Map([[start, 0]]);
    const cameFrom = new Map<number, number>();
    const done = new Set<number>();
    const open = new Heap();
    open.push(start, guess(start));
    let nearest = start;
    while (open.size > 0) {
      const node = open.pop();
      if (done.has(node)) continue;
      done.add(node);
      if (guess(node) < guess(nearest)) nearest = node;
      if (guess(node) === 0) break;
      const x = node % width;
      const z = Math.floor(node / width);
      for (const [dx, dz] of DIRECTIONS) {
        if ([[x + dx, z + dz], [x + dx, z], [x, z + dz]].some(([toX, toZ]) => !this.passable(x, z, toX, toZ, swims))) continue;
        const next = (z + dz) * width + x + dx;
        const total = cost.get(node)! + Math.hypot(dx, dz);
        if (total < (cost.get(next) ?? Infinity)) {
          cost.set(next, total);
          cameFrom.set(next, node);
          open.push(next, total + guess(next));
        }
      }
    }
    const tiles: Vec[] = [];
    for (let node: number | undefined = nearest; node !== undefined && node !== start; node = cameFrom.get(node)) {
      tiles.unshift({ x: (node % width) + 0.5, z: Math.floor(node / width) + 0.5 });
    }
    return this.straighten(from, tiles, swims);
  }

  private straighten(from: Vec, path: Vec[], swims: boolean): Vec[] {
    const result: Vec[] = [];
    let at = from;
    for (let i = 0; i < path.length;) {
      let far = i;
      while (far + 1 < path.length && this.walkable(at, path[far + 1], swims)) far++;
      at = path[far];
      result.push(at);
      i = far + 1;
    }
    return result;
  }

  private walkable(from: Vec, to: Vec, swims: boolean): boolean {
    const steps = Math.ceil(dist(from, to) / 0.25);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!this.circleFits({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t }, 0.35, swims)) return false;
    }
    return true;
  }
}

/** Smallest-first queue. */
export class Heap {
  private readonly nodes: number[] = [];
  private readonly ranks: number[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(node: number, rank: number): void {
    let i = this.nodes.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.ranks[parent] <= rank) break;
      this.nodes[i] = this.nodes[parent];
      this.ranks[i] = this.ranks[parent];
      i = parent;
    }
    this.nodes[i] = node;
    this.ranks[i] = rank;
  }

  pop(): number {
    const top = this.nodes[0];
    const node = this.nodes.pop()!;
    const rank = this.ranks.pop()!;
    const size = this.nodes.length;
    if (size > 0) {
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= size) break;
        if (child + 1 < size && this.ranks[child + 1] < this.ranks[child]) child++;
        if (this.ranks[child] >= rank) break;
        this.nodes[i] = this.nodes[child];
        this.ranks[i] = this.ranks[child];
        i = child;
      }
      this.nodes[i] = node;
      this.ranks[i] = rank;
    }
    return top;
  }
}
