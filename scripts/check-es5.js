'use strict';
// Guards the iPad 4 target: every file in public/ must parse as ES5, and must
// not lean on newer built-ins that iOS 10 Safari lacks or handles badly.
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const PUBLIC = path.join(__dirname, '..', 'public');
const RISKY = [
  [/\bfetch\s*\(/, 'fetch() (use XMLHttpRequest)'],
  [/\.includes\s*\(/, 'Array/String.includes'],
  [/\.padStart\s*\(|\.padEnd\s*\(/, 'String.padStart/padEnd'],
  [/Object\.(assign|entries|values)\s*\(/, 'Object.assign/entries/values'],
  [/Array\.from\s*\(/, 'Array.from'],
  [/\.find(Index)?\s*\(/, 'Array.find/findIndex'],
  [/\bawait\b|\basync\s+function/, 'async/await'],
  [/\.closest\s*\(/, 'Element.closest (iOS 9+, but avoid)']
];

let failed = false;
for (const name of fs.readdirSync(PUBLIC)) {
  if (!name.endsWith('.js')) continue;
  const src = fs.readFileSync(path.join(PUBLIC, name), 'utf8');
  try {
    acorn.parse(src, { ecmaVersion: 5, sourceType: 'script' });
  } catch (e) {
    console.error(`${name}: not ES5 — ${e.message}`);
    failed = true;
    continue;
  }
  src.split('\n').forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '');
    for (const [re, what] of RISKY) {
      if (re.test(code)) { console.error(`${name}:${i + 1}: uses ${what}`); failed = true; }
    }
  });
  if (!failed) console.log(`${name}: ES5 OK`);
}
process.exit(failed ? 1 : 0);
