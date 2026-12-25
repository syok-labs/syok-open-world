/* The app frame (pure data and rules, no DOM): the routes, the sidebar lists, the breadcrumb of each route, the remembered
   sidebar state and the small own line icons. The browser layer (site/editor/frame.js) only draws this. */

export const DEFAULT_ROUTE = 'scene-builder';
export const ROUTES = Object.freeze(['scene-builder', 'view-maker', 'layout-builder', 'picture-maker', 'lighting', 'mesh-maker', 'splat-viewer', 'film-editor', 'library', 'templates', 'activity', 'connectors', 'settings', 'developer']);
export const DEV_PAGES = Object.freeze(['quickstart', 'docs', 'api-keys', 'operations', 'playground']);
export const SIDEBAR_NAME = 'frame:sidebar';
export const MOTION_NAME = 'frame:motion';

const item = (route, label, icon) => Object.freeze({ route, label, icon });
export const TOOLS = Object.freeze([
  item('view-maker', 'View Maker', 'viewfinder'),
  item('layout-builder', 'Layout Builder', 'chisel'),
  item('picture-maker', 'Picture Maker', 'darkroom'),
  item('lighting', 'Lighting', 'relight'),
  item('scene-builder', 'Scene Builder', 'scene'),
  item('mesh-maker', 'Mesh Maker', 'mesh'),
  item('splat-viewer', 'Splat Viewer', 'lens'),
  item('film-editor', 'Film Editor', 'film'),
]);
export const WORKSPACE = Object.freeze([item('library', 'Library', 'library'), item('templates', 'Templates', 'templates'), item('activity', 'Activity', 'activity'), item('connectors', 'Connectors', 'plug')]);
const dev = (sub, label, icon) => Object.freeze({ route: 'developer', sub, label, icon });
export const DEV_MAIN = Object.freeze([dev('quickstart', 'Quickstart', 'bolt'), dev('docs', 'Docs', 'doc')]);
export const DEV_RESOURCES = Object.freeze([dev('api-keys', 'API keys', 'key'), dev('operations', 'Operations', 'ops'), dev('playground', 'Playground', 'playg')]);

/* What an address means. Returns { route, sub } for "#/..." addresses, share links and the empty address, and null for any
   other fragment (the current route then stays as it is). An unknown name after "#/" is the default route. */
export function parseRoute(hash) {
  const h = typeof hash === 'string' ? hash : '';
  if (h === '' || h === '#' || h.startsWith('#world=')) return { route: DEFAULT_ROUTE, sub: '' };
  if (!h.startsWith('#/')) return null;
  const [name, sub = ''] = h.slice(2).split(/[/?]/);
  if (!ROUTES.includes(name)) return { route: DEFAULT_ROUTE, sub: '' };
  if (name === 'developer') return { route: name, sub: DEV_PAGES.includes(sub) ? sub : DEV_PAGES[0] };
  return { route: name, sub: /^[a-z-]{1,30}$/.test(sub) ? sub : '' };
}
export function routeHash(route, sub = '') {
  const r = ROUTES.includes(route) ? route : DEFAULT_ROUTE;
  return '#/' + r + (sub ? '/' + sub : '');
}
export const modeOf = (route) => (route === 'developer' ? 'developer' : 'studio');
export const isTool = (route) => TOOLS.some((t) => t.route === route);
export const entryOf = (route, sub = '') => (route === 'developer' ? [...DEV_MAIN, ...DEV_RESOURCES].find((d) => d.sub === sub) ?? DEV_MAIN[0] : [...TOOLS, ...WORKSPACE].find((t) => t.route === route) ?? null);

/* The breadcrumb of a route. `kind` is "tool" (tool name, then the session or world name, and the links Tutorial, Share, Help)
   or "page" (only the page name, and only Help). */
export function crumbsFor(route, sub = '') {
  if (route === 'settings') return { kind: 'page', parent: { label: 'Personal workspace', icon: 'user' }, label: 'Settings', icon: 'gear', menu: false };
  const e = entryOf(route, sub);
  if (route === 'developer') return { kind: 'page', parent: null, label: e.label, icon: e.icon, menu: true };
  if (!isTool(route)) return { kind: 'page', parent: null, label: e.label, icon: e.icon, menu: false };
  return { kind: 'tool', parent: null, label: e.label, icon: e.icon, menu: true, session: { 'layout-builder': 'Unsaved scene', 'film-editor': 'My film' }[route] ?? 'Untitled session' };
}

