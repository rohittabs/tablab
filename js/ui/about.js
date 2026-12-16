// The About window, and installing TabLab as an app. Browsers with their own install question hand it
// over in an event; on an iPhone, iPad or Safari on a Mac the steps are by hand.

const $ = (sel) => document.querySelector(sel);

let question = null; // the browser's install question, kept until the button is pressed

const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function howToInstall() {
  const offline = 'TabLab works with no internet after the first visit.';
  if (installed()) return `You are using the app. ${offline}`;
  if (question) return `${offline} Install it to open TabLab from its own icon, in its own window.`;
  const ua = navigator.userAgent;
  const safari = /safari/i.test(ua) && !/chrome|chromium|crios|fxios|edg|android/i.test(ua);
  if (/iphone|ipad|ipod/i.test(ua) || (safari && navigator.maxTouchPoints > 1)) return `${offline} To give it its own icon, press Share in Safari, then Add to Home Screen.`;
  if (safari) return `${offline} To give it its own window, choose File, then Add to Dock.`;
  return `${offline} To give it its own icon, look for Install or Add to Home Screen in your browser's menu.`;
}

function refresh() {
  $('#install-how').textContent = howToInstall();
  $('#btn-install').hidden = !question;
}

/** focus: called when a window closes. open: how to open the windows that need filling first, by id. */
export function initAbout({ focus, open }) {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // ask from the About window, not in the middle of a song
    question = e;
    refresh();
  });
  window.addEventListener('appinstalled', () => {
    question = null;
    refresh();
  });
  $('#btn-install').addEventListener('click', async () => {
    const q = question;
    question = null;
    await q.prompt();
    refresh();
  });
  const show = (id) => {
    if (open[id]) open[id]();
    else $(`#${id}`).showModal();
  };
  $('#btn-about').addEventListener('click', () => show('dlg-about'));
  $('#dlg-about').addEventListener('close', focus);
  // Buttons inside one window that lead to another.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open]');
    if (!btn) return;
    btn.closest('dialog').close();
    show(btn.dataset.open);
  });
  refresh();
}
