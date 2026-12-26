import type { EventId } from '../core/events';

const PATHS = {
  timer: 'M12 8v5l3 2M9 2h6M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  stats: 'M4 20V11M10 20V4M16 20v-7M21 20H3',
  devices: 'm7 7 10 10-5 4V3l5 4L7 17',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  popout: 'M9 5H5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4M13 4h7v7M20 4l-9 9',
  previous: 'm15 18-6-6 6-6',
  next: 'm9 18 6-6-6-6',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  check: 'm5 13 4 4L19 7',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8 9h8M8 13h4',
  close: 'M6 6l12 12M18 6 6 18',
  down: 'm6 9 6 6 6-6',
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  hide: 'M4 4l16 16M9.5 5.3A10.6 10.6 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.6M6.2 6.7C3.5 8.5 2 12 2 12s4 7 10 7a9.7 9.7 0 0 0 4.2-1M10 10a3 3 0 0 0 4 4',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11',
  silent: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M8 5v14M16 5v14',
  back: 'm17 6-7 6 7 6zM7 6v12',
  forward: 'm7 6 7 6-7 6zM17 6v12',
  video: 'M3 6h12v12H3zM15 10.5 21 7v10l-6-3.5',
  coach: 'M2 9.5 12 5l10 4.5L12 14zM6 11.5V16c3.2 2.6 8.8 2.6 12 0v-4.5M22 9.5V15',
  hint: 'M9 18h6M10.5 21h3M12 3a6 6 0 0 0-3.9 10.6c.7.6.9 1.3.9 2.4h6c0-1.1.2-1.8.9-2.4A6 6 0 0 0 12 3Z',
  type: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8',
};

export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

export const EventIcon = ({ event }: { event: EventId }) => (
  <span className={`cubing-icon event-${event}`} aria-hidden="true" />
);
