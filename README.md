# Monsoon Ops

A first playable prototype of an original stealth game: slip into a small jungle outpost, take a survey map and leave by canoe. It has its own setting, characters and level. Everything you see is a placeholder built from simple shapes.

![Crouching in the ferns while the guard's lamp sweeps past](docs/hidden.png)

## Run it on Windows

1. Download [Godot 4.8 for Windows](https://github.com/godotengine/godot/releases/download/4.8-stable/Godot_v4.8-stable_win64.exe.zip) and unzip it. There is nothing to install.
2. Get this project: on GitHub choose **Code > Download ZIP** and unzip it, or clone it.
3. Start `Godot_v4.8-stable_win64.exe`, choose **Import**, and pick the `project.godot` file in the project folder.
4. When the editor opens, press **F5** to play.

If the game runs slowly or the picture is broken, choose **Compatibility** in the renderer menu at the top right of the editor. It looks plainer, with no mist.

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Move | WASD or arrow keys | Left stick |
| Crouch or stand | C or Ctrl | B |
| Press against a wall, or let go | Space | A |
| Throw a pebble | Q | X |
| Shoot | F | Right shoulder |
| Restart | R | Back |
| Menu and quit | Esc | Start |

## How it works

- **The guard's lamp is the guard's sight.** Walls and crates block it. White means calm, amber means suspicious and red means alarm.
- **Crouching** hides you behind crates and in tall ferns, and makes no noise. Ferns don't help if the guard is right next to you.
- **Noise** shows as a ring on the ground. Walking is heard nearby. A pebble lures the guard to where it lands.
- **The pistol** has six rounds and is heard across most of the outpost. An unsuspecting guard goes down in one hit, an alert one in two.
- **The alarm** ends after 12 seconds out of sight. You can't leave while it is on, and you lose if the guard reaches you.

## Change the level

Open `scenes/level.tscn`. Walls, crates and huts are blocks that you can drag around, with their size in the Inspector. The guard walks between the markers under `PatrolRoute`. Speeds, sight and ammo are settings on the guard and player scenes.

## Tests

The tests play the real game with simulated key presses:

```
godot --headless --path . --fixed-fps 60 --script res://tests/run_tests.gd
```
