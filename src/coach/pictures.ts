import { casesOf, type ListId } from './lists';
import data from './pictures.json';

/*
 * The pictures of the cases are those of the home page, colour for colour. scripts/import-pictures.mjs brings them
 * here. The cases of a list have the same shapes, so those are kept once, with a # where the colour goes.
 */

type Packed = [layout: number, stripe: string, letters: string, extra?: string];
const lists = data.lists as unknown as Record<ListId, Packed[]>;
const layouts = data.layouts as unknown as [box: string, group: string, shapes: string[]][];

export interface Picture {
  box: string;
  /** What is inside the svg element. */
  inside: string;
  /** The colour of its group on the home page: y, b, o, g or r. */
  stripe: string;
}

export function pictureOf(list: ListId, name: string): Picture {
  const [layout, stripe, letters, extra = ''] = lists[list][casesOf(list).findIndex((own) => own.name === name)];
  const [box, group, shapes] = layouts[layout];
  const drawn = shapes.map((shape, i) => shape.replace('#', data.colours[letters.charCodeAt(i) - 97])).join('');
  return { box, stripe, inside: `<g ${group}>${drawn}</g>${extra}` };
}
/** Pictures that show two sides of the puzzle next to each other are twice as wide. */
export const isWide = (list: ListId) => layouts[lists[list][0][0]][0].startsWith('0 0 2');

type Point = [number, number];
const quad = (points: Point[]) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}z`;
/** A point of the cube, 3 to a side, counted from the back left bottom, on paper. */
const onPaper = (x: number, y: number, z: number): Point => [50 + (x - z) * 15, 28.5 + (x + z) * 7.6 - (y - 1.5) * 15.8];

/** The sides somebody sees of a puzzle, as one drawing each: top, front and right. */
export const SIDES_SEEN = {
  cube: [
    quad([onPaper(0, 3, 0), onPaper(3, 3, 0), onPaper(3, 3, 3), onPaper(0, 3, 3)]),
    quad([onPaper(0, 3, 3), onPaper(3, 3, 3), onPaper(3, 0, 3), onPaper(0, 0, 3)]),
    quad([onPaper(3, 3, 3), onPaper(3, 3, 0), onPaper(3, 0, 0), onPaper(3, 0, 3)]),
  ],
  /** Only the front and the right can be seen. */
  pyraminx: [quad([[49, 6], [5, 68], [57, 94]]), quad([[49, 6], [57, 94], [95, 64]])],
};
