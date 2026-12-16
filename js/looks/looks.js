// The theme the player chose: Classic (the page as it is), On Stage or Retro. The last two add a view
// to play from, next to the tab itself. Their drawing code is loaded only when they are chosen.

import { ICONS } from '../ui/icons.js';
import { loadPrefs } from '../ui/storage.js';
import { PALETTES } from './palettes.js';

const $ = (sel) => document.querySelector(sel);

const LOOKS = {
  classic: { name: 'Classic' },
  stage: { name: 'On Stage', theme: 'dark', shades: 'Lights', load: () => import('./stage.js').then((m) => m.Stage) },
  retro: { name: 'Retro', theme: 'light', shades: 'Screen', load: () => import('./retro.js').then((m) => m.Retro) },
};

// What the keyboard does while the stage or the pedals are in view. Everything that changes notes waits
// for the tab to be in view, so nothing is edited by accident.
const KEYS = new Set([' ', 'Escape', '[', ']', '?', 'l', 'm', 'c', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
const MOD_KEYS = new Set(['s', 'o', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
const QUIET = new Set(['ArrowUp', 'ArrowDown', 'Tab', 'Shift', 'Control', 'Meta', 'Alt', 'CapsLock']);

export class Looks {
  /** app: what the themes may use of the player (see main.js) */
  constructor(app) {
    this.app = app;
    const { prefs } = app;
    prefs.colours = { stage: null, retro: null, ...(prefs.colours instanceof Object ? prefs.colours : {}) };
    this.root = $('#show');
    this.show = null;
    this._wire();
  }

  get name() {
    return document.documentElement.dataset.look;
  }

  /** True while the stage or the pedals are in view instead of the tab. */
  get showing() {
    return document.documentElement.dataset.view === 'show';
  }

  /** Change the theme. Classic keeps its own light and dark choice. */
  async set(name, { save = true } = {}) {
    const look = LOOKS[name] || LOOKS.classic;
    if (!LOOKS[name]) name = 'classic';
    const { prefs } = this.app;
    if (save) {
      prefs.look = name;
      this.app.savePrefs();
    }
    if (this.show) this.show.destroy();
    this.show = null;
    document.documentElement.dataset.look = name;
    this.app.themeColour(null);
    this.app.applyTheme(look.theme || prefs.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'), false);
    this.setView(name === 'classic' || prefs.view === 'write' ? 'write' : 'show', { save: false });
    if (!look.load) return;
    let Show;
    try {
      Show = await look.load();
    } catch (e) {
      this.app.toast(`${look.name} could not be loaded. Check your connection and try again.`);
      this.set('classic', { save: false });
      return;
    }
    if (this.name !== name || this.show) return; // another theme was chosen while this one loaded
    this.show = new Show(this.app, this.root);
    this.show.songChanged();
  }

  /** 'show' for the stage or the pedals, 'write' for the tab. */
  setView(view, { save = true } = {}) {
    if (this.name === 'classic') view = 'write';
    else if (save) {
      this.app.prefs.view = view;
      this.app.savePrefs();
    }
    document.documentElement.dataset.view = view;
    this.root.hidden = view !== 'show';
    const write = $('#btn-write');
    write.querySelector('.word').textContent = view === 'show' ? 'Write' : this.name === 'retro' ? 'Pedals' : 'Stage';
    write.querySelector('.ic').innerHTML = view === 'show' ? ICONS.pencil : ICONS.pedal;
    $('#btn-setlist .word').textContent = this.name === 'retro' ? 'Songs' : 'Set list';
    $('.skip-link').href = view === 'show' ? '#show' : '#score';
    this.app.viewChanged();
    if (this.show) this.show.update();
  }

  toggleView() {
    this.setView(this.showing ? 'write' : 'show');
  }

  songChanged() {
    if (this.show) this.show.songChanged();
  }

  /** The cursor moved, or playing, the loop, the speed or the metronome changed. */
  update() {
    if (this.show) this.show.update();
  }

  /** True when the key may go on to the player. Anything else is answered here. */
  allows(e) {
    if (e.altKey) return false;
    if (e.ctrlKey || e.metaKey) return MOD_KEYS.has(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    if (this.show && this.show.key && this.show.key(e)) return false;
    if (e.key === 'PageDown' || e.key === 'PageUp') { // what Bluetooth foot pedals send
      if (e.key === 'PageDown') this.app.play();
      else this.app.loop();
      return false;
    }
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === 'n' && e.shiftKey) return true;
    if (KEYS.has(key) && !(key === 'm' && e.shiftKey)) return true;
    if (!QUIET.has(key) && !/^F\d+$/.test(key)) this.app.toast('To change the notes, press Write (or the W key).');
    return false;
  }

  // ---------------------------------------------------------------- the picker

  open() {
    const dlg = $('#dlg-look');
    dlg.querySelector(`input[name="look"][value="${this.name}"]`).checked = true;
    this._shades();
    if (!dlg.open) dlg.showModal();
  }

  _wire() {
    $('#btn-look').addEventListener('click', () => this.open());
    $('#btn-write').addEventListener('click', () => this.app.write());
    const dlg = $('#dlg-look');
    dlg.addEventListener('change', (e) => {
      const { name, value } = e.target;
      const { prefs } = this.app;
      if (name === 'look') {
        this.set(value);
        this._shades();
      } else if (name === 'shade' && this.name === 'classic') {
        prefs.theme = value || null;
        this.set('classic');
      } else if (name === 'shade') {
        prefs.colours[this.name] = value || null;
        this.app.savePrefs();
        this.songChanged();
      }
    });
    dlg.addEventListener('close', () => this.app.focus());
    // A theme chosen on the About page or in another tab.
    const follow = () => {
      const { prefs } = this.app;
      const { look, theme } = loadPrefs(prefs);
      if (look === prefs.look && theme === prefs.theme) return;
      Object.assign(prefs, { look, theme });
      this.set(look, { save: false });
    };
    window.addEventListener('storage', (e) => e.key === 'tablab.prefs' && follow());
    window.addEventListener('pageshow', (e) => e.persisted && follow());
  }

  /** The second choice inside a theme: light or dark for Classic, the colours for the other two. */
  _shades() {
    const { name } = this;
    const { prefs } = this.app;
    const box = $('#look-shades');
    box.querySelector('legend').textContent = LOOKS[name].shades || 'Colours';
    const now = name === 'classic' ? prefs.theme : prefs.colours[name];
    const list = name === 'classic'
      ? [['', 'Same as this device'], ['light', 'Light', ['#ffffff', '#e4e4ef']], ['dark', 'Dark', ['#222532', '#0e0f15']]]
      : [['', 'The song picks'], ...Object.entries(PALETTES).map(([key, p]) => [key, p[name].name, name === 'retro' ? p.retro.lcd : p.stage.swatch])];
    const html = list.map(([value, text, colours]) => {
      const dot = colours ? `<i style="--a:${colours[0]};--b:${colours[1]}"></i>` : '<i class="any"></i>';
      return `<label class="shade"><input type="radio" name="shade" value="${value}"${value === (now || '') ? ' checked' : ''}><span>${dot}${text}</span></label>`;
    });
    box.querySelector('.shade-list').innerHTML = html.join('');
  }
}
