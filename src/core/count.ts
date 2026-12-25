/** "1 solve", "1,204 solves" */
export const count = (n: number, thing: string) => `${n.toLocaleString()} ${thing}${n === 1 ? '' : 's'}`;
