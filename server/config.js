'use strict';
// Loads config.json from the project root, filling in defaults and creating a
// pairing token on first run. The token is what keeps other devices on your
// Wi-Fi from reading your PC's data or changing its volume.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, '..', 'config.json');

const DEFAULTS = {
  port: 8765,
  host: '0.0.0.0',
  token: '',
  weather: { city: '', lat: null, lon: null, units: 'metric' },
  claude: { dir: '', windowHours: 24, maxSessions: 8, prompts: true, promptTimeoutSec: 120, notifyFinished: true },
  hotspot: { autoStart: false }
};

function genToken() {
  // No look-alike characters: it gets typed on the iPad once.
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (const b of crypto.randomBytes(8)) s += alphabet[b % alphabet.length];
  return s;
}

let cfg = {};
if (fs.existsSync(FILE)) {
  try {
    cfg = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    console.error(`config.json is not valid JSON (${e.message}). Fix or delete it, then restart.`);
    process.exit(1);
  }
}

for (const [key, value] of Object.entries(DEFAULTS)) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    cfg[key] = Object.assign({}, value, cfg[key] || {});
  } else if (cfg[key] === undefined) {
    cfg[key] = value;
  }
}

if (process.env.PORT) cfg.port = Number(process.env.PORT);

function save() {
  fs.writeFileSync(FILE, JSON.stringify(cfg, null, 2) + '\n');
}

let created = false;
if (!cfg.token) {
  cfg.token = genToken();
  created = true;
  save();
}

Object.defineProperty(cfg, 'save', { value: save, enumerable: false });
Object.defineProperty(cfg, 'firstRun', { value: created, enumerable: false });

module.exports = cfg;
