'use strict';
// Claude Code sessions, read from the local transcripts in ~/.claude/projects.
// Each transcript is append-only JSONL, so files are parsed incrementally from
// the last byte offset. Nothing here talks to the network.
const fs = require('fs');
const path = require('path');
const os = require('os');
const config = require('./config');

const ROOT = config.claude.dir || path.join(os.homedir(), '.claude', 'projects');
const files = new Map();
let latest = { available: false, sessions: [], today: null };

function dayKey(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

function newRec(file, dir) {
  return {
    file, dir, id: path.basename(file, '.jsonl'), offset: 0, rest: null,
    title: null, cwd: null, branch: null, model: null, started: null, lastTs: null, last: null,
    tokens: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 }, days: {},
    msgId: null, msgUsage: null, msgDay: null, mtime: 0
  };
}

function addUsage(rec, u, day, sign) {
  if (!u) return;
  const vals = {
    in: u.input_tokens || 0, out: u.output_tokens || 0,
    cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0
  };
  const bucket = rec.days[day] || (rec.days[day] = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, messages: 0 });
  for (const k of Object.keys(vals)) {
    rec.tokens[k] += sign * vals[k];
    bucket[k] += sign * vals[k];
  }
}

function toolDetail(block) {
  const i = block.input || {};
  const s = i.description || (i.file_path && path.basename(String(i.file_path))) ||
    i.pattern || i.url || i.query || i.prompt || '';
  return String(s).replace(/\s+/g, ' ').slice(0, 70);
}

function handle(rec, o) {
  if (o.type === 'custom-title' && o.customTitle) { rec.title = o.customTitle; return; }
  if (o.type === 'agent-name' && o.agentName && !rec.title) { rec.title = o.agentName; return; }
  if ((o.type !== 'user' && o.type !== 'assistant') || o.isSidechain || !o.message) return;
  const ts = Date.parse(o.timestamp) || null;
  if (o.cwd) rec.cwd = o.cwd;
  if (o.gitBranch && o.gitBranch !== 'HEAD') rec.branch = o.gitBranch;
  if (ts) { if (!rec.started) rec.started = ts; rec.lastTs = ts; }
  const m = o.message;
  const content = Array.isArray(m.content) ? m.content : [];

  if (o.type === 'user') {
    if (o.isMeta) return;
    rec.last = { role: 'user', toolResult: content.some((c) => c && c.type === 'tool_result'), ts };
    return;
  }

  if (m.model && m.model !== '<synthetic>') rec.model = m.model;
  let tool = null;
  for (const c of content) if (c && c.type === 'tool_use') tool = c;
  rec.last = {
    role: 'assistant', stop: m.stop_reason || null, ts,
    // "mcp__server__tool_name" reads better as just "tool_name".
    tool: tool ? String(tool.name).replace(/^mcp__.+?__/, '') : (rec.last && rec.last.role === 'assistant' ? rec.last.tool : null),
    detail: tool ? toolDetail(tool) : (rec.last && rec.last.role === 'assistant' ? rec.last.detail : '')
  };
  // One API message is written as several lines sharing an id; count its usage once,
  // replacing the earlier (partial) figures with the latest ones.
  const day = dayKey(ts || Date.now());
  if (m.id && m.id === rec.msgId) {
    addUsage(rec, rec.msgUsage, rec.msgDay, -1);
  } else {
    (rec.days[day] || (rec.days[day] = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, messages: 0 })).messages++;
  }
  rec.msgId = m.id || null;
  rec.msgUsage = m.usage || null;
  rec.msgDay = day;
  addUsage(rec, m.usage, day, 1);
}

const WANTED = ['"type":"user"', '"type":"assistant"', '"type":"custom-title"', '"type":"agent-name"'];

function readNew(rec, size) {
  const fd = fs.openSync(rec.file, 'r');
  try {
    while (rec.offset < size) {
      const len = Math.min(size - rec.offset, 16 * 1024 * 1024);
      let chunk = Buffer.alloc(len);
      fs.readSync(fd, chunk, 0, len, rec.offset);
      rec.offset += len;
      if (rec.rest) { chunk = Buffer.concat([rec.rest, chunk]); rec.rest = null; }
      const lastNl = chunk.lastIndexOf(0x0a);
      if (lastNl < 0) { rec.rest = chunk; continue; }
      if (lastNl < chunk.length - 1) rec.rest = chunk.subarray(lastNl + 1);
      const text = chunk.toString('utf8', 0, lastNl);
      for (const line of text.split('\n')) {
        if (!line || !WANTED.some((w) => line.indexOf(w) >= 0)) continue;
        try { handle(rec, JSON.parse(line)); } catch (e) { /* partial or foreign line */ }
      }
    }
  } finally {
    fs.closeSync(fd);
  }
}

