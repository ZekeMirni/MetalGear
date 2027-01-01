import "@babylonjs/core/Particles/particleSystemComponent";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import type { Scene } from "@babylonjs/core/scene";
import type { Vec } from "../sim/level";
import { toWorld } from "./shapes";

interface Passing { mesh: Mesh; age: number; life: number; update: (t: number) => void }

/** Rain, and things that appear for a moment: sound rings, tracers, flashes and pebbles. */
export class Effects {
  private readonly passing: Passing[] = [];
  private readonly rain: ParticleSystem;
  private readonly splashes: ParticleSystem;
  private readonly flash: PointLight;
  private readonly rainCentre = new Vector3();
  private readonly groundCentre = new Vector3();

  constructor(private readonly scene: Scene) {
    const streak = RawTexture.CreateRGBATexture(new Uint8Array([255, 255, 255, 255]), 1, 1, scene, false);
    const rain = new ParticleSystem("rain", 5000, scene);
    rain.particleTexture = streak;
    rain.emitter = this.rainCentre;
    rain.minEmitBox = new Vector3(-20, 0, -16);
    rain.maxEmitBox = new Vector3(20, 0, 16);
    rain.direction1 = rain.direction2 = new Vector3(-2.5, -26, -1);
    rain.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
    rain.minEmitPower = rain.maxEmitPower = 1;
    rain.minLifeTime = rain.maxLifeTime = 0.33;
    rain.minSize = rain.maxSize = 1;
    rain.minScaleX = rain.maxScaleX = 0.007;
    rain.minScaleY = rain.maxScaleY = 0.5;
    rain.color1 = rain.color2 = new Color4(0.65, 0.78, 0.85, 0.22);
    rain.colorDead = new Color4(0.65, 0.78, 0.85, 0.12);
    rain.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    rain.start();
    this.rain = rain;

    const splashes = new ParticleSystem("splashes", 700, scene);
    splashes.particleTexture = streak;
    splashes.emitter = this.groundCentre;
    splashes.minEmitBox = new Vector3(-16, 0.05, -11);
    splashes.maxEmitBox = new Vector3(16, 0.05, 13);
    splashes.direction1 = new Vector3(-0.6, 1.4, -0.6);
    splashes.direction2 = new Vector3(0.6, 2, 0.6);
    splashes.gravity = new Vector3(0, -12, 0);
    splashes.minLifeTime = 0.12;
    splashes.maxLifeTime = 0.24;
    splashes.minSize = 0.015;
    splashes.maxSize = 0.03;
    splashes.color1 = splashes.color2 = new Color4(0.7, 0.82, 0.88, 0.3);
    splashes.colorDead = new Color4(0.7, 0.82, 0.88, 0);
    splashes.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    splashes.start();
    this.splashes = splashes;

    this.flash = new PointLight("muzzle flash", Vector3.Zero(), scene);
    this.flash.diffuse = new Color3(1, 0.75, 0.4);
    this.flash.range = 11;
    this.flash.intensity = 0;
  }

  update(dt: number, around: Vec, strength: number): void {
    this.rainCentre.copyFrom(toWorld(around.x, around.z, 8.5));
    this.groundCentre.copyFrom(toWorld(around.x, around.z));
    this.rain.emitRate = 14000 * strength;
    this.splashes.emitRate = 3600 * strength;
    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 900);
    for (let i = this.passing.length - 1; i >= 0; i--) {
      const item = this.passing[i];
      item.age += dt;
      if (item.age >= item.life) {
        item.mesh.dispose(false, true);
        this.passing.splice(i, 1);
      } else {
        item.update(item.age / item.life);
      }
    }
  }

  /** Spreads over the ground to show how far a sound carries. */
  ring(at: Vec, reach: number, strength = 0.5): void {
    const mesh = MeshBuilder.CreateTorus("sound", { diameter: 2, thickness: 0.035, tessellation: 56 }, this.scene);
    mesh.position = toWorld(at.x, at.z, 0.1);
    const material = this.light(mesh, "#bfe3ff", strength);
    this.add(mesh, 0.6, (t) => {
      mesh.scaling.set(0.2 + reach * t, 0.4, 0.2 + reach * t);
      material.alpha = strength * (1 - t);
    });
  }

  shot(from: Vec, to: Vec): void {
    const length = Math.max(0.1, Math.hypot(to.x - from.x, to.z - from.z));
    const mesh = MeshBuilder.CreateBox("tracer", { width: 0.035, height: 0.035, depth: length }, this.scene);
    mesh.position = toWorld((from.x + to.x) / 2, (from.z + to.z) / 2, 1.3);
    mesh.rotation.y = Math.atan2(to.x - from.x, from.z - to.z);
    const material = this.light(mesh, "#ffe0a0", 1);
    this.add(mesh, 0.12, (t) => { material.alpha = 1 - t; });
    this.flash.position = toWorld(from.x + ((to.x - from.x) / length) * 0.6, from.z + ((to.z - from.z) / length) * 0.6, 1.5);
    this.flash.intensity = 90;
  }

  pebble(from: Vec, to: Vec): void {
    const mesh = MeshBuilder.CreateSphere("pebble", { diameter: 0.14, segments: 6 }, this.scene);
    this.light(mesh, "#cfd3c4", 1);
    this.add(mesh, 0.55, (t) => {
      mesh.position = toWorld(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t, 1.2 * (1 - t) + Math.sin(t * Math.PI) * 1.6);
    });
  }

  private light(mesh: Mesh, color: string, alpha: number): StandardMaterial {
    const material = new StandardMaterial("effect", this.scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.FromHexString(color);
    material.alpha = alpha;
    mesh.material = material;
    return material;
  }

  private add(mesh: Mesh, life: number, update: (t: number) => void): void {
    update(0);
    this.passing.push({ mesh, age: 0, life, update });
  }
}
