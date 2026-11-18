'use strict';
// Adds or removes PadBox's Claude Code PermissionRequest hook in ~/.claude/settings.json.
//
//   node scripts/claude-hook.js install     (npm run hook:install)
//   node scripts/claude-hook.js uninstall   (npm run hook:uninstall)
//   node scripts/claude-hook.js status
//
// The hook pipes each permission request to PadBox on 127.0.0.1 and prints the
// iPad's answer. If PadBox isn't running, no iPad is connected, or nobody answers,
// it prints nothing and Claude Code asks in the terminal as usual.
// A backup of the previous file is kept as settings.json.padbox.bak.
const fs = require('fs');
const path = require('path');
const os = require('os');
const config = require('../server/config');

const SETTINGS = path.join(os.homedir(), '.claude', 'settings.json');
const ENDPOINT = '/api/hooks/claude/permission';

const command = () =>
  `${process.platform === 'win32' ? 'curl.exe' : 'curl'} -s --max-time ${config.claude.promptTimeoutSec + 10} ` +
  `-X POST http://127.0.0.1:${config.port}${ENDPOINT} -H "Content-Type: application/json" --data-binary @-`;

const isOurs = (h) => h && typeof h.command === 'string' && h.command.indexOf(ENDPOINT) >= 0;

function load() {
  if (!fs.existsSync(SETTINGS)) return {};
  const text = fs.readFileSync(SETTINGS, 'utf8');
  try {
    const obj = JSON.parse(text);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('not a JSON object');
    return obj;
  } catch (e) {
    console.error(`Could not read ${SETTINGS}: ${e.message}. Nothing was changed.`);
    process.exit(1);
  }
}

function installed(settings) {
  const groups = settings.hooks && settings.hooks.PermissionRequest;
  return Array.isArray(groups) && groups.some((g) => g && Array.isArray(g.hooks) && g.hooks.some(isOurs));
}

function write(settings) {
  if (fs.existsSync(SETTINGS)) fs.copyFileSync(SETTINGS, SETTINGS + '.padbox.bak');
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  fs.writeFileSync(SETTINGS + '.tmp', JSON.stringify(settings, null, 2) + '\n');
  fs.renameSync(SETTINGS + '.tmp', SETTINGS);
}

function configure(install) {
  const settings = load();
  const hooks = settings.hooks && typeof settings.hooks === 'object' ? settings.hooks : {};
  let groups = Array.isArray(hooks.PermissionRequest) ? hooks.PermissionRequest : [];
  // Drop any earlier PadBox entry (e.g. an old port), and groups left empty.
  groups = groups
    .map((g) => (g && Array.isArray(g.hooks) ? Object.assign({}, g, { hooks: g.hooks.filter((h) => !isOurs(h)) }) : g))
    .filter((g) => !(g && Array.isArray(g.hooks) && g.hooks.length === 0));
  if (install) {
    groups.push({
      matcher: '*',
      hooks: [{ type: 'command', command: command(), timeout: config.claude.promptTimeoutSec + 15 }]
    });
  }
  if (groups.length) hooks.PermissionRequest = groups; else delete hooks.PermissionRequest;
  if (Object.keys(hooks).length) settings.hooks = hooks; else delete settings.hooks;
  write(settings);
}

const action = process.argv[2];
if (action === 'install') {
  configure(true);
  console.log(`Installed the PadBox permission hook in ${SETTINGS}`);
  console.log('Claude Code permission prompts now also appear on the iPad while PadBox is running.');
  console.log('Restart running Claude Code sessions to pick it up. Undo with: npm run hook:uninstall');
} else if (action === 'uninstall') {
  configure(false);
  console.log(`Removed the PadBox permission hook from ${SETTINGS}`);
} else if (action === 'status') {
  console.log(installed(load()) ? 'PadBox permission hook: installed' : 'PadBox permission hook: not installed');
} else {
  console.log('Usage: node scripts/claude-hook.js install | uninstall | status');
  process.exit(1);
}
