import { connectGanTimer as connect, GanTimerState } from 'smartcube-web-bluetooth';
import type { TimerConnection } from './qiyiTimer';
import type { TimerEvent, TimerState } from './timerSession';

const STATES: Record<GanTimerState, TimerState> = {
  [GanTimerState.DISCONNECT]: 'disconnected',
  [GanTimerState.GET_SET]: 'ready',
  [GanTimerState.HANDS_OFF]: 'hands off',
  [GanTimerState.RUNNING]: 'running',
  [GanTimerState.STOPPED]: 'stopped',
  [GanTimerState.IDLE]: 'idle',
  [GanTimerState.HANDS_ON]: 'hands on',
  [GanTimerState.FINISHED]: 'finished',
};

export async function connectGanTimer(onEvent: (event: TimerEvent) => void): Promise<TimerConnection> {
  const connection = await connect();
  const subscription = connection.events$.subscribe(({ state, recordedTime }) =>
    onEvent({ state: STATES[state], ms: recordedTime?.asTimestamp }),
  );
  // Lets a press of reset start inspection straight away if the display is already at zero.
  const display = await connection
    .getRecordedTimes()
    .then((times) => times.displayTime.asTimestamp)
    .catch(() => undefined);
  return {
    name: 'GAN timer',
    display,
    async disconnect() {
      subscription.unsubscribe();
      connection.disconnect();
    },
  };
}
