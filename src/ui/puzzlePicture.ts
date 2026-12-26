import type { puzzles } from 'cubing/puzzles';

type KPuzzle = Awaited<ReturnType<(typeof puzzles)[string]['kpuzzle']>>;

/** The colours used here for each way cubing.js's drawings write them. A browser reads "#26f" back as rgb(). */
const COLOURS: Record<string, string> = Object.fromEntries(
  [
    ['#f7f7f5', 'white', 'rgb(255, 255, 255)'],
    ['#ffd21f', 'yellow', 'rgb(244, 244, 0)'],
    ['#e02f23', 'red', 'rgb(255, 0, 0)'],
    ['#ff8412', 'orange', 'rgb(255, 128, 0)'],
    ['#12a854', 'limegreen', 'rgb(68, 238, 0)'],
    ['#0c8a43', 'rgb(0, 136, 0)'],
    ['#2159dd', 'rgb(34, 102, 255)', 'rgb(0, 0, 255)'],
    ['#8b45d9', 'rgb(136, 0, 221)'],
    ['#a3a8b3', 'rgb(170, 170, 170)', 'rgb(136, 136, 136)'],
    ['#a4df2f', 'rgb(153, 255, 0)'],
    ['#58b4f5', 'rgb(51, 153, 255)'],
    ['#ff7cc4', 'rgb(255, 102, 204)'],
    ['#ecd9ac', 'rgb(232, 208, 160)'],
    ['transparent', 'rgb(216, 216, 216)'], // what lies behind the pieces of a Square-1
  ].flatMap(([ours, ...theirs]) => theirs.map((colour) => [colour, ours])),
);

/** The part of each drawing that has something in it, so the picture fills its space. */
const FRAMES: Record<string, string> = {
  fto: '88 88 2192 1040',
  pyraminx: '4 4 498 432',
  skewb: '85 15 629 469',
  megaminx: '15 62 770 376',
  square1: '66 -8 608 314',
  clock: '19 19 422 204',
};

/** Square-1's layers are drawn one above the other, which leaves them small in a wide space. */
function sideBySide(svg: SVGSVGElement) {
  svg.querySelector('g#BOTTOM')?.setAttribute('transform', 'translate(371 -31)');
  svg.querySelector('line#BOTTOM')?.setAttribute('transform', 'translate(330 -288)');
  svg.querySelector('g#EQUATOR')?.setAttribute('transform', 'translate(214 276)');
}

interface Template {
  svg: SVGSVGElement;
  kpuzzle: KPuzzle;
}

/** Loaded when an event is about to be chosen, so its first picture appears at once. */
export const loadPictures = () => import('cubing/puzzles');

const templates = new Map<string, Promise<Template>>();

function load(puzzle: string): Promise<Template> {
  const known = templates.get(puzzle);
  if (known) return known;
  const loading = (async () => {
    const loader = (await loadPictures()).puzzles[puzzle];
    const [source, kpuzzle] = await Promise.all([loader.svg(), loader.kpuzzle()]);
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
    svg.querySelectorAll('style, title, desc').forEach((element) => element.remove());
    svg.querySelectorAll('.sticker').forEach((element) => {
      element.removeAttribute('class');
      element.setAttribute('stroke', '#101014');
      element.setAttribute('stroke-width', '3');
      element.setAttribute('stroke-linejoin', 'round');
    });
    if (puzzle === 'square1') sideBySide(svg);
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    if (FRAMES[puzzle]) svg.setAttribute('viewBox', FRAMES[puzzle]);
    return { svg, kpuzzle };
  })();
  templates.set(puzzle, loading);
  loading.catch(() => templates.delete(puzzle)); // so the next scramble tries again
  return loading;
}

/** A drawing of the puzzle after the scramble. Every sticker takes the colour of the one that moved there. */
export async function drawPuzzle(puzzle: string, scramble: string): Promise<SVGSVGElement> {
  const { svg, kpuzzle } = await load(puzzle);
  const { patternData } = kpuzzle.defaultPattern().applyAlg(scramble);
  const drawing = svg.cloneNode(true) as SVGSVGElement;
  const stickers = new Map([...drawing.querySelectorAll<SVGElement>('[id]')].map((element) => [element.id, element]));
  const solved = new Map([...stickers].map(([id, { style }]) => [id, style.fill]));
  for (const { orbitName, numPieces, numOrientations } of kpuzzle.definition.orbits) {
    const { pieces, orientation } = patternData[orbitName];
    for (let place = 0; place < numPieces; place++) {
      for (let side = 0; side < numOrientations; side++) {
        const sticker = stickers.get(`${orbitName}-l${place}-o${side}`);
        if (!sticker) continue;
        const from = (numOrientations - orientation[place] + side) % numOrientations;
        const fill = solved.get(`${orbitName}-l${pieces[place]}-o${from}`) ?? '';
        sticker.style.fill = COLOURS[fill] ?? fill;
        if (sticker.style.fill === 'transparent') sticker.style.stroke = 'none';
        sticker.removeAttribute('id');
      }
    }
  }
  return drawing;
}
