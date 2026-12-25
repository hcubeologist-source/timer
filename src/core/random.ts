/** An even choice from 0 up to but not including `below`, from the browser's secure random source. */
export function randomBelow(below: number): number {
  const box = new Uint32Array(1);
  const fair = Math.floor(2 ** 32 / below) * below; // numbers above this would favour the low results
  do crypto.getRandomValues(box);
  while (box[0] >= fair);
  return box[0] % below;
}

export const pick = <T>(options: readonly T[]): T => options[randomBelow(options.length)];
