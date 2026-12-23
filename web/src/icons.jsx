const base = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const solid = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true };

const paths = {
  start: <><path d="M4 11l8-7 8 7" /><path d="M6 10v9h12v-9" /></>,
  settings: <><circle cx="12" cy="12" r="6.200" /><circle cx="12" cy="12" r="2.300" /><path d="M12 3v2.800M12 18.200V21M3 12h2.800M18.200 12H21M5.600 5.600l2 2M16.400 16.400l2 2M18.400 5.600l-2 2M7.600 16.400l-2 2" /></>,
  stats: <path d="M5 20v-8M12 20V5M19 20v-5" />,
  musik: <><path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></>,
  rdt: <><path d="M12 4v11M7.500 10.500L12 15l4.500-4.500" /><path d="M5 19.500h14" /></>,
  heart: <path d="M12 20s-7.500-4.600-7.500-10A4.300 4.300 0 0112 7.300 4.300 4.300 0 0119.500 10c0 5.400-7.500 10-7.500 10z" />,
  radio: <><circle cx="12" cy="12" r="2.200" /><path d="M7.800 16.200a6 6 0 010-8.400M16.200 7.800a6 6 0 010 8.400M5 19a10 10 0 010-14M19 5a10 10 0 010 14" /></>,
  lyrics: <><path d="M5 6h14M5 10.500h9M5 15h14M5 19.500h7" /></>,
  folder: <path d="M3.500 7.500a2 2 0 012-2h4l2 2h7a2 2 0 012 2v8a2 2 0 01-2 2h-13a2 2 0 01-2-2z" />,
  moon: <path d="M19.500 14.500A8 8 0 019.500 4.500a8 8 0 1010 10z" />,
  more: <><circle cx="5.500" cy="12" r="1.300" fill="currentColor" /><circle cx="12" cy="12" r="1.300" fill="currentColor" /><circle cx="18.500" cy="12" r="1.300" fill="currentColor" /></>,
  mute: <><path d="M4 10v4h3.500L12 18V6L7.500 10z" /><path d="M16 9.500l5 5M21 9.500l-5 5" /></>,
  theme: <><circle cx="12" cy="12" r="8.500" /><path d="M12 3.500a8.500 8.500 0 000 17z" fill="currentColor" stroke="none" /></>,
  link: <><path d="M10 14a4 4 0 005.700 0l3-3a4 4 0 00-5.700-5.700l-1 1" /><path d="M14 10a4 4 0 00-5.700 0l-3 3a4 4 0 005.700 5.700l1-1" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></>,
  back: <path d="M14 6l-6 6 6 6" />,
  // Fensterknöpfe der Desktop-App (TitleBar.jsx): klein und fein, damit sie so leicht wirken wie der Pfeil;
  // dünnerer Strich in desktop.css (.win-btns), weil gerade Linien sonst dicker aussehen als die schrägen des Pfeils
  'win-min': <path d="M8 12h8" />,
  'win-max': <rect x="8.250" y="8.250" width="7.500" height="7.500" rx="1" />,
  'win-restore': <><rect x="7.500" y="9.500" width="7" height="7" rx="1" /><path d="M10 7.500h5.500a1 1 0 011 1V14" /></>,
  'win-close': <path d="M8.250 8.250l7.500 7.500M15.750 8.250l-7.500 7.500" />,
  'chevron-down': <path d="M6 9.500l6 6 6-6" />,
  'chevron-up': <path d="M6 14.500l6-6 6 6" />,
  devices: <><rect x="3" y="5" width="12.500" height="9" rx="1.500" /><path d="M6 18h6M9.200 14v4" /><rect x="16.500" y="9.500" width="4.500" height="9.500" rx="1.200" /></>,
  computer: <><rect x="3.500" y="5" width="17" height="11" rx="1.800" /><path d="M8.500 19.500h7M12 16v3.500" /></>,
  phone: <><rect x="7.500" y="3.500" width="9" height="17" rx="2" /><path d="M11 17.500h2" /></>,
  tablet: <><rect x="4.500" y="3.500" width="15" height="17" rx="2" /><path d="M11 17.500h2" /></>,
  queue: <><path d="M4 7h11M4 12h11M4 17h7" /><path d="M16 14.5v5l4-2.5z" fill="currentColor" stroke="none" /></>,
  shuffle: <><path d="M4 7h3c4 0 6 10 10 10h3M4 17h3c1.300 0 2.400-1 3.400-2.400M17 7h3M13.600 9.400C14.600 8 15.700 7 17 7" /><path d="M18 4.500L20.500 7 18 9.500M18 14.500l2.500 2.500-2.500 2.500" /></>,
  repeat: <><path d="M5 12V9a2 2 0 012-2h11M19 12v3a2 2 0 01-2 2H6" /><path d="M16 4.500L18.500 7 16 9.500M8 14.500L5.500 17 8 19.500" /></>,
  volume: <><path d="M4 10v4h3.500L12 18V6L7.500 10z" /><path d="M15.500 9a4 4 0 010 6M18 6.500a7.500 7.500 0 010 11" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  compass: <><circle cx="12" cy="12" r="8.500" /><path d="M15.500 8.500l-2 5-5 2 2-5z" /></>,
  album: <><circle cx="12" cy="12" r="8.500" /><circle cx="12" cy="12" r="2.500" /></>,
  artist: <><circle cx="12" cy="8.500" r="3.500" /><path d="M5 19.500c1-3.500 4-5 7-5s6 1.500 7 5" /></>,
  tag: <><path d="M4 12.500V5a1 1 0 011-1h7.500l7 7a1 1 0 010 1.400l-6.100 6.100a1 1 0 01-1.400 0z" /><circle cx="8.500" cy="8.500" r="1.400" /></>,
  stream: <path d="M5 9c4.500-1.600 9.500-1.600 14 0M6.500 13c3.500-1.200 7.500-1.200 11 0M8 17c2.600-.800 5.400-.800 8 0" />,
  filter: <path d="M4 5.500h16l-6.200 7.300v5.400l-3.600 1.800v-7.200z" />,
  sort: <><path d="M8 5v14M4.500 15.500L8 19l3.500-3.500" /><path d="M16 19V5M12.500 8.500L16 5l3.500 3.500" /></>,
  // Sortieren am Handy: ein Strich mit je einer Spitze darüber und darunter
  'sort-line': <><path d="M3.500 12h17" /><path d="M8.500 7.500L12 4l3.500 3.500M8.500 16.500L12 20l3.500-3.500" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  check: <path d="M5 12.500l4.500 4.500L19 7.500" />,
  menu: <path d="M4.500 7h15M4.500 12h15M4.500 17h15" />,
  friends: <><circle cx="9" cy="8.500" r="3.200" /><path d="M3 19.500c.8-3.300 3-4.800 6-4.800s5.200 1.500 6 4.800" /><circle cx="17" cy="9.500" r="2.500" /><path d="M16.500 14.600c2.600.1 4.200 1.500 4.800 4.400" /></>,
  send: <path d="M4 12l16-7-6 15-2.500-6.500z" />,
  clock: <><circle cx="12" cy="12" r="8.500" /><path d="M12 7.500V12l3 2" /></>,
  list: <path d="M9 6.500h11M9 12h11M9 17.500h11M4.500 6.500h.010M4.500 12h.010M4.500 17.500h.010" />,
  compact: <path d="M5 7h14M5 12h14M5 17h14" />,
  grid: <><rect x="4" y="4" width="6.500" height="6.500" rx="1.500" /><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.500" /><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.500" /><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.500" /></>,
  sidebar: <><rect x="3.500" y="5" width="17" height="14" rx="2.500" /><path d="M9.500 5v14" /></>,
  video: <><rect x="3" y="6" width="18" height="12" rx="2.500" /><path d="M10 9.300v5.400l4.500-2.700z" fill="currentColor" stroke="none" /></>,
  now: <><rect x="3.500" y="5" width="17" height="14" rx="2.500" /><path d="M14.500 5v14" /><path d="M7 9.200v5.600l4.300-2.800z" fill="currentColor" stroke="none" /></>,
  download: <><circle cx="12" cy="12" r="8.500" /><path d="M12 7.500v8M8.500 12.500L12 16l3.500-3.500" /></>,
  offline: <><path d="M3 9.500a13 13 0 0118 0M6 12.800a8.500 8.500 0 0112 0M9.200 16a4 4 0 015.600 0" /><path d="M4 4l16 16" /></>,
};

