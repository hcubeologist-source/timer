/**
 * All times in the app use the main window's monotonic clock, `performance.now()`.
 *
 * The pop-out is a separate window whose event timestamps count from a different starting point,
 * so they must be converted before being compared with anything. Going by the event's age avoids
 * the wall clock, which can jump when the computer syncs its time.
 */
export function eventTime(event: Pick<UIEvent, 'timeStamp' | 'view'>, main: Window = window): number {
  const view = event.view ?? main;
  const age = view.performance.now() - event.timeStamp;
  return main.performance.now() - age;
}
