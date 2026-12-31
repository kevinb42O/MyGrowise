import type {Folder} from '../../lib/mailbox/types';

export const folderNames: Record<Folder, string> = {
  inbox: 'Postvak IN',
  sent: 'Verzonden',
  drafts: 'Concepten',
  archive: 'Archief',
  trash: 'Prullenbak',
  junk: 'Spam',
};

export const automaticLabel = 'Automatische mails';

const paths = {
  inbox: 'M3 13 6 4h12l3 9v7H3z M3 13h5l2 3h4l2-3h5',
  sent: 'M21 3 3 10l8 3 3 8z M11 13 21 3',
  drafts: 'M14 3H5v18h14V8z M14 3v5h5 M9 12h6 M9 16h4',
  archive: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4',
  trash: 'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  junk: 'M8 3h8l5 5v8l-5 5H8l-5-5V8z M12 7v6 M12 16v.2',
  write: 'M12 5H4v15h15v-8 M18 3l3 3-10 10H8v-3z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z M15 15l6 6',
  refresh: 'M20 5v5h-5 M4 19v-5h5 M20 10a8.2 8.2 0 0 0-15-2 M4 14a8.2 8.2 0 0 0 15 2',
  unread: 'M3 5h18v14H3z M3 6l9 7 9-7',
  read: 'M3 9l9-6 9 6v11H3z M3 9l9 6 9-6',
  flag: 'M5 21V4 M5 5c5-5 9 4 15-1v10c-6 5-10-4-15 1',
  file: 'm20 11-8.8 8.8a5.5 5.5 0 1 1-7.8-7.8L13 2.4a3.7 3.7 0 1 1 5.2 5.2l-9.6 9.6a1.8 1.8 0 0 1-2.6-2.6l8.4-8.4',
  download: 'M12 3v12 M7 11l5 5 5-5 M4 16v4h16v-4',
  reply: 'M10 4 3 11l7 7v-4c5 0 8 1 11 5-1-8-4-10-11-11z',
  forward: 'm14 4 7 7-7 7v-4c-5 0-8 1-11 5 1-8 4-10 11-11z',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  expand: 'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5',
  shrink: 'M9 4v5H4 M20 9h-5V4 M15 20v-5h5 M4 15h5v5',
  close: 'M6 6l12 12 M6 18 18 6',
  dossier: 'M3 5h7l2 2h9v12H3z M3 10h18',
  appointment: 'M3 6h18v15H3z M3 10h18 M7 3v5 M17 3v5 M9 15h6 M12 12v6',
  history: 'M4 5v5h5 M4 10a8.3 8.3 0 1 1 1 7 M12 8v5l3 2',
  automatic: 'M11 19H3V5h18v6 M3 6l9 6 9-6 M14 17l3 3 5-6',
  accepted: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12l3 3 5-6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
  skipped: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12h8',
  warning: 'M12 3 2 21h20L12 3z M12 10v4 M12 17v.2',
};
export type IconName = keyof typeof paths;

export default function MailIcon({name, size = 18, filled = false}: {name: IconName; size?: number; filled?: boolean}) {
  return <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24"
    stroke="currentColor" fill={filled ? 'currentColor' : 'none'} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
