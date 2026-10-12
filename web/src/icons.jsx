const base = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const solid = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true };

const paths = {
  start: <><path d="M4 11l8-7 8 7" /><path d="M6 10v9h12v-9" /></>,
  settings: <><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></>,
  stats: <path d="M5 20v-8M12 20V5M19 20v-5" />,
  musik: <><path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></>,
  rdt: <><path d="M12 4v11M7.500 10.500L12 15l4.500-4.500" /><path d="M5 19.500h14" /></>,
  heart: <path d="M12 20s-7.500-4.600-7.500-10A4.300 4.300 0 0112 7.300 4.300 4.300 0 0119.500 10c0 5.400-7.500 10-7.500 10z" />,
  radio: <><circle cx="12" cy="12" r="2.200" /><path d="M7.800 16.200a6 6 0 010-8.400M16.200 7.800a6 6 0 010 8.400M5 19a10 10 0 010-14M19 5a10 10 0 010 14" /></>,
  lyrics: <><path d="M5 6h14M5 10.500h9M5 15h14M5 19.500h7" /></>,
  moon: <path d="M19.500 14.500A8 8 0 019.500 4.500a8 8 0 1010 10z" />,
  more: <><circle cx="5.500" cy="12" r="1.300" fill="currentColor" /><circle cx="12" cy="12" r="1.300" fill="currentColor" /><circle cx="18.500" cy="12" r="1.300" fill="currentColor" /></>,
  mute: <><path d="M4 10v4h3.500L12 18V6L7.500 10z" /><path d="M16 9.500l5 5M21 9.500l-5 5" /></>,
  theme: <><circle cx="12" cy="12" r="8.500" /><path d="M12 3.500a8.500 8.500 0 000 17z" fill="currentColor" stroke="none" /></>,
  link: <><path d="M10 14a4 4 0 005.700 0l3-3a4 4 0 00-5.700-5.700l-1 1" /><path d="M14 10a4 4 0 00-5.700 0l-3 3a4 4 0 005.700 5.700l1-1" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  back: <path d="M14 6l-6 6 6 6" />,
  queue: <><path d="M4 7h11M4 12h11M4 17h7" /><path d="M16 14.5v5l4-2.5z" fill="currentColor" stroke="none" /></>,
  shuffle: <><path d="M4 7h3c4 0 6 10 10 10h3M4 17h3c1.300 0 2.400-1 3.400-2.400M17 7h3M13.600 9.400C14.600 8 15.700 7 17 7" /><path d="M18 4.500L20.500 7 18 9.500M18 14.500l2.500 2.500-2.500 2.500" /></>,
  repeat: <><path d="M5 12V9a2 2 0 012-2h11M19 12v3a2 2 0 01-2 2H6" /><path d="M16 4.500L18.500 7 16 9.500M8 14.500L5.500 17 8 19.500" /></>,
  volume: <><path d="M4 10v4h3.500L12 18V6L7.500 10z" /><path d="M15.500 9a4 4 0 010 6M18 6.500a7.500 7.500 0 010 11" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  compass: <><circle cx="12" cy="12" r="8.500" /><path d="M15.500 8.500l-2 5-5 2 2-5z" /></>,
  album: <><circle cx="12" cy="12" r="8.500" /><circle cx="12" cy="12" r="2.500" /></>,
  artist: <><circle cx="12" cy="8.500" r="3.500" /><path d="M5 19.500c1-3.500 4-5 7-5s6 1.500 7 5" /></>,
  sidebar: <><rect x="3.500" y="5" width="17" height="14" rx="2.500" /><path d="M9.500 5v14" /></>,
};

const solids = {
  'heart-full': <path d="M12 20.500s-8-4.900-8-10.600A4.700 4.700 0 0112 7a4.700 4.700 0 018 2.900c0 5.700-8 10.600-8 10.600z" />,
  play: <path d="M7 4.500v15a1 1 0 001.500.900l12.500-7.500a1 1 0 000-1.800L8.500 3.600A1 1 0 007 4.500z" />,
  pause: <><rect x="5.500" y="4" width="4.500" height="16" rx="1.200" /><rect x="14" y="4" width="4.500" height="16" rx="1.200" /></>,
  next: <><path d="M5 5.500v13a1 1 0 001.600.800l8.400-6.500a1 1 0 000-1.600L6.600 4.700A1 1 0 005 5.500z" /><rect x="16.500" y="4.500" width="2.800" height="15" rx="1" /></>,
  previous: <><path d="M19 5.500v13a1 1 0 01-1.600.800L9 12.800a1 1 0 010-1.600l8.400-6.500a1 1 0 011.600.800z" /><rect x="4.700" y="4.500" width="2.800" height="15" rx="1" /></>,
};

export function Icon({ name, size = 20 }) {
  if (solids[name]) return <svg {...solid} width={size} height={size}>{solids[name]}</svg>;
  return <svg {...base} width={size} height={size}>{paths[name]}</svg>;
}
