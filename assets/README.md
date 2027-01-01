# Monsoon Ops art and sound

An original set, made for this game from scratch by the scripts in `tools/`. No samples, scans, stock files or other games' material were used.

![The whole set](preview.jpg)

## Models

`models/*.glb`: binary glTF, 1 unit = 1 metre, base at y = 0, origin in the middle of the base, front facing +Z. Each has one PBR material with embedded WebP textures (the `EXT_texture_webp` extension, which Babylon.js reads).

| File | Size (x, y, z) | Notes |
| --- | --- | --- |
| `tamsin`, `guard`, `brandt` | 1.75, 1.9, 1.64 m tall with headwear or hair | Skeleton and clips, see below |
| `door` | 1.5 x 2.5 x 0.35 | Node `leaf` turns about Y on its hinge (at -X). Opening is 1.2 m wide |
| `camera` | 0.2 x 0.43 x 0.45 | Node `head` turns. Mounting plate is at the back. The lamp glows white, so it can be tinted |
| `locker` | 0.82 x 2.0 x 0.73 | Hollow. Node `leaf` is its door |
| `phone` | 0.44 x 1.64 x 0.37 | Node `handset` lifts off |
| `turbine` | 5 x 2.6 x 5 | Node `rotor` spins about Y |
| `container` | 2.4 x 2.4 x 4.8 | Doors at +Z |
| `crate` | 1 x 1.1 x 1 | |
| `canoe` | 0.95 x 0.68 x 4.62 | Points along Z |
| `gauge` | 0.32 x 1.9 x 0.27 | |
| `keycard` | 0.17 x 0.12 | Twice life size, to read from a high camera |
| `pistol` | 0.15 tall, 0.23 long | Life size. Muzzle at (0, 0.126, 0.122) |
| `ammo` | 0.16 x 0.1 x 0.11 | |
| `fern`, `broadleaf`, `palm` | 0.8, 1.1, 6.1 tall | Cut-out leaves, double sided |
| `dam_wall` | 4 x 3 x 0.9 | Repeats along X |
| `railing`, `pipe` | 2 m long | Repeat along X |
| `rock` | 1.5 x 0.9 x 1.3 | |

### Clips

In place, 30 frames a second. Planted feet move backwards at the speed shown.

| Clip | Tamsin | Guard | Brandt | Loops |
| --- | --- | --- | --- | --- |
| `idle` | 4 s | 4 s | 4 s | yes |
| `walk` | 4.2 m/s | 1.9 m/s | 1.1 m/s | yes |
| `run` | | 3.7 m/s | | yes |
| `crouch_idle` | 3.2 s | 3.2 s | | yes |
| `crouch_walk` | 2.1 m/s | 2.1 m/s | | yes |
| `wall` | 3.6 s, wall behind at -Z | 3.6 s | | yes |
| `aim` | 2 s | 2 s | | yes |
| `shoot` | 0.4 s, from and back to `aim` | 0.4 s | | no |
| `hit` | 0.5 s, from and back to `idle` | 0.5 s | | no |
| `down` | 1.3 s, holds its last frame | 1.3 s | | no |

Node `grip` in the right hand holds the pistol: parent the `pistol` node to it with no offset or rotation.

## Textures

`textures/*.webp`: seamless, 1024 px, each covering 4 x 4 m: `mud`, `concrete`, `concrete_floor`, `metal_floor`, `timber`, `corrugated`.

- `name.webp` is colour and `name_n.webp` the normal map (green up, as glTF and OpenGL use).
- `name_orm.webp` is optional: occlusion in red, roughness in green, metal in blue. It makes puddles and wet concrete shine.
- Upright surfaces (`concrete`, `timber`, `corrugated`) have their top at the top of the image.

## Sound

`audio/*.ogg`, each with an `.mp3` fallback.

- **Steps:** `step_mud_1` to `4`, `step_metal_1` to `4`, `step_concrete_1` to `4`
- **Effects:** `pistol_shot`, `alert`, `guard_curious`, `door_open`, `door_close`, `door_locked`, `pebble`, `pickup`, `takedown`
- **Loops:** `rain_loop` (12 s), `music_calm` (72 s, 60 beats a minute), `music_alarm` (44.8 s, 7/8)

The loops join with no gap in the `.ogg` files. Both pieces of music are in D and share a five-note figure, one note for each silent gauge, so they can crossfade.

## Rebuild

Needs Python 3.13, ffmpeg and `pip install numpy scipy pillow bpy`.

```
python3 tools/make_audio.py
python3 tools/make_textures.py
python3 tools/make_props.py
python3 tools/make_characters.py
```

Each script also takes names, for example `python3 tools/make_props.py door crate`.
