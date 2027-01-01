import type { Material } from "@babylonjs/core/Materials/material";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Scene } from "@babylonjs/core/scene";
import { centre, SOLID_HEIGHT, type Level, type Vec } from "../sim/level";
import type { Materials } from "./materials";
import { Faces, rosette, scatter, toWorld, type Place } from "./shapes";

interface Block { x: number; z: number; width: number; depth: number }

export interface Lamp { at: Vec; height: number; color: Color3; strength: number; range: number }

/** Everything in the level that stays put, read from the map. */
export class Scenery {
  readonly casters: AbstractMesh[] = [];
  readonly lamps: Lamp[] = [];
  private readonly doors: { x: number; z: number; mesh: Mesh; open: boolean }[] = [];
  private readonly water: PBRMaterial;
  private seed = 5;

  constructor(private readonly scene: Scene, private readonly materials: Materials, private readonly level: Level) {
    this.water = materials.surface("water", "#16302e", 0.16, 0.1);
    this.ground();
    this.walls();
    this.furniture();
    this.jungle();
    this.placeLamps();
    for (const mesh of this.casters) mesh.receiveShadows = true;
  }

  openDoor(tiles: Vec[]): void {
    for (const door of this.doors) {
      if (tiles.some((tile) => tile.x === door.x && tile.z === door.z)) door.open = true;
    }
  }

  update(time: number, dt: number): void {
    for (const door of this.doors) {
      if (door.open && door.mesh.position.y > -2.6) door.mesh.position.y -= 3 * dt;
    }
    const ripples = this.water.bumpTexture as Texture;
    ripples.uOffset = time * 0.02;
    ripples.vOffset = Math.sin(time * 0.3) * 0.03;
  }

  private random(): number {
    this.seed = (this.seed * 48271) % 2147483647;
    return this.seed / 2147483647;
  }

  private each(kinds: string, visit: (x: number, z: number, kind: string) => void): void {
    for (let z = 0; z < this.level.height; z++) {
      for (let x = 0; x < this.level.width; x++) {
        const kind = this.level.tile(x, z);
        if (kinds.includes(kind)) visit(x, z, kind);
      }
    }
  }

  /** Groups touching tiles of one kind into rectangles. */
  private blocks(kind: string): Block[] {
    const used = new Set<string>();
    const found: Block[] = [];
    this.each(kind, (x, z) => {
      if (used.has(`${x},${z}`)) return;
      const free = (i: number, j: number): boolean => this.level.tile(i, j) === kind && !used.has(`${i},${j}`);
      let width = 1;
      while (free(x + width, z)) width++;
      let depth = 1;
      while (Array.from({ length: width }, (_, i) => free(x + i, z + depth)).every(Boolean)) depth++;
      for (let j = 0; j < depth; j++) for (let i = 0; i < width; i++) used.add(`${x + i},${z + j}`);
      found.push({ x, z, width, depth });
    });
    return found;
  }

  private ground(): void {
    const { width } = this.level;
    const add = (name: string, blocks: Block[], y: number, material: Material): void => {
      const faces = new Faces();
      for (const block of blocks) faces.top(block.x, block.z, block.width, block.depth, y);
      faces.build(name, this.scene, material).receiveShadows = true;
    };
    const dam = this.level.data.areas.find((area) => !area.indoors && area.name === "Intake yard")!.fromRow;
    const metal = this.materials.surface("metal_floor", "#5d6b62", 0.42, 0.5);
    const concrete = this.materials.surface("concrete", "#6c7067", 0.55);
    add("mud", [{ x: -20, z: dam, width: width + 40, depth: 110 - dam }], 0, this.materials.surface("mud", "#6b5d40", 0.55));
    add("hall floor", [{ x: 0, z: 0, width, depth: dam }], 0, metal);
    add("water", [{ x: -20, z: 110, width: width + 40, depth: 25 }, ...this.blocks("~").filter((block) => block.z < 111)], 0.04, this.water);
    // Paving, and whatever stands on it.
    add("paving", [{ x: 6, z: 33, width: 30, depth: 24 }, { x: 33, z: 49, width: 8, depth: 8 }], 0.02, concrete);
    add("drill room floor", [{ x: 28, z: 4, width: 12, depth: 8 }], 0.02, concrete);
    const boards = this.materials.surface("timber", "#7b5f3f", 0.7);
    add("huts", this.blocks("H").filter((block) => block.width > 6).flatMap((block) => {
      const depth = { 77: 7, 64: 8 }[block.z];
      return depth ? [{ ...block, depth }] : [];
    }), 0.03, boards);

  }

