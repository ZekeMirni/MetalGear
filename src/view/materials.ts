import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Material } from "@babylonjs/core/Materials/material";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";
import type { Assets } from "./assets";

/** Lights that may reach one surface at once: sky, moon, two guard lamps, four fixed lamps and a muzzle flash. */
const MAX_LIGHTS = 9;

/** Surfaces for everything that is not a model. Each texture covers 4 by 4 metres. */
export class Materials {
  private waves: Texture | null = null;
  private readonly cache = new Map<string, PBRMaterial>();

  constructor(private readonly scene: Scene, private readonly assets: Assets) {
    scene.environmentTexture = this.nightSky();
  }

  surface(texture: string, tint = "#ffffff"): PBRMaterial {
    return this.keep(`${texture} ${tint}`, (material) => {
      material.albedoTexture = this.assets.texture(texture);
      material.albedoColor = Color3.FromHexString(tint).toLinearSpace();
      material.bumpTexture = this.assets.texture(`${texture}_n`);
      material.invertNormalMapX = true;
      material.metallicTexture = this.assets.texture(`${texture}_orm`);
      material.useAmbientOcclusionFromMetallicTextureRed = true;
      material.useRoughnessFromMetallicTextureGreen = true;
      material.useRoughnessFromMetallicTextureAlpha = false;
      material.useMetallnessFromMetallicTextureBlue = true;
      material.roughness = 1;
      material.metallic = 1;
      // Puddles in the open should mirror the sky instead of looking like holes.
      if (texture === "mud" || texture === "concrete_floor") material.environmentIntensity = 3;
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

  water(opacity = 1): PBRMaterial {
    return this.keep(`water ${opacity}`, (material) => {
      material.albedoColor = Color3.FromHexString("#1b3a35").toLinearSpace();
      material.roughness = 0.12;
      material.metallic = 0;
      material.bumpTexture = this.waves ??= this.ripples();
      material.alpha = opacity;
    });
  }

  /** Lets a material that came with a model be lit by every light in the scene. */
  static prepare(material: Material | null): void {
    if (material instanceof PBRMaterial) material.maxSimultaneousLights = MAX_LIGHTS;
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

  /** A dim overcast sky for wet and metal surfaces to reflect. */
  private nightSky(): RawCubeTexture {
    const size = 32;
    const up = [(): number => 0, (): number => 0, (): number => 1, (): number => -1, (): number => 0, (): number => 0];
    const faces = up.map((fixed, face) => {
      const data = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const height = face === 2 || face === 3 ? fixed() : 1 - (2 * (y + 0.5)) / size;
          const light = height > 0 ? 0.35 + 0.65 * height : 0.35 * (1 + height);
          data.set([48 * light, 66 * light, 78 * light, 255], (y * size + x) * 4);
        }
      }
      return data;
    });
    const texture = new RawCubeTexture(this.scene, faces, size, Constants.TEXTUREFORMAT_RGBA, Constants.TEXTURETYPE_UNSIGNED_BYTE,
      true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
    texture.gammaSpace = true;
    return texture;
  }

  /** Small waves that repeat without a seam. */
  private ripples(): Texture {
    const size = 256;
    const waves = [[3, 1, 0], [-2, 4, 1], [5, 3, 2], [1, -6, 4], [8, 5, 1], [-7, 9, 3], [13, -4, 5]];
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let dx = 0;
        let dy = 0;
        for (const [a, b, phase] of waves) {
          const slope = Math.cos(((a * x + b * y) / size) * Math.PI * 2 + phase) * 0.07;
          dx += slope * Math.sign(a);
          dy += slope * Math.sign(b);
        }
        data.set([127.5 + dx * 127, 127.5 + dy * 127, 255, 255], (y * size + x) * 4);
      }
    }
    const texture = RawTexture.CreateRGBATexture(data, size, size, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
    return texture;
  }
}
