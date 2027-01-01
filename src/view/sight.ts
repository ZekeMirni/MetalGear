import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import type { Level, Vec } from "../sim/level";

const RAYS = 36;

/** The area a guard or camera can see, drawn on the ground and cut off by whatever blocks the view. */
export class SightFan {
  private readonly mesh: Mesh;
  private readonly positions = new Float32Array((RAYS + 2) * 3);
  private readonly material: StandardMaterial;

  constructor(scene: Scene, private readonly range: number, private readonly half: number, private readonly eye: number) {
    this.mesh = new Mesh("sight", scene);
    const indices: number[] = [];
    const colors: number[] = [1, 1, 1, 0.3];
    for (let i = 0; i <= RAYS; i++) {
      colors.push(1, 1, 1, 0.1);
      if (i < RAYS) indices.push(0, i + 1, i + 2);
    }
    const data = new VertexData();
    data.positions = this.positions;
    data.indices = indices;
    data.colors = colors;
    data.applyToMesh(this.mesh, true);
    this.material = new StandardMaterial("sight", scene);
    this.material.disableLighting = true;
    this.material.backFaceCulling = false;
    this.material.alphaMode = Constants.ALPHA_ADD;
    this.material.disableDepthWrite = true;
    this.mesh.hasVertexAlpha = true;
    this.mesh.material = this.material;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
  }

  hide(): void {
    this.mesh.setEnabled(false);
  }

  show(level: Level, at: Vec, facing: number, color: Color3): void {
    this.mesh.setEnabled(true);
    this.material.emissiveColor.copyFrom(color);
    this.positions.set([at.x, 0.07, -at.z]);
    for (let i = 0; i <= RAYS; i++) {
      const angle = facing + this.half * ((i / RAYS) * 2 - 1);
      const far = { x: at.x + Math.sin(angle) * this.range, z: at.z - Math.cos(angle) * this.range };
      // Traced to chest height, so the light runs over the ground behind low cover only when it is far enough away.
      const reach = level.trace(at, this.eye, far, 0.8);
      this.positions.set([at.x + (far.x - at.x) * reach, 0.07, -(at.z + (far.z - at.z) * reach)], (i + 1) * 3);
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
  }
}
