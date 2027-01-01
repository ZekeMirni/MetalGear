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
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { Scene } from "@babylonjs/core/scene";
import type { Guard } from "../sim/guard";
import { centre, dist, type Vec } from "../sim/level";
import type { Camera, Sim, SimEvent } from "../sim/sim";
import { TUNING as T } from "../sim/tuning";
import { Effects } from "./effects";
import { Figure, type Pose } from "./figure";
import { Materials } from "./materials";
import { Scenery } from "./scenery";
import { toWorld } from "./shapes";
import { SightFan } from "./sight";

const CALM = Color3.FromHexString("#ffe9b8");
const WARY = Color3.FromHexString("#ff9a2a");
const ALARM = Color3.FromHexString("#ff2f1c");
const VIEW = 24;

/** Shows one run of the game. It only reads the simulation and never changes it. */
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
  private readonly guards: { guard: Guard; figure: Figure; fan: SightFan }[];
  private readonly cameras: { camera: Camera; head: Mesh; light: Mesh; fan: SightFan }[];
  private readonly items: Mesh[];
  private readonly materials: Materials;
  private rain = 0.4;

  constructor(private readonly engine: Engine, private readonly sim: Sim) {
    const scene = new Scene(engine);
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

    this.materials = new Materials(scene);
    this.scenery = new Scenery(scene, this.materials, sim.level);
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

    this.tamsin = new Figure(scene, this.materials, "tamsin");
    this.tamsin.addGhost("#7fd0ff");
    this.guards = sim.guards.map((guard) => ({
      guard, figure: new Figure(scene, this.materials, "guard"),
      fan: new SightFan(scene, T.guardSight, (T.guardHalfAngle * Math.PI) / 180, 1.65),
    }));
    this.cameras = sim.cameras.map((camera) => this.buildCamera(camera));
    const brandt = new Figure(scene, this.materials, "brandt");
    const spot = centre(sim.level.data.brandt);
    brandt.root.position = toWorld(spot.x, spot.z);
    brandt.root.rotation.y = Math.PI / 2;
    brandt.update("idle", 0, 1);
    this.items = sim.items.map((item) => {
      const ammo = item.kind === "ammo";
      const mesh = MeshBuilder.CreateBox(item.kind, ammo ? { width: 0.34, height: 0.16, depth: 0.22 } : { width: 0.42, height: 0.03, depth: 0.27 }, scene);
      const onTable = sim.level.tile(item.pos.x, item.pos.z) === "t";
      mesh.position = toWorld(item.pos.x, item.pos.z, onTable ? 1.02 : 0.25);
      mesh.material = this.materials.glow({ yellow: "#ffc62a", blue: "#3f9dff", ammo: "#c97b3a" }[item.kind], ammo ? 0.5 : 1.4);
      mesh.setEnabled(!item.taken);
      return mesh;
    });

    const people = [this.tamsin, brandt, ...this.guards.map((entry) => entry.figure)].flatMap((figure) => figure.meshes);
    for (const mesh of people) mesh.receiveShadows = true;
    const casters = [...this.scenery.casters, ...people];
    this.moonShadows.getShadowMap()!.renderList = casters;
    for (const { shadows } of this.headlamps) shadows.getShadowMap()!.renderList = casters;

    // Nothing in the scenery moves, so it does not need to be worked out again every frame.
    for (const mesh of this.scenery.casters) if (!mesh.name.startsWith("door")) mesh.freezeWorldMatrix();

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

  dispose(): void {
    this.scene.dispose();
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
    this.updatePlayer(dt);
    this.updateGuards(dt);
    this.updateCameras();
    this.items.forEach((mesh, i) => {
      mesh.setEnabled(!sim.items[i].taken);
      mesh.rotation.y += dt * 1.4;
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
    else if (event.type === "door") this.scenery.openDoor(event.tiles);
  }

  private updatePlayer(dt: number): void {
    const { player, state } = this.sim;
    const root = this.tamsin.root;
    root.setEnabled(!player.hidden);
    root.position = toWorld(player.pos.x, player.pos.z);
    root.rotation.y = player.facing;
    let pose: Pose = player.speed > 0.1 ? "walk" : "idle";
    if (player.shotAge < 0.5) pose = "aim";
    else if (player.crouched) pose = "crouch";
    else if (player.wall) pose = "wall";
    if (state === "lost") pose = "down";
    this.tamsin.update(pose, player.speed, dt);
    const eye = { x: this.camera.position.x, z: -this.camera.position.z };
    this.tamsin.showGhost(this.sim.concealed() || !this.sim.level.clear(player.pos, 0.9, eye, this.camera.position.y));
  }

  private updateGuards(dt: number): void {
    const { sim } = this;
    const near = this.guards
      .filter(({ guard }) => !guard.out && dist(guard.pos, sim.player.pos) < VIEW)
      .sort((a, b) => dist(a.guard.pos, sim.player.pos) - dist(b.guard.pos, sim.player.pos));
    for (const { guard, figure, fan } of this.guards) {
      const close = dist(guard.pos, sim.player.pos) < VIEW + 6;
      figure.root.setEnabled(close);
      if (!close || guard.out) fan.hide();
      if (!close) continue;
      figure.root.position = toWorld(guard.pos.x, guard.pos.z);
      figure.root.rotation.y = guard.facing;
      const aiming = guard.state === "alarm" && guard.seesPlayer;
      figure.update(guard.out ? "down" : aiming ? "aim" : guard.speed > 0.1 ? "walk" : "idle", guard.speed, dt);
      if (!guard.out) fan.show(sim.level, guard.pos, guard.facing, this.mood(guard).scale(0.5));
    }
    this.headlamps.forEach(({ light }, i) => {
      const entry = near[i];
      light.setEnabled(!!entry);
      if (!entry) return;
      const { guard } = entry;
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
    for (const { camera, head, light, fan } of this.cameras) {
      head.rotation.y = camera.facing;
      light.setEnabled(!camera.broken);
      if (camera.broken) {
        head.rotation.x = 0.9;
        fan.hide();
        continue;
      }
      if (dist(camera.pos, this.sim.player.pos) > VIEW) fan.hide();
      else fan.show(this.sim.level, camera.pos, camera.facing, Color3.Lerp(new Color3(0.35, 0.75, 0.9), ALARM, camera.awareness).scale(0.5));
    }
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

  private buildCamera(camera: Camera): { camera: Camera; head: Mesh; light: Mesh; fan: SightFan } {
    const at = ({ y }: { y: number }): Vector3 => toWorld(camera.pos.x, camera.pos.z, y);
    const pole = MeshBuilder.CreateCylinder("camera pole", { diameter: 0.09, height: 2.4 }, this.scene);
    pole.position = at({ y: 1.2 });
    pole.material = this.materials.plain("#2c2f2b", 0.6, 0.5);
    const head = MeshBuilder.CreateBox("camera head", { width: 0.24, height: 0.2, depth: 0.5 }, this.scene);
    head.position = at({ y: 2.45 });
    head.rotation.x = 0.35;
    head.material = this.materials.plain("#b9bdb2", 0.4, 0.2);
    const light = MeshBuilder.CreateSphere("camera light", { diameter: 0.1, segments: 6 }, this.scene);
    light.parent = head;
    light.position.set(0, 0.12, 0.2);
    light.material = this.materials.glow("#ff3a24", 3);
    return { camera, head, light, fan: new SightFan(this.scene, T.cameraSight, (T.cameraHalfAngle * Math.PI) / 180, 2.4) };
  }
}

export const nearestThreat = (sim: Sim): "alarm" | "curious" | "calm" => {
  if (sim.alarm.left > 0) return "alarm";
  const wary = sim.guards.some((guard) => !guard.out && guard.state !== "calm" || guard.awareness > 0.05);
  return wary || sim.cameras.some((camera) => camera.awareness > 0.05) ? "curious" : "calm";
};

export type { Vec };
