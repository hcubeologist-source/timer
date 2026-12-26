import { useEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

interface SegmentsProps<T> {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}

/** A row of choices where one is active. */
export function Segments<T extends string | number>({ label, options, value, onChange }: SegmentsProps<T>) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([option, text]) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Switch({ label, value, onChange }: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" className="switch" role="switch" aria-label={label} aria-checked={value} onClick={() => onChange(!value)}>
      <span />
    </button>
  );
}

interface IconButtonProps {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Shows the label beside the icon. */
  text?: boolean;
  className?: string;
  pressed?: boolean;
}

export const IconButton = ({ icon, label, onClick, disabled, text, className = '', pressed }: IconButtonProps) => (
  <button
    type="button"
    className={`${text ? 'with-icon' : 'icon-button'} ${className}`}
    onClick={onClick}
    disabled={disabled}
    aria-label={text ? undefined : label}
    aria-pressed={pressed}
    title={text ? undefined : label}
  >
    <Icon name={icon} />
    {text && label}
  </button>
);

interface DialogProps {
  title: string;
  /** Shown in place of the title, when it should say more. */
  heading?: ReactNode;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function DialogBox({ title, heading, wide, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current?.open) return;
    ref.current?.showModal();
    // Otherwise the first button would look selected. A field that asks for focus still gets it.
    if (!ref.current?.querySelector('input:focus')) ref.current?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-label={title}
      className={wide ? 'wide' : undefined}
      onClose={onClose}
      // The content fills the dialog, so a click on the dialog itself is a click on the backdrop.
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="dialog">
        <header>
          {heading ?? <h2>{title}</h2>}
          <IconButton icon="close" label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
    </dialog>
  );
}
