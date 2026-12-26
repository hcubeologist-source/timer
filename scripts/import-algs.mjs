// Copies the algorithms the coach uses from the home page's export into src/coach/algs.json.
// Run with: node scripts/import-algs.mjs ../home-page/src/data/algs-export.json
import { readFileSync, writeFileSync } from 'node:fs';

/** Sets the coach can use, with how many ways to do a case are worth having besides the main one. */
const WANTED = {
  f2l: 7,
  '2-look-oll': 0, 'full-oll': 0, '2-look-pll': 0, 'full-pll': 0,
  coll: 0, wv: 0, sv: 0, vls: 0, zbls: 0, zbll: 0,
  'ortega-oll': 0, pbl: 0, cll: 0, 'eg-1': 0, 'eg-2': 0, 'leg-1': 0, 'tcll-plus': 0, 'tcll-minus': 0,
  'pyraminx-last-layer': 0, 'pyraminx-l4e': 0,
  '4x4-oll-parity': 0, '4x4-pll-parity': 0,
};

/** The other cases of these are the first one with an OLL after it. */
const FIRST_ONLY = ['4x4-oll-parity'];

/** The site turns the cube first where the open slot would not be front right. The coach turns the cube itself, so it does without. */
const LAST_PAIR = ['wv', 'sv', 'vls', 'zbls'];

const { sets } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const tidy = (alg) => alg.replace(/[()]/g, ' ').replace(/2'/g, '2').trim().split(/\s+/).join(' ');
const lines = Object.entries(WANTED).map(([id, extra]) => {
  const set = sets.find((s) => s.id === id);
  if (!set) throw new Error(`The export has no set ${id}`);
  const cases = set.cases.slice(0, FIRST_ONLY.includes(id) ? 1 : undefined).map(({ name, group, main, alternatives }) => {
    let algs = [main, ...alternatives.slice(0, extra)].map(tidy);
    // On a 3x3 a small letter is shorter. A 4x4 has turns of three layers too, so there it is written as the WCA does.
    algs = algs.map((alg) =>
      id.startsWith('4x4') ? alg.replace(/[urfdlb]/g, (layers) => `${layers.toUpperCase()}w`) : alg.replace(/([URFDLB])w/g, (_, face) => face.toLowerCase()));
    // A turn on a Pyraminx is a third, so twice one way is once the other way.
    if (id.startsWith('pyraminx')) algs = algs.map((alg) => alg.replace(/2/g, "'"));
    return JSON.stringify([name, group, ...(LAST_PAIR.includes(id) ? algs.map((alg) => alg.replace(/^y[2']? /, '')) : algs)]);
  });
  return `${JSON.stringify(id)}: [\n${cases.join(',\n')}\n]`;
});
writeFileSync('src/coach/algs.json', `{\n${lines.join(',\n')}\n}\n`);
console.log(`${lines.length} sets`);
