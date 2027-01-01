# Monsoon Ops

A 3D stealth game for the browser, built with Babylon.js and TypeScript. River surveyor Tamsin Roe slips past a hired garrison to find out who is inside the Orrin Dam. The story, people, places and level are original.

This first version has four connected areas: the riverbank, the workers' camp, the intake yard and the turbine hall. The models, textures, music and sounds are original too.

![Hiding in ferns in the workers' camp](docs/camp.jpg)

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm run dev
```

Open the address that it prints. `npm run build` makes a `dist` folder that you can put on any web host.

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Move | WASD or arrows | Left stick |
| Crouch or stand | C or left Ctrl | B |
| Press against a wall | Space | A |
| Use, hide, knock out from behind | E | Y |
| Throw a pebble | Q | X |
| Shoot | F | Right trigger |
| Menu | Esc or P | Menu |

## How it works

- **Light on the ground is what a guard or camera can see.** Walls block it. Crates hide you while you crouch, and so do tall ferns, unless the guard is almost on top of you.
- **Noise** shows as a ring. Walking is heard nearby, and further on metal floors. Crouching is silent. Heavy rain muffles everything outdoors.
- **Guards** investigate what they hear, then go back to work. If they are sure, they raise the alarm, chase and shoot.
- **The drain channel** in the turbine hall fills and empties when you turn a valve. Full, it hides you and keeps guards out, but your boots stay wet and noisy for ten seconds. Dry, it is a sunken path that guards can use too.
- **The alarm** ends after 14 seconds out of sight.
- **The pistol** starts with six rounds and is very loud. It stops an unaware guard in one hit, an alert one in two, and it breaks cameras.
- **Yellow and blue passes** open doors of the same colour. **Telephones** save your progress.

## Change things

- `src/level/orrin.txt` is the map, one character per square metre. `src/sim/level.ts` lists the solid characters. `f` is ferns, `,` and `_` are concrete and metal floor, `w` and `s` are the drain channel and its steps, and `v` is a valve.
- `src/level/orrin.ts` holds guard routes, cameras, items and telephone lines.
- `src/sim/tuning.ts` holds speeds, sight, noise, damage and alarm time.
- `src/sim` is the game itself and knows nothing about graphics. `src/view` draws it, and `src/sound.ts` plays it.
- `assets/README.md` lists the models, clips, textures and sounds, and says how to rebuild them.

## Tests

`npm test` runs the rules without a browser. One test finds a route through the whole level that no guard or camera can see, and wins without a shot or a knockout. If a level change makes that impossible, the test fails.
