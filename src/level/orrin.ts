import map from "./orrin.txt?raw";
import type { LevelData } from "../sim/level";

/**
 * The first level: from the riverbank to the drill room under the Orrin Dam.
 * Positions are [column, row] in orrin.txt, counted from 0 at the top left.
 * Guards walk their route in a loop and pause at each stop.
 */
export const orrin: LevelData = {
  map,
  areas: [
    { name: "Riverbank", fromRow: 88 },
    { name: "Workers' camp", fromRow: 58 },
    { name: "Intake yard", fromRow: 33 },
    { name: "Turbine hall", fromRow: 0, indoors: true },
  ],
  start: [7, 108],
  gauge: [31, 102],
  phones: [
    { at: [5, 86], lines: [
      "TAMSIN: Commission line? It's Roe. The gauge was sawn through. No storm did that.",
      "HANNE: Then somebody wants us blind. Find out who is inside that dam.",
      "HANNE: The gate takes a yellow pass. Try the site office, north-east corner of the camp.",
    ] },
    { at: [38, 34], lines: [
      "TAMSIN: The lake is far higher than they publish. I'm going in.",
      "HANNE: Someone has been leaving doors open in the turbine hall. Look for the drill room.",
      "HANNE: The control office is in the north-west corner. Start there.",
    ] },
  ],
  brandt: [34, 5],
  items: [
    { kind: "yellow", at: [37, 67] },
    { kind: "blue", at: [26, 20], lines: [
      "TAMSIN: Fresh drill holes down here, one every metre. Somebody is letting water out of this dam, not in.",
      "TAMSIN: And a blue pass. That should open the drill room.",
    ] },
    { kind: "ammo", at: [38, 53], rounds: 4 },
    { kind: "ammo", at: [9, 81], rounds: 2 },
    { kind: "ammo", at: [39, 29], rounds: 2 },
    { kind: "valve", at: [6, 8], lines: [
      "TAMSIN: The duty log says somebody dropped a blue pass in the drain channel, and it's still there.",
      "TAMSIN: This key fits the channel valves. If I drain it, I can walk in and pick the pass up.",
    ] },
  ],
  guards: [
    { route: [[22, 107], [22, 96], [10, 97], [9, 105]] },
    { route: [[35, 95], [35, 101], [30, 100], [24, 91], [32, 89]] },
    { route: [[17, 79], [17, 69], [5, 68], [5, 75]] },
    { route: [[28, 84], [28, 77], [19, 77], [19, 85]] },
    { route: [[30, 73], [38, 74], [38, 80], [31, 78]] },
    { route: [[24, 60], [24, 67], [10, 62], [10, 59]] },
    { route: [[7, 55], [7, 47], [17, 47], [17, 55]] },
    { route: [[30, 54], [30, 48], [25, 45], [22, 53]] },
    { route: [[8, 37], [24, 37], [24, 41], [13, 42]] },
    { route: [[6, 30], [6, 18], [16, 18], [16, 30]] },
    { route: [[28, 30], [28, 18], [36, 18], [36, 30]] },
    { route: [[22, 14], [25, 6], [16, 5], [16, 14]] },
    { route: [[10, 14], [38, 14], [25, 14]] },
  ],
  cameras: [
    { at: [28, 56], facing: 300 },
    { at: [32, 35], facing: 225 },
    { at: [21, 31], facing: 0 },
    { at: [26, 4], facing: 250 },
  ],
};
