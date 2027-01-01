import { describe, expect, it } from "vitest";
import { centre, dist } from "../src/sim/level";
import { DT, room, run, walk } from "./helpers";
import { TUNING as T } from "../src/sim/tuning";

const OPEN = `
##############
#............#
#............#
#............#
#............#
#.....@......#
#............#
##############`;

describe("sight", () => {
  const guardAt = (sim: ReturnType<typeof room>, tile: number[], facing = 0): void => {
    sim.guards[0].pos = centre(tile);
    sim.guards[0].facing = (facing * Math.PI) / 180;
  };
  const guards = [{ route: [[1, 1]] }];

  it("is blocked by walls, and by crates only when crouched", () => {
    const sim = room(`
      #######
      #.....#
      #.###.#
      #..@..#
      #.....#
      #ccccc#
      #.....#
      #######`, { guards });
    guardAt(sim, [3, 1], 180);
    expect(sim.guards[0].canSee(sim)).toBe(false);
    guardAt(sim, [3, 6], 0);
    sim.player.pos = centre([3, 4]);
    expect(sim.guards[0].canSee(sim)).toBe(true);
    sim.player.crouched = true;
    expect(sim.guards[0].canSee(sim)).toBe(false);
  });

  it("does not reach behind the guard", () => {
    const sim = room(OPEN, { guards });
    guardAt(sim, [6, 2], 0);
    expect(sim.guards[0].canSee(sim)).toBe(false);
    guardAt(sim, [6, 2], 180);
    expect(sim.guards[0].canSee(sim)).toBe(true);
  });

  it("misses a crouched player in ferns until the guard is very close", () => {
    const sim = room(OPEN.replace("@......", "@......").replace("#............#\n##", "#ffffffffffff#\n##"), { guards });
    sim.player.pos = centre([6, 6]);
    guardAt(sim, [6, 3], 180);
    expect(sim.guards[0].canSee(sim)).toBe(true);
    sim.player.crouched = true;
    expect(sim.guards[0].canSee(sim)).toBe(false);
    guardAt(sim, [6, 5], 180);
    expect(sim.guards[0].canSee(sim)).toBe(true);
  });
});

describe("noise", () => {
  const WALLED = `
    ##############
    #............#
    ############.#
    #.....@......#
    ##############`;

  it("draws a guard from footsteps, but not from crouching", () => {
    const sim = room(WALLED, { guards: [{ route: [[6, 1]] }] });
    run(sim, 0.1, { crouch: true });
    walk(sim, [8, 3], [5, 3]);
    expect(sim.guards[0].state).toBe("calm");
    run(sim, 0.1, { crouch: true });
    walk(sim, [8, 3]);
    expect(sim.guards[0].state).toBe("curious");
  });

  it("carries less far in heavy rain, outdoors only", () => {
    const sim = room(OPEN);
    sim.time = 30;
    expect(sim.heavyRain()).toBe(true);
    const reach = (): number => {
      const noise = run(sim, 0.8, { throw: true }).find((event) => event.type === "noise");
      return noise?.type === "noise" ? noise.reach : 0;
    };
    expect(reach()).toBe(10);
    run(sim, 1);
    sim.level.data.areas[0].indoors = false;
    expect(reach()).toBeCloseTo(5.5);
  });

  it("sends a guard to where a pebble lands", () => {
    const sim = room(OPEN, { guards: [{ route: [[9, 1]] }] });
    sim.guards[0].facing = 0;
    sim.player.facing = Math.PI / 2;
    run(sim, 0.8, { throw: true });
    expect(sim.guards[0].state).toBe("curious");
  });
});

describe("the alarm", () => {
  it("ends after a while out of sight, and the guard goes back to work", () => {
    const sim = room(`
      ##############
      #............#
      #.####.#####.#
      #.#........#.#
      #.#.o.@....#.#
      #.##########.#
      #............#
      ##############`, { guards: [{ route: [[12, 6], [1, 6]] }] });
    sim.raiseAlarm(centre([12, 6]));
    walk(sim, [5, 4]);
    sim.step({ x: 0, z: 0, act: true }, DT);
    expect(sim.player.hidden).toBe(true);
    const events = run(sim, 40).map((event) => event.type);
    expect(events).toContain("calm");
    expect(sim.guards[0].state).toBe("calm");
    expect(sim.state).toBe("playing");
  });

  it("is raised by a camera, which a shot can break", () => {
    const sim = room(OPEN, { cameras: [{ at: [6, 1], facing: 180 }] });
    const events = run(sim, 6).map((event) => event.type);
    expect(events).toContain("alarm");
    sim.player.facing = 0;
    run(sim, 0.1, { shoot: true });
    expect(sim.cameras[0].broken).toBe(true);
  });
});

