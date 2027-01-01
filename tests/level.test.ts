import { describe, expect, it } from "vitest";
import { orrin } from "../src/level/orrin";
import { centre, dist, Level } from "../src/sim/level";
import { Sim } from "../src/sim/sim";
import { DT, Ghost, run } from "./helpers";

describe("the Orrin level", () => {
  it("has a tidy map with everything standing on open ground", () => {
    const level = new Level(orrin);
    const rows = orrin.map.trimEnd().split("\n");
    expect(new Set(rows.map((row) => row.length)).size).toBe(1);
    const spots = [
      orrin.start, orrin.gauge, orrin.brandt, ...orrin.phones.map((phone) => phone.at),
      ...orrin.guards.flatMap((guard) => guard.route), ...orrin.cameras.map((camera) => camera.at),
    ];
    for (const [x, z] of spots) expect(level.solid(x, z), `${x}, ${z} is solid`).toBe(false);
  });

  it("lets every guard walk the whole route", () => {
    const level = new Level(orrin);
    for (const { route } of orrin.guards) {
      route.forEach((stop, i) => {
        const next = centre(route[(i + 1) % route.length]);
        const path = level.findPath(centre(stop), next);
        expect(dist(path[path.length - 1], next), `${stop} to ${route[(i + 1) % route.length]}`).toBeLessThan(0.1);
      });
    }
  });

  it("can be won unseen, without a shot or a knockout", () => {
    const sim = new Sim(orrin);
    const ghost = new Ghost(sim, 400);
    const phone = orrin.phones.map((data) => data.at);
    const legs: [string, number[], number, boolean][] = [
      ["gauge", orrin.gauge, 1.5, true],
      ["first telephone", phone[0], 1.2, true],
      ["yellow pass", orrin.items[0].at, 1, false],
      ["gate", [22, 58], 0.1, false],
      ["second telephone", phone[1], 1.2, true],
      ["valve key", orrin.items[5].at, 1, false],
      ["valve", [23, 25], 1.3, true],
      ["blue pass", orrin.items[1].at, 1, false],
      ["drill room door", [31, 13], 0.1, false],
      ["Brandt", orrin.brandt, 1.5, true],
    ];
    for (const [name, at, reach, act] of legs) {
      expect(ghost.sneak(at, reach), `reached the ${name}`).toBe(true);
      if (name === "valve") expect(ghost.actInTime(orrin.items[1].at, 1), "a good moment to turn the valve").toBe(true);
      else if (act) ghost.step({ x: 0, z: 0, act: true });
      expect(sim.alarm.count, `unseen at the ${name}`).toBe(0);
    }
    expect(sim.state).toBe("won");
    expect(sim.player.ammo).toBe(6);
    expect(sim.guards.some((guard) => guard.out)).toBe(false);
    console.log(`Won unseen in ${Math.round(sim.time)} seconds`);
  }, 60_000);

  it("can be lost by walking into the open", () => {
    const sim = new Sim(orrin);
    sim.player.pos = centre([15, 100]);
    sim.guards[0].pos = centre([15, 92]);
    sim.guards[0].facing = Math.PI;
    const events = run(sim, 40).map((event) => event.type);
    expect(events).toContain("alarm");
    expect(events).toContain("hurt");
    expect(sim.state).toBe("lost");
  });

  it("starts again from a telephone with what the player had", () => {
    const sim = new Sim(orrin);
    sim.player.pos = centre(orrin.phones[0].at);
    sim.player.ammo = 3;
    sim.player.yellow = true;
    sim.items[0].taken = true;
    sim.gaugeRead = true;
    sim.step({ x: 0, z: 0, act: true }, DT);
    sim.player.ammo = 0;
    const again = new Sim(orrin, sim.checkpoint);
    expect(again.player).toMatchObject({ ammo: 3, yellow: true, blue: false, health: 100 });
    expect(again.items[0].taken).toBe(true);
    expect(again.objective()).toContain("gate");
  });
});
