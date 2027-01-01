import "@babylonjs/core/Meshes/thinInstanceMesh";
import type { Material } from "@babylonjs/core/Materials/material";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";

/** The map counts rows southwards. In the 3D world north is +z. */
export const toWorld = (x: number, z: number, y = 0): Vector3 => new Vector3(x, y, -z);

export interface Place { x: number; z: number; y?: number; turn?: number; size?: number; tall?: number }

/** Draws many copies of one mesh at once. */
export function scatter(mesh: Mesh, places: Place[]): void {
  const data = new Float32Array(places.length * 16);
  places.forEach((place, i) => {
    const size = place.size ?? 1;
    Matrix.Compose(
      new Vector3(size, size * (place.tall ?? 1), size),
      Quaternion.RotationYawPitchRoll(place.turn ?? 0, 0, 0),
      toWorld(place.x, place.z, place.y ?? 0),
    ).copyToArray(data, i * 16);
  });
  mesh.thinInstanceSetBuffer("matrix", data, 16, true);
  mesh.thinInstanceRefreshBoundingInfo();
}

/** Builds one mesh out of many flat rectangles. Textures run on across all of them, 4 metres a repeat. */
export class Faces {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];

  /** A level rectangle at height y, in map coordinates. */
  top(x: number, z: number, width: number, depth: number, y: number): void {
    this.add([[x, y, -z], [x + width, y, -z], [x + width, y, -z - depth], [x, y, -z - depth]], [0, 1, 0],
      (p) => [p[0] / 4, p[2] / 4]);
  }

  /** An upright rectangle from one map point to another. The front is on the left when walking along it. */
  side(x1: number, z1: number, x2: number, z2: number, low: number, high: number): void {
    const length = Math.hypot(x2 - x1, z2 - z1);
    this.add([[x1, high, -z1], [x2, high, -z2], [x2, low, -z2], [x1, low, -z1]], [(z2 - z1) / length, 0, (x2 - x1) / length],
      (p) => [(p[0] + p[2]) / 4, p[1] / 4]);
  }

  build(name: string, scene: Scene, material: Material): Mesh {
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.uvs = this.uvs;
    data.indices = this.indices;
    data.applyToMesh(mesh);
    mesh.material = material;
    return mesh;
  }

  private add(corners: number[][], normal: number[], uv: (p: number[]) => number[]): void {
    const first = this.positions.length / 3;
    for (const corner of corners) {
      this.positions.push(...corner);
      this.normals.push(...normal);
      this.uvs.push(...uv(corner));
    }
    // Babylon is left-handed: the front of a triangle runs clockwise.
    const [a, b, c] = corners.map((p) => new Vector3(p[0], p[1], p[2]));
    const facing = Vector3.Cross(b.subtract(a), c.subtract(a)).dot(new Vector3(normal[0], normal[1], normal[2]));
    if (facing < 0) this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    else this.indices.push(first, first + 2, first + 1, first, first + 3, first + 2);
  }
}

/** A plant made of leaves in a circle. Each leaf rises from the middle and droops towards its tip. */
export function rosette(name: string, scene: Scene, material: Material, leaves: number, length: number, width: number,
  rise: number, droop: number, base: number[], tip: number[]): Mesh {
  const SEGMENTS = 6;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let leaf = 0; leaf < leaves; leaf++) {
    const turn = (Math.PI * 2 * leaf) / leaves + 0.35 * Math.sin(leaf * 5.1);
    const reach = length * (0.85 + 0.15 * Math.sin(leaf * 2.3));
    for (let s = 0; s <= SEGMENTS; s++) {
      const t = s / SEGMENTS;
      const half = width * 0.5 * Math.sin(Math.PI * Math.min(1, t * 0.93 + 0.07));
      const y = rise * Math.sin(t * Math.PI * 0.6) - droop * t * t;
      for (const side of [-1, 0, 1]) {
        const x = half * side;
        const z = reach * t;
        positions.push(x * Math.cos(turn) + z * Math.sin(turn), y - Math.abs(side) * half * 0.35, z * Math.cos(turn) - x * Math.sin(turn));
        colors.push(...base.map((value, i) => value + (tip[i] - value) * t), 1);
      }
      if (s === SEGMENTS) continue;
      const row = positions.length / 3 - 3;
      for (const side of [0, 1]) {
        const a = row + side;
        indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
      }
    }
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  // Light every leaf from above, whichever way its triangles face.
  for (let i = 0; i < normals.length; i += 3) {
    if (normals[i + 1] < 0) for (let j = 0; j < 3; j++) normals[i + j] *= -1;
  }
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.colors = colors;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.material = material;
  return mesh;
}
