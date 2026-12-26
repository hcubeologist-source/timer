import { Icon } from './Icon';
import { useCopy } from './useApp';

/** Puts a solution on the clipboard as splits: the scramble, then a line for each step. */
export function CopyButton({ of }: { of: () => string }) {
  const [copied, copy] = useCopy();
  return (
    <button
      className="copy-splits" title="Copy the scramble and every step, each on a line of its own"
      onClick={(event) => copy(of(), event.currentTarget.ownerDocument.defaultView ?? undefined)}
    >
      <Icon name={copied ? 'check' : 'copy'} /> <span aria-live="polite">{copied ? 'Copied' : 'Copy splits'}</span>
    </button>
  );
}
