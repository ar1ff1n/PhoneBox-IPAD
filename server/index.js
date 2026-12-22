'use strict';
// PadBox agent: serves the iPad panel over your LAN and streams live data to it.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const config = require('./config');
const stats = require('./stats');
const media = require('./media');
const weather = require('./weather');
const claude = require('./claude');
const deck = require('./deck');
const procs = require('./procs');
const notes = require('./notes');
const approvals = require('./approvals');
const hotspot = require('./hotspot');
const pkg = require('../package.json');

const PAGES = ['home', 'deck', 'desk', 'system', 'claude'];

const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8'
};

// ---------------------------------------------------------------- state & SSE
// Kept state: sent in full to every new panel. Transient events (notify, goto) are not kept.
const state = { stats: null, media: null, weather: null, claude: null, procs: null, deck: null, notes: null, approvals: [], hotspot: null };
const clients = new Set();
let lastRequest = 0;

// Sample the PC only while an iPad is actually watching (or just polled).
const isActive = () => clients.size > 0 || Date.now() - lastRequest < 30000;

function send(res, event, data) {
  res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
}

function broadcast(kind, data) {
  for (const res of clients) send(res, kind, data);
}

function update(kind) {
  return (data) => {
    state[kind] = data;
    broadcast(kind, data);
  };
}

let notifySeq = 0;
function notify(n) {
  const msg = {
    id: ++notifySeq,
    title: String(n.title || '').slice(0, 120),
    text: String(n.text || n.message || '').slice(0, 500),
    level: ['info', 'success', 'warning', 'error'].indexOf(n.level) >= 0 ? n.level : 'info',
    sound: n.sound !== false
  };
  if (!msg.title && !msg.text) return null;
  broadcast('notify', msg);
  return msg;
}

function buildId() {
  const h = crypto.createHash('sha1');
  for (const f of fs.readdirSync(PUBLIC).sort()) {
    try { h.update(f + fs.statSync(path.join(PUBLIC, f)).mtimeMs); } catch (e) { /* ignore */ }
  }
  return h.digest('hex').slice(0, 10);
}
let build = buildId();
const hello = () => ({ build, version: pkg.version, notifyFinished: config.claude.notifyFinished !== false });
setInterval(() => {
  const b = buildId();
  if (b !== build) { build = b; for (const res of clients) send(res, 'hello', hello()); }
}, 3000);

setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 15000);

// ---------------------------------------------------------------- auth
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function tokenOk(t) {
  if (!t) return false;
  const a = Buffer.from(String(t));
  const b = Buffer.from(config.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function authed(req, url) {
  return tokenOk(url.searchParams.get('t')) || tokenOk(req.headers['x-token']) || tokenOk(cookies(req).padbox);
}

function isLoopback(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

// ---------------------------------------------------------------- helpers
function json(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store' });
  res.end(body);
}

function readRaw(req, limit) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { req.destroy(); resolve(null); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(null));
  });
}

async function readBody(req, limit) {
  const raw = await readRaw(req, limit || 4096);
  try { return JSON.parse(raw || '{}') || {}; } catch (e) { return {}; }
}

// Claude Code's PermissionRequest hook (see scripts/claude-hook.js). Local only.
async function claudeHook(req, res) {
  const noDecision = () => { if (!res.writableEnded) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(''); } };
  if (!isLoopback(req)) return json(res, 403, { error: 'local only' });
  const input = await readBody(req, 2 * 1024 * 1024);
  // No iPad watching, prompts turned off, or a question rather than a permission: let the terminal handle it.
  if (!config.claude.prompts || !input.tool_name || input.tool_name === 'AskUserQuestion' || clients.size === 0) return noDecision();
  const info = approvals.describe(input, claude.titleFor(String(input.session_id || '')));
  const timeout = Math.min(3600, Math.max(10, config.claude.promptTimeoutSec)) * 1000;
  const decision = await approvals.ask(info, timeout, res);
  if (!decision) return noDecision();
  json(res, 200, {
    hookSpecificOutput: {
      hookEventName: 'PermissionRequest',
      decision: decision === 'allow' ? { behavior: 'allow' } : { behavior: 'deny', message: 'Denied from the PadBox panel on the iPad.' }
    }
  });
}

function serveStatic(req, res, url) {
  let rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    const headers = {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      // Old Safari caches aggressively; always revalidate so updates show up.
      'Cache-Control': /\.png$/.test(file) ? 'max-age=86400' : 'no-cache'
    };
    if (rel === 'index.html' && tokenOk(url.searchParams.get('t'))) {
      headers['Set-Cookie'] = 'padbox=' + config.token + '; Path=/; Max-Age=315360000; HttpOnly';
    }
    res.writeHead(200, headers);
    res.end(data);
  });
}