function status(rec, now) {
  const age = now - rec.mtime;
  const l = rec.last;
  if (!l) return 'idle';
  if (l.role === 'assistant') {
    if (l.stop === 'end_turn' || l.stop === 'stop_sequence' || l.stop === 'max_tokens') {
      return age < 30 * 60 * 1000 ? 'yourturn' : 'idle';
    }
    if (l.stop === 'tool_use') {
      if (age < 90 * 1000) return 'working';
      return age < 30 * 60 * 1000 ? 'waiting' : 'idle'; // probably a permission prompt
    }
    return age < 90 * 1000 ? 'working' : 'idle';
  }
  return age < 3 * 60 * 1000 ? 'thinking' : 'idle';
}

function prettyModel(id) {
  if (!id) return '';
  const parts = String(id).replace(/^claude-/, '').split('-').filter((p) => !/^\d{8}$/.test(p));
  if (!parts.length) return id;
  const name = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
  const ver = parts.slice(1).filter((p) => /^\d+$/.test(p)).join('.');
  return ver ? name + ' ' + ver : name;
}

function scan() {
  let dirs;
  try { dirs = fs.readdirSync(ROOT, { withFileTypes: true }); } catch (e) {
    latest = { available: false, sessions: [], today: null };
    return latest;
  }
  const now = Date.now();
  const cutoff = now - config.claude.windowHours * 3600 * 1000;
  const seen = new Set();
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const dir = path.join(ROOT, d.name);
    let names;
    try { names = fs.readdirSync(dir); } catch (e) { continue; }
    for (const name of names) {
      if (!name.endsWith('.jsonl')) continue;
      const file = path.join(dir, name);
      let st;
      try { st = fs.statSync(file); } catch (e) { continue; }
      if (st.mtimeMs < cutoff) continue;
      seen.add(file);
      let rec = files.get(file);
      if (!rec || st.size < rec.offset) { rec = newRec(file, d.name); files.set(file, rec); }
      rec.mtime = st.mtimeMs;
      if (st.size > rec.offset) {
        try { readNew(rec, st.size); } catch (e) { console.error('[claude]', e.message); }
      }
    }
  }
  for (const key of files.keys()) if (!seen.has(key)) files.delete(key);

  const today = dayKey(now);
  const totals = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, messages: 0, sessions: 0 };
  const list = [];
  for (const rec of files.values()) {
    if (!rec.last) continue;
    const t = rec.days[today];
    if (t) {
      totals.sessions++;
      for (const k of ['in', 'out', 'cacheRead', 'cacheWrite', 'messages']) totals[k] += t[k];
    }
    const st = status(rec, now);
    list.push({
      id: rec.id,
      title: rec.title || (rec.cwd ? path.basename(rec.cwd) : rec.dir),
      project: rec.cwd ? path.basename(rec.cwd) : rec.dir,
      branch: rec.branch,
      model: prettyModel(rec.model),
      status: st,
      tool: rec.last.role === 'assistant' ? rec.last.tool : null,
      detail: rec.last.role === 'assistant' ? rec.last.detail : '',
      lastActivity: rec.mtime,
      started: rec.started,
      tokens: rec.tokens
    });
  }
  const rank = { working: 0, thinking: 0, waiting: 1, yourturn: 2, idle: 3 };
  list.sort((a, b) => (rank[a.status] - rank[b.status]) || (b.lastActivity - a.lastActivity));
  latest = {
    available: true,
    now,
    active: list.filter((s) => s.status !== 'idle').length,
    sessions: list.slice(0, config.claude.maxSessions),
    today: totals
  };
  return latest;
}

function start(onUpdate, isActive) {
  const loop = () => {
    if (isActive() || !latest.available) {
      try { onUpdate(scan()); } catch (e) { console.error('[claude]', e.message); }
    }
    setTimeout(loop, 3000);
  };
  loop();
}

function titleFor(sessionId) {
  for (const rec of files.values()) {
    if (rec.id === sessionId) return rec.title || (rec.cwd ? path.basename(rec.cwd) : null);
  }
  return null;
}

module.exports = { start, get: () => latest, scan, prettyModel, titleFor };
