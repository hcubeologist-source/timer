import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { App } from '../app';
import { APP_NAME } from '../config';
import { EVENT_IDS, EVENTS, type EventId } from '../core/events';
import { CubeButtons } from './CubePanel';
import { Scramble } from './Scramble';
import { Notice, QuickAverages, SolveBar } from './SolveBar';
import { applyTheme, onSystemTheme } from './theme';
import { TimerFace } from './TimerFace';
import { useAppState, useCubePresence, useTimer } from './useApp';

interface PictureInPicture {
  requestWindow(options: { width: number; height: number }): Promise<Window>;
}

const api = () =>
  (window as { documentPictureInPicture?: PictureInPicture }).documentPictureInPicture;

export const canPopOut = () => api() !== undefined;

function copyStyles(target: Document) {
  for (const sheet of document.styleSheets) {
    try {
      const style = target.createElement('style');
      style.textContent = [...sheet.cssRules].map((rule) => rule.cssText).join('\n');
      target.head.append(style);
    } catch {
      // Rules from another site, such as a browser extension's, cannot be read and are not needed.
    }
  }
}

/** Must be called from a click: browsers do not let a page open this window by itself. */
export async function openPopOut(app: App) {
  const view = await api()!.requestWindow({ width: 400, height: 320 });
  view.document.title = APP_NAME;
  view.document.documentElement.lang = document.documentElement.lang;
  view.document.body.className = 'pop-out';
  applyTheme(app.settings.theme, view.document);
  copyStyles(view.document);
  view.addEventListener('pagehide', () => app.setPopOut(null), { once: true });
  app.setPopOut(view);
}

export function PopOut({ app }: { app: App }) {
  const { popOut, settings, event } = useAppState(app);
  const { phase, inspectionAt } = useTimer(app);
  const cube = useCubePresence(app);
  useEffect(() => (popOut ? app.keys.attach(popOut) : undefined), [app, popOut]);
  useEffect(() => {
    if (!popOut) return;
    applyTheme(settings.theme, popOut.document);
    return onSystemTheme(() => applyTheme(settings.theme, popOut.document));
  }, [popOut, settings.theme]);
  if (!popOut) return null;
  return createPortal(
    <div className="small-timer" data-solving={settings.focus && (phase === 'running' || inspectionAt !== null)}>
      <div className="fades">
        <Scramble app={app} />
      </div>
      <TimerFace app={app} />
      {cube === 'here' && <CubeButtons app={app} />}
      <div className="fades under">
        <QuickAverages app={app} />
        <div className="small-tools">
          <select
            aria-label="Event"
            value={event}
            onChange={(e) => {
              app.setEvent(e.target.value as EventId);
              e.target.blur(); // so Space goes back to the timer
            }}
          >
            {EVENT_IDS.map((id) => (
              <option key={id} value={id}>
                {EVENTS[id].name}
              </option>
            ))}
          </select>
          <SolveBar app={app} compact />
        </div>
      </div>
      <Notice app={app} />
    </div>,
    popOut.document.body,
  );
}
