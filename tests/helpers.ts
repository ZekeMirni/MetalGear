import { orrin } from "../src/level/orrin";
import { heading, turnTowards } from "../src/sim/guard";
import { centre, dist, Heap, type LevelData, type Vec } from "../src/sim/level";
import { Sim, type Input, type SimEvent } from "../src/sim/sim";
import { TUNING as T } from "../src/sim/tuning";

export const DT = 1 / 60;

/** A small test room. Guards and cameras are added by each test. */
export function room(map: string, extra: Partial<LevelData> = {}): Sim {
  const rows = map.trim().split("\n").map((row) => row.trim());
  const z = rows.findIndex((row) => row.includes("@"));
  const start = [rows[z].indexOf("@"), z];
  return new Sim({
    map: rows.join("\n").replace("@", "."), areas: [{ name: "Room", fromRow: 0, indoors: true }], start,
    gauge: [99, 99], phones: [], brandt: [99, 99], items: [], guards: [], cameras: [], ...extra,
  });
}

/** Runs the game and returns everything that happened. Presses count for the first step only. */
export function run(sim: Sim, seconds: number, input: Partial<Input> = {}): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < seconds / DT && sim.state === "playing"; i++) {
    sim.step(i === 0 ? { x: 0, z: 0, ...input } : { x: input.x ?? 0, z: input.z ?? 0 }, DT);
    events.push(...sim.takeEvents());
  }
  return events;
}

/** Steers in straight lines through the given tiles. */
export function walk(sim: Sim, ...tiles: number[][]): void {
  for (const tile of tiles) {
    const goal = centre(tile);
    for (let i = 0; i < 1800 && dist(sim.player.pos, goal) > 0.1 && sim.state === "playing"; i++) steer(sim, goal);
  }
}

function steer(sim: Sim, goal: Vec, step = (input: Input): void => sim.step(input, DT)): void {
  const gap = dist(sim.player.pos, goal);
  const speed = sim.player.crouched ? T.crouchSpeed : T.walkSpeed;
  const push = gap < 0.001 ? 0 : Math.min(1, gap / (speed * DT)) / gap;
  step({ x: (goal.x - sim.player.pos.x) * push, z: (goal.z - sim.player.pos.z) * push });
}

interface Watcher { pos: Vec; facing: number; range: number; half: number; eye: number; fern: number }

/**
 * Finds a way through the level that nobody can see, by looking ahead at where every guard and camera will be.
 * It proves that the level can be finished unseen, without firing a shot or knocking anyone out.
 */
export class Ghost {
  private static readonly TICK = 30;
  private readonly future: { watchers: Watcher[]; flooded: boolean }[] = [];
  private readonly past: Input[] = [];

  constructor(private readonly sim: Sim, private readonly seconds: number) {}

  /** Does one step and remembers it, so that it can be played again. */
  step(input: Input): void {
    this.past.push(input);
    this.sim.step(input, DT);
    this.sim.takeEvents();
  }

  /** Waits for a moment when the action, which makes a noise, still leaves an unseen way to the next tile. */
  actInTime(goal: number[], reach: number): boolean {
    for (let wait = 0; wait <= 40; wait += 1) {
      const trial = new Ghost(new Sim(orrin), this.seconds);
      for (const input of this.past) trial.step(input);
      const extra: Input[] = [...Array.from({ length: wait * 60 }, () => ({ x: 0, z: 0 })), { x: 0, z: 0, act: true }];
      for (const input of extra) trial.step(input);
      trial.foresee();
      if (trial.sim.alarm.count > 0 || !trial.plan(centre(goal), reach)) continue;
      for (const input of extra) this.step(input);
      return true;
    }
    return false;
  }

