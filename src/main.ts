import { Engine } from "@babylonjs/core/Engines/engine";
import { Hud } from "./hud";
import { Controls } from "./input";
import { orrin } from "./level/orrin";
import { Sim, type Checkpoint, type SimEvent } from "./sim/sim";
import { Stage } from "./view/stage";

const STEP = 1 / 60;

const find = <E extends HTMLElement>(id: string): E => document.getElementById(id) as E;
const menu = find("menu");
const resume = find<HTMLButtonElement>("resume");
const retry = find<HTMLButtonElement>("retry");
const start = find<HTMLButtonElement>("start");

const controls = new Controls();
const hud = new Hud();
let playing = false;
let started = false;
let simple = false;
let behind = 0;
let slowFor = 0;

resume.hidden = retry.hidden = true;

function openMenu(title: string, detail: string, buttons: { resume?: boolean; retry?: boolean; start: string }): void {
  playing = false;
  find("title").textContent = title;
  find("detail").textContent = detail;
  resume.hidden = !buttons.resume;
  retry.hidden = !buttons.retry;
  start.textContent = buttons.start;
  menu.hidden = false;
  find("hud").hidden = true;
  [resume, retry, start].find((button) => !button.hidden)!.focus();
}

function play(): void {
  menu.hidden = true;
  find("hud").hidden = false;
  (document.activeElement as HTMLElement | null)?.blur();
  controls.clear();
  playing = true;
}

function boot(): void {
  let engine: Engine;
  try {
    engine = new Engine(find<HTMLCanvasElement>("view"), true, { stencil: false, powerPreference: "high-performance" }, false);
  } catch {
    find("detail").textContent = "This game needs WebGL, which this browser has turned off. Try another browser, or turn on graphics acceleration in its settings.";
    start.textContent = "Can't start";
    return;
  }
  let sim = new Sim(orrin);
  let stage = new Stage(engine, sim);

  const begin = (from?: Checkpoint): void => {
    if (started) {
      stage.dispose();
      sim = new Sim(orrin, from);
      stage = new Stage(engine, sim);
      if (simple) stage.simplify();
      hud.reset();
    }
    started = true;
    play();
  };
  resume.addEventListener("click", play);
  retry.addEventListener("click", () => begin(sim.checkpoint));
  start.addEventListener("click", () => begin());
  addEventListener("resize", () => engine.resize());
  addEventListener("blur", () => { if (playing) pause(); });

  const pause = (): void => openMenu("Paused", sim.objective(), { resume: true, retry: sim.phonesUsed.length > 0, start: "Start over" });

  engine.runRenderLoop(() => {
    const dt = Math.min(0.1, engine.getDeltaTime() / 1000);
    controls.pollPad();
    if (controls.take("pause")) {
      if (playing) pause();
      else if (!resume.hidden) play();
    }
    const events: SimEvent[] = [];
    if (playing) {
      behind += dt;
      while (behind >= STEP) {
        behind -= STEP;
        sim.step(controls.read(), STEP);
        events.push(...sim.takeEvents());
      }
      hud.update(sim, events, dt);
      if (sim.state === "won") {
        openMenu("The woman in the wall", `She doesn't look up from the drill. "You took your time," she says. "Hold the lamp."\n${
          sim.alarm.count ? `Alarms raised: ${sim.alarm.count}.` : "Nobody knew you were there."} Time: ${Math.floor(sim.time / 60)} min ${Math.round(sim.time % 60)} s.`,
        { start: "Play again" });
      } else if (sim.state === "lost") {
        openMenu("Tamsin is down", "The garrison found you.", { retry: sim.phonesUsed.length > 0, start: "Start over" });
      }
      // Drop to simpler graphics if the computer can't keep up.
      slowFor = dt > 1 / 32 ? slowFor + dt : Math.max(0, slowFor - dt);
      if (!simple && slowFor > 4) {
        simple = true;
        stage.simplify();
      }
    }
    stage.update(events, playing || sim.state !== "playing" ? dt : 0);
    stage.render();
  });
  start.disabled = false;
  start.textContent = "Start";
  start.focus();
  if (import.meta.env.DEV) Object.assign(window, { game: { get sim() { return sim; }, get stage() { return stage; }, engine } });
}

boot();
