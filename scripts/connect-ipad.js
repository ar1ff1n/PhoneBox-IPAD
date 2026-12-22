'use strict';
// "Connect iPad": what the desktop shortcut runs (npm run connect).
// Turns on this PC's Wi-Fi hotspot, shows what to type on the iPad, and starts
// PadBox in this window, or, if PadBox is already running, tells it the hotspot is on.
const http = require('http');
const path = require('path');

process.chdir(path.join(__dirname, '..'));
const config = require('../server/config');
const hotspot = require('../server/hotspot');

const panelUrl = `http://${hotspot.IP}:${config.port}/?t=${config.token}`;

function line(s) { console.log(s === undefined ? '' : '  ' + s); }

function call(method, p) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: config.port, path: p, method, headers: { 'x-token': config.token }, timeout: 50000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(body); } catch (e) { /* not json */ } resolve({ status: res.statusCode, body: j }); });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.end();
  });
}

function waitForKey(seconds) {
  line(`This window closes in ${seconds} seconds (or press any key).`);
  const done = () => process.exit(0);
  setTimeout(done, seconds * 1000);
  if (process.stdin.isTTY) { process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.once('data', done); }
}

function showJoin(r) {
  line();
  line(`Hotspot is ON:  ${r.ssid}`);
  if (r.password) line(`Password:       ${r.password}`);
  line();
  line('On the iPad:');
  line(`  1. Settings > Wi-Fi > join "${r.ssid}"${r.password ? ' with the password above' : ''}.`);
  line(`  2. Open the PadBox icon, or go to ${panelUrl}`);
  line('     (first time: Share > Add to Home Screen, and the iPad will reconnect by itself from then on)');
  line();
}

async function main() {
  console.log('');
  line('PadBox: Connect iPad');
  line('Turning on the hotspot…');

  if (!hotspot.supported) { line('The hotspot needs Windows 10 or 11.'); return waitForKey(30); }

  const running = await call('GET', '/api/state');
  if (running && running.status === 200) {
    // PadBox is already running: let it switch the hotspot so it keeps it on.
    const r = await call('POST', '/api/hotspot/on');
    if (!r || !r.body || !r.body.ok) {
      line('Could not turn the hotspot on: ' + ((r && r.body && r.body.error) || 'PadBox did not answer.'));
      return waitForKey(60);
    }
    showJoin(await hotspot.run('status', { secret: true }));
    line('PadBox is already running in another window.');
    return waitForKey(90);
  }
  if (running) {
    line(`Port ${config.port} is used by something that is not this PadBox. Close it, or set "port" in config.json.`);
    return waitForKey(60);
  }

  const r = await hotspot.run('on', { secret: true });
  if (!r.ok) {
    line(r.error || 'Could not turn the hotspot on.');
    line('PadBox will still start, on your normal Wi-Fi.');
  } else {
    showJoin(r);
  }
  line('Starting PadBox. Keep this window open; close it to stop PadBox.');
  if (r.ok) process.env.PADBOX_HOTSPOT = 'wanted';
  require('../server/index');
}

main();
