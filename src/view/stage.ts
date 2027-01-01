import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import "@babylonjs/core/Rendering/depthRendererSceneComponent";
import { TargetCamera } from "@babylonjs/core/Cameras/targetCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { SpotLight } from "@babylonjs/core/Lights/spotLight";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { Scene } from "@babylonjs/core/scene";
import type { Guard } from "../sim/guard";
import { centre, dist } from "../sim/level";
import type { Camera, Sim, SimEvent } from "../sim/sim";
import { TUNING as T } from "../sim/tuning";
import { Effects } from "./effects";
import { Assets } from "./assets";
import { Figure, type Clip } from "./figure";
import { Materials } from "./materials";
import { Scenery } from "./scenery";
import { toWorld } from "./shapes";
import { SightFan } from "./sight";

const CALM = Color3.FromHexString("#ffe9b8");
const WARY = Color3.FromHexString("#ff9a2a");
const ALARM = Color3.FromHexString("#ff2f1c");
const VIEW = 24;

/** Shows the game. It only reads the simulation and never changes it. */
export class Stage {
  readonly scene: Scene;
  private readonly camera: TargetCamera;
  private readonly focus = new Vector3();
  private readonly offset = new Vector3(0, 13.5, -9.5);
  private readonly scenery: Scenery;
  private readonly effects: Effects;
  private readonly moon: DirectionalLight;
  private readonly sky: HemisphericLight;
  private readonly moonShadows: ShadowGenerator;
  private readonly lamps: PointLight[] = [];
  private readonly headlamps: { light: SpotLight; shadows: ShadowGenerator }[] = [];
  private readonly tamsin: Figure;
  private readonly guards: { figure: Figure; fan: SightFan; lastAim: number }[];
  private readonly cameras: { head: Mesh; light: Mesh; fan: SightFan }[];
  private readonly items: TransformNode[];
  private hurt = 9;
  private footing = 0;
  private readonly materials: Materials;
  private rain = 0.4;

  /** Loads everything, then builds the level. Progress runs from 0 to 1. */
  static async create(engine: Engine, sim: Sim, progress: (share: number) => void): Promise<Stage> {
    const scene = new Scene(engine);
    const assets = new Assets(scene);
    await assets.load(progress);
    return new Stage(engine, scene, assets, sim);
  }

