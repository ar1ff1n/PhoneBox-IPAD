'use strict';
// Notes and checklist, stored on the PC in data/notes.json so they survive
// iPad reloads and show the same on every paired screen.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'notes.json');

let data = { text: '', checklist: [], rev: 0 };
try { data = Object.assign(data, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { /* first run */ }

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(FILE + '.tmp', JSON.stringify(data, null, 2));
      fs.renameSync(FILE + '.tmp', FILE);
    } catch (e) { console.error('[notes]', e.message); }
  }, 500);
}

function setText(text) {
  data.text = String(text == null ? '' : text).slice(0, 20000);
  data.rev++;
  save();
  return data;
}

function setChecklist(items) {
  if (!Array.isArray(items)) return data;
  data.checklist = items.slice(0, 100).map((it) => ({
    id: typeof it.id === 'string' && /^[a-z0-9]{1,16}$/.test(it.id) ? it.id : crypto.randomBytes(4).toString('hex'),
    text: String(it.text || '').slice(0, 200),
    done: !!it.done
  })).filter((it) => it.text.trim());
  data.rev++;
  save();
  return data;
}

process.on('exit', () => {
  if (saveTimer) {
    try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(data, null, 2)); } catch (e) { /* best effort */ }
  }
});

module.exports = { get: () => data, setText, setChecklist };
