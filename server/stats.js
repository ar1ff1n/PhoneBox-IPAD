'use strict';
// PC stats. CPU and RAM come from Node itself; on Windows, network, GPU and disks
// come from the long-lived PowerShell helper (media.js). systeminformation is only
// used on other systems, or once, because on Windows each of its calls starts a
// new PowerShell (about 1.3 s of CPU each).
const si = require('systeminformation');
const os = require('os');
const { helper } = require('./media');

const HISTORY = 60;
const r1 = (n) => (typeof n === 'number' && isFinite(n) ? Math.round(n * 10) / 10 : null);

const WIN = process.platform === 'win32';
const info = { host: os.hostname(), cpuName: '', os: '', cores: os.cpus().length };
const history = { cpu: [], ram: [], gpu: [], rx: [], tx: [] };
let gpu = null;
let disks = [];
let cpuTemp = null;
let tempMisses = 0;
let latest = null;
let tick = 0;
let gpuBusy = false;
let gpuName = '';

function push(arr, v) {
  arr.push(v);
  if (arr.length > HISTORY) arr.shift();
}

async function init() {
  if (WIN) {
    // Free on Windows: no PowerShell needed.
    info.cpuName = String((os.cpus()[0] || {}).model || '').replace(/\((R|TM)\)/g, '').replace(/ CPU| Processor/g, '').replace(/\s+/g, ' ').trim();
    info.os = `${os.version()} ${os.release()}`.trim();
    const g = await helper('gpuname', 20000);
    if (g.ok && g.name) gpuName = g.name.replace(/^NVIDIA |^AMD |^Intel\(R\) /, '');
    return;
  }
  try {
    const c = await si.cpu();
    info.cpuName = `${c.manufacturer} ${c.brand}`.replace(/\s+/g, ' ').trim();
    const o = await si.osInfo();
    info.os = `${o.distro} ${o.release}`.trim();
  } catch (e) { /* cosmetic only */ }
}

function pickGpu(controllers) {
  if (!controllers || !controllers.length) return null;
  const withLoad = controllers.filter((c) => typeof c.utilizationGpu === 'number');
  const list = withLoad.length ? withLoad : controllers;
  return list.slice().sort((a, b) => (b.vram || 0) - (a.vram || 0))[0];
}

function refreshGpu() {
  if (gpuBusy) return;
  if (WIN) {
    gpuBusy = true;
    helper('gpu').then((r) => {
      if (r.ok && r.load >= 0) gpu = { name: gpuName || 'GPU', load: r1(r.load), temp: null, memUsed: null, memTotal: null };
    }).then(() => { gpuBusy = false; });
    return;
  }
  gpuBusy = true;
  si.graphics()
    .then((g) => {
      const c = pickGpu(g.controllers);
      gpu = c ? {
        name: (c.model || c.name || 'GPU').replace(/^NVIDIA |^AMD |^Intel\(R\) /, ''),
        load: r1(c.utilizationGpu),
        temp: r1(c.temperatureGpu),
        memUsed: typeof c.memoryUsed === 'number' ? c.memoryUsed : null,
        memTotal: typeof c.memoryTotal === 'number' ? c.memoryTotal : (c.vram || null)
      } : null;
    })
    .catch(() => {})
    .then(() => { gpuBusy = false; });
}

function refreshDisks() {
  if (WIN) {
    helper('disks').then((r) => {
      if (!r.ok) return;
      disks = r.disks.map((d) => ({ mount: d[0], size: d[1], used: d[1] - d[2], pct: r1(100 * (d[1] - d[2]) / d[1]) })).slice(0, 6);
    });
    return;
  }
  si.fsSize().then((list) => {
    disks = list
      .filter((d) => d.size > 1e9)
      .map((d) => ({ mount: d.mount || d.fs, size: d.size, used: d.used, pct: r1(d.use) }))
      .slice(0, 6);
  }).catch(() => {});
}

function refreshTemp() {
  if (tempMisses >= 3) return; // most Windows PCs need admin/LHM; stop asking
  si.cpuTemperature().then((t) => {
    if (typeof t.main === 'number' && t.main > 0) { cpuTemp = r1(t.main); tempMisses = 0; }
    else tempMisses++;
  }).catch(() => { tempMisses++; });
}

// CPU load from os.cpus() tick deltas: instant on every OS, unlike
// systeminformation's currentLoad()/mem(), which shell out to WMI on Windows.
let prevCpu = null;
function cpuLoad() {
  const now = os.cpus().map((c) => {
    const t = c.times;
    return { idle: t.idle, total: t.user + t.nice + t.sys + t.irq + t.idle };
  });
  const prev = prevCpu || now;
  prevCpu = now;
  let idle = 0, total = 0;
  const cores = now.map((c, i) => {
    const di = c.idle - prev[i].idle, dt = c.total - prev[i].total;
    idle += di; total += dt;
    return dt > 0 ? Math.round(100 * (1 - di / dt)) : 0;
  });
  return { load: total > 0 ? 100 * (1 - idle / total) : 0, cores };
}

// Network rate from cumulative byte counters. On Windows these come from the
// PowerShell helper (.NET, instant); elsewhere systeminformation is fast enough.
let prevNet = null;
async function netRate() {
  let rx = 0, tx = 0, at = Date.now();
  if (process.platform === 'win32') {
    const r = await helper('net');
    if (!r.ok) return { rx: 0, tx: 0 };
    rx = r.rx; tx = r.tx;
  } else {
    const list = await si.networkStats('*').catch(() => []);
    for (const n of list) { if (!/^lo/.test(n.iface)) { rx += n.rx_bytes || 0; tx += n.tx_bytes || 0; } }
  }
  const prev = prevNet;
  prevNet = { rx, tx, at };
  if (!prev || at <= prev.at) return { rx: 0, tx: 0 };
  const sec = (at - prev.at) / 1000;
  return { rx: Math.max(0, (rx - prev.rx) / sec), tx: Math.max(0, (tx - prev.tx) / sec) };
}

async function sample() {
  const load = cpuLoad();
  const net = await netRate();
  const rx = net.rx, tx = net.tx;
  const total = os.totalmem();
  const ramUsed = total - os.freemem();
  const mem = { total };
  const ramPct = (ramUsed / total) * 100;

  if (tick % 2 === 0) refreshGpu();
  if (tick % 30 === 0) refreshDisks();
  if (tick % 15 === 0) refreshTemp();
  tick++;

  push(history.cpu, r1(load.load));
  push(history.ram, r1(ramPct));
  push(history.gpu, gpu ? gpu.load : null);
  push(history.rx, Math.round(rx));
  push(history.tx, Math.round(tx));

  latest = {
    host: info.host,
    cpuName: info.cpuName,
    os: info.os,
    uptime: Math.round(os.uptime()),
    cpu: { load: r1(load.load), cores: load.cores, temp: cpuTemp },
    ram: { used: ramUsed, total: mem.total, pct: r1(ramPct) },
    gpu,
    net: { rx: Math.round(rx), tx: Math.round(tx) },
    disks,
    history
  };
  return latest;
}

function start(onUpdate, isActive) {
  init();
  const loop = async () => {
    if (isActive()) {
      try { onUpdate(await sample()); } catch (e) { console.error('[stats]', e.message); }
    }
    setTimeout(loop, 1000);
  };
  loop();
}

module.exports = { start, get: () => latest };
