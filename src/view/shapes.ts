import "@babylonjs/core/Meshes/thinInstanceMesh";
import type { Material } from "@babylonjs/core/Materials/material";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";

/** The map counts rows southwards. In the 3D world north is +z. */
export const toWorld = (x: number, z: number, y = 0): Vector3 => new Vector3(x, y, -z);

export interface Place { x: number; z: number; y?: number; turn?: number; size?: number; wide?: number; tall?: number; long?: number }

/** Rows of the map that are drawn or skipped together. */
const BAND = 12;

/**
 * Draws many copies of a mesh at once. They are split into bands from north to south,
 * so that the ones out of view cost nothing. Returns a mesh for each band.
 */
export function scatter(mesh: Mesh, places: Place[]): Mesh[] {
  const bands = new Map<number, Place[]>();
  for (const place of places) {
    const band = Math.floor(place.z / BAND);
    bands.set(band, [...(bands.get(band) ?? []), place]);
  }
  const meshes = [...bands].map(([band, members]) => {
    const copy = new Mesh(`${mesh.name} ${band}`, mesh.getScene());
    // Babylon keeps the positions of the copies with the geometry, so each band needs its own.
    mesh.geometry!.copy(copy.name + mesh.getScene().meshes.length).applyToMesh(copy);
    copy.sideOrientation = mesh.sideOrientation;
    copy.material = mesh.material;
    const data = new Float32Array(members.length * 16);
    members.forEach((place, i) => {
      const size = place.size ?? 1;
      Matrix.Compose(
        new Vector3(size * (place.wide ?? 1), size * (place.tall ?? 1), size * (place.long ?? 1)),
        Quaternion.RotationYawPitchRoll(place.turn ?? 0, 0, 0),
        toWorld(place.x, place.z, place.y ?? 0),
      ).copyToArray(data, i * 16);
    });
    copy.thinInstanceSetBuffer("matrix", data, 16, true);
    copy.thinInstanceRefreshBoundingInfo();
    return copy;
  });
  mesh.dispose();
  return meshes;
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
      (p) => [(p[0] + p[2]) / 4, 1 - p[1] / 4]);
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
