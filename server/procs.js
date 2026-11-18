'use strict';
// Top processes, grouped by name like Task Manager's app list. Sampled only
// while an iPad has the System page open (it sends a heartbeat), because
// listing every process every few seconds isn't free.
const os = require('os');
const { helper, supported } = require('./media');

// Ending these would crash or lock up Windows (or stop PadBox itself).
const PROTECTED = new Set(['system', 'idle', 'registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services',
  'lsass', 'lsaiso', 'svchost', 'dwm', 'fontdrvhost', 'memory compression', 'secure system', 'sihost',
  'ctfmon', 'explorer', 'conhost', 'runtimebroker', 'searchhost', 'startmenuexperiencehost', 'audiodg',
  'spoolsv', 'wudfhost', 'msmpeng', 'securityhealthservice', 'powershell']);

let watchedUntil = 0;
let prev = null;          // { at, cpu: Map(pid -> cpuMs) }
let latest = { available: supported, list: [] };
let byName = new Map();   // lower-case name -> [pids]

function watch() { watchedUntil = Date.now() + 15000; }

async function sample() {
  const r = await helper('procs');
  if (!r.ok || !Array.isArray(r.procs)) return null;
  const cores = os.cpus().length || 1;
  const cpuNow = new Map();
  const groups = new Map();
  byName = new Map();
  for (const [pid, name, cpuMs, mem] of r.procs) {
    if (pid === 0) continue;
    cpuNow.set(pid, cpuMs);
    const key = name.toLowerCase();
    (byName.get(key) || byName.set(key, []).get(key)).push(pid);
    let pct = 0;
    if (prev && prev.cpu.has(pid) && r.at > prev.at) {
      pct = Math.max(0, (cpuMs - prev.cpu.get(pid)) / ((r.at - prev.at) * cores) * 100);
    }
    const g = groups.get(key) || { name, cpu: 0, mem: 0, count: 0 };
    g.cpu += pct; g.mem += mem; g.count++;
    groups.set(key, g);
  }
  const first = !prev;
  prev = { at: r.at, cpu: cpuNow };
  if (first) return null; // CPU% needs two samples
  const list = Array.from(groups.values())
    .map((g) => ({
      name: g.name, cpu: Math.round(g.cpu * 10) / 10, mem: g.mem, count: g.count,
      protected: PROTECTED.has(g.name.toLowerCase())
    }))
    .sort((a, b) => (b.cpu - a.cpu) || (b.mem - a.mem))
    .slice(0, 10);
  latest = { available: true, list, at: Date.now() };
  return latest;
}

function start(onUpdate) {
  if (!supported) { onUpdate(latest); return; }
  const loop = async () => {
    if (Date.now() < watchedUntil) {
      try { const s = await sample(); if (s) onUpdate(s); } catch (e) { console.error('[procs]', e.message); }
    } else {
      prev = null; // stale baseline would give a bogus first reading
    }
    setTimeout(loop, 2500);
  };
  loop();
}

function end(name) {
  const key = String(name || '').toLowerCase();
  if (!key) return { ok: false, error: 'No process name' };
  if (PROTECTED.has(key)) return { ok: false, error: name + ' is a Windows process PadBox will not end' };
  const pids = (byName.get(key) || []).filter((pid) => pid !== process.pid && pid !== process.ppid);
  if (!pids.length) return { ok: false, error: name + ' is not running' };
  let ended = 0, failed = 0;
  for (const pid of pids) {
    try { process.kill(pid); ended++; } catch (e) { failed++; }
  }
  return ended ? { ok: true, ended, failed } : { ok: false, error: 'Access denied (it may need admin rights)' };
}

module.exports = { start, watch, end, get: () => latest };
