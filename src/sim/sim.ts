import { Guard, heading, turnTowards } from "./guard";
import { centre, dist, Level, type ItemData, type LevelData, type Vec } from "./level";
import { TUNING as T } from "./tuning";

/** What the player asks for in one step. Presses are true for a single step. */
export interface Input {
  x: number;
  z: number;
  crouch?: boolean;
  wall?: boolean;
  act?: boolean;
  throw?: boolean;
  shoot?: boolean;
}

export type SimEvent =
  | { type: "step"; at: Vec; metal: boolean; reach: number }
  | { type: "noise"; at: Vec; reach: number }
  | { type: "throw"; from: Vec; to: Vec }
  | { type: "shot"; from: Vec; to: Vec; byPlayer: boolean }
  | { type: "takedown" | "curious"; at: Vec }
  | { type: "hurt" | "alarm" | "calm" | "empty" | "won" | "lost" | "hide" }
  | { type: "door"; tiles: Vec[] }
  | { type: "locked"; text: string }
  | { type: "pickup"; index: number; text: string }
  | { type: "talk"; lines: string[] };

/** Enough to start again from a telephone. */
export interface Checkpoint {
  at: Vec;
  ammo: number;
  yellow: boolean;
  blue: boolean;
  gaugeRead: boolean;
  phonesUsed: number[];
  itemsTaken: number[];
}

export interface Camera {
  pos: Vec;
  base: number;
  facing: number;
  awareness: number;
  seesPlayer: boolean;
  broken: boolean;
}

const CAMERA_EYE = 2.4;
const PLAYER_GUN = 1.25;

export class Sim {
  readonly level: Level;
  readonly guards: Guard[];
  readonly cameras: Camera[];
  readonly items: (ItemData & { pos: Vec; taken: boolean })[];
  readonly player = {
    pos: { x: 0, z: 0 } as Vec,
    facing: 0,
    speed: 0,
    crouched: false,
    hidden: false,
    health: T.health,
    ammo: T.startAmmo,
    yellow: false,
    blue: false,
    /** Direction out of the wall the player is pressed against. */
    wall: null as Vec | null,
    /** Which way the player last slid along it. The camera looks ahead that way. */
    wallSlide: { x: 0, z: 0 } as Vec,
    shotAge: 9,
  };
  readonly alarm = { left: 0, count: 0, lastKnown: { x: 0, z: 0 } as Vec };
  state: "playing" | "won" | "lost" = "playing";
  time = 0;
  gaugeRead = false;
  phonesUsed: number[] = [];
  checkpoint: Checkpoint;
  events: SimEvent[] = [];

  private seed = 1;
  private stepTimer = 0;
  private pullAway = 0;
  private throwWait = 0;
  private sinceHurt = 99;
  private outsideLocker: Vec = { x: 0, z: 0 };
  private pebbles: { at: Vec; in: number }[] = [];

  constructor(data: LevelData, from?: Checkpoint) {
    this.level = new Level(data);
    this.guards = data.guards.map((guard) => new Guard(guard.route));
    this.cameras = data.cameras.map((camera) => {
      const base = (camera.facing * Math.PI) / 180;
      return { pos: centre(camera.at), base, facing: base, awareness: 0, seesPlayer: false, broken: false };
    });
    this.items = data.items.map((item, i) => ({ ...item, pos: centre(item.at), taken: !!from?.itemsTaken.includes(i) }));
    this.player.pos = from ? { ...from.at } : centre(data.start);
    if (from) {
      this.player.ammo = from.ammo;
      this.player.yellow = from.yellow;
      this.player.blue = from.blue;
      this.gaugeRead = from.gaugeRead;
      this.phonesUsed = [...from.phonesUsed];
    }
    this.checkpoint = from ?? this.save();
  }

  emit(event: SimEvent): void {
    this.events.push(event);
  }

