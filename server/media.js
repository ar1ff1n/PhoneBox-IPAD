'use strict';
// Now Playing + volume, through one long-lived PowerShell helper (helper.ps1).
// Commands are answered strictly in order, so a FIFO of pending promises is
// enough; if the helper ever stalls it is killed and restarted.
const { spawn } = require('child_process');
const crypto = require('crypto');
const path = require('path');

const HELPER = path.join(__dirname, 'helper.ps1');
const supported = process.platform === 'win32';

let ps = null;
let buf = '';
let queue = [];
let latest = { available: supported, media: null, volume: null, artKey: null };
let art = null; // { key, type, data: Buffer }
let artFor = null;
let wake = null;

function stopHelper() {
  if (ps) { try { ps.kill(); } catch (e) { /* already gone */ } }
}

function ensure() {
  if (ps || !supported) return;
  ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', HELPER],
    { windowsHide: true });
  buf = '';
  ps.stdout.setEncoding('utf8');
  ps.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let r;
      try { r = JSON.parse(line); } catch (e) { r = { ok: false, error: 'bad helper output' }; }
      if (r.ready) { eco(); continue; }
      const q = queue.shift();
      if (q) { clearTimeout(q.timer); q.resolve(r); }
    }
  });
  ps.stderr.on('data', (d) => {
    const msg = String(d).trim();
    if (msg) console.error('[media helper]', msg.split('\n')[0]);
  });
  ps.on('exit', () => {
    ps = null;
    queue.splice(0).forEach((q) => { clearTimeout(q.timer); q.resolve({ ok: false, error: 'helper exited' }); });
  });
}

// Efficiency mode (below-normal priority + EcoQoS) for the agent and the helper:
// PadBox should never compete with what you are doing on the PC.
function eco() {
  if (process.env.PADBOX_NO_ECO) return;
  const pids = [process.pid];
  if (ps && ps.pid) pids.push(ps.pid);
  for (const pid of pids) {
    queue.push({ resolve: () => {}, timer: null });
    ps.stdin.write('eco ' + pid + '\n');
  }
}

function cmd(line, timeout) {
  ensure();
  if (!ps) return Promise.resolve({ ok: false, error: 'unsupported' });
  return new Promise((resolve) => {
    const q = { resolve };
    // The first command also pays for PowerShell start-up and Add-Type.
    q.timer = setTimeout(() => {
      resolve({ ok: false, error: 'timeout' });
      stopHelper(); // keep the FIFO honest: never let a late reply pair with the next command
    }, timeout || (queue.length === 0 && !latest.volume ? 20000 : 6000));
    queue.push(q);
    ps.stdin.write(line + '\n');
  });
}

function trackKey(m) {
  return m ? [m.app, m.title, m.artist, m.album].join('\u0001') : null;
}

async function refreshArt(m) {
  const key = trackKey(m);
  if (key === artFor) return;
  artFor = key;
  art = null;
  if (!m || !m.hasArt) return;
  const r = await cmd('art');
  if (r.ok && r.art && artFor === key) {
    const data = Buffer.from(r.art, 'base64');
    const type = data[0] === 0x89 ? 'image/png' : 'image/jpeg';
    art = { key: crypto.createHash('sha1').update(data).digest('hex').slice(0, 12), type, data };
  }
}

async function poll() {
  const r = await cmd('state');
  if (!r.ok) return latest;
  const m = r.media;
  if (m) {
    // Extrapolate the position to "now" on the PC so the iPad's clock never matters.
    if (m.status === 'Playing' && m.updatedAt > 0 && m.durationMs > 0) {
      m.positionMs = Math.min(m.durationMs, m.positionMs + Math.max(0, Date.now() - m.updatedAt));
    }
    delete m.updatedAt;
    if (!m.title && !m.artist) r.media = null;
  }
  await refreshArt(r.media);
  latest = { available: true, media: r.media, volume: r.volume, artKey: art ? art.key : null };
  return latest;
}

function start(onUpdate, isActive) {
  if (!supported) { onUpdate(latest); return; }
  const loop = async () => {
    if (isActive()) {
      try { onUpdate(await poll()); } catch (e) { console.error('[media]', e.message); }
    }
    wake = null;
    // Every second while something plays (track changes show up quickly); every 3 s
    // otherwise. Controls on the panel wake the loop at once either way.
    const playing = latest.media && latest.media.status === 'Playing';
    const t = setTimeout(loop, playing ? 1000 : 3000);
    wake = () => { clearTimeout(t); wake = null; loop(); };
  };
  loop();
  process.on('exit', stopHelper);
}

async function action(name, arg) {
  let r;
  if (name === 'playpause' || name === 'next' || name === 'prev' || name === 'mute') r = await cmd(name);
  else if (name === 'volume') {
    const v = Math.max(0, Math.min(1, Number(arg)));
    if (!isFinite(v)) return { ok: false, error: 'bad level' };
    r = await cmd('setvol ' + v.toFixed(3));
  } else return { ok: false, error: 'unknown action' };
  // Refresh right away instead of waiting for the next tick; skip/pause takes a moment to land.
  setTimeout(() => { if (wake) wake(); }, name === 'volume' || name === 'mute' ? 0 : 350);
  return r;
}

module.exports = { start, action, get: () => latest, art: () => art, stop: stopHelper, helper: cmd, supported };
