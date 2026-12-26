import type { CSSProperties } from 'react';
import type { Splits } from '../core/steps';

const percent = (share: number) => `${(share * 100).toFixed(3)}%`;

interface Props {
  splits: Splits;
  /** The time the full width stands for, so bars under each other can be compared. */
  scale?: number;
  /** Marks every move. */
  ticks?: readonly number[];
}

/** A solve as one bar: a colour for each part, paler while looking and solid while turning. */
export function StepBar({ splits: { steps, ms }, scale = ms, ticks }: Props) {
  return (
    <span className="step-bar" style={{ width: percent(ms / scale) }} aria-hidden="true">
      {steps.map(({ id, part, from, to, pause }) =>
        to === from ? null : (
          <i
            key={id}
            data-part={part}
            style={{ left: percent(from / ms), width: percent((to - from) / ms), '--pause': percent(pause / (to - from)) } as CSSProperties}
          />
        ),
      )}
      {ticks?.map((at, i) => <u key={i} style={{ left: percent(at / ms) }} />)}
    </span>
  );
}