  private constructor(private readonly engine: Engine, scene: Scene, assets: Assets, private sim: Sim) {
    this.scene = scene;
    scene.clearColor = new Color4(0.008, 0.018, 0.02, 1);
    scene.ambientColor = Color3.Black();
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogColor = new Color3(0.016, 0.034, 0.036);
    scene.fogDensity = 0.022;
    scene.skipPointerMovePicking = true;
    scene.autoClear = true;

    this.camera = new TargetCamera("camera", Vector3.Zero(), scene);
    this.camera.fov = 0.78;
    this.camera.minZ = 0.5;
    this.camera.maxZ = 90;

    this.sky = new HemisphericLight("sky", Vector3.Up(), scene);
    this.sky.diffuse = new Color3(0.42, 0.56, 0.66);
    this.sky.groundColor = new Color3(0.1, 0.13, 0.1);
    this.sky.specular = Color3.Black();
    this.moon = new DirectionalLight("moon", new Vector3(0.55, -1, 0.45).normalize(), scene);
    this.moon.diffuse = new Color3(0.55, 0.72, 0.95);
    this.moon.autoUpdateExtends = false;
    this.moon.orthoLeft = this.moon.orthoBottom = -24;
    this.moon.orthoRight = this.moon.orthoTop = 24;
    this.moon.shadowMinZ = 1;
    this.moon.shadowMaxZ = 80;
    this.moonShadows = new ShadowGenerator(2048, this.moon);
    this.moonShadows.usePercentageCloserFiltering = true;
    this.moonShadows.bias = 0.004;
    this.moonShadows.normalBias = 0.03;

    this.materials = new Materials(scene, assets);
    this.scenery = new Scenery(scene, assets, this.materials, sim.level);
    this.effects = new Effects(scene);

    for (let i = 0; i < 4; i++) {
      const light = new PointLight(`lamp ${i}`, Vector3.Zero(), scene);
      light.intensity = 0;
      this.lamps.push(light);
    }
    for (let i = 0; i < 2; i++) {
      const light = new SpotLight(`headlamp ${i}`, Vector3.Zero(), Vector3.Forward(), ((T.guardHalfAngle * 2 + 6) * Math.PI) / 180, 6, scene);
      light.range = T.guardSight * 1.5;
      light.shadowMinZ = 0.4;
      light.shadowMaxZ = T.guardSight * 1.5;
      const shadows = new ShadowGenerator(1024, light);
      shadows.usePercentageCloserFiltering = true;
      shadows.bias = 0.0006;
      shadows.normalBias = 0.02;
      this.headlamps.push({ light, shadows });
    }

    this.tamsin = new Figure(scene, assets, "tamsin");
    this.tamsin.addGhost("#7fd0ff");
    this.guards = sim.guards.map(() => ({
      figure: new Figure(scene, assets, "guard"), lastAim: 0,
      fan: new SightFan(scene, T.guardSight, (T.guardHalfAngle * Math.PI) / 180, 1.65),
    }));
    this.cameras = sim.cameras.map((camera) => this.buildCamera(camera, assets));
    const brandt = new Figure(scene, assets, "brandt");
    const spot = centre(sim.level.data.brandt);
    brandt.root.position = toWorld(spot.x, spot.z);
    brandt.root.rotation.y = Math.PI / 2;
    this.items = sim.items.map((item) => this.buildItem(item, assets));

    const people = [this.tamsin, brandt, ...this.guards.map((entry) => entry.figure)].flatMap((figure) => figure.meshes);
    for (const mesh of people) mesh.receiveShadows = true;
    const casters = [...this.scenery.casters, ...people];
    this.moonShadows.getShadowMap()!.renderList = casters;
    for (const { shadows } of this.headlamps) shadows.getShadowMap()!.renderList = casters;

    // Nothing in the scenery moves, so it does not need to be worked out again every frame.
    for (const mesh of this.scenery.casters) if (!["leaf", "rotor"].includes(mesh.name)) mesh.freezeWorldMatrix();

    const pipeline = new DefaultRenderingPipeline("look", true, scene, [this.camera]);
    pipeline.samples = 4;
    pipeline.bloomEnabled = true;
    pipeline.bloomThreshold = 0.75;
    pipeline.bloomWeight = 0.35;
    pipeline.bloomKernel = 48;
    pipeline.bloomScale = 0.5;
    const image = pipeline.imageProcessing;
    image.toneMappingEnabled = true;
    image.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    image.exposure = 1.5;
    image.contrast = 1.15;
    image.vignetteEnabled = true;
    image.vignetteWeight = 2.2;
    image.vignetteColor = new Color4(0, 0, 0, 0);

    this.focus.copyFrom(this.wantedFocus());
    this.update([], 0);
  }

  /** Fewer pixels and no lamp shadows, for slower computers. */
  simplify(): void {
    this.engine.setHardwareScalingLevel(1.5);
    for (const { light } of this.headlamps) light.shadowEnabled = false;
    this.moonShadows.getShadowMap()!.refreshRate = 2;
  }

  /** Shows another run of the same level from its start. */
  reset(sim: Sim): void {
    this.sim = sim;
    this.hurt = 9;
    this.scenery.reset();
    this.tamsin.rewind();
    for (const { figure } of this.guards) figure.rewind();
    this.focus.copyFrom(this.wantedFocus());
  }