  /** Hands over what happened since the last call. */
  takeEvents(): SimEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  random(): number {
    this.seed = (this.seed * 48271) % 2147483647;
    return this.seed / 2147483647;
  }

  heavyRain(): boolean {
    return this.time % (T.rainDry + T.rainHeavy) >= T.rainDry;
  }

  /** Crouching in tall ferns. */
  concealed(): boolean {
    return this.player.crouched && this.level.tile(this.player.pos.x, this.player.pos.z) === "f";
  }

  objective(): string {
    if (!this.gaugeRead) return "Find out why the river gauge went silent";
    if (!this.phonesUsed.includes(0)) return "Reach the field telephone in the workers' camp";
    if (!this.player.yellow) return "Find a yellow pass in the site office";
    if (!this.phonesUsed.includes(1)) return "Get through the gate and cross the intake yard";
    if (!this.player.blue) return "Find a blue pass in the turbine hall";
    return this.alarm.left > 0 ? "Lose the guards first" : "Find out who is in the drill room";
  }

  /** What the action button would do right now. */
  prompt(): { text: string; run: () => void } | null {
    const player = this.player;
    if (this.state !== "playing") return null;
    if (player.hidden) return { text: "Leave the locker", run: () => this.leaveLocker() };
    const target = this.guards.find((guard) => this.canTakeDown(guard));
    if (target) return { text: "Knock out the guard", run: () => this.takeDown(target) };
    if (!this.gaugeRead && dist(player.pos, centre(this.level.data.gauge)) < 1.8) {
      return { text: "Inspect the gauge", run: () => this.readGauge() };
    }
    const phone = this.level.data.phones.findIndex((data) => dist(player.pos, centre(data.at)) < 1.6);
    if (phone >= 0 && this.alarm.left <= 0) return { text: "Use the telephone and save", run: () => this.usePhone(phone) };
    if (dist(player.pos, centre(this.level.data.brandt)) < 2 && this.alarm.left <= 0) {
      return { text: "Step up to the woman at the drill", run: () => this.finish("won") };
    }
    const locker = this.level.findNear("o", player.pos, 1.3);
    if (locker && !this.watched()) return { text: "Hide in the locker", run: () => this.enterLocker(locker) };
    return null;
  }

  step(input: Input, dt: number): void {
    if (this.state !== "playing") return;
    this.time += dt;
    this.movePlayer(input, dt);
    if (input.act) this.prompt()?.run();
    if (!this.player.hidden) {
      if (input.throw && this.throwWait <= 0) this.throwPebble();
      if (input.shoot) this.shoot();
      this.collect();
    }
    this.throwWait -= dt;
    this.player.shotAge += dt;
    for (const pebble of this.pebbles) {
      pebble.in -= dt;
      if (pebble.in <= 0) this.noise(pebble.at, T.pebbleNoise);
    }
    this.pebbles = this.pebbles.filter((pebble) => pebble.in > 0);
    if (this.alarm.left > 0) {
      this.alarm.left = Math.max(0, this.alarm.left - dt);
      if (this.alarm.left === 0) this.emit({ type: "calm" });
    }
    for (const guard of this.guards) guard.step(this, dt);
    for (const camera of this.cameras) this.stepCamera(camera, dt);
    this.sinceHurt += dt;
    if (this.sinceHurt > T.healDelay) this.player.health = Math.min(T.health, this.player.health + T.healRate * dt);
  }

  raiseAlarm(at: Vec): void {
    if (this.alarm.left <= 0) {
      this.alarm.count++;
      this.emit({ type: "alarm" });
    }
    this.alarm.left = T.alarmTime;
    this.alarm.lastKnown = { ...at };
    for (const guard of this.guards) {
      if (dist(guard.pos, at) < T.alarmReach) guard.joinAlarm(this);
    }
  }

  noise(at: Vec, reach: number): void {
    const carried = this.carry(at, reach);
    this.emit({ type: "noise", at: { ...at }, reach: carried });
    this.alert(at, carried);
  }

