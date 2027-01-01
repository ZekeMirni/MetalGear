import type { Material } from "@babylonjs/core/Materials/material";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import type { Scene } from "@babylonjs/core/scene";
import { centre, CHANNEL_DEPTH, SOLID_HEIGHT, type Level, type Vec } from "../sim/level";
import type { Assets } from "./assets";
import { Materials } from "./materials";
import { Faces, scatter, toWorld, type Place } from "./shapes";

interface Block { x: number; z: number; width: number; depth: number }

export interface Lamp { at: Vec; height: number; color: Color3; strength: number; range: number }

/** Everything in the level that stays put, read from the map. */
export class Scenery {
  readonly casters: AbstractMesh[] = [];
  readonly lamps: Lamp[] = [];
  private readonly doors: { block: Block; leaf: Mesh; open: boolean }[] = [];
  private readonly rotors: Mesh[] = [];
  private readonly water: PBRMaterial;
  private channelWater: Mesh | null = null;
  private readonly wheels: Mesh[] = [];
  private seed = 5;

  constructor(private readonly scene: Scene, private readonly assets: Assets,
    private readonly materials: Materials, private readonly level: Level) {
    this.water = materials.water();
    this.ground();
    this.walls();
    this.furniture();
    this.jungle();
    this.placeLamps();
    for (const mesh of this.casters) mesh.receiveShadows = true;
  }

  openDoor(tiles: Vec[]): void {
    for (const door of this.doors) {
      const { x, z, width, depth } = door.block;
      if (tiles.some((tile) => tile.x >= x && tile.x < x + width && tile.z >= z && tile.z < z + depth)) door.open = true;
    }
  }

  /** Shuts the doors for a new run. */
  reset(): void {
    for (const door of this.doors) {
      door.open = false;
      door.leaf.rotation.y = 0;
    }
  }

  /** Shows the channel this full, from 0 to 1. The wheels turn while it changes. */
  setWater(level: number, dt: number): void {
    const surface = this.channelWater!;
    const height = -CHANNEL_DEPTH + 0.02 + level * (CHANNEL_DEPTH - 0.22);
    if (Math.abs(surface.position.y - height) > 0.0001) for (const wheel of this.wheels) wheel.rotation.y += dt * 3;
    surface.position.y = height;
    surface.setEnabled(level > 0);
  }

