/** Local addition: finds out which turns got lost by comparing two positions. */
import { CubieCube } from './cubie-cube';

export function turned(cube: CubieCube, face: number, quarterTurns: number): CubieCube {
    const next = new CubieCube();
    CubieCube.CubeMult(cube, CubieCube.moveCube[face * 3 + quarterTurns - 1]!, next);
    return next;
}

export const keyOf = (cube: CubieCube) => String.fromCharCode(...cube.ca, ...cube.ea);

type Path = { cube: CubieCube; turns: [number, 1 | 3][] };

/** At most three quarter turns that lead from one position to another, for turns lost on the way. */
export function turnsBetween(from: CubieCube, to: CubieCube): [number, 1 | 3][] | null {
    const goal = keyOf(to);
    let reached: Path[] = [{ cube: from, turns: [] }];
    for (let depth = 0; depth <= 3; depth++) {
        const found = reached.find(({ cube }) => keyOf(cube) === goal);
        if (found) return found.turns;
        if (depth === 3) break;
        reached = reached.flatMap(({ cube, turns }) =>
            [0, 1, 2, 3, 4, 5].flatMap((face) =>
                ([1, 3] as const).map((amount): Path => ({ cube: turned(cube, face, amount), turns: [...turns, [face, amount]] }))));
    }
    return null;
}