  update(events: SimEvent[], dt: number): void {
    const { sim } = this;
    for (const event of events) this.show(event);
    const indoors = !!sim.level.area(sim.player.pos).indoors;
    const rain = indoors ? 0 : sim.heavyRain() ? 1 : 0.35;
    this.rain += (rain - this.rain) * (1 - Math.exp(-2 * dt));
    this.effects.update(dt, { x: this.focus.x, z: -this.focus.z - 1 }, this.rain < 0.02 ? 0 : this.rain);
    const inside = 1 - Math.exp(-2 * dt);
    this.sky.intensity += ((indoors ? 1 : 1.5) - this.sky.intensity) * (dt ? inside : 1);
    this.moon.intensity += ((indoors ? 0.7 : 2.4) - this.moon.intensity) * (dt ? inside : 1);
    this.scenery.update(sim.time, dt);
    this.scenery.setWater(sim.water, dt);
    this.updatePlayer(dt);
    this.updateGuards();
    this.updateCameras();
    this.items.forEach((item, i) => {
      item.setEnabled(!sim.items[i].taken);
      item.rotation.y += dt * 1.4;
    });
    this.updateLamps();
    this.updateView(dt);
  }

  render(): void {
    this.scene.render();
  }

  private show(event: SimEvent): void {
    if (event.type === "step") this.effects.ring(event.at, event.reach, 0.22);
    else if (event.type === "noise") this.effects.ring(event.at, event.reach, 0.6);
    else if (event.type === "throw") this.effects.pebble(event.from, event.to);
    else if (event.type === "shot") this.effects.shot(event.from, event.to);
    else if (event.type === "hurt") {
      this.hurt = 0;
      this.tamsin.rewind();
    } else if (event.type === "door") this.scenery.openDoor(event.tiles);
  }

  private updatePlayer(dt: number): void {
    const { player, state } = this.sim;
    const root = this.tamsin.root;
    root.setEnabled(!player.hidden);
    const ground = this.sim.level.ground(player.pos.x, player.pos.z);
    // Ease over the edge of a step. A new run starts in place.
    const drop = ground - this.footing;
    this.footing = Math.abs(drop) > 1.3 || !dt ? ground : this.footing + drop * (1 - Math.exp(-14 * dt));
    root.position = toWorld(player.pos.x, player.pos.z, this.footing);
    root.rotation.y = player.facing;
    this.hurt += dt;
    let clip: Clip = "idle";
    let pace = 1;
    if (state === "lost") clip = "down";
    else if (this.sim.swimming()) {
      // Wading up to the chest.
      clip = player.speed > 0.1 ? "walk" : "idle";
      pace = 0.45;
    } else if (player.shotAge < 0.4) clip = "shoot";
    else if (player.crouched) {
      clip = player.speed > 0.1 ? "crouch_walk" : "crouch_idle";
      if (player.speed > 0.1) pace = player.speed / 2.1;
    } else if (player.wall) clip = "wall";
    else if (player.speed > 0.1) {
      clip = "walk";
      pace = player.speed / 4.2;
    } else if (this.hurt < 0.5) clip = "hit";
    else if (player.shotAge < 1.2) clip = "aim";
    this.tamsin.play(clip, pace);
    const eye = { x: this.camera.position.x, z: -this.camera.position.z };
    this.tamsin.showGhost((this.sim.concealed() && !this.sim.swimming()) || !this.sim.level.clear(player.pos, 0.9, eye, this.camera.position.y));
  }

