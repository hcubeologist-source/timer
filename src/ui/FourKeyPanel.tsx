import type { App } from '../app';
import { useAppState } from './useApp';

export function FourKeyPanel({ app }: { app: App }) {
  const {
    settings: { fourKeys },
    keyTest,
  } = useAppState(app);

  if (keyTest) {
    const passed = keyTest.most >= 4;
    return (
      <>
        <p>Hold four keys at once: a finger and a thumb of each hand.</p>
        <div className="key-slots" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} data-held={i < keyTest.held.length}>
              {keyTest.held[i]?.label}
            </span>
          ))}
        </div>
        <p role="status" className={passed ? 'good' : 'muted'}>
          {passed
            ? `Works. ${fourKeys?.map((key) => key.label).join(' ')} now start the timer.`
            : keyTest.most === 0
              ? 'Waiting for the first key.'
              : `Most keys seen together: ${keyTest.most}. If you are holding four, this keyboard cannot report that set, so try other keys.`}
        </p>
        <button onClick={() => app.keys.stopTest()}>{passed ? 'Done' : 'Stop test'}</button>
      </>
    );
  }

  return (
    <>
      <p>
        {fourKeys
          ? `Hold ${fourKeys.map((key) => key.label).join(' ')} together, and lift to start. Any of them stops the timer.`
          : 'From 2 January 2027, WCA timers start with four pads instead of two. Check whether your keyboard can copy that.'}
      </p>
      <div className="row">
        <button onClick={() => app.keys.startTest()}>{fourKeys ? 'Choose other keys' : 'Test my keyboard'}</button>
        {fourKeys && <button onClick={() => app.change({ fourKeys: null })}>Turn off</button>}
      </div>
    </>
  );
}