  private walls(): void {
    const kinds: [string, Material][] = [
      ["#", this.materials.surface("concrete", "#7f867c", 0.7)],
      ["H", this.materials.surface("timber", "#6f5a40", 0.8)],
    ];
    for (const [kind, material] of kinds) {
      const faces = new Faces();
      const high = SOLID_HEIGHT[kind];
      const open = (x: number, z: number): boolean => this.level.tile(x, z) !== kind;
      this.each(kind, (x, z) => {
        faces.top(x, z, 1, 1, high);
        if (open(x, z + 1)) faces.side(x + 1, z + 1, x, z + 1, 0, high);
        if (open(x, z - 1)) faces.side(x, z, x + 1, z, 0, high);
        if (open(x - 1, z)) faces.side(x, z + 1, x, z, 0, high);
        if (open(x + 1, z)) faces.side(x + 1, z, x + 1, z + 1, 0, high);
      });
      this.casters.push(faces.build(`walls ${kind}`, this.scene, material));
    }
    const logs: Place[] = [];
    this.each("L", (x, z) => {
      for (const offset of [0.17, 0.5, 0.83]) {
        logs.push({ x: x + offset, z: z + 0.5, y: 1.2, turn: this.random() * 6, tall: 0.94 + this.random() * 0.12 });
      }
    });
    const log = MeshBuilder.CreateCylinder("log", { diameterTop: 0.3, diameterBottom: 0.36, height: 2.4, tessellation: 9 }, this.scene);
    log.material = this.materials.surface("timber", "#5d4a33", 0.85);
    this.place(log, logs);
  }

  private furniture(): void {
    const { scene, materials } = this;
    const colors = ["#7a4a2c", "#55705f", "#6b6f58", "#4c5d68"];
    this.blocks("C").forEach((block, i) => {
      this.box(block, 2.6, materials.surface("corrugated", colors[i % colors.length], 0.6, 0.3), 0.06);
    });
    const crates: Place[] = [];
    this.each("c", (x, z) => crates.push({ x: x + 0.5, z: z + 0.5, y: 0.55, turn: (this.random() - 0.5) * 0.12 }));
    const crate = MeshBuilder.CreateBox("crate", { width: 0.94, depth: 0.94, height: 1.1 }, scene);
    crate.material = materials.surface("timber", "#94754a", 0.8);
    this.place(crate, crates);
    const band = MeshBuilder.CreateBox("crate band", { width: 0.98, depth: 0.98, height: 0.1 }, scene);
    band.material = materials.plain("#3f3a30", 0.6, 0.4);
    this.place(band, crates.flatMap((at) => [{ ...at, y: 0.14 }, { ...at, y: 0.96 }]));

    for (const block of this.blocks("t")) {
      this.box(block, 0.9, materials.surface("timber", "#5f5140", 0.6), 0.08);
    }
    const lockers: Place[] = [];
    this.each("o", (x, z) => lockers.push({ x: x + 0.5, z: z + 0.5, y: 1 }));
    const locker = MeshBuilder.CreateBox("locker", { width: 0.86, depth: 0.86, height: 2 }, scene);
    locker.material = materials.plain("#4f7a6a", 0.45, 0.4);
    this.place(locker, lockers);
    const slats = MeshBuilder.CreateBox("locker slats", { width: 0.5, depth: 0.9, height: 0.05 }, scene);
    slats.material = materials.plain("#1c2a25", 0.6);
    this.place(slats, lockers.flatMap((at) => [1.5, 1.62, 1.74].map((y) => ({ ...at, y }))));

    const rocks: Place[] = this.blocks("R").map((block) => ({
      x: block.x + block.width / 2, z: block.z + block.depth / 2, y: 0.6, turn: this.random() * 6,
      size: Math.max(block.width, block.depth) * 0.72, tall: 2.1 / Math.max(block.width, block.depth),
    }));
    const rock = MeshBuilder.CreateIcoSphere("rock", { radius: 1, subdivisions: 2, flat: true }, scene);
    rock.material = materials.plain("#5a5f57", 0.7);
    this.place(rock, rocks);

    for (const block of this.blocks("M")) this.machine(block);
    for (const [kind, color] of [["Y", "#d9a514"], ["B", "#2f78c4"]]) {
      this.each(kind, (x, z) => {
        const tall = this.level.tile(x, z + 1) === "#" || this.level.tile(x, z - 1) === "#";
        const mesh = MeshBuilder.CreateBox("door", { width: tall ? 0.3 : 1, depth: tall ? 1 : 0.3, height: 2.5 }, scene);
        mesh.position = toWorld(x + 0.5, z + 0.5, 1.25);
        mesh.material = materials.surface("corrugated", "#6d736c", 0.45, 0.5);
        const stripe = MeshBuilder.CreateBox("stripe", { width: tall ? 0.34 : 1.01, depth: tall ? 1.01 : 0.34, height: 0.22 }, scene);
        stripe.parent = mesh;
        stripe.position.y = 0.35;
        stripe.material = materials.glow(color, 0.9);
        mesh.receiveShadows = true;
        this.casters.push(mesh);
        this.doors.push({ x, z, mesh, open: false });
      });
    }

    const canoe = MeshBuilder.CreateCapsule("canoe", { radius: 0.5, height: 4.4, tessellation: 14 }, scene);
    canoe.scaling.z = 0.6;
    canoe.rotation.set(Math.PI / 2, 1.25, 0);
    canoe.position = toWorld(6, 111.6, 0.05);
    canoe.material = materials.surface("timber", "#7d4526", 0.5);
    this.casters.push(canoe);

    const gauge = centre(this.level.data.gauge);
    const post = MeshBuilder.CreateBox("gauge", { width: 0.3, depth: 0.3, height: 1.5 }, scene);
    post.position = toWorld(gauge.x, gauge.z, 0.75);
    post.material = materials.plain("#c9ccc2", 0.5);
    const dial = MeshBuilder.CreateBox("dial", { width: 0.42, depth: 0.34, height: 0.34 }, scene);
    dial.position = toWorld(gauge.x, gauge.z, 1.5);
    dial.material = materials.glow("#e2572b", 1.1);
    for (const phone of this.level.data.phones) {
      const at = centre(phone.at);
      const box = MeshBuilder.CreateBox("telephone", { width: 0.34, depth: 0.24, height: 1.3 }, scene);
      box.position = toWorld(at.x, at.z, 0.65);
      box.material = materials.plain("#6b7f39", 0.5);
      const light = MeshBuilder.CreateSphere("telephone light", { diameter: 0.16, segments: 8 }, scene);
      light.position = toWorld(at.x, at.z, 1.4);
      light.material = materials.glow("#9be36a", 2);
      this.casters.push(box);
    }
    this.casters.push(post);
  }

