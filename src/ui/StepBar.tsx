import type { CSSProperties } from 'react';
import { wholeOf, type Splits } from '../core/steps';

const percent = (share: number) => `${(share * 100).toFixed(3)}%`;

interface Props {
  splits: Splits;
  /** The time the full width stands for, so bars under each other can be compared. */
  scale?: number;
  /** Marks every move. */
  ticks?: readonly number[];
}

/**
 * A solve as one bar: a colour for each part, paler while looking and solid while turning. Outlined at the
 * ends is the time without the cube in the hands. The step an unsolved cube was put down in has a red end.
 */
export function StepBar({ splits, scale, ticks }: Props) {
  const { steps, hands } = splits;
  const ms = wholeOf(splits);
  const { pickup, drop } = hands ?? { pickup: 0, drop: 0 };
  return (
    <span className="step-bar" style={{ width: percent(ms / (scale ?? ms)) }} aria-hidden="true">
      {pickup > 0 && <i className="hands" style={{ left: 0, width: percent(pickup / ms) }} />}
      {drop > 0 && <i className="hands" style={{ left: percent(1 - drop / ms), width: percent(drop / ms) }} />}
      {steps.map(({ id, part, from, to, pause, left }) =>
        to === from ? null : (
          <i
            key={id}
            data-part={part}
            data-left={left}
            style={{ left: percent((pickup + from) / ms), width: percent((to - from) / ms), '--pause': percent(pause / (to - from)) } as CSSProperties}
          />
        ),
      )}
      {ticks?.map((at, i) => <u key={i} style={{ left: percent((pickup + at) / ms) }} />)}
    </span>
  );
}
