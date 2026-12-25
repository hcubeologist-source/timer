import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { App } from '../app';
import { APP_NAME } from '../config';
import { Averages, LastSolve, Scramble } from './Parts';
import { TimerFace } from './TimerFace';
import { useAppState } from './useApp';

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
  const view = await api()!.requestWindow({ width: 380, height: 300 });
  view.document.title = APP_NAME;
  view.document.documentElement.lang = document.documentElement.lang;
  view.document.body.className = 'pop-out';
  copyStyles(view.document);
  view.addEventListener('pagehide', () => app.setPopOut(null), { once: true });
  app.setPopOut(view);
}

export function PopOut({ app }: { app: App }) {
  const { popOut } = useAppState(app);
  useEffect(() => (popOut ? app.keys.attach(popOut) : undefined), [app, popOut]);
  if (!popOut) return null;
  return createPortal(
    <>
      <Scramble app={app} />
      <TimerFace app={app} />
      <Averages app={app} compact />
      <LastSolve app={app} />
    </>,
    popOut.document.body,
  );
}
