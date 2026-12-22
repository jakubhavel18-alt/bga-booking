// Ručně doplněné vnitřky budovy, které v půdorysu nejsou nebo z něj nejdou
// přečíst strojově. Souřadnice jsou v jednotkách půdorysu daného patra
// (x doprava, z dolů), výšky y od podlahy.

export type Finish = "white" | "wood" | "dark" | "fabric" | "metal" | "floor";
// x0, z0, x1, z1, y0, y1
export type Box = [number, number, number, number, number, number, Finish];

// Rameno schodů: z "from" do "to" stoupá z výšky y0 do y1.
export interface Flight {
  x: [number, number];
  from: number;
  to: number;
  y0: number;
  y1: number;
  steps: number;
}

export interface Interior {
  // Deska schodiště z půdorysu se nahradí tvarem s otvorem pro schody dolů.
  stairSlab: { index: number; shape: [number, number][] };
  flights: Flight[];
  boxes: Box[];
  spots: { id: string; name: string; x: number; z: number }[];
}

// Polovina výšky patra = výška mezipodesty.
const HALF = 8;

// Schodiště obíhá kolem mezipodesty u okna: pravé rameno přichází zdola,
// levé pokračuje nahoru.
function landing(arrival: number): Box[] {
  return [
    // horní mezipodesta
    [8.4, 8.4, 42.1, 29.4, HALF - 1, HALF, "floor"],
    // šachta pod podlahou, kterou se jde dolů
    [6, 6, 8.4, arrival + 2.4, -HALF - 1, -1.5, "white"],
    [42.1, 6, 44.5, arrival + 2.4, -HALF - 1, -1.5, "white"],
    [8.4, 6, 42.1, 8.4, -HALF - 1, -1.5, "white"],
    [8.4, arrival, 42.1, arrival + 2.4, -HALF - 1, -1.5, "white"],
    [8.4, 8.4, 42.1, arrival, -HALF - 1, -HALF, "white"],
    // zábradlí mezi rameny
    [23.6, 29.4, 24.6, arrival, 0, 3.4, "dark"],
  ];
}

const sofa = (x0: number, z0: number, x1: number, z1: number, back: "n" | "s" | "w" | "e"): Box[] => {
  const b = 1.6;
  const rest: Record<typeof back, Box> = {
    n: [x0, z0, x1, z0 + b, 0.5, 4.6, "fabric"],
    s: [x0, z1 - b, x1, z1, 0.5, 4.6, "fabric"],
    w: [x0, z0, x0 + b, z1, 0.5, 4.6, "fabric"],
    e: [x1 - b, z0, x1, z1, 0.5, 4.6, "fabric"],
  };
  return [[x0, z0, x1, z1, 0.5, 2.5, "fabric"], rest[back]];
};

const stool = (x: number, z: number): Box[] => [
  [x - 1.3, z - 1.3, x + 1.3, z + 1.3, 3.6, 4.3, "dark"],
  [x - 0.35, z - 0.35, x + 0.35, z + 0.35, 0, 3.6, "metal"],
  [x - 1, z - 1, x + 1, z + 1, 0, 0.3, "metal"],
];

export const INTERIOR: Interior[] = [
  {
    stairSlab: {
      index: 1,
      shape: [
        [8.4, 8.4], [23.3, 8.4], [23.3, 26.2], [42.1, 26.2],
        [42.1, 76.2], [31.3, 76.2], [31.3, 101], [8.4, 101],
      ],
    },
    flights: [
      { x: [8.4, 23.3], from: 52.9, to: 10.2, y0: 0, y1: HALF, steps: 9 },
      // pár schodů od zadních dveří nahoru do chodby
      { x: [24.9, 42.1], from: 14.1, to: 26.2, y0: -2.4, y1: 0, steps: 3 },
    ],
    boxes: [
      [8.4, 8.4, 23.3, 10.2, HALF - 1, HALF, "floor"],
      [23.3, 6, 44.5, 26.2, -3.2, -2.4, "white"],
      // pult v otevřené části, v půdorysu je zakreslený
      [33, 99.6, 55.9, 107.8, 0, 5, "white"],
      [48.5, 107.8, 55.9, 129.4, 0, 5, "white"],
      [32.9, 99.4, 56.2, 108, 5, 5.5, "wood"],
      [48.3, 108, 56.2, 129.6, 5, 5.5, "wood"],
    ],
    spots: [],
  },
  {
    stairSlab: {
      index: 0,
      shape: [[8.4, 29.4], [24.9, 29.4], [24.9, 68.1], [42.1, 68.1], [42.1, 93.5], [8.4, 93.5]],
    },
    flights: [
      { x: [24.9, 42.1], from: 29.5, to: 68.1, y0: -HALF, y1: 0, steps: 9 },
      { x: [8.4, 23.3], from: 72.1, to: 53.1, y0: 0, y1: HALF / 2, steps: 4 },
      { x: [8.4, 23.3], from: 48.3, to: 29.4, y0: HALF / 2, y1: HALF, steps: 4 },
    ],
    boxes: [
      ...landing(68.1),
      [8.4, 48.3, 23.3, 53.1, 0, HALF / 2, "floor"],

      // kuchyňka podél celé levé stěny
      [8.4, 104, 14.8, 113, 0, 11.5, "white"],
      [14.8, 105, 15, 112, 5.2, 5.6, "metal"],
      [8.4, 113, 14.4, 172, 0, 4.6, "white"],
      [8.4, 113, 14.9, 172, 4.6, 5.2, "wood"],
      [8.4, 113, 11.6, 172, 8, 12, "white"],
      [10, 121, 13.6, 128, 5.2, 5.35, "metal"],
      [9.4, 124, 10, 125, 5.2, 7, "metal"],
      [9.8, 142, 14, 150, 5.2, 5.4, "dark"],
      ...[120, 128, 136, 144, 152, 160].map(
        (z): Box => [14.4, z - 0.12, 14.6, z + 0.12, 0.4, 4.4, "metal"]
      ),

      // vysoký stůl se šesti barovými židlemi
      [35, 124, 42.5, 152, 6, 6.7, "wood"],
      [37.8, 126, 39.7, 128, 0, 6, "dark"],
      [37.8, 148, 39.7, 150, 0, 6, "dark"],
      ...[129, 138, 147].flatMap((z) => [...stool(32.4, z), ...stool(45.1, z)]),

      // čtvercové posezení s gauči u velké zasedačky
      ...sofa(77, 139, 97, 146, "n"),
      ...sofa(77, 162, 97, 169, "s"),
      ...sofa(69, 144.5, 76, 163.5, "w"),
      ...sofa(98, 144.5, 105, 163.5, "e"),
      [82.5, 149.5, 91.5, 158.5, 1.8, 2.5, "wood"],
      [84.5, 151.5, 89.5, 156.5, 0, 1.8, "dark"],
    ],
    spots: [
      { id: "spot-kuchynka", name: "Kuchyňka", x: 24, z: 114 },
      { id: "spot-posezeni", name: "Posezení", x: 87, z: 137 },
    ],
  },
  {
    stairSlab: {
      index: 0,
      shape: [[8.4, 29.4], [24.9, 29.4], [24.9, 63.9], [42.1, 63.9], [42.1, 93.5], [8.4, 93.5]],
    },
    flights: [
      { x: [24.9, 42.1], from: 29.5, to: 63.9, y0: -HALF, y1: 0, steps: 8 },
      { x: [8.4, 23.3], from: 62.6, to: 29.4, y0: 0, y1: HALF, steps: 7 },
    ],
    boxes: landing(63.9),
    spots: [],
  },
];
