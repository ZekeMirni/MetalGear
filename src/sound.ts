import type { Level, Vec } from "./sim/level";
import type { Sim, SimEvent } from "./sim/sim";

const FILES = new Map(Object.entries(import.meta.glob("../assets/audio/*.mp3", { eager: true, query: "?url", import: "default" }))
  .map(([path, url]) => [path.split("/").pop()!.replace(".mp3", ""), url as string]));

const HEARING = 20;

/** Plays effects where they happen, and fades rain and music with what is going on. */
export class Sound {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loops = new Map<string, GainNode>();
  private readonly strides = new Map<object, number>();
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private on = true;
  private lockedAt = -9;

  get enabled(): boolean {
    return this.on;
  }

  /** Browsers only allow sound after a click or key press, so call this from one. */
  start(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    if (typeof AudioContext === "undefined") return;
    this.context = new AudioContext();
    this.output = this.context.createGain();
    this.output.gain.value = this.on ? 1 : 0;
    this.output.connect(this.context.destination);
    for (const [name, url] of FILES) void this.fetch(name, url);
  }

  toggle(): boolean {
    this.on = !this.on;
    if (this.context) this.output!.gain.setTargetAtTime(this.on ? 1 : 0, this.context.currentTime, 0.05);
    return this.on;
  }

  /** In menus everything but quiet music stops. */
  menu(): void {
    this.fade("rain_loop", 0.12);
    this.fade("music_alarm", 0);
    this.fade("music_calm", 0.25);
  }

  update(sim: Sim, events: SimEvent[], dt: number): void {
    const ear = sim.player.pos;
    for (const event of events) this.hear(event, sim, ear);
    for (const guard of sim.guards) {
      if (guard.speed < 0.1 || Math.abs(guard.pos.z - ear.z) > HEARING) continue;
      const stride = (this.strides.get(guard) ?? 0) + guard.speed * dt;
      this.strides.set(guard, stride % 0.95);
      if (stride >= 0.95) this.step(sim.level, guard.pos, ear, 0.5);
    }
    const indoors = sim.level.area(ear).indoors;
    // Water rushing through the channel sounds much like rain.
    this.fade("rain_loop", sim.flowing() && indoors ? 0.6 : (sim.heavyRain() ? 0.75 : 0.32) * (indoors ? 0.3 : 1));
    this.fade("music_alarm", sim.alarm.left > 0 ? 0.5 : 0);
    this.fade("music_calm", sim.alarm.left > 0 ? 0 : 0.32);
  }

  forget(): void {
    this.strides.clear();
    this.lockedAt = -9;
  }

  private hear(event: SimEvent, sim: Sim, ear: Vec): void {
    switch (event.type) {
      case "step": return this.step(sim.level, event.at, ear, 0.6);
      case "noise": return event.reach < 11 ? this.play("pebble", event.at, ear, 0.8) : undefined;
      case "shot": return this.play("pistol_shot", event.from, ear, event.byPlayer ? 0.8 : 0.65);
      case "takedown": return this.play("takedown", event.at, ear, 0.8);
      case "curious": return this.play("guard_curious", event.at, ear, 0.7);
      case "alarm": return this.play("alert", ear, ear, 0.8);
      case "valve": return this.play("door_locked", event.at, ear, 0.9);
      case "door": return this.play("door_open", ear, ear, 0.8);
      case "hide": return this.play("door_close", ear, ear, 0.5);
      case "pickup": return this.play("pickup", ear, ear, 0.7);
      case "locked":
        // The player may lean on a locked door for a while.
        if (sim.time - this.lockedAt > 1.5) this.play("door_locked", ear, ear, 0.7);
        this.lockedAt = sim.time;
    }
  }

  private step(level: Level, at: Vec, ear: Vec, volume: number): void {
    const tile = level.tile(at.x, at.z);
    const ground = tile === "_" ? "metal" : tile === "," || tile === "w" || tile === "s" ? "concrete" : "mud";
    this.play(`step_${ground}_${1 + Math.floor(Math.random() * 4)}`, at, ear, volume);
  }

  private play(name: string, at: Vec, ear: Vec, volume: number): void {
    const buffer = this.buffers.get(name);
    if (!this.context || !this.output || !buffer) return;
    const gap = Math.hypot(at.x - ear.x, at.z - ear.z);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 0.96 + Math.random() * 0.08;
    const gain = this.context.createGain();
    gain.gain.value = volume / (1 + (gap / 5) ** 2);
    const pan = this.context.createStereoPanner();
    pan.pan.value = Math.max(-0.8, Math.min(0.8, (at.x - ear.x) / 12));
    source.connect(gain).connect(pan).connect(this.output);
    source.start();
  }

  private fade(name: string, volume: number): void {
    if (!this.context || !this.output) return;
    let gain = this.loops.get(name);
    if (!gain) {
      const buffer = this.buffers.get(name);
      if (!buffer) return;
      gain = this.context.createGain();
      gain.gain.value = 0;
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain).connect(this.output);
      source.start();
      this.loops.set(name, gain);
    }
    gain.gain.setTargetAtTime(volume, this.context.currentTime, 0.7);
  }

  private async fetch(name: string, url: string): Promise<void> {
    try {
      const response = await fetch(url);
      this.buffers.set(name, await this.context!.decodeAudioData(await response.arrayBuffer()));
    } catch {
      console.warn(`Could not load the sound ${name}`);
    }
  }
}
