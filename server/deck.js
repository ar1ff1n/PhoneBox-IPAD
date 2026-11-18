'use strict';
// Shortcut deck: buttons defined in config.json ("deck"). The iPad only ever
// sends a button's index, so it can run nothing that isn't in that file.
//
//   { "label": "Downloads", "icon": "⬇️", "open": "%USERPROFILE%\\Downloads" }   file, folder, URL, ms-settings:…
//   { "label": "Lock PC",   "icon": "🔒", "run": "rundll32.exe", "args": ["user32.dll,LockWorkStation"] }
//   { "label": "Desktop",   "icon": "🖥", "keys": "win+d" }
//
// Optional "color": a CSS color for the tile.
const { spawn } = require('child_process');
const config = require('./config');
const { helper } = require('./media');

const DEFAULT_DECK = [
  { label: 'Show desktop', icon: '🖥', keys: 'win+d' },
  { label: 'File Explorer', icon: '📁', keys: 'win+e' },
  { label: 'Screenshot', icon: '✂️', keys: 'win+shift+s' },
  { label: 'Lock PC', icon: '🔒', run: 'rundll32.exe', args: ['user32.dll,LockWorkStation'] },
  { label: 'Task Manager', icon: '📊', keys: 'ctrl+shift+esc' },
  { label: 'Task view', icon: '🗂', keys: 'win+tab' },
  { label: 'Clipboard', icon: '📋', keys: 'win+v' },
  { label: 'Settings', icon: '⚙️', open: 'ms-settings:' },
  { label: 'Downloads', icon: '⬇️', open: '%USERPROFILE%\\Downloads' },
  { label: 'Calculator', icon: '🔢', run: 'calc.exe' },
  { label: 'Claude', icon: '✳️', open: 'https://claude.ai' },
  { label: 'YouTube', icon: '▶️', open: 'https://www.youtube.com' }
];

if (!Array.isArray(config.deck)) {
  config.deck = DEFAULT_DECK;
  config.save();
}

const VK = {
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, cmd: 0x5b,
  enter: 0x0d, return: 0x0d, esc: 0x1b, escape: 0x1b, tab: 0x09, space: 0x20, backspace: 0x08,
  delete: 0x2e, del: 0x2e, insert: 0x2d, home: 0x24, end: 0x23, pageup: 0x21, pgup: 0x21,
  pagedown: 0x22, pgdn: 0x22, left: 0x25, up: 0x26, right: 0x27, down: 0x28,
  printscreen: 0x2c, prtsc: 0x2c, capslock: 0x14,
  volumeup: 0xaf, volumedown: 0xae, volumemute: 0xad, mute: 0xad,
  playpause: 0xb3, next: 0xb0, prev: 0xb1, previous: 0xb1, stop: 0xb2,
  ',': 0xbc, '.': 0xbe, '-': 0xbd, '=': 0xbb, '/': 0xbf, ';': 0xba, '`': 0xc0,
  '[': 0xdb, ']': 0xdd, '\\': 0xdc, "'": 0xde
};

function parseKeys(combo) {
  const out = [];
  for (const raw of String(combo).toLowerCase().split('+')) {
    const k = raw.trim();
    if (!k) continue;
    if (VK[k] !== undefined) out.push(VK[k]);
    else if (/^[a-z0-9]$/.test(k)) out.push(k.toUpperCase().charCodeAt(0));
    else if (/^f([1-9]|1\d|2[0-4])$/.test(k)) out.push(0x6f + Number(k.slice(1)));
    else throw new Error('Unknown key "' + k + '" in "' + combo + '"');
  }
  if (!out.length) throw new Error('Empty key combo');
  return out;
}

const expand = (s) => String(s).replace(/%([^%]+)%/g, (m, name) => (process.env[name] !== undefined ? process.env[name] : m));

// Check the deck once at start-up so mistakes show in the console, not as dead buttons.
config.deck.forEach((b, i) => {
  try {
    if (b.keys) parseKeys(b.keys);
    else if (!b.open && !b.run) throw new Error('needs "open", "run" or "keys"');
  } catch (e) {
    console.error(`[deck] Button ${i + 1} (${b.label || 'no label'}): ${e.message}`);
  }
});

function launch(cmd, args) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false });
    } catch (e) { resolve({ ok: false, error: e.message }); return; }
    child.on('error', (e) => resolve({ ok: false, error: e.message }));
    child.on('spawn', () => { child.unref(); resolve({ ok: true }); });
  });
}

async function press(index) {
  const b = config.deck[index];
  if (!b) return { ok: false, error: 'No such button' };
  try {
    if (b.keys) {
      if (process.platform !== 'win32') return { ok: false, error: 'Key combos need Windows' };
      return await helper('keys ' + parseKeys(b.keys).join(','));
    }
    if (b.open) {
      const target = expand(b.open);
      if (process.platform === 'win32') return await launch('explorer.exe', [target]);
      return await launch(process.platform === 'darwin' ? 'open' : 'xdg-open', [target]);
    }
    if (b.run) return await launch(expand(b.run), (b.args || []).map(expand));
  } catch (e) {
    return { ok: false, error: e.message };
  }
  return { ok: false, error: 'Button has nothing to do' };
}

// What the iPad needs to draw the tiles; targets stay on the PC.
const list = () => config.deck.slice(0, 16).map((b) => ({ label: String(b.label || ''), icon: String(b.icon || ''), color: b.color || null }));

module.exports = { list, press, parseKeys };
