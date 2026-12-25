export const min2phase: {
  /** A random state, as its 54 stickers. */
  randomCube(): string;
  /** `verbose` 2 gives the moves that lead to the state instead of the ones that solve it. */
  Search: new () => {
    solution(facelets: string, maxDepth: number, probeMax: number, probeMin: number, verbose: number): string;
  };
};
