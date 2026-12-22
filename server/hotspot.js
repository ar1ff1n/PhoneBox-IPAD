'use strict';
// Windows Mobile Hotspot, so the iPad can join this PC directly instead of going
// through a router. The PC is always 192.168.137.1 on its own hotspot, which gives
// the iPad a fixed address to bookmark. Status checks go through the long-lived
// helper (media.js); switching on or off, which is rare, runs hotspot.ps1 once.
const { execFile } = require('child_process');
const path = require('path');
const media = require('./media');

const SCRIPT = path.join(__dirname, 'hotspot.ps1');
const supported = process.platform === 'win32';
const IP = '192.168.137.1';

let latest = { available: supported, on: false, state: supported ? 'Unknown' : 'Unsupported', ip: IP };
let onChange = () => {};
let busy = null;
// Set when PadBox turns the hotspot on. Windows switches an empty hotspot off after a
// few minutes, which would strand a sleeping iPad, so PadBox turns it back on, unless
// it went off while devices were connected, which means someone switched it off.
let wanted = false;
let lastClients = 0;

function run(command, opts) {
  if (!supported) return Promise.resolve({ ok: false, available: false, error: 'Mobile hotspot needs Windows.' });
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, command];
  if (opts && opts.secret) args.push('-Secret');
  return new Promise((resolve) => {
    execFile('powershell.exe', args, { windowsHide: true, timeout: 45000 }, (err, stdout) => {
      const line = String(stdout || '').trim().split(/\r?\n/).pop();
      try { resolve(JSON.parse(line)); } catch (e) {
        resolve({ ok: false, available: true, error: err && err.killed ? 'Windows took too long to answer.' : 'Could not read the hotspot state.' });
      }
    });
  });
}

function publish(r) {
  if (r.ok) {
    latest = { available: true, on: r.on, state: r.state, ssid: r.ssid, clients: r.clients, max: r.max, shared: r.shared, ip: IP };
  } else if (r.available === false) {
    latest = { available: false, on: false, state: 'Unavailable', error: r.error, ip: IP };
  }
  onChange(Object.assign({}, latest, { busy: !!busy }));
}

function refresh() {
  if (busy) return busy;
  return media.helper('hotspot', 10000).then((r) => {
    if (busy) return r; // a switch started meanwhile; its result wins
    publish(r);
    if (r.ok && r.state === 'Off' && wanted) {
      if (lastClients > 0) wanted = false;
      else { console.log('[hotspot] Windows switched the idle hotspot off; turning it back on'); set(true); }
    }
    if (r.ok) lastClients = r.clients;
    return r;
  });
}

// on / off. One at a time: Windows takes a few seconds to switch.
function set(on) {
  if (busy) return Promise.resolve({ ok: false, error: 'The hotspot is already switching.' });
  busy = run(on ? 'on' : 'off');
  publish({ ok: false });
  return busy.then((r) => {
    busy = null;
    if (r.ok) { wanted = on; lastClients = r.clients; }
    publish(r);
    if (r.ok) console.log(`[hotspot] ${r.on ? 'on' : 'off'} (${r.ssid})`);
    else console.error('[hotspot]', r.error);
    return r;
  });
}

// opts.autoStart: turn it on now. opts.wanted: it was just turned on for PadBox (Connect iPad).
function start(update, isActive, opts) {
  onChange = update;
  if (!supported) { publish({ ok: false, available: false, error: 'Mobile hotspot needs Windows.' }); return; }
  if (opts && opts.wanted) wanted = true;
  if (opts && opts.autoStart) set(true);
  else refresh();
  // It can also be switched in Windows Settings, so look again now and then.
  setInterval(() => { if (wanted || isActive()) refresh(); }, 30000);
}

module.exports = { start, set, refresh, run, get: () => latest, IP, supported };
