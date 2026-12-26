// Copies the algorithms the coach uses from the home page's export into src/coach/algs.json.
// Run with: node scripts/import-algs.mjs ../home-page/src/data/algs-export.json
import { readFileSync, writeFileSync } from 'node:fs';

/** Sets the coach can use, with how many ways to do a case are worth having besides the main one. */
const WANTED = {
  f2l: 7,
  '2-look-oll': 0, 'full-oll': 0, '2-look-pll': 0, 'full-pll': 0,
  coll: 0, wv: 0, sv: 0, vls: 0, zbls: 0, zbll: 0,
  'ortega-oll': 0, pbl: 0, cll: 0, 'eg-1': 0, 'eg-2': 0, 'leg-1': 0, 'tcll-plus': 0, 'tcll-minus': 0,
};

/** These lack the turn of the whole cube they begin with. src/coach/lists.test.ts finds such mistakes. */
const FIRST_TURN = {
  'ZBLL U 41': "x'", 'ZBLL U 42': 'x', 'ZBLL T 41': 'x', 'ZBLL T 42': "x'", 'VLS 189': "x'", 'VLS 20': "x'",
};
/** This one does not solve its case. Without it the coach does the same in two steps. */
const WRONG = ['ZBLL H 28'];

const { sets } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const tidy = (alg) => alg.replace(/[()]/g, ' ').replace(/2'/g, '2').replace(/([URFDLB])w/g, (_, face) => face.toLowerCase()).trim().split(/\s+/).join(' ');
const lines = Object.entries(WANTED).map(([id, extra]) => {
  const set = sets.find((s) => s.id === id);
  if (!set) throw new Error(`The export has no set ${id}`);
  const cases = set.cases.filter(({ name }) => !WRONG.includes(name)).map(({ name, group, main, alternatives }) => {
    const algs = [main, ...alternatives.slice(0, extra)].map(tidy);
    if (FIRST_TURN[name]) algs[0] = `${FIRST_TURN[name]} ${algs[0]}`;
    return JSON.stringify([name, group, ...algs]);
  });
  return `${JSON.stringify(id)}: [\n${cases.join(',\n')}\n]`;
});
writeFileSync('src/coach/algs.json', `{\n${lines.join(',\n')}\n}\n`);
console.log(`${lines.length} sets`);