  private updateGuards(): void {
    const { sim } = this;
    const near = sim.guards
      .filter((guard) => !guard.out && dist(guard.pos, sim.player.pos) < VIEW)
      .sort((a, b) => dist(a.pos, sim.player.pos) - dist(b.pos, sim.player.pos));
    sim.guards.forEach((guard, i) => {
      const entry = this.guards[i];
      const { figure, fan } = entry;
      const close = dist(guard.pos, sim.player.pos) < VIEW + 6;
      figure.setNear(close);
      if (!close || guard.out) fan.hide();
      if (!close) return;
      figure.root.position = toWorld(guard.pos.x, guard.pos.z, sim.level.ground(guard.pos.x, guard.pos.z));
      figure.root.rotation.y = guard.facing;
      const fired = guard.aim > entry.lastAim + 0.5 && guard.state === "alarm";
      entry.lastAim = guard.aim;
      if (fired) figure.rewind();
      if (guard.out) figure.play("down");
      else if (guard.state === "alarm" && guard.seesPlayer) figure.play(T.guardShotEvery - guard.aim < 0.4 ? "shoot" : "aim");
      else if (guard.speed > 3) figure.play("run", guard.speed / 3.7);
      else if (guard.speed > 0.1) figure.play("walk", guard.speed / 1.9);
      else figure.play("idle");
      if (!guard.out) fan.show(sim.level, guard.pos, guard.facing, this.mood(guard).scale(0.5));
    });
    this.headlamps.forEach(({ light }, i) => {
      const guard = near[i];
      light.setEnabled(!!guard);
      if (!guard) return;
      const ahead = new Vector3(Math.sin(guard.facing), 0, Math.cos(guard.facing));
      light.position = toWorld(guard.pos.x, guard.pos.z, 1.5).addInPlace(ahead.scale(0.35));
      light.direction = ahead.add(new Vector3(0, -0.2, 0)).normalize();
      light.diffuse = this.mood(guard);
      light.intensity = 420;
    });
  }

  private mood(guard: Guard): Color3 {
    if (guard.state === "alarm") return ALARM;
    if (guard.state === "calm") return Color3.Lerp(CALM, WARY, guard.awareness);
    return WARY;
  }

  private updateCameras(): void {
    this.cameras.forEach(({ head, light, fan }, i) => {
      const camera = this.sim.cameras[i];
      head.rotation.y = camera.facing;
      light.setEnabled(!camera.broken);
      if (camera.broken) {
        head.rotation.x = 0.9;
        fan.hide();
        return;
      }
      head.rotation.x = 0.25;
      if (dist(camera.pos, this.sim.player.pos) > VIEW) fan.hide();
      else fan.show(this.sim.level, camera.pos, camera.facing, Color3.Lerp(new Color3(0.35, 0.75, 0.9), ALARM, camera.awareness).scale(0.5));
    });
  }

  /** Only the lamps nearest to the player light the scene, fading as they come and go. */
  private updateLamps(): void {
    const at = { x: this.focus.x, z: -this.focus.z };
    const near = this.scenery.lamps
      .map((lamp) => ({ lamp, gap: dist(lamp.at, at) }))
      .sort((a, b) => a.gap - b.gap);
    const edge = near[this.lamps.length]?.gap ?? 40;
    this.lamps.forEach((light, i) => {
      const { lamp, gap } = near[i];
      light.position = toWorld(lamp.at.x, lamp.at.z, lamp.height - 0.15);
      light.diffuse = lamp.color;
      light.range = lamp.range;
      light.intensity = lamp.strength * Math.min(1, Math.max(0, (edge - gap) / 3));
    });
  }

  private wantedFocus(): Vector3 {
    const { pos, facing, wall, wallSlide, speed } = this.sim.player;
    const focus = toWorld(pos.x, pos.z, 0.6);
    if (wall) focus.addInPlaceFromFloats(wallSlide.x * 3, 0, -wallSlide.z * 3);
    else if (speed > 0.5) focus.addInPlaceFromFloats(Math.sin(facing) * 1.2, 0, Math.cos(facing) * 1.2);
    return focus;
  }

  /** High and tilted in play. It drops lower against a wall or in a locker, to look along the ground. */
  private updateView(dt: number): void {
    const { player } = this.sim;
    const blend = 1 - Math.exp(-3.5 * dt);
    const offset = player.hidden ? new Vector3(0, 8, -7.5) : player.wall ? new Vector3(0, 9.5, -9) : new Vector3(0, 13.5, -9.5);
    Vector3.LerpToRef(this.focus, this.wantedFocus(), blend, this.focus);
    Vector3.LerpToRef(this.offset, offset, blend, this.offset);
    this.camera.position = this.focus.add(this.offset);
    this.camera.setTarget(this.focus.add(new Vector3(0, 0, 1.6)));
    this.moon.position = this.focus.subtract(this.moon.direction.scale(40));
  }

