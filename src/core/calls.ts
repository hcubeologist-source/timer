import type { TimerEngine } from './engine';
import type { Settings } from './settings';

/** WCA judges call out at 8 and 12 seconds of inspection. */
const CALLS = [8, 12];
/** Nobody inspects for this long, so the user has walked away. */
const ABANDON_AFTER = 60_000;
/** With hands on a timer it may have started already, with the news still on its way. */
const HANDS_ON_MS = 300;

let audio: AudioContext | undefined;
/** The beeps and words under way. */
let stopSound = () => {};

function beep(count: number) {
  audio ??= new AudioContext();
  void audio.resume();
  const tones: OscillatorNode[] = [];
  stopSound = () => tones.forEach((tone) => tone.disconnect());
  for (let i = 0; i < count; i++) {
    const at = audio.currentTime + i * 0.18;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tones.push(tone);
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.25, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.14);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.15);
  }
}

export function speak(text: string) {
  const speech = window.speechSynthesis;
  if (!speech) return beep(1);
  speech.cancel();
  const words = new SpeechSynthesisUtterance(text);
  words.lang = 'en-US';
  words.rate = 1.1;
  // Voices from the internet can take a second to begin, and the call would come too late.
  const voices = speech.getVoices().filter(({ lang, localService }) => localService && lang.startsWith('en'));
  words.voice = voices.find(({ lang }) => lang === 'en-US') ?? voices[0] ?? null;
  stopSound = () => speech.cancel();
  speech.speak(words);
}

export function call(kind: Settings['calls'], seconds: number) {
  if (kind === 'voice') speak(`${seconds} seconds`);
  else if (kind === 'beep') beep(seconds === CALLS[0] ? 1 : 2);
}

/** Announces 8 and 12 seconds until the solve starts, and ends an inspection that was forgotten. */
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
    stop = () => {};
    if (inspectionAt === null) return;
    window.speechSynthesis?.getVoices(); // the browser only looks for them once asked
    const view = clock();
    const after = (ms: number, action: () => void) =>
      view.setTimeout(action, Math.max(0, inspectionAt + ms - performance.now()));
    const announce = (seconds: number) => call(kind(), seconds);
    const timers = [
      ...CALLS.map((seconds) =>
        after(seconds * 1000, () => {
          const isHandsOn = engine.getSnapshot().owner?.endsWith('timer');
          if (isHandsOn) timers.push(after(seconds * 1000 + HANDS_ON_MS, () => announce(seconds)));
          else announce(seconds);
        }),
      ),
      after(ABANDON_AFTER, () => engine.cancel()),
    ];
    stop = () => {
      timers.forEach((timer) => view.clearTimeout(timer));
      // A call that has just begun must not go on into the solve.
      stopSound();
    };
  });
}