const solids = {
  pin: <path d="M15.200 2.800l6 6-1.900 1.300-1.300-.300-3.600 3.600.400 4.300-1.800 1.800-4.200-4.200-5 5-1.300.300.300-1.300 5-5-4.200-4.200L5.400 8.300l4.300.400 3.600-3.600-.300-1.300z" />,
  'heart-full': <path d="M12 20.500s-8-4.900-8-10.600A4.700 4.700 0 0112 7a4.700 4.700 0 018 2.900c0 5.700-8 10.600-8 10.600z" />,
  play: <path d="M6 4.500v15a1 1 0 001.500.900l12.500-7.500a1 1 0 000-1.800L7.500 3.600A1 1 0 006 4.500z" />,
  pause: <><rect x="5.500" y="4" width="4.500" height="16" rx="1.200" /><rect x="14" y="4" width="4.500" height="16" rx="1.200" /></>,
  next: <><path d="M5 5.500v13a1 1 0 001.600.800l8.400-6.500a1 1 0 000-1.600L6.600 4.700A1 1 0 005 5.500z" /><rect x="16.500" y="4.500" width="2.800" height="15" rx="1" /></>,
  previous: <><path d="M19 5.500v13a1 1 0 01-1.600.800L9 12.800a1 1 0 010-1.600l8.400-6.500a1 1 0 011.600.800z" /><rect x="4.700" y="4.500" width="2.800" height="15" rx="1" /></>,
  // Heruntergeladen: volle Scheibe mit ausgespartem Pfeil
  downloaded: <path fillRule="evenodd" d="M12 2a10 10 0 110 20 10 10 0 010-20zm-.9 5.300v6.300l-2.600-2.600-1.300 1.300L12 17.100l4.800-4.800-1.300-1.300-2.600 2.600V7.300z" />,
};

export function Icon({ name, size = 20 }) {
  if (solids[name]) return <svg {...solid} width={size} height={size}>{solids[name]}</svg>;
  return <svg {...base} width={size} height={size}>{paths[name]}</svg>;
}
