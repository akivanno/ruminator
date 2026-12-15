// Ruminator — keeps the project graph in .abomasus/ fresh with no user commands.
// Logic lives here so tests can load it; ruminator-graph.js is the hook entry.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const OUT = '.abomasus';
// Keep in sync with the graphify MCP server args in .claude-plugin/plugin.json.
const GRAPHIFY = ['--from', 'graphifyy[sql,mcp,ollama]==0.9.130', 'graphify'];
const UPDATE_CAP_MS = 10 * 60 * 1000;
const EXTRACT_CAP_MS = 20 * 60 * 1000;
const STALE_LOCK_MS = UPDATE_CAP_MS + EXTRACT_CAP_MS + 5 * 60 * 1000;
const DOC_MODELS = ['claude', 'ollama', 'off'];

function graphifyEnv(extra = {}) {
  // RUMINATOR_CHILD reaches graphify's `claude -p` children, whose Ruminator hooks then exit at once.
  return { ...process.env, GRAPHIFY_OUT: OUT, GRAPHIFY_NO_AUTO_REFRESH: '1', RUMINATOR_CHILD: '1', ...extra };
}

// Plugin settings arrive as CLAUDE_PLUGIN_OPTION_* only once the user has changed them.
function readSettings(env = process.env) {
  const raw = (env.CLAUDE_PLUGIN_OPTION_DOCSMODEL || 'claude').trim().toLowerCase();
  const ollamaModel = (env.CLAUDE_PLUGIN_OPTION_OLLAMAMODEL || '').trim() || 'qwen2.5-coder:7b';
  if (DOC_MODELS.includes(raw)) return { docsModel: raw, ollamaModel, warning: null };
  return { docsModel: 'off', ollamaModel, warning: `Docs model "${raw}" is not claude, ollama or off, so docs were not read.` };
}

function git(cwd, args) {
  return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
}

// Only git repos get a graph: a session opened in a home folder must not index the whole disk.
function projectRoot(cwd) {
  if (!cwd) return null;
  const r = git(cwd, ['rev-parse', '--show-toplevel']);
  return r.status === 0 && r.stdout.trim() ? path.resolve(r.stdout.trim()) : null;
}

// 'tracked' (team commits the graph: leave it), 'ignored' (nothing to do) or 'added'.
function ensureGitignore(root) {
  const tracked = git(root, ['ls-files', '--', OUT]);
  if (tracked.status === 0 && tracked.stdout.trim()) return 'tracked';
  if (git(root, ['check-ignore', '-q', OUT + '/']).status === 0) return 'ignored';
  const file = path.join(root, '.gitignore');
  let current = '';
  try { current = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const sep = current && !current.endsWith('\n') ? '\n' : '';
  fs.appendFileSync(file, sep + OUT + '/\n');
  return 'added';
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function lockPath(root) { return path.join(root, OUT, '.ruminator.lock'); }

// One worker per repo. A lock whose owner died or overran every cap is taken over.
function acquireLock(root, now = Date.now()) {
  fs.mkdirSync(path.join(root, OUT), { recursive: true });
  const file = lockPath(root);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, started: now }), { flag: 'wx' });
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let held = null;
      try { held = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { /* half-written: stale */ }
      const stale = !held || !pidAlive(held.pid) || now - held.started > STALE_LOCK_MS;
      if (!stale) return false;
      try { fs.unlinkSync(file); } catch (_) { /* another worker took it over first */ }
    }
  }
  return false;
}

function releaseLock(root) {
  try { fs.unlinkSync(lockPath(root)); } catch (_) { /* already gone */ }
}

function statusPath(root) { return path.join(root, OUT, '.ruminator-status.json'); }

function readStatus(root) {
  try { return JSON.parse(fs.readFileSync(statusPath(root), 'utf8')); } catch (_) { return null; }
}

function writeStatus(root, status) {
  const file = statusPath(root);
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(status));
  fs.renameSync(tmp, file);
}

// null: no graph yet; false: unreadable (rebuild with --force); otherwise the node count.
function graphNodes(root) {
  let text;
  try { text = fs.readFileSync(path.join(root, OUT, 'graph.json'), 'utf8'); } catch (_) { return null; }
  try { return (JSON.parse(text).nodes || []).length; } catch (_) { return false; }
}

function killTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else try { process.kill(-child.pid, 'SIGKILL'); } catch (_) { child.kill('SIGKILL'); }
}

