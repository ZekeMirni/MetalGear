import "@babylonjs/loaders/glTF/2.0/glTFLoader";
import "@babylonjs/loaders/glTF/2.0/Extensions/EXT_texture_webp";
import "@babylonjs/core/Animations/animatable";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

const byName = (files: Record<string, unknown>): Map<string, string> =>
  new Map(Object.entries(files).map(([path, url]) => [path.split("/").pop()!.replace(/\.\w+$/, ""), url as string]));

const MODELS = byName(import.meta.glob([
  "../../assets/models/*.glb",
  // Made for later levels.
  "!**/dam_wall.glb", "!**/railing.glb", "!**/pipe.glb",
], { eager: true, query: "?url", import: "default" }));
const TEXTURES = byName(import.meta.glob("../../assets/textures/*.webp", { eager: true, query: "?url", import: "default" }));

/** Models and textures, loaded once. */
export class Assets {
  private readonly models = new Map<string, AssetContainer>();
  private readonly textures = new Map<string, Texture>();

  constructor(private readonly scene: Scene) {}

  async load(progress: (share: number) => void): Promise<void> {
    const names = [...MODELS.keys()];
    let done = 0;
    const total = names.length + TEXTURES.size;
    const count = (): void => progress(++done / total);
    await Promise.all([
      ...names.map(async (name) => {
        const container = await LoadAssetContainerAsync(MODELS.get(name)!, this.scene, { pluginExtension: ".glb" });
        // Every clip starts by itself unless it is told not to.
        for (const group of container.animationGroups) group.stop();
        this.models.set(name, container);
        count();
      }),
      ...[...TEXTURES].map(([name, url]) => new Promise<void>((resolve, reject) => {
        const texture = new Texture(url, this.scene, {
          invertY: false, onLoad: () => { count(); resolve(); }, onError: (message) => reject(new Error(message ?? `Could not load ${name}`)),
        });
        texture.anisotropicFilteringLevel = 8;
        this.textures.set(name, texture);
      })),
    ]);
  }

  texture(name: string): Texture {
    return this.textures.get(name)!;
  }

  model(name: string): AssetContainer {
    return this.models.get(name)!;
  }

  /**
   * The still parts of a model as single meshes, ready to be placed or repeated.
   * Parts that turn are left out of the first list and named in the second argument.
   */
  parts(name: string, moving: string[] = []): { fixed: Mesh[]; moving: Mesh[] } {
    const result = { fixed: [] as Mesh[], moving: [] as Mesh[] };
    for (const source of this.model(name).meshes) {
      if (!(source instanceof Mesh) || source.getTotalVertices() === 0) continue;
      const turns = moving.includes(source.name);
      const world = source.computeWorldMatrix(true).clone();
      const pivot = source.absolutePosition.clone();
      const mesh = new Mesh(source.name, this.scene);
      source.geometry!.copy(`${name} ${source.name} ${this.scene.meshes.length}`).applyToMesh(mesh);
      mesh.material = source.material;
      mesh.sideOrientation = source.sideOrientation;
      if (turns) world.addTranslationFromFloats(-pivot.x, -pivot.y, -pivot.z);
      mesh.bakeTransformIntoVertices(world);
      if (turns) mesh.position.copyFrom(pivot);
      this.scene.materials.includes(source.material!) || this.scene.addMaterial(source.material!);
      result[turns ? "moving" : "fixed"].push(mesh);
    }
    return result;
  }
}
