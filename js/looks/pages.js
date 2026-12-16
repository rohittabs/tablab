// The theme on the About page and the two minute tour (about.html, slides.html). These pages share their
// settings with the app: a theme chosen here is the one TabLab opens in, and the other way round.

import { ICONS } from '../ui/icons.js';

const KEY = 'tablab.prefs';
const FIXED = { stage: 'dark', retro: 'light' }; // Classic is the one with a choice of light or dark
const root = document.documentElement;
const $ = (sel) => document.querySelector(sel);
const prefersDark = matchMedia('(prefers-color-scheme: dark)');

let prefs = read();
let scenery = null;

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch (e) {
    return {};
  }
}

/** Keep a choice where the app keeps it, without touching the app's other settings. */
function choose(change) {
  prefs = { ...prefs, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), ...change }));
  } catch (e) {
    /* private mode or storage full: the choice still works for this visit */
  }
  apply();
}

function apply() {
  const look = Object.hasOwn(FIXED, prefs.look || '') ? prefs.look : 'classic';
  const theme = FIXED[look] || (['dark', 'light'].includes(prefs.theme) ? prefs.theme : prefersDark.matches ? 'dark' : 'light');
  const changed = root.dataset.look !== look;
  root.dataset.look = look;
  root.dataset.theme = theme;
  const btn = $('#btn-theme');
  btn.innerHTML = ICONS[theme === 'dark' ? 'sun' : 'moon'];
  btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  $(`input[name="look"][value="${look}"]`).checked = true;
  $('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--bg').trim();
  if (changed || !scenery) setTheScene(look);
}

/** What is behind the slides: the lights and the crowd of On Stage, or the rug of Retro. */
async function setTheScene(look) {
  if (scenery) scenery.remove();
  scenery = { remove() {} };
  if (look === 'classic') return;
  try {
    const { Scenery } = await import('./scenery.js');
    if (root.dataset.look !== look) return; // another theme was chosen in the meantime
    scenery.remove();
    scenery = new Scenery(look, $('#feed'));
  } catch (e) {
    /* the plain background of the theme is there already */
  }
}

/** redraw: called when the fonts and colours have changed. */
export function startTheme(redraw) {
  apply();
  $('#btn-theme').addEventListener('click', () => choose({ theme: root.dataset.theme === 'dark' ? 'light' : 'dark' }));
  for (const input of document.querySelectorAll('input[name="look"]')) {
    input.addEventListener('change', () => {
      choose({ look: input.value });
      redraw();
      if (document.fonts) document.fonts.ready.then(redraw);
    });
  }
  // Follow the system until light or dark is chosen, and follow the app when it is open in another tab.
  prefersDark.addEventListener('change', apply);
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    prefs = read();
    apply();
    redraw();
  });
}
