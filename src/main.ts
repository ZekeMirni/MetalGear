import { Engine } from "@babylonjs/core/Engines/engine";
import { Hud } from "./hud";
import { Controls } from "./input";
import { orrin } from "./level/orrin";
import { Sim, type Checkpoint, type SimEvent } from "./sim/sim";
import { Sound } from "./sound";
import { Stage } from "./view/stage";

const STEP = 1 / 60;

const find = <E extends HTMLElement>(id: string): E => document.getElementById(id) as E;
const menu = find("menu");
const resume = find<HTMLButtonElement>("resume");
const retry = find<HTMLButtonElement>("retry");
const start = find<HTMLButtonElement>("start");

const controls = new Controls();
const hud = new Hud();
const sound = new Sound();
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

async function boot(): Promise<void> {
  let engine: Engine;
  try {
    engine = new Engine(find<HTMLCanvasElement>("view"), true, { stencil: false, powerPreference: "high-performance" }, false);
  } catch {
    find("detail").textContent = "This game needs WebGL, which this browser has turned off. Try another browser, or turn on graphics acceleration in its settings.";
    start.textContent = "Can't start";
    return;
  }
  let sim = new Sim(orrin);
  let stage: Stage;
  try {
    stage = await Stage.create(engine, sim, (share) => { start.textContent = `Loading ${Math.round(share * 100)}%`; });
  } catch (error) {
    console.error(error);
    find("detail").textContent = "Part of the game could not be loaded. Check the connection and reload the page.";
    start.textContent = "Can't start";
    return;
  }

  const begin = (from?: Checkpoint): void => {
    if (started) {
      sim = new Sim(orrin, from);
      stage.reset(sim);
      hud.reset();
      sound.forget();
    }
    started = true;
    sound.start();
    play();
  };
  resume.addEventListener("click", play);
  retry.addEventListener("click", () => begin(sim.checkpoint));
  start.addEventListener("click", () => begin());
  const mute = find<HTMLButtonElement>("sound");
  mute.addEventListener("click", () => { mute.textContent = sound.toggle() ? "Sound: on" : "Sound: off"; });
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
      sound.update(sim, events, dt);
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
    if (!playing) sound.menu();
    // Paused people hold still.
    stage.scene.animationTimeScale = playing || sim.state !== "playing" ? 1 : 0;
    stage.update(events, playing || sim.state !== "playing" ? dt : 0);
    stage.render();
  });
  // The first frames prepare the graphics. Wait for that, but never forever.
  start.textContent = "Getting ready";
  const giveUp = performance.now() + 15000;
  while (!stage.scene.isReady() && performance.now() < giveUp) await new Promise((done) => setTimeout(done, 100));
  start.disabled = false;
  start.textContent = "Start";
  start.focus();
  if (import.meta.env.DEV) Object.assign(window, { game: { get sim() { return sim; }, get stage() { return stage; }, engine } });
}

void boot();