describe("the pistol and knockouts", () => {
  it("drops an unaware guard in one hit and an alert one in two", () => {
    for (const [alert, shots] of [[false, 1], [true, 2]] as const) {
      const sim = room(OPEN, { guards: [{ route: [[6, 1]] }] });
      sim.guards[0].facing = 0;
      if (alert) sim.guards[0].hear(sim, centre([6, 1]));
      for (let i = 0; i < shots; i++) {
        expect(sim.guards[0].state).not.toBe("dead");
        sim.player.facing = 0;
        sim.step({ x: 0, z: 0, shoot: true }, DT);
        sim.player.shotAge = 9;
      }
      expect(sim.guards[0].state).toBe("dead");
      expect(sim.player.ammo).toBe(6 - shots);
    }
  });

  it("stops at walls and runs dry", () => {
    const sim = room(`
      #####
      #...#
      #.#.#
      #.@.#
      #####`, { guards: [{ route: [[2, 1]] }] });
    for (let i = 0; i < 8; i++) {
      sim.player.facing = 0;
      sim.step({ x: 0, z: 0, shoot: true }, DT);
      sim.player.shotAge = 9;
      sim.guards[0].pos = centre([2, 1]);
    }
    expect(sim.guards[0].state).not.toBe("dead");
    expect(sim.player.ammo).toBe(0);
  });

  it("knocks out a guard from behind only, and not for ever", () => {
    const sim = room(OPEN, { guards: [{ route: [[6, 4]] }] });
    sim.guards[0].facing = Math.PI;
    expect(sim.prompt()).toBeNull();
    sim.guards[0].facing = 0;
    expect(sim.prompt()?.text).toBe("Knock out the guard");
    sim.prompt()?.run();
    expect(sim.guards[0].state).toBe("stunned");
    sim.player.hidden = true;
    run(sim, 46);
    expect(sim.guards[0].state).toBe("searching");
  });
});

describe("moving", () => {
  it("sticks to a wall, stops at the corner and lets go", () => {
    const sim = room(`
      ##########
      #........#
      #.####...#
      #...@....#
      #........#
      ##########`);
    run(sim, 0.1, { wall: true });
    expect(sim.player.wall).toMatchObject({ z: 1 });
    run(sim, 3, { x: 1, z: 0 });
    expect(sim.player.wall).not.toBeNull();
    expect(sim.player.pos.x).toBeCloseTo(5.8, 1);
    run(sim, 0.4, { x: 0, z: 1 });
    expect(sim.player.wall).toBeNull();
  });

  it("needs the right pass for a door", () => {
    const sim = room(`
      #####
      #...#
      ##Y##
      #.@.#
      #####`);
    run(sim, 1, { x: 0, z: -1 });
    expect(sim.player.pos.z).toBeGreaterThan(3);
    sim.player.yellow = true;
    run(sim, 1, { x: 0, z: -1 });
    expect(sim.player.pos.z).toBeLessThan(2);
  });

  it("never pushes the player through a wall", () => {
    const sim = room(OPEN);
    for (let i = 0; i < 40; i++) {
      run(sim, 0.5, { x: Math.sin(i * 1.7), z: Math.cos(i * 2.3) });
      expect(sim.level.circleFits(sim.player.pos, 0.3)).toBe(true);
    }
    expect(dist(sim.player.pos, centre([6, 5]))).toBeLessThan(13);
  });
});

describe("the drain channel", () => {
  const CHANNEL = `
    ###########
    #.........#
    #....v....#
    #...sss...#
    #...www...#
    #...www...#
    #...www...#
    #...sss...#
    #....@....#
    #.........#
    ###########`;
  const guards = [{ route: [[1, 1]] }];

  it("is entered by its steps and hides whoever is in the water", () => {
    const sim = room(CHANNEL, { guards });
    sim.guards[0].pos = centre([1, 5]);
    sim.guards[0].facing = Math.PI / 2;
    walk(sim, [5, 5]);
    expect(dist(sim.player.pos, centre([5, 5]))).toBeLessThan(0.2);
    expect(sim.swimming()).toBe(true);
    expect(sim.guards[0].canSee(sim)).toBe(false);
    run(sim, 2, { x: -1 });
    expect(sim.level.tile(sim.player.pos.x, sim.player.pos.z)).toBe("w");
    sim.player.pos = centre([2, 5]);
    run(sim, 2, { x: 1 });
    expect(sim.level.tile(sim.player.pos.x, sim.player.pos.z)).toBe(".");
  });

  it("leaves boots wet, so that even crouched steps are heard for a while", () => {
    const sim = room(CHANNEL);
    walk(sim, [5, 5], [5, 8]);
    run(sim, 0.1, { crouch: true });
    expect(run(sim, 1, { x: 1 }).some((event) => event.type === "step")).toBe(true);
    run(sim, T.wetTime);
    expect(run(sim, 1, { x: -1 }).some((event) => event.type === "step")).toBe(false);
  });

  it("drains with the valve key, which guards hear, and then lets them in", () => {
    const sim = room(CHANNEL, { guards, items: [{ kind: "blue", at: [5, 5] }] });
    const across = (): number => {
      const path = sim.level.findPath(centre([5, 1]), centre([5, 5]));
      return dist(path[path.length - 1] ?? centre([5, 1]), centre([5, 5]));
    };
    sim.player.pos = centre([5, 1]);
    expect(run(sim, 0.1, { act: true }).some((event) => event.type === "locked")).toBe(true);
    expect(across()).toBeGreaterThan(1);
    sim.player.valve = true;
    run(sim, 0.1, { act: true });
    expect(sim.guards[0].state).not.toBe("calm");
    sim.guards[0].stun();
    run(sim, T.flowTime + 1);
    expect(sim.water).toBe(0);
    expect(across()).toBeLessThan(0.2);
    walk(sim, [3, 1], [3, 3], [4, 3], [5, 3], [5, 5]);
    expect(sim.player.blue).toBe(true);
  });

  it("hides a crouched player close to the side of the dry channel", () => {
    const sim = room(CHANNEL, { guards });
    sim.level.flooded = false;
    sim.water = 0;
    sim.player.pos = centre([4, 5]);
    sim.guards[0].pos = centre([1, 5]);
    sim.guards[0].facing = Math.PI / 2;
    expect(sim.guards[0].canSee(sim)).toBe(true);
    sim.player.crouched = true;
    expect(sim.guards[0].canSee(sim)).toBe(false);
  });
});