  /** Works out where everyone will be from now on. */
  foresee(): void {
    const copy = new Sim(orrin);
    for (const input of this.past) copy.step(input, DT);
    copy.player.hidden = true;
    this.future.length = Math.floor(this.past.length / 6);
    for (let i = this.past.length; i < this.seconds * 60; i++) {
      if (i % 6 === 0 || i === this.past.length) {
        this.future.push({ flooded: copy.level.flooded, watchers: [
          ...copy.guards.map((guard) => ({
            pos: { ...guard.pos }, facing: guard.facing, range: T.guardSight, half: T.guardHalfAngle, eye: 1.65, fern: T.fernSight,
          })),
          ...copy.cameras.map((camera) => ({
            pos: camera.pos, facing: camera.facing, range: T.cameraSight, half: T.cameraHalfAngle, eye: 2.4, fern: 0,
          })),
        ] });
      }
      copy.step({ x: 0, z: 0 }, DT);
      copy.takeEvents();
    }
  }

  /** Crouch-walks to within reach of a tile. Returns false if there is no unseen way. */
  sneak(goal: number[], reach: number): boolean {
    const { sim } = this;
    if (!sim.player.crouched) this.step({ x: 0, z: 0, crouch: true });
    this.foresee();
    const plan = this.plan(centre(goal), reach);
    if (!plan) return false;
    for (const tile of plan) for (let i = 0; i < Ghost.TICK; i++) steer(sim, tile, (input) => this.step(input));
    return sim.state === "playing";
  }

  private plan(goal: Vec, reach: number): Vec[] | null {
    const { level, player } = this.sim;
    const width = level.width;
    const layer = width * level.height;
    const first = Math.round(this.sim.time * 60);
    const startNode = Math.floor(player.pos.z) * width + Math.floor(player.pos.x);
    const open = new Heap();
    const from = new Map<number, number>([[startNode, -1]]);
    const at = (node: number): Vec => ({ x: ((node % layer) % width) + 0.5, z: Math.floor((node % layer) / width) + 0.5 });
    open.push(startNode, 0);
    while (open.size > 0) {
      const node = open.pop();
      const here = at(node);
      const tick = Math.floor(node / layer);
      if (dist(here, goal) <= reach && level.clear(here, 1.5, goal, 1.5)) {
        const path: Vec[] = [];
        for (let n = node; n !== -1; n = from.get(n)!) path.unshift(at(n));
        return path.slice(1);
      }
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = here.x + dx;
        const z = here.z + dz;
        if (!level.passable(here.x, here.z, x, z, true)) continue;
        const next = (tick + 1) * layer + Math.floor(z) * width + Math.floor(x);
        if (from.has(next)) continue;
        const start = first + tick * Ghost.TICK;
        if (!this.safe(here, { x, z }, start)) continue;
        from.set(next, node);
        open.push(next, tick + 1 + Math.abs(x - goal.x) + Math.abs(z - goal.z));
      }
    }
    return null;
  }

  private safe(a: Vec, b: Vec, step: number): boolean {
    for (let i = 0; i <= Ghost.TICK; i += 6) {
      const moment = this.future[Math.round((step + i) / 6)];
      if (!moment) return false;
      const t = Math.min(1, i / 28);
      const pos = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      if (moment.watchers.some((watcher) => this.sees(watcher, pos, moment.flooded))) return false;
    }
    return true;
  }

  private sees(watcher: Watcher, pos: Vec, flooded: boolean): boolean {
    const gap = dist(watcher.pos, pos);
    const { level } = this.sim;
    // Wet boots would be heard, so this player waits until the channel is dry.
    const tile = level.tile(pos.x, pos.z);
    if (tile === "w" && flooded) return true;
    const reach = tile === "f" ? watcher.fern : watcher.range;
    if (gap > reach + 0.4) return false;
    if (gap < 1.2 && watcher.fern > 0) return true;
    const off = Math.abs(turnTowards(0, heading(watcher.pos, pos) - watcher.facing, Math.PI));
    return off < ((watcher.half + 6) * Math.PI) / 180 && level.clear(watcher.pos, watcher.eye + level.ground(watcher.pos.x, watcher.pos.z), pos, T.eyeCrouched + level.ground(pos.x, pos.z));
  }
}