  private buildItem(item: Sim["items"][number], assets: Assets): TransformNode {
    const { level } = this.sim;
    const holder = new TransformNode(item.kind, this.scene);
    const onTable = level.tile(item.pos.x, item.pos.z) === "t";
    const height = onTable ? 0.94 : level.ground(item.pos.x, item.pos.z) + 0.02;
    holder.position = toWorld(item.pos.x, item.pos.z, height);
    const color = { yellow: "#ffbe1a", blue: "#3b93ff", ammo: "#d98a45", valve: "#cfe3d2" }[item.kind];
    if (item.kind === "valve") {
      for (const [width, height, y] of [[0.07, 0.5, 0.35], [0.36, 0.07, 0.6]]) {
        const bar = MeshBuilder.CreateBox("valve key", { width, height, depth: 0.07 }, this.scene);
        bar.parent = holder;
        bar.position.y = y;
        bar.material = this.materials.plain("#b9c4b4", 0.35, 0.7);
      }
    } else for (const mesh of assets.parts(item.kind === "ammo" ? "ammo" : "keycard").fixed) {
      mesh.parent = holder;
      mesh.scaling.setAll(item.kind === "ammo" ? 2 : 3);
      mesh.position.y = 0.12;
      // Passes share one picture, so colour tells them apart.
      const material = (mesh.material as PBRMaterial).clone(item.kind);
      Materials.prepare(material);
      if (item.kind !== "ammo") {
        material.albedoColor = Color3.FromHexString(color).toLinearSpace();
        material.emissiveColor = Color3.FromHexString(color).toLinearSpace().scale(0.35);
      }
      mesh.material = material;
    }
    const ring = MeshBuilder.CreateTorus("item ring", { diameter: 0.62, thickness: 0.03, tessellation: 28 }, this.scene);
    ring.parent = holder;
    ring.position.y = 0.03;
    ring.material = this.materials.glow(color, 1.4);
    return holder;
  }

  private buildCamera(camera: Camera, assets: Assets): { head: Mesh; light: Mesh; fan: SightFan } {
    const pole = MeshBuilder.CreateCylinder("camera pole", { diameter: 0.1, height: 2.5 }, this.scene);
    pole.position = toWorld(camera.pos.x, camera.pos.z, 1.25);
    pole.material = this.materials.plain("#2c2f2b", 0.6, 0.5);
    const mount = new TransformNode("camera mount", this.scene);
    mount.position = toWorld(camera.pos.x, camera.pos.z, 2.1);
    const { fixed, moving } = assets.parts("camera", ["head"]);
    for (const mesh of [...fixed, ...moving]) {
      Materials.prepare(mesh.material);
      mesh.parent = mount;
      mesh.scaling.setAll(1.5);
    }
    fixed.forEach((mesh) => { mesh.rotation.y = camera.base; });
    const head = moving[0];
    head.position.scaleInPlace(1.5);
    const light = MeshBuilder.CreateSphere("camera light", { diameter: 0.09, segments: 6 }, this.scene);
    light.parent = head;
    light.position.set(0, 0.16, 0.08);
    light.material = this.materials.glow("#ff3a24", 3);
    return { head, light, fan: new SightFan(this.scene, T.cameraSight, (T.cameraHalfAngle * Math.PI) / 180, 2.4) };
  }
}

export const nearestThreat = (sim: Sim): "alarm" | "curious" | "calm" => {
  if (sim.alarm.left > 0) return "alarm";
  const wary = sim.guards.some((guard) => !guard.out && guard.state !== "calm" || guard.awareness > 0.05);
  return wary || sim.cameras.some((camera) => camera.awareness > 0.05) ? "curious" : "calm";
};

