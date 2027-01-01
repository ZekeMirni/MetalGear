import type { Input } from "./sim/sim";

type Press = "crouch" | "wall" | "act" | "throw" | "shoot" | "pause";

/** Physical key positions, so they sit in the same place on every keyboard layout. */
const KEYS: Record<string, Press> = {
  KeyC: "crouch", ControlLeft: "crouch", Space: "wall", KeyE: "act", KeyQ: "throw", KeyF: "shoot", Escape: "pause", KeyP: "pause",
};
const MOVES: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
/** Standard gamepad layout: B, A, Y, X, right trigger, menu. */
const BUTTONS: [number, Press][] = [[1, "crouch"], [0, "wall"], [3, "act"], [2, "throw"], [7, "shoot"], [9, "pause"]];

/** Keyboard and gamepad. Presses are kept until the game reads them, so quick taps are never lost. */
export class Controls {
  private readonly held = new Set<string>();
  private readonly pressed = new Set<Press>();
  private readonly buttons = new Set<number>();

  constructor() {
    addEventListener("keydown", (event) => {
      if (event.code in MOVES || event.code in KEYS) {
        // Space and Enter still work the menu buttons.
        if (!(event.target instanceof HTMLButtonElement)) event.preventDefault();
      }
      if (event.repeat) return;
      this.held.add(event.code);
      if (KEYS[event.code]) this.pressed.add(KEYS[event.code]);
    });
    addEventListener("keyup", (event) => this.held.delete(event.code));
    addEventListener("blur", () => this.held.clear());
  }

  take(press: Press): boolean {
    return this.pressed.delete(press);
  }

  clear(): void {
    this.pressed.clear();
  }

  read(): Input {
    let x = 0;
    let z = 0;
    for (const code of this.held) {
      x += MOVES[code]?.[0] ?? 0;
      z += MOVES[code]?.[1] ?? 0;
    }
    x = Math.sign(x);
    z = Math.sign(z);
    const pad = this.pollPad();
    if (pad && Math.hypot(pad.axes[0], pad.axes[1]) > 0.25) [x, z] = pad.axes;
    return {
      x, z, crouch: this.take("crouch"), wall: this.take("wall"), act: this.take("act"),
      throw: this.take("throw"), shoot: this.take("shoot"),
    };
  }

  /** Call once a frame, also in menus, so the menu button works there. */
  pollPad(): Gamepad | undefined {
    const pad = navigator.getGamepads?.().find((candidate) => candidate?.mapping === "standard") ?? undefined;
    for (const [index, press] of BUTTONS) {
      if (!pad?.buttons[index]?.pressed) this.buttons.delete(index);
      else if (!this.buttons.has(index)) {
        this.buttons.add(index);
        this.pressed.add(press);
      }
    }
    return pad;
  }
}
