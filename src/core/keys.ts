import { eventTime } from './clock';
import type { TimerEngine } from './engine';

export interface Key {
  code: string;
  label: string;
}

/** What the four-key test has seen so far. */
export interface KeyTest {
  held: Key[];
  /** The most keys the keyboard has reported at the same time. */
  most: number;
}

interface Options {
  engine: TimerEngine;
  fourKeys: () => readonly Key[] | null;
  /** Called with null when the test ends. */
  onTest: (test: KeyTest | null) => void;
  onFourHeld: (keys: Key[]) => void;
  /** False where Space should not start the timer, such as on another page or while typing results. */
  canStart?: () => boolean;
  /** Single-key commands. Returns whether the key did something. */
  onShortcut?: (event: KeyboardEvent) => boolean;
}

/** People stop the clock with a whole hand, so keys that land just after must not run a command. */
const SETTLE_MS = 700;

const MODIFIERS = /^(Shift|Control|Alt|Meta|OS|CapsLock|Tab|Escape)/;
const CONTROLS = 'button, a, input, select, textarea, summary, dialog, [contenteditable]';

const labelOf = (event: KeyboardEvent) =>
  event.code === 'Space' ? 'Space' : event.key.length === 1 ? event.key.toUpperCase() : event.key;

/** `instanceof Element` fails for elements in the pop-out, which has its own copy of every class. */
const closest = (event: Event, selector: string) =>
  (event.target as Partial<Element> | null)?.closest?.(selector) ?? null;

/**
 * Keyboard and touch control, attached to the main window and to the pop-out.
 *
 * Space: hold, let go to start, any key stops. Four keys: hold all four, lift any to start, press
 * any of them to stop. The four-key start copies the 2027 WCA timer rule.
 */
export class KeyInput {
  private held = new Map<string, Key>();
  private spaceKey: string | null = null;
  private test: KeyTest | null = null;
  private stoppedAt = -Infinity;

  constructor(private readonly options: Options) {}

  startTest() {
    this.held.clear();
    this.setTest({ held: [], most: 0 });
  }

  stopTest() {
    this.held.clear();
    this.setTest(null);
  }

  attach(view: Window): () => void {
    const down = (e: KeyboardEvent) => this.down(e, eventTime(e));
    const up = (e: KeyboardEvent) => this.up(e, eventTime(e));
    const pointerDown = (e: PointerEvent) => this.pointerDown(e, eventTime(e));
    const pointerUp = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') this.options.engine.release(eventTime(e), 'touch');
    };
    const letGo = () => this.letGo();
    // A clicked button would keep the focus, and the next press of Space would click it again.
    const mouseDown = (e: MouseEvent) => {
      if (closest(e, 'button')) e.preventDefault();
    };
    view.addEventListener('keydown', down);
    view.addEventListener('keyup', up);
    view.addEventListener('pointerdown', pointerDown);
    view.addEventListener('pointerup', pointerUp);
    view.addEventListener('pointercancel', letGo);
    view.addEventListener('blur', letGo);
    view.addEventListener('mousedown', mouseDown);
    return () => {
      view.removeEventListener('keydown', down);
      view.removeEventListener('keyup', up);
      view.removeEventListener('pointerdown', pointerDown);
      view.removeEventListener('pointerup', pointerUp);
      view.removeEventListener('pointercancel', letGo);
      view.removeEventListener('blur', letGo);
      view.removeEventListener('mousedown', mouseDown);
    };
  }

  down(event: KeyboardEvent, time: number) {
    const { engine } = this.options;
    if (this.test) {
      if (event.key === 'Escape') this.stopTest();
      else if (!MODIFIERS.test(event.key) && !closest(event, CONTROLS)) {
        event.preventDefault();
        this.held.set(event.code, { code: event.code, label: labelOf(event) });
        this.reportTest();
      }
      return;
    }
    const { phase, owner } = engine.getSnapshot();
    const four = this.options.fourKeys();
    const isFour = four?.some((key) => key.code === event.code) ?? false;

    if (phase === 'running' && (owner === 'keyboard' || owner === 'four-key')) {
      if (event.repeat || MODIFIERS.test(event.key)) return;
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      if (owner === 'four-key' && !isFour) return;
      if (owner === 'keyboard') this.spaceKey = event.code;
      if (isFour) this.held.set(event.code, { code: event.code, label: labelOf(event) });
      this.stoppedAt = time;
      engine.contact(time, owner);
      return;
    }
    if (event.key === 'Escape' && phase !== 'idle') {
      engine.cancel();
      return;
    }
    if (closest(event, CONTROLS)) return;
    const starts = !event.ctrlKey && !event.altKey && !event.metaKey && (event.code === 'Space' || isFour);
    if (!starts) {
      if (phase !== 'idle' || event.repeat || time - this.stoppedAt < SETTLE_MS) return;
      if (this.options.onShortcut?.(event)) event.preventDefault();
      return;
    }
    if (this.options.canStart?.() === false) return;
    if (event.code === 'Space') {
      event.preventDefault(); // Space would scroll the page
      if (event.repeat) return;
      this.spaceKey = event.code;
      engine.contact(time, 'keyboard');
    } else if (isFour && !event.repeat) {
      event.preventDefault();
      this.held.set(event.code, { code: event.code, label: labelOf(event) });
      if (four!.every((key) => this.held.has(key.code))) engine.contact(time, 'four-key');
    }
  }

  up(event: KeyboardEvent, time: number) {
    const wasHeld = this.held.delete(event.code);
    if (this.test) {
      if (wasHeld) this.reportTest();
      return;
    }
    if (event.code === this.spaceKey) {
      this.spaceKey = null;
      this.options.engine.release(time, 'keyboard');
    }
    if (wasHeld) this.options.engine.release(time, 'four-key');
  }

  private pointerDown(event: PointerEvent, time: number) {
    if (event.pointerType === 'mouse') return;
    const { phase, owner } = this.options.engine.getSnapshot();
    const stopping = phase === 'running' && owner === 'touch';
    if (stopping || (closest(event, '[data-touch-start]') && !closest(event, CONTROLS))) {
      this.options.engine.contact(time, 'touch');
    }
  }

  /** Focus moved away, so the key-up events will go somewhere else. */
  private letGo() {
    this.spaceKey = null;
    this.held.clear();
    if (this.test) this.reportTest();
    this.options.engine.abandonHold();
  }

  private reportTest() {
    const held = [...this.held.values()];
    this.setTest({ held, most: Math.max(this.test?.most ?? 0, held.length) });
    if (held.length === 4) this.options.onFourHeld(held);
  }

  private setTest(test: KeyTest | null) {
    this.test = test;
    this.options.onTest(test);
  }
}
