// Copies the algorithms the coach uses from the home page's export into src/coach/algs.json.
// The other ways to do a case go into algsOneHanded.json. Run with: node scripts/import-algs.mjs ../home-page/src/data/algs-export.json
import { readFileSync, writeFileSync } from 'node:fs';

/** Sets the coach can use, with how many ways to do a case are worth having besides the main one. */
const WANTED = {
  f2l: 7,
  '2-look-oll': 0, 'full-oll': 0, '2-look-pll': 0, 'full-pll': 0,
  coll: 0, wv: 0, sv: 0, vls: 0, zbls: 0, zbll: 0,
  'ortega-oll': 0, pbl: 0, cll: 0, 'eg-1': 0, 'eg-2': 0, 'leg-1': 0, 'tcll-plus': 0, 'tcll-minus': 0,
  'pyraminx-last-layer': 0, 'pyraminx-l4e': 0,
  '4x4-oll-parity': 0, '4x4-pll-parity': 0,
  '5x5-last-two-edges': 1, '5x5-edge-parity': 2,
  'skewb-intermediate': 0, 'skewb-advanced': 0, 'skewb-ns': 0,
};

/** These break the V on the site, however they are read. What the names usually stand for keeps it. */
const INSTEAD = { 'pyraminx-l4e': { Sledge: "R' L R L'", Hedge: "L R' L' R" } };
/** The cases of the last four edges where the one at the back is in already, with the turn that leaves the top straight. */
const LAST_THREE = { Sledge: '', Hedge: '', Clockwise: '', Counterclockwise: ' U', Righty: ' U', Lefty: " U'", Sexy: '', 'Left Sexy': '', '2 Flip': '', 'DR Flip': " U'", 'DL Flip': ' U' };

/** The site turns the cube first where the open slot would not be front right. The coach turns the cube itself, so it does without. */
const LAST_PAIR = ['wv', 'sv', 'vls', 'zbls'];

const { sets } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const tidy = (alg) => alg.replace(/[()]/g, ' ').replace(/2'/g, '2').trim().split(/\s+/).join(' ');
/** A turn on a Pyraminx is a third, so twice one way is once the other way. */
const tidyPyraminx = (alg) => alg.replace(/[()]/g, ' ').replace(/2'/g, '').replace(/2/g, "'").trim().split(/\s+/).join(' ');
/** The site writes y and z the other way round for this one. The coach writes them as on every cube. */
const tidySkewb = (id) => (alg) => {
  // Twice one way about a corner is once the other way.
  const own = alg.replace(/[()]/g, ' ').replace(/([xyz])2'/g, '$12').replace(/([RFLBrflb])2'/g, '$1').replace(/([RFLBrflb])2/g, "$1'").trim().split(/\s+/).join(' ');
  return id === 'skewb-advanced' ? own.replace(/[yz]/g, (letter) => (letter === 'y' ? 'z' : 'y')) : own;
};
const lines = Object.entries(WANTED).map(([id, extra]) => {
  const set = sets.find((s) => s.id === id);
  if (!set) throw new Error(`The export has no set ${id}`);
  const cases = set.cases.map(({ name, group, main, alternatives }) => {
    let algs = [INSTEAD[id]?.[name] ?? main, ...alternatives.slice(0, extra)].map(id.startsWith('pyraminx') ? tidyPyraminx : id.startsWith('skewb') ? tidySkewb(id) : tidy);
    // On a 3x3 a small letter is shorter. A big cube has turns of three layers too, so there it is written as the WCA does.
    algs = algs.map((alg) =>
      id.startsWith('skewb') ? alg : /^[45]x/.test(id) ? alg.replace(/[urfdlb]/g, (layers) => `${layers.toUpperCase()}w`) : alg.replace(/([URFDLB])w/g, (_, face) => face.toLowerCase()));
    return JSON.stringify([name, group, ...(LAST_PAIR.includes(id) ? algs.map((alg) => alg.replace(/^y[2']? /, '')) : algs)]);
  });
  return `${JSON.stringify(id)}: [\n${cases.join(',\n')}\n]`;
});
const four = JSON.parse(lines.find((line) => line.startsWith('"pyraminx-l4e"')).replace(/^[^:]+: /, ''));
const three = Object.entries(LAST_THREE).map(([name, last]) => JSON.stringify([name, name.includes('Flip') ? 'Two the wrong way round' : 'Three edges', four.find(([own]) => own === name)[2] + last]));
lines.push(`"pyraminx-l3e": [\n${three.join(',\n')}\n]`);
writeFileSync('src/coach/algs.json', `{\n${lines.join(',\n')}\n}\n`);
console.log(`${lines.length} sets`);

/** Every other way the site has for cases that are done with one hand too. The main one is there as well, as the right hand does it in a mirror. */
const ONE_HANDED = ['full-oll', 'full-pll', '2-look-oll', '2-look-pll', 'coll', 'wv', 'sv', 'vls', 'zbls', 'zbll'];
const short = (alg) => tidy(alg).replace(/([URFDLB])w/g, (_, face) => face.toLowerCase());
const others = ONE_HANDED.map((id) => {
  const { cases } = sets.find((set) => set.id === id);
  const algs = new Set(cases.flatMap(({ main, alternatives }) => [main, ...alternatives]).map(short));
  return `${JSON.stringify(id)}: [\n${[...algs].map((alg) => JSON.stringify(alg)).join(',\n')}\n]`;
});
writeFileSync('src/coach/algsOneHanded.json', `{\n${others.join(',\n')}\n}\n`);
