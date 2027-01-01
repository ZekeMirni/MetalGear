import { centre, dist, type Vec } from "./level";
import type { Sim } from "./sim";
import { TUNING as T } from "./tuning";

export type GuardState = "calm" | "curious" | "searching" | "alarm" | "stunned" | "dead";

const EYE = 1.65;

/** Turns from one angle towards another by at most this much. Angles are radians, 0 is north, clockwise. */
export function turnTowards(from: number, to: number, most: number): number {
  const gap = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + Math.max(-most, Math.min(most, gap));
}

export const heading = (from: Vec, to: Vec): number => Math.atan2(to.x - from.x, from.z - to.z);

export class Guard {
  pos: Vec;
  facing = 0;
  state: GuardState = "calm";
  /** 0 is unaware. At 1 the guard is certain and raises the alarm. */
  awareness = 0;
  seesPlayer = false;
  speed = 0;
  /** Counts down after firing, for the muzzle flash and the next shot. */
  aim = 0;
  wounded = false;

  private readonly route: Vec[];
  private stop = 0;
  private wait = 0;
  private look = 0;
  private lookFrom = 0;
  private timer = 0;
  private goal: Vec;
  private path: Vec[] = [];

  constructor(route: number[][]) {
    this.route = route.map(centre);
    this.pos = { ...this.route[0] };
    this.goal = this.route[0];
    this.wait = T.guardPause;
    if (this.route.length > 1) this.facing = heading(this.pos, this.route[1]);
  }

  get out(): boolean {
    return this.state === "stunned" || this.state === "dead";
  }

  canSee(sim: Sim): boolean {
    const player = sim.player;
    if (player.hidden) return false;
    const gap = dist(this.pos, player.pos);
    if (gap > (sim.concealed() ? T.fernSight : T.guardSight)) return false;
    if (gap > 0.4) {
      const off = Math.abs(turnTowards(0, heading(this.pos, player.pos) - this.facing, Math.PI));
      if (off > (T.guardHalfAngle * Math.PI) / 180) return false;
    }
    const height = player.crouched ? T.eyeCrouched : T.eyeStanding;
    return sim.level.clear(this.pos, EYE + sim.level.ground(this.pos.x, this.pos.z), player.pos, height + sim.level.ground(player.pos.x, player.pos.z));
  }

