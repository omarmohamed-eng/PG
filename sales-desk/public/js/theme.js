import { S } from './core.js';
export const THEMES = { warm: ['دافي', '#fffdfa', '#f7f2ea'], white: ['أبيض', '#ffffff', '#f5f5f4'], sand: ['رملي', '#f6efe4', '#ece2d2'], mint: ['أخضر هادي', '#f7faf8', '#eaf1ec'], dark: ['غامق دافي', '#191513', '#231e1b'], night: ['ليلي', '#14171c', '#1c2027'] };
export const ACCENTS = ['#c94a14', '#1d7a4c', '#2f5fc4', '#7a3fa0', '#1d7480', '#b0305c', '#8a6414', '#4a4f5c'];
/** Puts the person's own look on the page. */
export function theme(p = S.user?.prefs || {}) {
  const r = document.documentElement, d = r.dataset, t = p.theme === 'auto' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'warm') : THEMES[p.theme] ? p.theme : 'warm', dark = t === 'dark' || t === 'night', a = ACCENTS.includes(p.accent) ? p.accent : ACCENTS[0];
  d.theme = t; dark ? (d.dark = '1') : delete d.dark; d.size = p.size || 'm'; d.density = p.density || 'normal'; d.photos = p.photos || 'on';
  r.style.setProperty('--acc', a); r.style.setProperty('--acc2', dark ? `color-mix(in srgb,${a} 45%,#fff)` : `color-mix(in srgb,${a} 80%,#000)`); r.style.setProperty('--tint', `color-mix(in srgb,${a} ${dark ? 16 : 8}%,${THEMES[t][1]})`);
  document.querySelector('meta[name=theme-color]').content = THEMES[t][1];
}