  /** Turbines are the 5 by 5 blocks. Anything else is a tank. */
  private machine(block: Block): void {
    const { scene, materials } = this;
    const green = materials.surface("metal_floor", "#6f8f7c", 0.45, 0.4);
    if (block.width !== 5 || block.depth !== 5) {
      this.box(block, 2.6, green, 0.1);
      return;
    }
    const at = { x: block.x + 2.5, z: block.z + 2.5 };
    this.box(block, 0.7, materials.surface("concrete", "#5f665e", 0.7), 0.02);
    const parts: [number, number, number, Material][] = [
      [4.5, 1.5, 1.3, green], [3.3, 0.4, 2.2, materials.plain("#a5502c", 0.5, 0.3)], [1.2, 0.6, 2.6, materials.plain("#8c9488", 0.35, 0.7)],
    ];
    for (const [diameter, height, y, material] of parts) {
      const mesh = MeshBuilder.CreateCylinder("turbine", { diameter, height, tessellation: 28 }, scene);
      mesh.position = toWorld(at.x, at.z, y);
      mesh.material = material;
      this.casters.push(mesh);
    }
    const ring = MeshBuilder.CreateTorus("turbine ring", { diameter: 4.5, thickness: 0.16, tessellation: 32 }, scene);
    ring.position = toWorld(at.x, at.z, 2.05);
    ring.material = materials.plain("#39463f", 0.4, 0.6);
    this.casters.push(ring);
  }