  guardShoots(guard: Guard, gap: number): void {
    const player = this.player;
    const chance = 0.9 - gap * 0.04 - (player.speed > 3 ? 0.25 : 0) - (player.crouched ? 0.1 : 0);
    const hit = this.random() < chance;
    const miss = hit ? 0 : 0.7;
    this.emit({
      type: "shot", byPlayer: false, from: { ...guard.pos },
      to: { x: player.pos.x + miss * (this.random() - 0.5) * 3, z: player.pos.z + miss },
    });
    if (!hit) return;
    this.sinceHurt = 0;
    player.health -= T.guardDamage;
    this.emit({ type: "hurt" });
    if (player.health <= 0) this.finish("lost");
  }

  private movePlayer(input: Input, dt: number): void {
    const player = this.player;
    player.speed = 0;
    if (player.hidden) return;
    if (input.crouch) player.crouched = !player.crouched;
    if (input.wall) {
      if (player.wall) player.wall = null;
      else this.pressAgainstWall();
    }
    const push = Math.hypot(input.x, input.z);
    const scale = push > 1 ? 1 / push : 1;
    const dx = input.x * scale;
    const dz = input.z * scale;
    if (player.wall) {
      this.slideAlongWall(dx, dz, dt);
      return;
    }
    if (push < 0.1) {
      this.stepTimer = 0.15;
      return;
    }
    const speed = player.crouched ? T.crouchSpeed : T.walkSpeed;
    const before = player.pos;
    player.pos = this.level.slide(before, dx * speed * dt, dz * speed * dt, T.radius);
    player.speed = dist(before, player.pos) / dt;
    player.facing = turnTowards(player.facing, Math.atan2(dx, -dz), 14 * dt);
    this.openDoorAhead();
    if (player.crouched || player.speed < 2.5) return;
    this.stepTimer -= dt;
    if (this.stepTimer <= 0) {
      this.stepTimer = 0.42;
      const metal = this.level.tile(player.pos.x, player.pos.z) === "_";
      const reach = this.carry(player.pos, metal ? T.metalStepNoise : T.stepNoise);
      this.emit({ type: "step", at: { ...player.pos }, metal, reach });
      this.alert(player.pos, reach);
    }
  }

