import type { Sim, SimEvent } from "./sim/sim";
import { nearestThreat } from "./view/stage";

const find = (id: string): HTMLElement => document.getElementById(id)!;

const MOODS = { calm: "Unnoticed", curious: "Something is suspicious", alarm: "Alarm" };

/** Text and bars over the picture. */
export class Hud {
  private area = "";
  private areaTime = 0;
  private lines: string[] = [];
  private lineTime = 0;

  reset(): void {
    this.area = "";
    this.lines = [];
    this.lineTime = 0;
  }

  update(sim: Sim, events: SimEvent[], dt: number): void {
    for (const event of events) {
      if (event.type === "talk") {
        this.lines = [...event.lines];
        this.lineTime = 0;
      } else if (event.type === "pickup") this.say(`Picked up: ${event.text}`);
      else if (event.type === "locked" && this.lineTime <= 0) this.say(event.text);
      else if (event.type === "empty") this.say("No rounds left");
    }
    this.lineTime -= dt;
    if (this.lineTime <= 0) {
      const next = this.lines.shift() ?? "";
      this.set("talk", next);
      this.lineTime = next ? 1.6 + next.length * 0.05 : 0;
    }
    const mood = nearestThreat(sim);
    find("status").dataset.mood = mood;
    this.set("status", mood === "alarm" ? `${MOODS.alarm} ${Math.ceil(sim.alarm.left)}` : MOODS[mood]);
    this.set("objective", sim.objective());
    const { player } = sim;
    (find("health").firstElementChild as HTMLElement).style.width = `${Math.max(0, player.health)}%`;
    find("health").classList.toggle("low", player.health < 45);
    this.set("ammo", `${player.ammo} rounds`);
    this.set("passes", [player.yellow && "Yellow pass", player.blue && "Blue pass", player.valve && "Valve key"].filter(Boolean).join(", "));
    this.set("stance", player.hidden ? "Hidden" : sim.swimming() ? "In the water, hard to see" : sim.concealed() ? "Crouched, hidden in ferns"
      : player.wall ? "Against the wall" : player.wet > 0 ? "Wet boots: every step is heard"
      : player.crouched ? "Crouched, silent" : "Standing");
    const prompt = sim.prompt();
    this.set("prompt", prompt ? `E   ${prompt.text}` : "");
    const area = sim.level.area(player.pos);
    find("rain").classList.toggle("on", sim.heavyRain() && !area.indoors);
    if (area.name !== this.area) {
      this.area = area.name;
      this.areaTime = 3;
      this.set("area", area.name);
    }
    this.areaTime -= dt;
    find("area").classList.toggle("on", this.areaTime > 0);
  }

  private say(text: string): void {
    this.lines.unshift(text);
    this.lineTime = 0;
  }

  private set(id: string, text: string): void {
    const element = find(id);
    if (element.textContent !== text) element.textContent = text;
  }
}