  private jungle(): void {
    const leaves = this.materials.plain("#ffffff", 0.55);
    leaves.backFaceCulling = false;
    const make = (name: string, ...shape: [number, number, number, number, number, number[], number[]]): Mesh =>
      rosette(name, this.scene, leaves, ...shape);
    const fern = make("fern", 10, 0.95, 0.19, 1.15, 0.75, [0.02, 0.09, 0.02], [0.13, 0.32, 0.06]);
    const broad = make("broadleaf", 8, 1.05, 0.5, 1.15, 0.75, [0.01, 0.06, 0.03], [0.04, 0.2, 0.07]);
    const palm = make("palm crown", 12, 2.9, 0.5, 1, 2.1, [0.015, 0.07, 0.02], [0.1, 0.25, 0.05]);
    const trunk = MeshBuilder.CreateCylinder("trunk", { diameterTop: 0.26, diameterBottom: 0.46, height: 1, tessellation: 8 }, this.scene);
    trunk.material = this.materials.surface("timber", "#3d3224", 0.9);

    const ferns: Place[] = [];
    const broads: Place[] = [];
    const palms: Place[] = [];
    const trunks: Place[] = [];
    const jitter = (spread: number): number => (this.random() - 0.5) * spread;
    const plant = (list: Place[], x: number, z: number, low: number, high: number, tall = 1): void => {
      list.push({ x: x + 0.5 + jitter(0.8), z: z + 0.5 + jitter(0.8), turn: this.random() * 6.3, size: low + this.random() * (high - low), tall });
    };
    this.each("f", (x, z) => {
      for (let i = 0; i < 3; i++) plant(ferns, x, z, 0.75, 1, 1.15);
    });
    const tree = (x: number, z: number): void => {
      const height = 5 + this.random() * 3;
      const at = { x: x + 0.5 + jitter(0.6), z: z + 0.5 + jitter(0.6) };
      trunks.push({ ...at, y: height / 2, tall: height });
      palms.push({ ...at, y: height, turn: this.random() * 6, size: 0.8 + this.random() * 0.4 });
    };
    this.each("T", (x, z) => {
      plant(broads, x, z, 1.1, 1.7, 1.5);
      if (this.random() < 0.6) plant(ferns, x, z, 1.1, 1.6, 1.4);
      // Tall trees only where they cannot stand between the camera and a place to walk.
      const clear = [1, 2, 3, 4].every((row) => this.level.tile(x, z - row) === "T");
      if (clear && this.random() < 0.3) tree(x, z);
    });
    for (let i = 0; i < 700; i++) {
      const x = i % 2 ? -1 - this.random() * 16 : this.level.width + this.random() * 16;
      const z = 34 + this.random() * 76;
      if (i % 5 === 0) tree(x, z);
      else plant(broads, x, z, 1.2, 2, 1.4);
    }
    this.each(".", (x, z) => {
      if (this.random() < 0.1) plant(ferns, x, z, 0.18, 0.34);
    });
    this.place(fern, ferns);
    this.place(broad, broads);
    this.place(palm, palms);
    this.place(trunk, trunks);
  }

  private placeLamps(): void {
    const warm = Color3.FromHexString("#ffb066").toLinearSpace();
    const green = Color3.FromHexString("#d3f0c8").toLinearSpace();
    const add = (x: number, z: number, height: number, color: Color3, strength: number, range: number, pole = true): void => {
      this.lamps.push({ at: { x, z }, height, color, strength, range });
      const bulb = MeshBuilder.CreateSphere("bulb", { diameter: 0.22, segments: 8 }, this.scene);
      bulb.position = toWorld(x, z, height);
      bulb.material = this.materials.glow(color === warm ? "#ffb066" : "#d3f0c8", 3);
      if (!pole) return;
      const post = MeshBuilder.CreateCylinder("lamp post", { diameter: 0.1, height }, this.scene);
      post.position = toWorld(x, z, height / 2);
      post.material = this.materials.plain("#2c2f2b", 0.6, 0.5);
      this.casters.push(post);
    };
    add(17.4, 86.6, 2.9, warm, 34, 12);
    add(10.5, 80.5, 2.3, warm, 22, 9, false);
    add(35.5, 68, 2.3, warm, 24, 9, false);
    add(28.6, 72.4, 2.9, warm, 30, 12);
    add(13.6, 68.2, 2.9, warm, 28, 11);
    add(21.5, 58.3, 3.1, warm, 36, 13);
    add(8.5, 56, 3.2, green, 30, 12);
    add(24.6, 46.6, 3.2, green, 34, 13);
    add(37, 52.5, 2.5, warm, 20, 8, false);
    add(12.5, 34.2, 3.2, green, 32, 12);
    add(30.5, 34.2, 3.2, green, 32, 12);
    for (const x of [6.5, 16.5, 27.5, 38.5]) add(x, 25.5, 3.4, green, 34, 13, false);
    add(21.9, 15, 3.4, green, 34, 13, false);
    add(9.5, 8.5, 2.6, warm, 24, 10, false);
    add(33.5, 8, 2.6, warm, 30, 11, false);
  }

  private box(block: Block, height: number, material: Material, gap: number): void {
    const faces = new Faces();
    const x = block.x + gap;
    const z = block.z + gap;
    const right = block.x + block.width - gap;
    const bottom = block.z + block.depth - gap;
    faces.top(x, z, right - x, bottom - z, height);
    faces.side(right, bottom, x, bottom, 0, height);
    faces.side(x, z, right, z, 0, height);
    faces.side(x, bottom, x, z, 0, height);
    faces.side(right, z, right, bottom, 0, height);
    this.casters.push(faces.build("block", this.scene, material));
  }

  private place(mesh: Mesh, places: Place[]): void {
    scatter(mesh, places);
    this.casters.push(mesh);
  }
}