function runGraphify(root, args, capMs, extraEnv) {
  return new Promise(resolve => {
    let out = '';
    let timedOut = false;
    let child;
    try {
      child = spawn('uvx', [...GRAPHIFY, ...args], {
        cwd: root, env: graphifyEnv(extraEnv), windowsHide: true,
        detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) { return resolve({ code: null, out: String(e.message), timedOut }); }
    const keep = d => { out = (out + d).slice(-4000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, capMs);
    child.on('error', e => { clearTimeout(timer); resolve({ code: null, out: String(e.message), timedOut }); });
    child.on('close', code => { clearTimeout(timer); resolve({ code, out, timedOut }); });
  });
}

function lastLine(text) {
  return (text.trim().split(/\r?\n/).filter(l => /error|fail|warning/i.test(l)).pop() || text.trim().split(/\r?\n/).pop() || '').slice(0, 300);
}

function claudeAvailable() {
  // shell: claude may be claude.cmd on Windows; a fixed string, nothing user-supplied.
  return spawnSync('claude --version', { shell: true, windowsHide: true, timeout: 15000 }).status === 0;
}

async function ollamaHasModel(model, env = process.env) {
  const host = (env.OLLAMA_HOST || 'http://localhost:11434').replace(/\/+$/, '');
  const base = /^https?:\/\//.test(host) ? host : 'http://' + host;
  const want = model.includes(':') ? model : model + ':latest';
  try {
    const res = await fetch(base + '/api/tags', { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return 'not running';
    const names = ((await res.json()).models || []).map(m => m.name);
    return names.includes(want) ? null : `model ${model} is not pulled`;
  } catch (_) {
    return 'not running';
  }
}

async function worker(root) {
  if (!acquireLock(root)) return;
  const prev = readStatus(root) || {};
  const status = { seq: (prev.seq || 0) + 1, state: 'running', started: Date.now(), messages: [] };
  try {
    writeStatus(root, status);
    if (spawnSync('uvx', ['--version'], { windowsHide: true, timeout: 15000 }).status !== 0) {
      status.messages.push('uv is not installed, so the project graph was not built.');
      status.state = 'failed';
      return;
    }
    // graphify's incremental update skips a damaged graph.json (`--force` too); without the file it rebuilds.
    const damaged = graphNodes(root) === false;
    if (damaged) {
      fs.unlinkSync(path.join(root, OUT, 'graph.json'));
      status.messages.push('The project graph was damaged and has been rebuilt.');
    }
    const update = await runGraphify(root, ['update', '.'], UPDATE_CAP_MS);
    if (update.code !== 0) {
      status.messages.push(update.timedOut ? 'Refreshing the code graph took over 10 minutes and was stopped.'
        : 'Refreshing the code graph failed: ' + lastLine(update.out));
    }

    const settings = readSettings();
    if (settings.warning) status.messages.push(settings.warning);
    let backend = null;
    let extraEnv = {};
    if (settings.docsModel === 'claude') {
      if (claudeAvailable()) { backend = 'claude-cli'; extraEnv = { GRAPHIFY_CLAUDE_CLI_MODEL: 'haiku' }; }
      else status.messages.push('Docs were not read: the claude command was not found.');
    } else if (settings.docsModel === 'ollama') {
      const problem = await ollamaHasModel(settings.ollamaModel);
      if (problem) status.messages.push(`Docs were not read: Ollama ${problem}.`);
      else { backend = 'ollama'; extraEnv = { OLLAMA_MODEL: settings.ollamaModel, OLLAMA_API_KEY: process.env.OLLAMA_API_KEY || 'local' }; }
    }
    if (backend) {
      // Incremental: only new or changed docs reach the model. After a damaged graph the cache
      // brings back only part of the doc nodes, so that one run re-reads every doc.
      const extract = await runGraphify(root, ['extract', '.', '--backend', backend, ...(damaged ? ['--force'] : [])], EXTRACT_CAP_MS, extraEnv);
      if (extract.code !== 0) {
        status.messages.push(extract.timedOut ? 'Reading docs took over 20 minutes and was stopped; it resumes next session.'
          : 'Reading docs failed: ' + lastLine(extract.out));
      }
    }
    const nodes = graphNodes(root);
    status.nodes = typeof nodes === 'number' ? nodes : 0;
    status.state = typeof nodes === 'number' ? 'done' : 'failed';
  } catch (e) {
    status.messages.push('Graph refresh failed: ' + String(e.message).slice(0, 300));
    status.state = 'failed';
  } finally {
    status.finished = Date.now();
    try { writeStatus(root, status); } catch (_) { /* nothing more to do */ }
    releaseLock(root);
  }
}

// R11: what this machine still has installed that Ruminator replaces.
function leftovers(claudeDir) {
  const found = [];
  try {
    const plugins = JSON.parse(fs.readFileSync(path.join(claudeDir, 'plugins', 'installed_plugins.json'), 'utf8'));
    const keys = JSON.stringify(plugins.plugins || plugins);
    if (/"ponytail@/.test(keys)) found.push('the ponytail plugin');
    if (/"graphify@/.test(keys)) found.push('the graphify plugin');
  } catch (_) { /* no plugin list */ }
  if (fs.existsSync(path.join(claudeDir, 'skills', 'graphify', 'SKILL.md'))) found.push('the personal graphify skill (~/.claude/skills/graphify)');
  try {
    if (/^#+\s*graphify\b/im.test(fs.readFileSync(path.join(claudeDir, 'CLAUDE.md'), 'utf8'))) found.push('the graphify section in ~/.claude/CLAUDE.md');
  } catch (_) { /* no CLAUDE.md */ }
  return found;
}

function reportedPath(sessionId) {
  return path.join(os.tmpdir(), 'ruminator-reported', String(sessionId || 'none').replace(/[^\w.-]/g, '_'));
}

// At session start: runs that finished before this session are not news to it.
function markSeen(root, sessionId) {
  const status = readStatus(root);
  const seen = status ? status.seq - (status.state === 'running' ? 1 : 0) : 0;
  const file = reportedPath(sessionId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, String(seen));
}

// One line per finished run per session: what the background refresh produced.
function pendingReport(root, sessionId) {
  const status = readStatus(root);
  if (!status || status.state === 'running') return null;
  const file = reportedPath(sessionId);
  let seen = 0;
  try { seen = Number(fs.readFileSync(file, 'utf8')) || 0; } catch (_) { /* first report */ }
  if (status.seq <= seen) return null;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, String(status.seq));
  const head = status.state === 'done' ? `Ruminator: the project graph in ${OUT}/ is up to date (${status.nodes} nodes).` : 'Ruminator: the project graph could not be refreshed.';
  return [head, ...status.messages].join(' ');
}

module.exports = {
  OUT, GRAPHIFY, graphifyEnv, readSettings, projectRoot, ensureGitignore, acquireLock, releaseLock,
  readStatus, writeStatus, graphNodes, worker, leftovers, markSeen, pendingReport, reportedPath, STALE_LOCK_MS,
};