  private pressAgainstWall(): void {
    const player = this.player;
    let nearest = 1;
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let gap = 0.35; gap < nearest; gap += 0.05) {
        if (this.level.tile(player.pos.x + x * gap, player.pos.z + z * gap) === "~") break;
        if (this.level.solid(player.pos.x + x * gap, player.pos.z + z * gap)) {
          nearest = gap;
          player.wall = { x: -x, z: -z };
        }
      }
    }
    if (!player.wall) return;
    player.wallSlide = { x: 0, z: 0 };
    this.pullAway = 0;
    const close = Math.max(0, nearest - T.radius - 0.06);
    player.pos = this.level.slide(player.pos, -player.wall.x * close, -player.wall.z * close, T.radius);
  }

  private slideAlongWall(dx: number, dz: number, dt: number): void {
    const player = this.player;
    const wall = player.wall!;
    // Pulling away for a moment lets go of the wall.
    this.pullAway = dx * wall.x + dz * wall.z > 0.7 ? this.pullAway + dt : 0;
    if (this.pullAway > 0.2) {
      player.wall = null;
      return;
    }
    player.facing = turnTowards(player.facing, Math.atan2(wall.x, -wall.z), 14 * dt);
    const along = { x: wall.x ? 0 : Math.sign(dx), z: wall.x ? Math.sign(dz) : 0 };
    const amount = Math.abs(wall.x ? dz : dx);
    if (amount < 0.2) return;
    player.wallSlide = along;
    // Stop at the corner instead of sliding off the end of the wall.
    const ahead = { x: player.pos.x + along.x * 0.2 - wall.x * 0.6, z: player.pos.z + along.z * 0.2 - wall.z * 0.6 };
    if (!this.level.solid(ahead.x, ahead.z)) return;
    const before = player.pos;
    const step = T.wallSpeed * amount * dt;
    player.pos = this.level.slide(before, along.x * step, along.z * step, T.radius);
    player.speed = dist(before, player.pos) / dt;
  }

  private openDoorAhead(): void {
    const player = this.player;
    for (const [kind, name] of [["Y", "yellow"], ["B", "blue"]] as const) {
      if (!this.level.findNear(kind, player.pos, 1.3)) continue;
      if (player[name]) {
        this.emit({ type: "door", tiles: this.level.openDoors(kind, player.pos) });
      } else {
        this.emit({ type: "locked", text: `This door needs a ${name} pass` });
      }
    }
  }

  private collect(): void {
    const player = this.player;
    this.items.forEach((item, index) => {
      if (item.taken || dist(item.pos, player.pos) > 1.15) return;
      item.taken = true;
      if (item.kind === "ammo") player.ammo += item.rounds ?? 2;
      else player[item.kind] = true;
      const text = item.kind === "ammo" ? `${item.rounds ?? 2} rounds` : `${item.kind === "blue" ? "Blue" : "Yellow"} pass`;
      this.emit({ type: "pickup", index, text });
    });
  }

  private canTakeDown(guard: Guard): boolean {
    const gap = dist(guard.pos, this.player.pos);
    if (guard.out || guard.state === "alarm" || gap > T.takedownReach) return false;
    const off = Math.abs(turnTowards(0, heading(guard.pos, this.player.pos) - guard.facing, Math.PI));
    return off > Math.PI * 0.55 && this.level.clear(guard.pos, 1, this.player.pos, 1);
  }

  private takeDown(guard: Guard): void {
    guard.stun();
    this.player.facing = heading(this.player.pos, guard.pos);
    this.emit({ type: "takedown", at: { ...guard.pos } });
  }

  private readGauge(): void {
    this.gaugeRead = true;
    this.emit({ type: "talk", lines: [
      "TAMSIN: Clean cut, right through the cable. That was a saw, not a storm.",
      "TAMSIN: I need a telephone. The workers' camp is north of here.",
    ] });
  }

  private usePhone(index: number): void {
    const first = !this.phonesUsed.includes(index);
    if (first) this.phonesUsed.push(index);
    this.checkpoint = this.save();
    this.emit({ type: "talk", lines: first ? this.level.data.phones[index].lines : ["Progress saved."] });
  }

  private save(): Checkpoint {
    const { pos, ammo, yellow, blue } = this.player;
    return {
      at: { ...pos }, ammo, yellow, blue, gaugeRead: this.gaugeRead, phonesUsed: [...this.phonesUsed],
      itemsTaken: this.items.flatMap((item, i) => (item.taken ? [i] : [])),
    };
  }

  private watched(): boolean {
    return this.guards.some((guard) => guard.seesPlayer) || this.cameras.some((camera) => camera.seesPlayer);
  }

  private enterLocker(locker: Vec): void {
    const player = this.player;
    this.outsideLocker = player.pos;
    player.pos = { ...locker };
    player.hidden = true;
    player.wall = null;
    player.facing = heading(locker, this.outsideLocker);
    this.emit({ type: "hide" });
  }

  private leaveLocker(): void {
    this.player.pos = this.outsideLocker;
    this.player.hidden = false;
    this.emit({ type: "hide" });
  }

  private throwPebble(): void {
    this.throwWait = 1.2;
    const from = this.player.pos;
    const aim = { x: Math.sin(this.player.facing), z: -Math.cos(this.player.facing) };
    const far = { x: from.x + aim.x * T.pebbleRange, z: from.z + aim.z * T.pebbleRange };
    const reach = Math.max(0, this.level.trace(from, 1.5, far, 1.5) * T.pebbleRange - 0.3);
    const to = { x: from.x + aim.x * reach, z: from.z + aim.z * reach };
    this.pebbles.push({ at: to, in: 0.55 });
    this.emit({ type: "throw", from: { ...from }, to });
  }

  private shoot(): void {
    const player = this.player;
    if (player.shotAge < 0.6) return;
    if (player.ammo <= 0) {
      this.emit({ type: "empty" });
      return;
    }
    player.ammo--;
    player.shotAge = 0;
    player.wall = null;
    const target = this.aimTarget();
    const angle = target ? heading(player.pos, target.pos) : player.facing;
    player.facing = angle;
    const far = { x: player.pos.x + Math.sin(angle) * T.shotRange, z: player.pos.z - Math.cos(angle) * T.shotRange };
    const end = target ? target.pos : far;
    const reach = target ? 1 : this.level.trace(player.pos, PLAYER_GUN, far, PLAYER_GUN);
    this.emit({
      type: "shot", byPlayer: true, from: { ...player.pos },
      to: { x: player.pos.x + (end.x - player.pos.x) * reach, z: player.pos.z + (end.z - player.pos.z) * reach },
    });
    if (target instanceof Guard) target.hit(this);
    else if (target) target.broken = true;
    this.noise(player.pos, T.shotNoise);
  }

  /** The guard or camera closest to where the player faces, if a shot would reach it. */
  private aimTarget(): Guard | Camera | null {
    const { pos, facing } = this.player;
    let best: Guard | Camera | null = null;
    let bestAngle = (T.aimAssist * Math.PI) / 180;
    const targets: (Guard | Camera)[] = [
      ...this.guards.filter((guard) => !guard.out), ...this.cameras.filter((camera) => !camera.broken),
    ];
    for (const target of targets) {
      const angle = Math.abs(turnTowards(0, heading(pos, target.pos) - facing, Math.PI));
      const height = target instanceof Guard ? 1.3 : CAMERA_EYE;
      if (angle < bestAngle && dist(pos, target.pos) < T.shotRange && this.level.clear(pos, PLAYER_GUN, target.pos, height)) {
        bestAngle = angle;
        best = target;
      }
    }
    return best;
  }

  private stepCamera(camera: Camera, dt: number): void {
    camera.seesPlayer = false;
    if (camera.broken) return;
    if (camera.awareness === 0) {
      const swing = Math.sin((this.time / T.cameraPeriod) * Math.PI * 2) * T.cameraSwing;
      camera.facing = turnTowards(camera.facing, camera.base + (swing * Math.PI) / 180, 1.2 * dt);
    }
    const player = this.player;
    const gap = dist(camera.pos, player.pos);
    const off = Math.abs(turnTowards(0, heading(camera.pos, player.pos) - camera.facing, Math.PI));
    camera.seesPlayer = !player.hidden && !this.concealed() && gap < T.cameraSight
      && off < (T.cameraHalfAngle * Math.PI) / 180
      && this.level.clear(camera.pos, CAMERA_EYE, player.pos, player.crouched ? T.eyeCrouched : T.eyeStanding);
    camera.awareness = Math.max(0, camera.awareness + (camera.seesPlayer ? dt * 1.1 : -dt * 0.6));
    if (camera.awareness >= 1) {
      camera.awareness = 1;
      if (camera.seesPlayer) this.raiseAlarm(player.pos);
    }
  }

  private carry(at: Vec, reach: number): number {
    return this.heavyRain() && !this.level.area(at).indoors ? reach * T.rainMuffle : reach;
  }

  private alert(at: Vec, reach: number): void {
    for (const guard of this.guards) {
      if (dist(guard.pos, at) <= reach) guard.hear(this, at);
    }
  }

  private finish(result: "won" | "lost"): void {
    this.state = result;
    this.emit({ type: result });
  }
}