  step(sim: Sim, dt: number): void {
    this.speed = 0;
    if (this.state === "dead") return;
    if (this.state === "stunned") {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.state = "searching";
        this.goTo(sim, this.pos);
      }
      return;
    }
    this.seesPlayer = this.canSee(sim);
    this.notice(sim, dt);
    switch (this.state) {
      case "calm":
        this.patrol(sim, dt);
        break;
      case "curious":
        if (this.walk(T.guardLookSpeed, dt) && this.lookAround(3.5, dt)) this.resume(sim);
        break;
      case "searching":
        if (this.walk(T.guardLookSpeed, dt) && this.lookAround(5, dt)) this.resume(sim);
        break;
      case "alarm":
        this.fight(sim, dt);
        break;
    }
  }

  hear(sim: Sim, at: Vec): void {
    if (this.out || this.seesPlayer) return;
    if (this.state === "alarm") {
      sim.alarm.lastKnown = { ...at };
      this.goTo(sim, at);
      return;
    }
    if (this.state !== "curious") sim.emit({ type: "curious", at: this.pos });
    this.state = "curious";
    this.goTo(sim, at);
  }

  joinAlarm(sim: Sim): void {
    if (this.out) return;
    if (this.state !== "alarm") this.aim = 0.8;
    this.state = "alarm";
    this.goTo(sim, sim.alarm.lastKnown);
  }

  stun(): void {
    this.state = "stunned";
    this.timer = T.stunTime;
    this.awareness = 0;
    this.seesPlayer = false;
  }

  /** One shot is enough if the guard suspects nothing. An alert guard takes two. */
  hit(sim: Sim): void {
    if (this.state === "calm" || this.wounded) {
      this.state = "dead";
      this.seesPlayer = false;
      this.awareness = 0;
      return;
    }
    this.wounded = true;
    this.goTo(sim, sim.player.pos);
  }

  /** The channel has filled or drained, so the way may have changed. */
  reroute(sim: Sim): void {
    if (!this.out) this.path = sim.level.findPath(this.pos, this.goal);
  }

  private notice(sim: Sim, dt: number): void {
    if (!this.seesPlayer) {
      this.awareness = Math.max(0, this.awareness - dt * 0.3);
      return;
    }
    const near = Math.min(1, dist(this.pos, sim.player.pos) / T.guardSight);
    this.awareness += dt * (3 - 2.3 * near);
    if (this.awareness >= 1 || this.state === "alarm") {
      this.awareness = 1;
      sim.raiseAlarm(sim.player.pos);
    } else if (this.awareness > 0.35) {
      if (this.state === "calm") sim.emit({ type: "curious", at: this.pos });
      this.state = "curious";
      this.goTo(sim, sim.player.pos);
    }
  }

  private patrol(sim: Sim, dt: number): void {
    if (this.wait > 0) {
      this.wait -= dt;
      if (this.wait <= 0) {
        this.stop = (this.stop + 1) % this.route.length;
        this.goTo(sim, this.route[this.stop]);
      }
      return;
    }
    if (this.walk(T.guardSpeed, dt)) this.wait = T.guardPause;
  }

  private fight(sim: Sim, dt: number): void {
    this.aim -= dt;
    if (sim.alarm.left <= 0) {
      this.state = "searching";
      return;
    }
    const gap = dist(this.pos, sim.player.pos);
    if (this.seesPlayer && gap < T.guardShotRange) {
      this.facing = turnTowards(this.facing, heading(this.pos, sim.player.pos), 5 * dt);
      this.look = 0;
      if (this.aim <= 0) {
        this.aim = T.guardShotEvery;
        sim.guardShoots(this, gap);
      }
      return;
    }
    if (this.walk(T.guardChaseSpeed, dt) && this.lookAround(1.6, dt)) {
      const angle = sim.random() * Math.PI * 2;
      const reach = 3 + sim.random() * 4;
      const last = sim.alarm.lastKnown;
      this.goTo(sim, { x: last.x + Math.sin(angle) * reach, z: last.z + Math.cos(angle) * reach });
    }
  }

  private resume(sim: Sim): void {
    this.state = "calm";
    this.wait = 0;
    this.goTo(sim, this.route[this.stop]);
  }

  private goTo(sim: Sim, at: Vec): void {
    this.look = 0;
    if (dist(at, this.goal) < 0.5 && this.path.length > 0) return;
    this.goal = { ...at };
    this.path = sim.level.findPath(this.pos, at);
  }

  /** Walks along the path and returns true at the end of it. */
  private walk(speed: number, dt: number): boolean {
    const next = this.path[0];
    if (!next) return true;
    const gap = dist(this.pos, next);
    const wanted = heading(this.pos, next);
    this.facing = turnTowards(this.facing, wanted, 5 * dt);
    // Slow down while turning, so guards do not walk sideways.
    const ahead = Math.max(0.1, Math.cos(wanted - this.facing));
    const step = Math.min(gap, speed * ahead * dt);
    this.speed = speed * ahead;
    if (gap > 0) {
      this.pos.x += ((next.x - this.pos.x) / gap) * step;
      this.pos.z += ((next.z - this.pos.z) / gap) * step;
    }
    if (gap - step < 0.05) this.path.shift();
    this.lookFrom = this.facing;
    return false;
  }

  private lookAround(time: number, dt: number): boolean {
    if (this.look === 0) this.lookFrom = this.facing;
    this.look += dt;
    this.facing = this.lookFrom + Math.sin((this.look / time) * Math.PI * 2) * 1.3;
    return this.look >= time;
  }
}
