import { Color3 } from "@babylonjs/core/Maths/math.color";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";

/** Lights that may reach one surface at once: sky, moon, two guard lamps, four fixed lamps and a muzzle flash. */
const MAX_LIGHTS = 9;
const SIZE = 256;

/** Smooth random height at a point of a tile that repeats without a seam. */
function noise(seed: number, cells: number): (x: number, y: number) => number {
  const grid = new Float32Array(cells * cells);
  let state = seed;
  for (let i = 0; i < grid.length; i++) {
    state = (state * 48271) % 2147483647;
    grid[i] = state / 2147483647;
  }
  const ease = (t: number): number => t * t * (3 - 2 * t);
  return (x, y) => {
    const gx = x * cells;
    const gy = y * cells;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = ease(gx - ix);
    const fy = ease(gy - iy);
    const at = (i: number, j: number): number => grid[((iy + j) % cells) * cells + ((ix + i) % cells)];
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
  };
}

type Pattern = (x: number, y: number) => number;

const rough = (seed: number): Pattern => {
  const layers = [4, 9, 21, 48, 110].map((cells, i) => noise(seed + i * 77, cells));
  return (x, y) => layers.reduce((sum, layer, i) => sum + layer(x, y) / 2 ** (i + 1), 0);
};

const PATTERNS: Record<string, Pattern> = {
  mud: rough(11),
  concrete: ((base) => (x: number, y: number) => 0.5 + base(x, y) * 0.35 - (y * 2 % 1 < 0.012 || x * 2 % 1 < 0.012 ? 0.35 : 0))(rough(23)),
  metal_floor: ((base) => (x: number, y: number) => {
    const u = (x * 16) % 1;
    const v = (y * 16) % 1;
    const stud = Math.abs(u - 0.5) + Math.abs(v - 0.5) < 0.22 ? 0.25 : 0;
    return 0.45 + stud + base(x, y) * 0.2 - (x * 2 % 1 < 0.014 || y * 2 % 1 < 0.014 ? 0.4 : 0);
  })(rough(37)),
  timber: ((base) => (x: number, y: number) =>
    0.45 + base(x * 0.5, (y * 6) % 1) * 0.45 - ((y * 12) % 1 < 0.06 ? 0.4 : 0))(rough(41)),
  corrugated: ((base) => (x: number, y: number) => 0.5 + Math.sin(x * Math.PI * 32) * 0.22 + base(x, y) * 0.2)(rough(53)),
  water: rough(67),
};

/**
 * Placeholder surfaces, drawn in code. Real textures with the same names replace them here.
 * Each texture covers 4 by 4 metres.
 */
export class Materials {
  private readonly cache = new Map<string, PBRMaterial>();
  private readonly textures = new Map<string, [RawTexture, RawTexture]>();

  constructor(private readonly scene: Scene) {}

  surface(pattern: string, color: string, roughness = 0.8, metallic = 0): PBRMaterial {
    return this.keep(`${pattern} ${color} ${roughness}`, (material) => {
      const [albedo, bump] = this.texture(pattern);
      material.albedoTexture = albedo;
      material.bumpTexture = bump;
      material.albedoColor = Color3.FromHexString(color).toLinearSpace();
      material.roughness = roughness;
      material.metallic = metallic;
    });
  }

  plain(color: string, roughness = 0.75, metallic = 0): PBRMaterial {
    return this.keep(`plain ${color} ${roughness}`, (material) => {
      material.albedoColor = Color3.FromHexString(color).toLinearSpace();
      material.roughness = roughness;
      material.metallic = metallic;
    });
  }

  /** Lamps and indicator lights. */
  glow(color: string, strength = 1.5): PBRMaterial {
    return this.keep(`glow ${color} ${strength}`, (material) => {
      material.albedoColor = Color3.Black();
      material.emissiveColor = Color3.FromHexString(color).toLinearSpace().scale(strength);
      material.roughness = 1;
      material.metallic = 0;
    });
  }

  private keep(name: string, fill: (material: PBRMaterial) => void): PBRMaterial {
    let material = this.cache.get(name);
    if (!material) {
      material = new PBRMaterial(name, this.scene);
      material.maxSimultaneousLights = MAX_LIGHTS;
      fill(material);
      this.cache.set(name, material);
    }
    return material;
  }

  private texture(name: string): [RawTexture, RawTexture] {
    const kept = this.textures.get(name);
    if (kept) return kept;
    const pattern = PATTERNS[name];
    const heights = new Float32Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) heights[y * SIZE + x] = pattern(x / SIZE, y / SIZE);
    const albedo = new Uint8Array(SIZE * SIZE * 4);
    const bump = new Uint8Array(SIZE * SIZE * 4);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const i = y * SIZE + x;
        const shade = Math.max(0, Math.min(255, 90 + heights[i] * 190));
        const dx = (heights[i] - heights[y * SIZE + ((x + 1) % SIZE)]) * 5;
        const dy = (heights[i] - heights[((y + 1) % SIZE) * SIZE + x]) * 5;
        const length = Math.hypot(dx, dy, 1);
        albedo.set([shade, shade, shade, 255], i * 4);
        bump.set([127.5 + (dx / length) * 127, 127.5 + (dy / length) * 127, 127.5 + 127 / length, 255], i * 4);
      }
    }
    const make = (data: Uint8Array): RawTexture => {
      const texture = RawTexture.CreateRGBATexture(data, SIZE, SIZE, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
      texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
      texture.anisotropicFilteringLevel = 8;
      return texture;
    };
    const pair: [RawTexture, RawTexture] = [make(albedo), make(bump)];
    pair[0].gammaSpace = true;
    this.textures.set(name, pair);
    return pair;
  }
}