  update(time: number, dt: number): void {
    for (const { leaf, open } of this.doors) {
      if (open) leaf.rotation.y += (-1.8 - leaf.rotation.y) * (1 - Math.exp(-5 * dt));
    }
    for (const rotor of this.rotors) rotor.rotation.y += dt * 2.4;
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

  /** Groups touching tiles of these kinds into rectangles. */
  private blocks(kind: string): Block[] {
    const used = new Set<string>();
    const found: Block[] = [];
    this.each(kind, (x, z) => {
      if (used.has(`${x},${z}`)) return;
      const free = (i: number, j: number): boolean => kind.includes(this.level.tile(i, j)) && !used.has(`${i},${j}`);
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
    const metal = this.materials.surface("metal_floor");
    const concrete = this.materials.surface("concrete_floor");
    add("mud", [{ x: -20, z: dam, width: width + 40, depth: 110 - dam }], 0, this.materials.surface("mud"));
    const channel = this.blocks("sw")[0];
    const east = channel.x + channel.width;
    const south = channel.z + channel.depth;
    add("hall floor", [
      { x: 0, z: 0, width, depth: channel.z }, { x: 0, z: channel.z, width: channel.x, depth: channel.depth },
      { x: east, z: channel.z, width: width - east, depth: channel.depth }, { x: 0, z: south, width, depth: dam - south },
    ], 0, metal);
    this.channel(channel);
    add("water", [{ x: -20, z: 110, width: width + 40, depth: 25 }, ...this.blocks("~").filter((block) => block.z < 111)], 0.04, this.water);
    // Paving, and whatever stands on it.
    add("paving", [{ x: 6, z: 33, width: 30, depth: 24 }, { x: 33, z: 49, width: 8, depth: 8 }], 0.02, concrete);
    add("drill room floor", [{ x: 28, z: 4, width: 12, depth: 8 }], 0.02, this.materials.surface("concrete", "#a9a396"));
    const boards = this.materials.surface("timber");
    add("huts", this.blocks("H").filter((block) => block.width > 6).flatMap((block) => {
      const depth = { 77: 7, 64: 8 }[block.z];
      return depth ? [{ ...block, depth }] : [];
    }), 0.03, boards);
  }

  /** The drain channel: a sunken floor with steps at both ends, railings along it and water that comes and goes. */
  private channel({ x, z, width, depth }: Block): void {
    const concrete = this.materials.surface("concrete", "#b4b6a8");
    const south = z + depth;
    const faces = new Faces();
    faces.top(x, z, width, depth, -CHANNEL_DEPTH);
    faces.side(x + width, z, x, z, -CHANNEL_DEPTH, 0);
    faces.side(x, south, x + width, south, -CHANNEL_DEPTH, 0);
    faces.side(x, z, x, south, -CHANNEL_DEPTH, 0);
    faces.side(x + width, south, x + width, z, -CHANNEL_DEPTH, 0);
    const pit = faces.build("channel", this.scene, concrete);
    pit.receiveShadows = true;
    const steps: Place[] = [];
    const count = 5;
    for (let i = 0; i < count; i++) {
      const high = (CHANNEL_DEPTH * (count - i - 0.5)) / count;
      const along = (i + 0.5) / count;
      for (const at of [z + along, south - along]) steps.push({ x: x + width / 2, z: at, y: high / 2 - CHANNEL_DEPTH, tall: high });
    }
    const step = MeshBuilder.CreateBox("step", { width, height: 1, depth: 1 / count }, this.scene);
    step.material = this.materials.surface("concrete");
    this.place(step, steps);

    const rails: Place[] = [];
    for (let at = z + 1; at + 2 <= south - 1; at += 2) {
      if (this.level.solid(x - 1, at) || this.level.solid(x - 1, at + 1)) continue;
      for (const side of [x - 0.06, x + width + 0.06]) rails.push({ x: side, z: at + 1, turn: Math.PI / 2 });
    }
    this.repeat("railing", rails);

    const surface = new Faces();
    surface.top(x, z, width, depth, 0);
    this.channelWater = surface.build("channel water", this.scene, this.materials.water(0.78));
    this.channelWater.receiveShadows = true;
  }

  private walls(): void {
    const kinds: [string, Material][] = [
      ["#", this.materials.surface("concrete")],
      ["H", this.materials.surface("timber", "#c9bba6")],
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
    log.material = this.materials.surface("timber", "#a8937a");
    this.place(log, logs);
  }

  private furniture(): void {
    const { materials } = this;
    const spots = (kind: string, turn: (x: number, z: number) => number): Place[] => {
      const places: Place[] = [];
      this.each(kind, (x, z) => places.push({ x: x + 0.5, z: z + 0.5, turn: turn(x, z) }));
      return places;
    };
    this.repeat("crate", spots("c", () => (Math.floor(this.random() * 4) * Math.PI) / 2 + (this.random() - 0.5) * 0.1));
    this.repeat("locker", spots("o", (x, z) => this.towardsRoom(x, z)));
    this.repeat("container", this.blocks("C").map((block) => {
      const across = block.width > block.depth;
      const [short, long] = across ? [block.depth, block.width] : [block.width, block.depth];
      return { ...this.middle(block), turn: across ? Math.PI / 2 : 0, wide: (short - 0.1) / 2.4, tall: 2.6 / 2.4, long: (long - 0.1) / 4.8 };
    }));
    this.repeat("rock", this.blocks("R").map((block) => ({
      ...this.middle(block), turn: Math.floor(this.random() * 2) * Math.PI, wide: (block.width + 0.5) / 1.5, tall: 2.2, long: (block.depth + 0.4) / 1.3,
    })));
    for (const block of this.blocks("t")) this.box(block, 0.9, materials.surface("timber", "#9a8468"), 0.08);

    for (const block of this.blocks("M")) {
      if (block.width !== 5) {
        this.box(block, 2.6, materials.surface("corrugated", "#9fb8a8"), 0.1);
        continue;
      }
      const at = this.middle(block);
      const { fixed, moving } = this.assets.parts("turbine", ["rotor"]);
      for (const mesh of [...fixed, ...moving]) this.stand(mesh, at);
      this.rotors.push(...moving);
    }
    for (const valve of this.blocks("v")) {
      const at = this.middle(valve);
      const post = MeshBuilder.CreateCylinder("valve post", { diameterTop: 0.2, diameterBottom: 0.34, height: 0.95 }, this.scene);
      post.position = toWorld(at.x, at.z, 0.475);
      post.material = materials.plain("#46564c", 0.5, 0.6);
      const wheel = MeshBuilder.CreateTorus("valve wheel", { diameter: 0.62, thickness: 0.07, tessellation: 24 }, this.scene);
      wheel.position = toWorld(at.x, at.z, 1);
      wheel.material = materials.plain("#b4472e", 0.5, 0.3);
      for (const turn of [0, Math.PI / 2]) {
        const spoke = MeshBuilder.CreateBox("valve spoke", { width: 0.6, height: 0.05, depth: 0.06 }, this.scene);
        spoke.parent = wheel;
        spoke.rotation.y = turn;
        spoke.material = wheel.material;
      }
      this.casters.push(post);
      this.wheels.push(wheel);
    }
    for (const [kind, color] of [["Y", "#ffbe1a"], ["B", "#3b93ff"]]) {
      for (const block of this.blocks(kind)) this.door(block, color);
    }

    const single = (name: string, at: Vec, turn = 0): void => {
      const { fixed, moving } = this.assets.parts(name);
      for (const mesh of [...fixed, ...moving]) this.stand(mesh, at, turn);
    };
    single("canoe", { x: 6.2, z: 111.4 }, 1.25);
    single("gauge", centre(this.level.data.gauge), Math.PI);
    for (const phone of this.level.data.phones) {
      const at = centre(phone.at);
      single("phone", at, Math.PI);
      const light = MeshBuilder.CreateSphere("telephone light", { diameter: 0.14, segments: 8 }, this.scene);
      light.position = toWorld(at.x, at.z, 1.75);
      light.material = materials.glow("#9be36a", 2);
    }
  }

  /** A door fills its gap in the wall and swings open on one side. A lit bar over it shows which pass it takes. */
  private door(block: Block, color: string): void {
    const across = block.width >= block.depth && this.level.solid(block.x - 1, block.z);
    const gap = across ? block.width : block.depth;
    const at = this.middle(block);
    const { fixed, moving } = this.assets.parts("door", ["leaf"]);
    const holder = new TransformNode("door", this.scene);
    holder.position = toWorld(at.x, at.z);
    holder.rotation.y = across ? Math.PI : Math.PI / 2;
    holder.scaling.x = gap / 1.5;
    for (const mesh of [...fixed, ...moving]) {
      Materials.prepare(mesh.material);
      mesh.parent = holder;
      this.casters.push(mesh);
    }
    this.doors.push({ block, leaf: moving[0], open: false });
    const bar = MeshBuilder.CreateBox("pass light", { width: 1.2, height: 0.1, depth: 0.26 }, this.scene);
    bar.parent = holder;
    bar.position.y = 2.56;
    bar.material = this.materials.glow(color, 1);
  }

  private middle(block: Block): Vec {
    return { x: block.x + block.width / 2, z: block.z + block.depth / 2 };
  }

  /** The turn that faces the open side of a tile. */
  private towardsRoom(x: number, z: number): number {
    const sides = [[0, 1, Math.PI], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2], [0, -1, 0]];
    return sides.find(([dx, dz]) => !this.level.solid(x + dx, z + dz))?.[2] ?? 0;
  }

  /** Places one model many times. */
  private repeat(name: string, places: Place[]): void {
    for (const mesh of this.assets.parts(name).fixed) {
      Materials.prepare(mesh.material);
      this.place(mesh, places);
    }
  }

  private stand(mesh: Mesh, at: Vec, turn = 0): void {
    Materials.prepare(mesh.material);
    mesh.position.addInPlace(toWorld(at.x, at.z));
    mesh.rotation.y = turn;
    this.casters.push(mesh);
  }

  private jungle(): void {
    const ferns: Place[] = [];
    const broads: Place[] = [];
    const palms: Place[] = [];
    const jitter = (spread: number): number => (this.random() - 0.5) * spread;
    const plant = (list: Place[], x: number, z: number, low: number, high: number, tall = 1): void => {
      list.push({ x: x + 0.5 + jitter(0.8), z: z + 0.5 + jitter(0.8), turn: this.random() * 6.3, size: low + this.random() * (high - low), tall });
    };
    this.each("f", (x, z) => {
      for (let i = 0; i < 2; i++) plant(ferns, x, z, 0.95, 1.25, 1.2);
    });
    const tree = (x: number, z: number): void => plant(palms, x, z, 0.85, 1.25);
    this.each("T", (x, z) => {
      plant(broads, x, z, 1.4, 2.1, 1.3);
      if (this.random() < 0.5) plant(ferns, x, z, 1.3, 1.9, 1.4);
      // Tall trees only where they cannot stand between the camera and a place to walk.
      const clear = [1, 2, 3, 4].every((row) => this.level.tile(x, z - row) === "T");
      if (clear && this.random() < 0.3) tree(x, z);
    });
    for (let i = 0; i < 560; i++) {
      const x = i % 2 ? -1 - this.random() * 13 : this.level.width + this.random() * 13;
      const z = 34 + this.random() * 76;
      if (i % 5 === 0) tree(x, z);
      else plant(broads, x, z, 1.5, 2.4, 1.3);
    }
    this.each(".", (x, z) => {
      if (this.random() < 0.08) plant(ferns, x, z, 0.25, 0.42);
    });
    this.repeat("fern", ferns);
    this.repeat("broadleaf", broads);
    this.repeat("palm", palms);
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
    this.casters.push(...scatter(mesh, places));
  }
}
