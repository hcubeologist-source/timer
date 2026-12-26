// Copies the pictures of the cases from the home page into src/coach/pictures.json, so that both show the same.
// The pictures of a list have the same shapes and differ in their colours, so the shapes are kept once.
// Run after import-algs.mjs with: node scripts/import-pictures.mjs ../home-page
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const from = (path) => import(pathToFileURL(resolve(process.argv[2], path)).href);
const { SETS } = await from('src/data/learn.mjs');
const { Z } = await from('src/lib/puz.mjs');
const algs = JSON.parse(readFileSync('src/coach/algs.json', 'utf8'));

const layouts = [];
const colours = [];
const indexIn = (list, own) => (list.includes(own) ? list.indexOf(own) : list.push(own) - 1);
/** The shapes that are the same for every case, the colour of its group, the letters of its colours, and what only this case has. */
function packed(svg, stripe) {
  const box = /viewBox="([^"]+)"/.exec(svg)[1];
  const group = /<g ([^>]+)>/.exec(svg)?.[1] ?? '';
  const [shapes, letters, extra] = [[], [], []];
  const inside = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '').replace(/<\/?g[^>]*>/g, '');
  for (const [shape] of inside.matchAll(/<text.*?<\/text>|<[^>]+\/>/g)) {
    const [, colour] = /fill="(#[0-9a-f]{3,6})"/i.exec(shape) ?? [];
    // Arrows are drawn over the stickers, each case with its own.
    if (extra.length > 0 || !colour || shape.startsWith('<text') || colour === '#101114' || /^<path/.test(shape) && /stroke=/.test(shape)) extra.push(shape);
    else {
      shapes.push(shape.replace(colour, '#'));
      letters.push(String.fromCharCode(97 + indexIn(colours, colour)));
    }
  }
  const layout = indexIn(layouts, JSON.stringify([box, group, shapes]));
  return [layout, stripe, letters.join(''), ...(extra.length > 0 ? [extra.join('')] : [])];
}

const picturesOf = Object.entries(algs).map(([id, cases]) => {
  const set = SETS.find(({ slug }) => slug === (id === 'pyraminx-l3e' ? 'pyraminx-l4e' : id));
  const own = set.sections.flatMap((section) => section.cases);
  return [id, cases.map(([name, , alg]) => {
    const one = own.find(({ label, name: more }) => [label, more].filter(Boolean).join(' - ') === name);
    if (!one) throw new Error(`The home page has no picture for ${id}: ${name}`);
    // Where the coach does a case otherwise than the site, it is drawn from the coach's algorithm.
    const isOther = id.startsWith('pyraminx-l') && id !== 'pyraminx-last-layer' && !one.a.includes(alg);
    return packed(isOther ? Z.diagram('pyra', Z.puz.pyra.startStates(alg)[0]) : one.svg, one.k);
  })];
});
const lines = picturesOf.map(([id, cases]) => `${JSON.stringify(id)}: [\n${cases.map((own) => JSON.stringify(own)).join(',\n')}\n]`);
writeFileSync('src/coach/pictures.json', `{\n"colours": ${JSON.stringify(colours)},\n"layouts": [\n${layouts.join(',\n')}\n],\n"lists": {\n${lines.join(',\n')}\n}\n}\n`);
console.log(`${layouts.length} layouts, ${colours.length} colours, ${picturesOf.reduce((sum, [, cases]) => sum + cases.length, 0)} pictures`);
