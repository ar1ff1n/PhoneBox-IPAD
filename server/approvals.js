'use strict';
// Claude Code permission prompts answered from the iPad.
//
// Claude Code runs our PermissionRequest hook (installed by scripts/claude-hook.js),
// which POSTs the request here and waits. We hold the HTTP request open until
// the iPad answers, the prompt times out, or Claude Code gives up (for example
// because you answered in the terminal). "No decision" makes Claude Code ask in
// the terminal as usual, so nothing is ever approved by default.
const crypto = require('crypto');
const path = require('path');

const pending = new Map();
let onChange = () => {};

function list() {
  const now = Date.now();
  return Array.from(pending.values()).map((p) => Object.assign({}, p.info, { remainingMs: Math.max(0, p.expires - now) }));
}

const TITLES = {
  Bash: 'Run a command', PowerShell: 'Run a command', Edit: 'Edit a file', MultiEdit: 'Edit a file',
  Write: 'Write a file', Read: 'Read a file', NotebookEdit: 'Edit a notebook',
  WebFetch: 'Fetch a web page', WebSearch: 'Search the web', Glob: 'Find files', Grep: 'Search files',
  Task: 'Start a subagent', Agent: 'Start a subagent', Skill: 'Use a skill'
};

function describe(input, sessionTitle) {
  const tool = String(input.tool_name || 'a tool');
  const ti = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool);
  const title = TITLES[tool] || (mcp ? 'Use ' + mcp[2].replace(/_/g, ' ') + ' (' + mcp[1].replace(/_/g, ' ') + ')' : 'Use ' + tool);
  let detail = ti.command || ti.file_path || ti.notebook_path || ti.url || ti.query || ti.pattern || ti.prompt || '';
  if (!detail) { try { detail = JSON.stringify(ti); } catch (e) { detail = ''; } if (detail === '{}') detail = ''; }
  const cwd = String(input.cwd || '');
  return {
    tool,
    title,
    detail: String(detail).slice(0, 800),
    description: ti.description ? String(ti.description).slice(0, 200) : '',
    project: sessionTitle || path.basename(cwd.replace(/[\\/]+$/, '')) || 'Claude Code'
  };
}

// Resolves to 'allow', 'deny' or null (no decision).
function ask(info, timeoutMs, res) {
  return new Promise((resolve) => {
    const id = crypto.randomBytes(6).toString('hex');
    const p = { info: Object.assign({ id, timeoutMs }, info), expires: Date.now() + timeoutMs };
    const done = (decision) => {
      if (!pending.has(id)) return;
      clearTimeout(p.timer);
      pending.delete(id);
      onChange(list());
      resolve(decision);
    };
    p.done = done;
    p.timer = setTimeout(() => done(null), timeoutMs);
    pending.set(id, p);
    // The hook process went away (answered in the terminal, Esc, timeout on Claude's side).
    res.on('close', () => done(null));
    onChange(list());
  });
}

function answer(id, decision) {
  const p = pending.get(id);
  if (!p || (decision !== 'allow' && decision !== 'deny')) return false;
  p.done(decision);
  return true;
}

module.exports = { ask, answer, list, describe, setOnChange: (fn) => { onChange = fn; } };