export const sidebarCollapsed = (stored) => stored === 'collapsed';
export const sidebarText = (collapsed) => (collapsed ? 'collapsed' : 'open');
export const motionPaused = (stored) => stored === 'paused';
export const motionText = (paused) => (paused ? 'paused' : 'playing');

const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
/* Own line icons, path data for a 24 x 24 box. */
export const ICONS = Object.freeze({
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  folder: 'M3 7h7l2 2h9v10H3z',
  chev: 'M6 9l6 6 6-6',
  viewfinder: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4' + circle(12, 12, 3),
  chisel: 'M14 4l6 6-9 9H5v-6zM12 6l6 6',
  darkroom: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4' + circle(9, 9, 1.5),
  relight: circle(12, 12, 4) + 'M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  scene: 'M3 19l6-10 4 6 3-4 5 8z',
  mesh: 'M12 3l9 16H3zM12 3v16M7.5 11h9',
  lens: circle(12, 12, 8) + circle(12, 12, 3),
  library: 'M5 4v16M9 4v16M13 5h6v14h-6z',
  activity: circle(12, 12, 8) + 'M12 8v4l3 2',
  templates: 'M4 4h16v6H4zM4 14h7v6H4zM13 14h7v6h-7z',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 01-12 0zM12 17v4',
  key: circle(8, 15, 4) + 'M11 12l9-9M16 7l3 3',
  sideL: 'M3 5h18v14H3zM9 5v14',
  sideR: 'M3 5h18v14H3zM15 5v14',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  viewport: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  nav: circle(12, 12, 8) + 'M15 9l-2 4-4 2 2-4z',
  gizmo: 'M12 13V4M12 13l8 4M12 13l-8 4M10 6l2-2 2 2',
  split: 'M3 5h18v14H3zM12 3v18',
  eyeoff: 'M3 3l18 18M10 6a9 9 0 0112 6 9 9 0 01-2 3M6 8c-2 1-4 4-4 4s4 7 10 7c1 0 3 0 4-1',
  tree: 'M5 5h14M9 12h10M13 19h6',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9' + circle(15, 7, 2) + circle(9, 17, 2),
  up: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  down: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  help: circle(12, 12, 9) + 'M9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.5M12 17v.5',
  play: 'M8 5l11 7-11 7z',
  pause: 'M8 5v14M16 5v14',
  plus: 'M12 5v14M5 12h14',
  share: circle(6, 12, 2.5) + circle(18, 6, 2.5) + circle(18, 18, 2.5) + 'M8 11l8-4M8 13l8 4',
  box: 'M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10',
  layers: 'M12 4l9 5-9 5-9-5zM3 14l9 5 9-5',
  playg: 'M4 6h16v12H4zM8 10l3 2-3 2M13 14h3',
  film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4',
  home: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6',
  send: 'M4 12h14M13 6l6 6-6 6',
  target: circle(12, 12, 8) + circle(12, 12, 2),
  cast: 'M3 7h12v10H3zM15 11l6-3v8l-6-3',
  record: circle(12, 12, 3.5) + circle(12, 12, 9),
  sound: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 010 6',
  camera: 'M3 8h4l2-3h6l2 3h4v11H3z' + circle(12, 13, 3.5),
  bolt: 'M13 3L5 13h6l-1 8 8-10h-6z',
  doc: 'M6 3h9l4 4v14H6zM9 9h6M9 13h6M9 17h4',
  ops: circle(6, 6, 2) + circle(6, 18, 2) + circle(18, 12, 2) + 'M6 8v8M8 6h4a4 4 0 014 4',
  user: circle(12, 8, 4) + 'M4 21c0-5 4-7 8-7s8 2 8 7',
  gear: circle(12, 12, 3) + circle(12, 12, 8) + 'M12 2v2M12 20v2M2 12h2M20 12h2',
  card: 'M3 6h18v12H3zM3 10h18M7 15h4',
  chart: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  pulse: 'M3 12h4l3-7 4 14 3-7h4',
  signout: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  check: 'M5 12l5 5 9-10',
  close: 'M6 6l12 12M18 6L6 18',
  text: 'M5 6h14M12 6v13M9 19h6',
});
