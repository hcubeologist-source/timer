import { SIDES_SEEN } from '../coach/pictures';
import { COLOURS } from '../coach/words';
import type { Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
/** The centres on top, in front and on the right. */
const SEEN = [4, 22, 13];

/** How to hold a 3x3 right now, as a picture and in words. `cube` is held like that. */
export function HoldCard({ cube, goesBy }: { cube: Stickers; goesBy: 'top' | 'bottom' }) {
  const face = cube[goesBy === 'top' ? 4 : 31];
  return (
    <div className="hold-card">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {SIDES_SEEN.map((d, i) => <path key={i} data-face={FACES[cube[SEEN[i]]]} d={d} />)}
      </svg>
      <p>
        <span className="muted">Hold it with</span>
        <span className="swatch"><i data-face={FACES[face]} /> {capital(COLOURS[face])} {goesBy === 'top' ? 'on top' : 'underneath'}</span>
        <span className="swatch"><i data-face={FACES[cube[22]]} /> {capital(COLOURS[cube[22]])} in front</span>
      </p>
    </div>
  );
}
