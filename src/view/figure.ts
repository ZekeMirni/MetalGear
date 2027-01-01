import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { Assets } from "./assets";
import { Materials } from "./materials";

export type Clip = "idle" | "walk" | "run" | "crouch_idle" | "crouch_walk" | "wall" | "aim" | "shoot" | "hit" | "down";

/** Clips that play once. The others loop. */
const ONCE: Clip[] = ["shoot", "hit", "down"];

/** An animated person. */
export class Figure {
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[];
  private readonly clips = new Map<string, AnimationGroup>();
  private readonly ghosts: Mesh[] = [];
  private current: Clip | null = null;

  constructor(private readonly scene: Scene, assets: Assets, look: "tamsin" | "guard" | "brandt") {
    this.root = new TransformNode(look, scene);
    const model = assets.model(look).instantiateModelsToScene((name) => name, false);
    for (const node of model.rootNodes) node.parent = this.root;
    for (const group of model.animationGroups) {
      group.enableBlending = true;
      group.blendingSpeed = 0.12;
      this.clips.set(group.name, group);
    }
    this.meshes = this.root.getChildMeshes();
    if (look !== "brandt") {
      const grip = this.root.getDescendants(false).find((node) => node.name === "grip");
      const pistol = assets.model("pistol").instantiateModelsToScene((name) => name, false).rootNodes[0].getDescendants(false)
        .find((node) => node.name === "pistol");
      if (grip && pistol) {
        const loose = pistol.parent;
        pistol.parent = grip;
        loose?.dispose();
        this.meshes.push(...pistol.getChildMeshes());
      }
    }
    for (const mesh of this.meshes) {
      Materials.prepare(mesh.material);
      mesh.receiveShadows = true;
      // A moving skeleton can leave the box that the model had at rest.
      mesh.alwaysSelectAsActiveMesh = true;
    }
    this.play("idle");
  }

  /** Adds a faint shape that shows where walls or leaves cover the figure, so the player is never lost. */
  addGhost(color: string): void {
    const ghost = new StandardMaterial("through walls", this.scene);
    ghost.disableLighting = true;
    ghost.emissiveColor = Color3.FromHexString(color);
    ghost.alpha = 0.35;
    ghost.depthFunction = Constants.GREATER;
    ghost.disableDepthWrite = true;
    for (const mesh of this.meshes) {
      if (!(mesh instanceof Mesh) || !mesh.skeleton) continue;
      const copy = mesh.clone(`${mesh.name} ghost`, mesh.parent, true);
      copy.skeleton = mesh.skeleton;
      copy.material = ghost;
      copy.receiveShadows = false;
      this.ghosts.push(copy);
    }
  }

  /** Turn the ghost on only while something is in the way: it would also tint a figure in plain view. */
  showGhost(visible: boolean): void {
    for (const ghost of this.ghosts) ghost.setEnabled(visible);
  }

  play(clip: Clip, speed = 1): void {
    const group = this.clips.get(clip);
    if (!group) return;
    group.speedRatio = speed;
    if (clip === this.current) return;
    for (const other of this.clips.values()) if (other !== group) other.stop();
    this.current = clip;
    group.start(!ONCE.includes(clip), speed);
  }

  /** Lets a clip that plays once be played again. */
  rewind(): void {
    this.current = null;
  }

  /** People far away are neither drawn nor animated. */
  setNear(near: boolean): void {
    if (this.root.isEnabled(false) === near) return;
    this.root.setEnabled(near);
    if (!near) {
      for (const group of this.clips.values()) group.stop();
      this.current = null;
    }
  }
}
