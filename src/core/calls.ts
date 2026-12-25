import type { TimerEngine } from './engine';
import type { Settings } from './settings';

/** WCA judges call out at 8 and 12 seconds of inspection. */
const CALLS = [8, 12];
/** Nobody inspects for this long, so the user has walked away. */
const ABANDON_AFTER = 60_000;

let audio: AudioContext | undefined;

function beep(count: number) {
  audio ??= new AudioContext();
  void audio.resume();
  for (let i = 0; i < count; i++) {
    const at = audio.currentTime + i * 0.18;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.25, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.14);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.15);
  }
}

function speak(text: string) {
  const speech = window.speechSynthesis;
  if (!speech) return beep(1);
  speech.cancel();
  const words = new SpeechSynthesisUtterance(text);
  words.lang = 'en-US';
  words.rate = 1.1;
  speech.speak(words);
}

export function call(kind: Settings['calls'], seconds: number) {
  if (kind === 'voice') speak(`${seconds} seconds`);
  else if (kind === 'beep') beep(seconds === CALLS[0] ? 1 : 2);
}

/** Announces 8 and 12 seconds, and ends an inspection that was forgotten. */
export function watchInspection(
  engine: TimerEngine,
  kind: () => Settings['calls'],
  /** Browsers slow down timers in hidden tabs, so an open pop-out keeps the time instead. */
  clock: () => Window,
) {
  let since: number | null = null;
  let stop = () => {};
  engine.subscribe(() => {
    const { inspectionAt } = engine.getSnapshot();
    if (inspectionAt === since) return;
    since = inspectionAt;
    stop();
    if (inspectionAt === null) return;
    const view = clock();
    const after = (ms: number, action: () => void) =>
      view.setTimeout(action, Math.max(0, inspectionAt + ms - performance.now()));
    const timers = [
      ...CALLS.map((seconds) => after(seconds * 1000, () => call(kind(), seconds))),
      after(ABANDON_AFTER, () => engine.cancel()),
    ];
    stop = () => timers.forEach((timer) => view.clearTimeout(timer));
  });
}
