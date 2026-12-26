import { SIDES_SEEN } from '../coach/pictures';
import type { CoachEvent } from '../coach/sets';
import { COLOURS, sidesOf } from '../coach/words';
import { opposite, type Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

interface Props {
  /** The puzzle as it is in the hands. */
  cube: Stickers;
  event?: CoachEvent;
  /** Which side to name, next to the front. A Pyraminx has a corner on top, so there it is always the bottom. */
  goesBy: 'top' | 'bottom';
}

/** How to hold a puzzle right now, as a picture and in words. */
export function HoldCard({ cube, event = '333', goesBy }: Props) {
  const { bottom, front, right } = sidesOf(cube, event);
  const top = event === 'pyram' ? [] : [opposite(bottom)];
  const isTop = goesBy === 'top' && top.length > 0;
  const face = isTop ? top[0] : bottom;
  return (
    <div className="hold-card">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {[...top, front, right].map((side, i) => <path key={i} data-face={FACES[side]} d={SIDES_SEEN[event === 'pyram' ? 'pyraminx' : 'cube'][i]} />)}
      </svg>
      <p>
        <span className="muted">Hold it with</span>
        <span className="swatch"><i data-face={FACES[face]} /> {capital(COLOURS[face])} {isTop ? 'on top' : 'underneath'}</span>
        <span className="swatch"><i data-face={FACES[front]} /> {capital(COLOURS[front])} in front</span>
      </p>
    </div>
  );
}
