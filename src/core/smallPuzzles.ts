import { pick } from './random';
import { SmallPuzzle, together, whichPiece, whichTwist, type Turn } from './smallPuzzle';

/* Lengths and least distances follow the WCA's scramble program: https://github.com/thewca/tnoodle-lib */

/** One corner stays still, so the other seven are turned with U, R and F only. */
export const make2x2 = (): SmallPuzzle => {
  // Places: URF UFL ULB UBR DFR DLF DRB
  const turns: Turn[] = [
    { name: 'U', from: [3, 0, 1, 2, 4, 5, 6], twist: [0, 0, 0, 0, 0, 0, 0] },
    { name: 'R', from: [4, 1, 2, 0, 6, 5, 3], twist: [2, 0, 0, 1, 1, 0, 2] },
    { name: 'F', from: [1, 5, 2, 3, 0, 4, 6], twist: [1, 2, 0, 0, 2, 1, 0] },
  ];
  return new SmallPuzzle(['U', 'R', 'F'], 3, [whichPiece(turns), whichTwist(turns, 3)]);
};

/** Without its tips, a Pyraminx is six edges and the twist of four corners. */
export const makePyraminx = (): SmallPuzzle => {
  const corners = [...'ULRB'];
  // For each corner, the other three clockwise as seen from outside it.
  const around: Record<string, string> = { U: 'LBR', L: 'URB', R: 'BLU', B: 'RUL' };
  const edges = ['UL', 'UR', 'UB', 'LR', 'LB', 'RB'];
  const edgeAt = (a: string, b: string) => edges.findIndex((edge) => edge.includes(a) && edge.includes(b));
  // An edge has two stickers, each named here by the corner it faces away from. The first one marks its way round.
  const marker = (edge: string) => corners.find((corner) => !edge.includes(corner))!;
  const turns = corners.map((corner): Turn => {
    const from = edges.map((_, i) => i);
    const twist = edges.map(() => 0);
    const ring = around[corner];
    for (let i = 0; i < 3; i++) {
      const goesTo = (c: string) => (c === corner ? c : ring[(ring.indexOf(c) + 1) % 3]);
      const [start, end] = [edgeAt(corner, ring[i]), edgeAt(corner, goesTo(ring[i]))];
      from[end] = start;
      twist[end] = goesTo(marker(edges[start])) === marker(edges[end]) ? 0 : 1;
    }
    return { name: corner, from, twist };
  });
  // A turn twists its own corner and moves no other.
  const cornerTurns = corners.map(
    (name, turned): Turn => ({ name, from: [0, 1, 2, 3], twist: corners.map((_, i) => (i === turned ? 1 : 0)) }),
  );
  return new SmallPuzzle(corners, 2, [together(whichPiece(turns), whichTwist(turns, 2)), whichTwist(cornerTurns, 3)]);
};

/** The corner at the front, top and right never moves, which leaves seven corners and six centres. */
export const makeSkewb = (): SmallPuzzle => {
  // Directions are right, up and front. Each turn is about the corner it is listed with.
  const axes = { R: [1, -1, -1], U: [-1, 1, -1], L: [-1, -1, 1], B: [-1, -1, -1] };
  const signs = [1, -1];
  const corners = signs.flatMap((x) => signs.flatMap((y) => signs.map((z) => [x, y, z]))).slice(1);
  const centres = [0, 1, 2].flatMap((axis) => signs.map((sign) => [0, 1, 2].map((i) => (i === axis ? sign : 0))));
  const turnsOf = (places: number[][]) =>
    Object.entries(axes).map(([name, about]): Turn => {
      const from = places.map((_, i) => i);
      const twist = places.map(() => 0);
      // A third of a turn moves every direction on to the next one, or back to the one before.
      const shift = about[0] * about[1] * about[2] > 0 ? 2 : 1;
      places.forEach((place, i) => {
        if (place.reduce((sum, value, axis) => sum + value * about[axis], 0) < 1) return;
        const moved = [0, 1, 2].map((axis) => {
          const source = (axis - shift + 3) % 3;
          return about[axis] * about[source] * place[source];
        });
        const to = places.findIndex((other) => other.join() === moved.join());
        from[to] = i;
        twist[to] = shift;
      });
      return { name, from, twist };
    });
  const cornerTurns = turnsOf(corners);
  return new SmallPuzzle(Object.keys(axes), 2, [
    together(whichPiece(cornerTurns), whichTwist(cornerTurns, 3)),
    whichPiece(turnsOf(centres)),
  ]);
};

const once = <T>(make: () => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};
const twoByTwo = once(make2x2);
const pyraminx = once(makePyraminx);
const skewb = once(makeSkewb);

export function scramble2x2(): string {
  const puzzle = twoByTwo();
  let state = puzzle.randomState();
  while (puzzle.isWithin(state, 3)) state = puzzle.randomState(); // WCA 4b3b: at least 4 moves from solved
  return puzzle.scramble(state, 11).join(' ');
}

export function scramblePyraminx(): string {
  const puzzle = pyraminx();
  for (;;) {
    const state = puzzle.randomState();
    const tips = [...'ulrb'].flatMap((tip) => pick([[], [tip], [`${tip}'`]]));
    if (puzzle.isWithin(state, 5 - tips.length)) continue; // WCA 4b3f: at least 6 moves from solved
    return [...puzzle.scramble(state, 11), ...tips].join(' ');
  }
}

export function scrambleSkewb(): string {
  const puzzle = skewb();
  let state = puzzle.randomState();
  while (puzzle.isWithin(state, 6)) state = puzzle.randomState(); // WCA 4b3: at least 7 moves from solved
  return puzzle.scramble(state, 11).join(' ');
}
