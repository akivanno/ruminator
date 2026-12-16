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
const MAX_PASSES = 3;
const STALE_LOCK_MS = MAX_PASSES * (UPDATE_CAP_MS + EXTRACT_CAP_MS) + 5 * 60 * 1000;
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

function dirtyPath(root) { return path.join(root, OUT, '.ruminator-dirty'); }

// PostToolUse on an edit: only files inside a repo that already has a graph count.
function markDirtyIfProject(root, filePath) {
  if (!filePath || !fs.existsSync(path.join(root, OUT))) return false;
  const rel = path.relative(root, path.resolve(root, filePath));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep)[0] === OUT) return false;
  fs.writeFileSync(dirtyPath(root), String(Date.now()));
  return true;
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

async function refreshOnce(root, messages) {
  // graphify's incremental update skips a damaged graph.json (`--force` too); without the file it rebuilds.
  const damaged = graphNodes(root) === false;
  if (damaged) {
    fs.unlinkSync(path.join(root, OUT, 'graph.json'));
    messages.push('The project graph was damaged and has been rebuilt.');
  }
  const update = await runGraphify(root, ['update', '.'], UPDATE_CAP_MS);
  if (update.code !== 0) {
    messages.push(update.timedOut ? 'Refreshing the code graph took over 10 minutes and was stopped.'
      : 'Refreshing the code graph failed: ' + lastLine(update.out));
  }

  const settings = readSettings();
  if (settings.warning) messages.push(settings.warning);
  let backend = null;
  let extraEnv = {};
  if (settings.docsModel === 'claude') {
    if (claudeAvailable()) { backend = 'claude-cli'; extraEnv = { GRAPHIFY_CLAUDE_CLI_MODEL: 'haiku' }; }
    else messages.push('Docs were not read: the claude command was not found.');
  } else if (settings.docsModel === 'ollama') {
    const problem = await ollamaHasModel(settings.ollamaModel);
    if (problem) messages.push(`Docs were not read: Ollama ${problem}.`);
    else { backend = 'ollama'; extraEnv = { OLLAMA_MODEL: settings.ollamaModel, OLLAMA_API_KEY: process.env.OLLAMA_API_KEY || 'local' }; }
  }
  if (backend) {
    // Incremental: only new or changed docs reach the model. After a damaged graph the cache
    // brings back only part of the doc nodes, so that one run re-reads every doc.
    const extract = await runGraphify(root, ['extract', '.', '--backend', backend, ...(damaged ? ['--force'] : [])], EXTRACT_CAP_MS, extraEnv);
    if (extract.code !== 0) {
      messages.push(extract.timedOut ? 'Reading docs took over 20 minutes and was stopped; it resumes next session.'
        : 'Reading docs failed: ' + lastLine(extract.out));
    }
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
    // Edits made while a pass runs mark the graph dirty again; go round until it is clean.
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      try { fs.unlinkSync(dirtyPath(root)); } catch (_) { /* not dirty */ }
      status.messages = [];
      await refreshOnce(root, status.messages);
      if (!fs.existsSync(dirtyPath(root))) break;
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
    // An edit landed after the last pass but before the lock was released: its worker found the lock taken.
    if (status.state === 'done' && fs.existsSync(dirtyPath(root))) startWorker(root);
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

// Detached, so it outlives the hook. The lock makes extra starts free: a second worker exits at once.
function startWorker(root) {
  spawn(process.execPath, [path.join(__dirname, 'ruminator-graph.js'), '--worker', root], {
    detached: true, stdio: 'ignore', windowsHide: true,
  }).unref();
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

// --- graphify's hint hooks (hook-guard), pointed at the MCP tools -------------------------

// Shell commands only get a hint when they read or search files; git, npm and the rest skip graphify's ~0.4 s.
const BASH_READS = /(^|[\s;&|(])(grep|egrep|rg|ag|ack|find|cat(?!\s*>)|head|tail|sed|awk|less|more|bat|nl|select-string|get-content)(\s|$)/i;

function guardKind(data) {
  if (data.hook_event_name === 'SessionStart') return data.source === 'compact' ? 'compact' : null;
  if (data.hook_event_name !== 'PreToolUse') return null;
  const tool = data.tool_name;
  if (tool === 'Grep') return 'search';
  if (tool === 'Read' || tool === 'Glob') return 'read';
  if (tool === 'Bash' || tool === 'PowerShell') return BASH_READS.test(String((data.tool_input || {}).command || '')) ? 'search' : null;
  return null;
}

// graphify gives each agent at most 5 hints per session (GRAPHIFY_HOOK_NUDGE_CAP) and counts them
// in a marker; once spent, skip the call entirely. Key mirrors graphify's _nudge_allowed.
const NUDGE_CAP = 5;
function nudgesSpent(root, data) {
  let key = String(data.session_id || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
  if (!key) return false;
  if (data.agent_id) key += '-' + require('crypto').createHash('sha256').update(String(data.agent_id)).digest('hex').slice(0, 16);
  try {
    return Number(fs.readFileSync(path.join(root, OUT, 'cache', 'hook_sessions', key + '.nudges'), 'utf8').trim()) >= NUDGE_CAP;
  } catch (_) {
    return false;
  }
}

const MCP = 'mcp__plugin_ruminator_graphify__';
const FRESH_HINT = `Ruminator: this project has a knowledge graph (${OUT}/graph.json), refreshed at the start of each session and whenever it falls behind your edits. ` +
  `The graphify MCP tools (${MCP}*) find where things live and what connects to them in far fewer tokens than grep or reading whole files: ` +
  'query_graph (a question), get_neighbors and get_node (one symbol and what calls or uses it), affected (what a change would reach), ' +
  'shortest_path (how A reaches B). Grep and Read stay right for exact text and for the lines the graph points to.';
const STALE_HINT = 'Ruminator: the project graph is behind the latest edits; a refresh has just started in the background (a few seconds for code). ' +
  `query_graph (${MCP}query_graph) still helps with orientation; searching or reading directly is fine.`;

// graphify's text tells Claude to run the graphify CLI, which in Claude's shell is missing or looks in
// graphify-out/. Keep its call-specific part (matching nodes), restate the rest for the MCP tools.
function isStaleHint(text) { return /stale/i.test(text.split('\n')[0]); }

function rewriteHint(text) {
  const cut = text.search(/\n(Start with:|What the graph already has)/);
  const head = cut === -1 ? text : text.slice(0, cut);
  const tail = (cut === -1 ? '' : text.slice(cut))
    .replace(/`graphify explain "([^"`]*)"`/g, 'get_neighbors with label "$1" (if that matches more than one node, prefix its file: FILE::label)')
    .replace(/`graphify query "([^"`]*)"`/g, 'query_graph with question "$1"')
    .replace(/`graphify path "([^"`]*)" "([^"`]*)"`/g, 'shortest_path from "$1" to "$2"')
    .replace(/`graphify [^`]*`/g, 'the graphify MCP tools');
  return (isStaleHint(head) ? STALE_HINT : FRESH_HINT) + tail;
}

module.exports = {
  guardKind, nudgesSpent, rewriteHint, isStaleHint, startWorker, markDirtyIfProject, dirtyPath, NUDGE_CAP,
  OUT, GRAPHIFY, graphifyEnv, readSettings, projectRoot, ensureGitignore, acquireLock, releaseLock,
  readStatus, writeStatus, graphNodes, worker, leftovers, markSeen, pendingReport, reportedPath, STALE_LOCK_MS,
};
