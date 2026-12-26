import { faceTurn, parseAlg, turnedFace, type LayerTurn } from './cube3';
import type { Turn } from './recording';

/** Used by tests: what a smart cube reports while someone does the given steps, one entry per step. */
export function simulateSolve(steps: string[], { turnMs = 100, pauseMs = 500, sliceMs = 8 } = {}) {
  /** Where each face of the cube, told by its centre, is in the hands. */
  let faces = [0, 1, 2, 3, 4, 5];
  let clock = 0;
  const turns: Turn[] = [];
  /** How many turns were reported by the end of each step. */
  const ends: number[] = [];
  const report = ({ axis, layer, way }: LayerTurn, at: number) => {
    const shown = [0, 1, 2, 3, 4, 5].find((face) => faceTurn(face, 1).axis === axis && faceTurn(face, 1).layer === layer)!;
    turns.push({ face: faces.indexOf(shown), amount: faceTurn(shown, 1).way === way ? 1 : -1, at });
  };
  steps.forEach((step, i) => {
    if (i > 0) clock += pauseMs - turnMs;
    for (const token of step.split(' ').filter(Boolean)) {
      const parts = parseAlg(token);
      const half = token.includes('2') ? parts.length / 2 : parts.length;
      for (let from = 0; from < parts.length; from += half) {
        const together = parts.slice(from, from + half);
        const { axis, way } = together[0];
        const layers = together.map(({ layer }) => layer);
        const isWhole = layers[0] === null;
        if (!isWhole && turns.length > 0) clock += turnMs;
        if (!isWhole && !layers.includes(0)) report(together[0], clock);
        else {
          // Turning the middle turns the centres, which is where the cube measures from.
          faces = faces.map((face) => turnedFace(face, { axis, way }));
          ([1, -1] as const).filter((layer) => !isWhole && !layers.includes(layer)).forEach((layer, n) => {
            report({ axis, layer, way: way === 1 ? -1 : 1 }, clock + n * sliceMs);
          });
        }
      }
    }
    ends.push(turns.length);
  });
  return { turns, ends };
}

export const isSolved = (cube: Uint8Array) => cube.every((colour, i) => colour === cube[Math.floor(i / 9) * 9 + 4]);
