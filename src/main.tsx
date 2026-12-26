import '@cubing/icons';
import '@fontsource-variable/archivo/wdth.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { Page } from './ui/Page';
import './ui/styles.css';

const app = new App();
void app.start();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page app={app} />
  </StrictMode>,
);