// ---------------------------------------------------------------- routes
async function route(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (!p.startsWith('/api/')) return serveStatic(req, res, url);
  if (p === '/api/hooks/claude/permission' && req.method === 'POST') return claudeHook(req, res);

  // Webhooks: scripts on this PC may call them without the token; other devices need it.
  const hook = p === '/api/notify' || /^\/api\/goto\/[a-z]+$/.test(p);
  if (!authed(req, url) && !(hook && isLoopback(req))) return json(res, 401, { error: 'not paired' });

  if (p === '/api/notify' && req.method === 'POST') {
    const raw = await readRaw(req, 8192);
    let body;
    try { body = JSON.parse(raw); } catch (e) { body = null; }
    if (!body || typeof body !== 'object') body = { text: String(raw || '').trim() };
    const msg = notify(body);
    return msg ? json(res, 200, { ok: true, panels: clients.size }) : json(res, 400, { error: 'empty notification' });
  }
  if (hook && req.method === 'POST') {
    const name = p.slice('/api/goto/'.length);
    if (PAGES.indexOf(name) < 0) return json(res, 404, { error: 'pages: ' + PAGES.join(', ') });
    broadcast('goto', { page: name });
    return json(res, 200, { ok: true, panels: clients.size });
  }

  lastRequest = Date.now();

  if (p === '/api/stream' && req.method === 'GET') {
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive'
    });
    // 2 KB of padding: some older WebKit builds buffer the first chunk of a stream.
    res.write(':' + ' '.repeat(2048) + '\nretry: 3000\n\n');
    send(res, 'hello', hello());
    for (const k of Object.keys(state)) if (state[k]) send(res, k, state[k]);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (p === '/api/state' && req.method === 'GET') {
    return json(res, 200, Object.assign({ hello: hello() }, state));
  }

  if (p === '/api/art' && req.method === 'GET') {
    const a = media.art();
    if (!a) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': a.type, 'Cache-Control': 'max-age=3600' });
    res.end(a.data);
    return;
  }

  const m = p.match(/^\/api\/media\/(playpause|next|prev|mute|volume)$/);
  if (m && req.method === 'POST') {
    const body = await readBody(req);
    return json(res, 200, await media.action(m[1], body.level));
  }

  const d = p.match(/^\/api\/deck\/(\d+)$/);
  if (d && req.method === 'POST') {
    const r = await deck.press(Number(d[1]));
    if (!r.ok) console.error('[deck]', r.error);
    return json(res, 200, r);
  }

  if (p === '/api/procs/watch' && req.method === 'POST') {
    procs.watch();
    return json(res, 200, { ok: true });
  }
  if (p === '/api/procs/end' && req.method === 'POST') {
    const body = await readBody(req);
    const r = procs.end(body.name);
    console.log('[procs] end', body.name, '->', r.ok ? `${r.ended} ended` : r.error);
    return json(res, 200, r);
  }

  if (p === '/api/notes' && req.method === 'POST') {
    const body = await readBody(req, 64 * 1024);
    update('notes')(Object.assign({}, notes.setText(body.text)));
    return json(res, 200, { ok: true });
  }
  if (p === '/api/checklist' && req.method === 'POST') {
    const body = await readBody(req, 64 * 1024);
    update('notes')(Object.assign({}, notes.setChecklist(body.items)));
    return json(res, 200, { ok: true });
  }

  const a = p.match(/^\/api\/approvals\/([a-f0-9]+)$/);
  if (a && req.method === 'POST') {
    const body = await readBody(req);
    return json(res, 200, { ok: approvals.answer(a[1], body.decision) });
  }

  const hs = p.match(/^\/api\/hotspot\/(on|off)$/);
  if (hs && req.method === 'POST') {
    const r = await hotspot.set(hs[1] === 'on');
    return json(res, 200, r.ok ? { ok: true, on: r.on, ssid: r.ssid } : { ok: false, error: r.error });
  }

  if (p === '/api/weather/city' && req.method === 'POST') {
    const body = await readBody(req);
    return json(res, 200, await weather.setCity(body.city));
  }

  json(res, 404, { error: 'unknown endpoint' });
}

// ---------------------------------------------------------------- start
const server = http.createServer((req, res) => {
  route(req, res).catch((e) => {
    console.error('[http]', e);
    if (!res.headersSent) json(res, 500, { error: 'internal error' });
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${config.port} is in use. Is PadBox already running? Set "port" in config.json to change it.`);
  else console.error(e);
  process.exit(1);
});

server.listen(config.port, config.host, () => {
  // Virtual adapters (VMware, Hyper-V/WSL, VirtualBox, Docker) are unreachable from the iPad.
  const VIRTUAL = /vmware|virtualbox|vethernet|hyper-v|wsl|docker|loopback|vbox/i;
  const real = [], virtual = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      (VIRTUAL.test(name) ? virtual : real).push({ name, ip: a.address });
    }
  }
  const url = (ip) => `http://${ip}:${config.port}/?t=${config.token}`;
  console.log('');
  console.log(`  PadBox ${pkg.version} is running.`);
  console.log('');
  console.log('  On the iPad, open Safari and go to:');
  for (const a of real) console.log(`      ${url(a.ip)}    (${a.ip === hotspot.IP ? "this PC's hotspot" : a.name})`);
  if (!real.length) console.log(`      ${url('<this-pc-ip>')}`);
  if (virtual.length) console.log(`  Virtual adapters, usually not reachable: ${virtual.map((a) => a.ip).join(', ')}`);
  console.log('');
  console.log('  Then tap Share > Add to Home Screen for a full-screen panel.');
  if (config.firstRun) console.log('  A pairing token was created in config.json. Keep it private.');
  if (!config.weather.city && typeof config.weather.lat !== 'number') {
    console.log('  Weather: tap the weather card on the iPad to set your city.');
  }
  console.log('');
});

stats.start(update('stats'), isActive);
media.start(update('media'), isActive);
weather.start(update('weather'));
claude.start(update('claude'), isActive);
procs.start(update('procs'));
state.deck = deck.list();
state.notes = Object.assign({}, notes.get());
approvals.setOnChange(update('approvals'));

// Mobile hotspot. Announce the fixed address whenever it comes on.
let hotspotWasOn = null;
hotspot.start((h) => {
  update('hotspot')(h);
  if (h.on && hotspotWasOn !== true) {
    console.log(`  Hotspot "${h.ssid}" is on. iPad address: http://${hotspot.IP}:${config.port}/?t=${config.token}`);
  }
  if (!h.busy && h.state !== 'Unknown') hotspotWasOn = !!h.on;
}, isActive, { autoStart: config.hotspot.autoStart, wanted: process.env.PADBOX_HOTSPOT === 'wanted' });

function shutdown() { media.stop(); process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
