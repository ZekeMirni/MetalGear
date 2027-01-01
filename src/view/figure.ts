import type { Material } from "@babylonjs/core/Materials/material";
import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { Materials } from "./materials";

export type Pose = "idle" | "walk" | "crouch" | "wall" | "aim" | "down";

/** A person. Placeholder shapes for now: a model with the same poses can replace them. */
export class Figure {
  readonly root: TransformNode;
  readonly meshes: Mesh[] = [];
  private readonly ghosts: Mesh[] = [];
  private readonly lean: TransformNode;
  private readonly body: TransformNode;
  private readonly legs: TransformNode[] = [];
  private readonly arms: TransformNode[] = [];
  private stride = 0;

  constructor(private readonly scene: Scene, materials: Materials, look: "tamsin" | "guard" | "brandt") {
    this.root = new TransformNode(look, scene);
    this.lean = new TransformNode("lean", scene);
    this.lean.parent = this.root;
    this.body = new TransformNode("body", scene);
    this.body.parent = this.lean;
    const skin = materials.plain("#8a6248", 0.7);
    const coat = materials.plain({ tamsin: "#c8921e", guard: "#3c4d63", brandt: "#8b8d84" }[look], look === "tamsin" ? 0.45 : 0.8);
    const dark = materials.plain({ tamsin: "#2f3328", guard: "#22272f", brandt: "#3b3a36" }[look], 0.85);
    for (const side of [-1, 1]) {
      const leg = this.joint(this.lean, side * 0.11, 0.88);
      this.capsule(leg, dark, 0.085, 0.88, -0.44);
      this.legs.push(leg);
      const arm = this.joint(this.body, side * 0.27, 1.38);
      this.capsule(arm, look === "tamsin" ? dark : coat, 0.065, 0.62, -0.3);
      this.arms.push(arm);
    }
    this.add(MeshBuilder.CreateCapsule("torso", { radius: 0.2, height: 0.68 }, scene), this.body, dark, 1.14);
    this.add(MeshBuilder.CreateSphere("head", { diameter: 0.25, segments: 12 }, scene), this.body, skin, 1.6);
    if (look === "tamsin") {
      // Rain cape with the hood down, and hair tied back.
      this.add(MeshBuilder.CreateCylinder("cape", { diameterTop: 0.3, diameterBottom: 0.82, height: 0.72, tessellation: 14 }, scene), this.body, coat, 1.1);
      this.add(MeshBuilder.CreateTorus("hood", { diameter: 0.3, thickness: 0.12, tessellation: 14 }, scene), this.body, coat, 1.46);
      this.add(MeshBuilder.CreateSphere("hair", { diameter: 0.27, segments: 10 }, scene), this.body, materials.plain("#1d1512", 0.6), 1.63, -0.03);
      this.add(MeshBuilder.CreateSphere("knot", { diameter: 0.12, segments: 8 }, scene), this.body, materials.plain("#1d1512", 0.6), 1.64, -0.17);
    } else if (look === "guard") {
      this.add(MeshBuilder.CreateCylinder("jacket", { diameterTop: 0.46, diameterBottom: 0.5, height: 0.66, tessellation: 12 }, scene), this.body, coat, 1.1);
      this.add(MeshBuilder.CreateCylinder("brim", { diameter: 0.42, height: 0.03, tessellation: 14 }, scene), this.body, dark, 1.67);
      this.add(MeshBuilder.CreateCylinder("cap", { diameterTop: 0.24, diameterBottom: 0.27, height: 0.13, tessellation: 12 }, scene), this.body, dark, 1.73);
      this.add(MeshBuilder.CreateBox("lamp", { size: 0.09 }, scene), this.body, materials.glow("#fff0c8", 3), 1.38, 0.24);
    } else {
      this.add(MeshBuilder.CreateCylinder("coat", { diameterTop: 0.4, diameterBottom: 0.56, height: 0.9, tessellation: 12 }, scene), this.body, coat, 1);
      this.add(MeshBuilder.CreateSphere("hair", { diameter: 0.27, segments: 10 }, scene), this.body, materials.plain("#d5d2c8", 0.8), 1.64, -0.02);
    }
    if (look !== "brandt") {
      const gun = MeshBuilder.CreateBox("pistol", { width: 0.05, height: 0.1, depth: 0.24 }, scene);
      this.add(gun, this.arms[1], materials.plain("#3a3c3e", 0.4, 0.6), -0.62, 0.07);
    }
  }

  /** Adds a faint shape that shows where walls or leaves cover the figure, so the player is never lost. */
  addGhost(color: string): void {
    const ghost = new StandardMaterial("through walls", this.scene);
    ghost.disableLighting = true;
    ghost.emissiveColor = Color3.FromHexString(color);
    ghost.alpha = 0.35;
    ghost.depthFunction = Constants.GREATER;
    ghost.disableDepthWrite = true;
    for (const mesh of [...this.meshes]) {
      const copy = mesh.clone(`${mesh.name} ghost`, mesh.parent, true);
      copy.material = ghost;
      copy.receiveShadows = false;
      this.ghosts.push(copy);
    }
  }

  /** Turn the ghost on only while something is in the way: it would also tint a figure in plain view. */
  showGhost(visible: boolean): void {
    for (const ghost of this.ghosts) ghost.setEnabled(visible);
  }

  update(pose: Pose, speed: number, dt: number): void {
    const blend = 1 - Math.exp(-12 * dt);
    const low = pose === "crouch";
    this.stride += speed * 2.5 * dt;
    const swing = Math.sin(this.stride) * Math.min(1, speed / 2.5) * 0.65;
    const to = (from: number, goal: number): number => from + (goal - from) * blend;
    this.lean.rotation.x = to(this.lean.rotation.x, pose === "down" ? -Math.PI / 2 : 0);
    this.lean.position.y = to(this.lean.position.y, pose === "down" ? 0.22 : 0);
    this.body.position.y = to(this.body.position.y, low ? -0.52 : 0);
    this.body.rotation.x = to(this.body.rotation.x, low ? 0.35 : pose === "walk" && speed > 3 ? 0.14 : 0);
    this.legs.forEach((leg, i) => {
      leg.scaling.y = to(leg.scaling.y, low ? 0.45 : 1);
      leg.position.y = 0.88 * leg.scaling.y;
      leg.rotation.x = i ? swing : -swing;
    });
    this.arms.forEach((arm, i) => {
      const goal = pose === "aim" && i === 1 ? -Math.PI / 2 : i ? -swing : swing;
      arm.rotation.x = to(arm.rotation.x, goal);
      arm.rotation.z = to(arm.rotation.z, pose === "wall" ? (i ? 0.5 : -0.5) : (i ? 0.1 : -0.1));
    });
  }

  private joint(parent: TransformNode, x: number, y: number): TransformNode {
    const node = new TransformNode("joint", this.scene);
    node.parent = parent;
    node.position.set(x, y, 0);
    return node;
  }

  private capsule(parent: TransformNode, material: Material, radius: number, height: number, y: number): void {
    this.add(MeshBuilder.CreateCapsule("limb", { radius, height, tessellation: 8 }, this.scene), parent, material, y);
  }

  private add(mesh: Mesh, parent: TransformNode, material: Material, y: number, z = 0): void {
    mesh.parent = parent;
    mesh.position.set(0, y, z);
    mesh.material = material;
    this.meshes.push(mesh);
  }
}
