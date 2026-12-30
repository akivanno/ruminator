// Ruminator — keeps the project graph in .abomasus/ fresh with no user commands.
// Logic lives here so tests can load it; ruminator-graph.js is the hook entry.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const OUT = '.abomasus';
// Keep in sync with the graphify MCP server args in .claude-plugin/plugin.json.
const GRAPHIFY = ['--from', 'graphifyy[sql,mcp,ollama]==0.9.137', 'graphify'];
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

function git(cwd, args, timeout = 5000) {
  return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024 });
}

// Only git repos get a graph: a session opened in a home folder must not index the whole disk.
function projectRoot(cwd) {
  if (!cwd) return null;
  const r = git(cwd, ['rev-parse', '--show-toplevel']);
  return r.status === 0 && r.stdout.trim() ? path.resolve(r.stdout.trim()) : null;
}

// Doc readings are committed (R31); the rest of .abomasus/ is this machine's own.
const IGNORE_LINES = [OUT + '/*', '!' + OUT + '/readings/'];

// 'tracked' (the team commits the whole graph: leave it), 'ignored' (already right), 'added' (fixed
// now), or 'blocked' (another ignore rule, such as .git/info/exclude, hides the readings).
function ensureGitignore(root) {
  const tracked = git(root, ['ls-files', '--', OUT + '/graph.json']);
  if (tracked.status === 0 && tracked.stdout.trim()) return 'tracked';
  const ignored = p => git(root, ['check-ignore', '-q', '--', p]).status === 0;
  const right = () => ignored(OUT + '/graph.json') && !ignored(OUT + '/readings/p0/00/00.json');
  if (right()) return 'ignored';
  const file = path.join(root, '.gitignore');
  let current = '';
  try { current = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  const lines = current ? current.split(/\r?\n/) : [];
  // Earlier Ruminator versions ignored the whole folder.
  const old = lines.findIndex(l => [OUT, OUT + '/', '/' + OUT, '/' + OUT + '/'].includes(l.trim()));
  if (old !== -1) lines.splice(old, 1, ...IGNORE_LINES);
  else {
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    lines.push(...IGNORE_LINES, '');
  }
  fs.writeFileSync(file, lines.join(eol));
  return right() ? 'added' : 'blocked';
}

// graphify 0.9.137's doc, paper, image and office types: the files a doc read looks at.
// HTML is not one of them here: .graphifyrc makes it code (R41).
const DOC_FILE = /\.(md|mdx|qmd|skill|txt|rst|j2|jinja2?|tpl|pdf|png|jpe?g|gif|webp|svg|docx|xlsx)$/i;

// graphify has no HTML parser, so only a model reads HTML. Parsed as Vue, its inline scripts'
// functions, imports and calls land in the graph for free (R41). A line the repo already has wins.
const RC_LINES = ['language.html=.vue', 'language.htm=.vue'];

// What a model reads, beyond graphify's own skips. graphify's extract has no exclude option, so
// the rules live in .graphifyignore, committed so the whole team reads the same files.
// Images cost a model call each and are mostly icons, logos and photos: only those in design and
// doc folders are read (R42). Files that are not docs and test inputs are never read (R43).
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg)$/i;
const IMAGE_DIRS = ['design', 'designs', 'mockup', 'mockups', 'wireframe', 'wireframes', 'screens', 'ux',
  'diagram', 'diagrams', 'architecture', 'doc', 'docs'];
const NOT_DOCS = ['LICENSE*', 'COPYING*', 'NOTICE*', 'CHANGELOG*', 'HISTORY*', 'requirements*.txt', 'constraints*.txt',
  'CMakeLists.txt', 'robots.txt', '*.xlsx', '*.j2', '*.jinja', '*.jinja2', '*.tpl'];
const FIXTURE_DIRS = ['fixtures', '__fixtures__', 'testdata', 'test-data', '__snapshots__'];
const TEST_DIRS = ['test', 'tests', '__tests__', 'spec'];
const TEST_DOCS = ['md', 'txt', 'rst', 'pdf', 'docx'];
// R42, R43. No requirement IDs in text written into user repos: theirs may use the same IDs.
const IGNORE_MARK = '# Ruminator: what a model reads. Code is always read, for free.';
// Written by 0.1.4 and earlier; still marks the block, and is reworded in place.
const OLD_IGNORE_MARK = '# Ruminator (R42, R43): what a model reads. Code is always read, for free.';
const hasIgnoreMark = text => text.includes(IGNORE_MARK) || text.includes(OLD_IGNORE_MARK);
const IGNORE_BLOCK = [
  IGNORE_MARK,
  '# Rules after this block win. Each doc or image read is a model call.',
  '# Images: only in design and doc folders.',
  ...['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].map(ext => '*.' + ext),
  ...IMAGE_DIRS.map(dir => `!**/${dir}/**`),
  '# Not docs: licenses, changelogs, dependency lists, spreadsheets, templates.',
  ...NOT_DOCS,
  '# Test inputs: fixture folders whole, docs inside test folders.',
  ...FIXTURE_DIRS.map(dir => `**/${dir}/`),
  ...TEST_DIRS.flatMap(dir => TEST_DOCS.map(ext => `**/${dir}/**/*.${ext}`)),
  '# End of Ruminator rules.',
];
const globRe = glob => new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
const NOT_DOC_NAMES = NOT_DOCS.map(globRe);

// Mirrors IGNORE_BLOCK: the docs whose changes are worth a doc read.
function wantedDoc(rel) {
  if (!DOC_FILE.test(rel)) return false;
  const dirs = rel.split('/');
  const name = dirs.pop();
  if (NOT_DOC_NAMES.some(re => re.test(name)) || dirs.some(d => FIXTURE_DIRS.includes(d))) return false;
  if (IMAGE_FILE.test(rel)) return dirs.some(d => IMAGE_DIRS.includes(d));
  return !(dirs.some(d => TEST_DIRS.includes(d)) && TEST_DOCS.includes(name.split('.').pop().toLowerCase()));
}

// The old header reworded, and every later copy of the first block dropped: 0.1.4 and earlier do not
// know the new header and add their block again. A copy someone edited is kept.
function tidyIgnore(text) {
  const plain = block => block.replace(/\r\n/g, '\n').trimEnd();
  let first = null;
  return text.replaceAll(OLD_IGNORE_MARK, IGNORE_MARK)
    .replace(/^# Ruminator: what a model reads\.[\s\S]*?^# End of Ruminator rules\.(\r?\n|$)/gm, block => {
      if (first === null) { first = plain(block); return block; }
      return plain(block) === first ? '' : block;
    });
}

// Puts the block first, so the repo's own rules after it win. Once there, only Ruminator's own
// lines are ever changed: true (added), 'tidied' (see tidyIgnore), false (nothing to do).
function ensureGraphifyignore(root) {
  const file = path.join(root, '.graphifyignore');
  let current = '';
  try { current = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (hasIgnoreMark(current)) {
    const tidy = tidyIgnore(current);
    if (tidy === current) return false;
    fs.writeFileSync(file, tidy);
    return 'tidied';
  }
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  fs.writeFileSync(file, IGNORE_BLOCK.join(eol) + eol + current);
  return true;
}

// true when .graphifyrc was created or extended.
function ensureGraphifyrc(root) {
  const file = path.join(root, '.graphifyrc');
  let current = '';
  try { current = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const missing = RC_LINES.filter(line => {
    // Like graphify: the key is lowercase `language.`, the extension any case.
    const ext = [...line.slice('language.'.length, line.indexOf('='))].map(c => `[${c}${c.toUpperCase()}]`).join('');
    return !new RegExp('^\\s*language\\.\\.?' + ext + '\\s*=', 'm').test(current);
  });
  if (!missing.length) return false;
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  const lines = current ? missing : ['# Ruminator: read HTML with the Vue parser, so its scripts are in the graph for free.', ...missing];
  fs.appendFileSync(file, (current && !current.endsWith('\n') ? eol : '') + lines.join(eol) + eol);
  return true;
}

// What the graph must match: HEAD plus every changed or new file with its save time and size.
// Catches edits by Claude, an editor or a stash, and checkouts, pulls and rebases alike.
// `docs` covers HEAD and doc files only, so a code edit never starts a doc read. null: git failed.
function fingerprint(root) {
  const st = git(root, ['status', '--porcelain', '-z', '--untracked-files=all', '--', '.', ':(exclude)' + OUT], 15000);
  if (st.status !== 0) return null;
  const head = git(root, ['rev-parse', 'HEAD']);
  const code = [head.status === 0 ? head.stdout.trim() : 'no commit'];
  const docs = [code[0]];
  const entries = st.stdout.split('\0');
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const file = entry.slice(3);
    if (/[RC]/.test(entry.slice(0, 2))) i++; // a rename or copy is followed by its old path
    let stat = null;
    try { stat = fs.statSync(path.join(root, file)); } catch (_) { /* deleted */ }
    const line = entry.slice(0, 3) + file + (stat ? ' ' + stat.mtimeMs + ' ' + stat.size : ' gone');
    code.push(line);
    if (wantedDoc(file)) docs.push(line);
  }
  const hash = lines => crypto.createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);
  return { code: hash(code), docs: hash(docs) };
}

// Doc readings for the whole repo, kept in the git folder that all worktrees share. graphify
// deletes cached readings of docs not on the current branch; this copy keeps them, so a branch
// switch or a new worktree never pays to read the same doc content twice.
// shortcut: never pruned, grows with every doc version ever read; fine for docs, prune if it passes ~100 MB.
function docStore(root) {
  const r = git(root, ['rev-parse', '--git-common-dir']);
  return r.status === 0 && r.stdout.trim() ? path.join(path.resolve(root, r.stdout.trim()), 'ruminator', 'semantic') : null;
}

// Copy, then rename: another worktree's worker may be copying the same file at the same time.
function copyAtomic(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const tmp = dst + '.' + process.pid + '.tmp';
  fs.copyFileSync(src, tmp);
  fs.renameSync(tmp, dst);
}

// Copies cache entries missing in `to`. Entries are named by content hash, so an existing name is the same reading.
function copyMissing(from, to) {
  let entries;
  try { entries = fs.readdirSync(from, { withFileTypes: true }); } catch (_) { return 0; }
  let copied = 0;
  for (const e of entries) {
    const src = path.join(from, e.name);
    const dst = path.join(to, e.name);
    if (e.isDirectory()) copied += copyMissing(src, dst);
    else if (e.name.endsWith('.json') && !fs.existsSync(dst)) {
      copyAtomic(src, dst);
      copied++;
    }
  }
  return copied;
}

// --- Doc readings shared through git (R31) ---------------------------------------------------
// Committed in .abomasus/readings/, so a doc read once on any machine is never paid for again
// by a teammate, a fresh clone or another branch that has the same doc.
const READINGS = path.join(OUT, 'readings');
const sha = (...parts) => parts.reduce((h, p) => h.update(p), crypto.createHash('sha256')).digest('hex');
const FRONT_MATTER = /^---[ \t]*\r?$/m;

// graphify 0.9.137's key for a doc reading (cache.file_hash): SHA-256 of the bytes (front matter
// stripped from .md), a zero byte, then the path from the repo root. Line endings count.
function graphifyKey(raw, rel) {
  if (rel.endsWith('.md')) {
    const text = raw.toString('utf8');
    const open = new RegExp(FRONT_MATTER.source, 'my').exec(text);
    const close = open && new RegExp(FRONT_MATTER.source, 'mg');
    if (close) close.lastIndex = open.index + open[0].length;
    const end = close && close.exec(text);
    if (end) raw = Buffer.from(text.slice(end.index + 3), 'utf8');
  }
  return sha(raw, Buffer.from([0]), rel);
}

// Ruminator's key: line endings folded to LF, so a doc checked out with CRLF on Windows and LF
// on a Mac finds the same shared reading.
function sharedKey(raw, rel) {
  return sha(Buffer.from(raw.toString('latin1').replace(/\r\n/g, '\n'), 'latin1'), Buffer.from([0]), rel);
}

function docFiles(root) {
  const r = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.', ':(exclude)' + OUT], 15000);
  return r.status === 0 ? [...new Set(r.stdout.split('\0'))].filter(wantedDoc) : [];
}

// Moves readings between graphify's cache (keyed by its own key) and the shared folder (keyed by
// ours), for the docs in this checkout. 'out' after a doc read, 'in' before one. Returns the count.
// shortcut: readings of deleted or changed docs are never pruned; prune when the folder passes ~10 MB.
// images false: a reading made without seeing the image (a text-only Ollama model) stays local,
// so it never takes the place of a real one for the team.
function shareReadings(root, direction, { images = true } = {}) {
  const cache = path.join(root, OUT, 'cache', 'semantic');
  const shared = path.join(root, READINGS);
  const [fromDir, toDir] = direction === 'out' ? [cache, shared] : [shared, cache];
  let prompts;
  try { prompts = fs.readdirSync(fromDir).filter(n => /^p\w+$/.test(n)); } catch (_) { return 0; }
  let moved = 0;
  for (const rel of docFiles(root)) {
    if (!images && IMAGE_FILE.test(rel)) continue;
    let raw;
    try { raw = fs.readFileSync(path.join(root, rel)); } catch (_) { continue; }
    const g = graphifyKey(raw, rel);
    const ours = sharedKey(raw, rel);
    const [fromKey, toKey] = direction === 'out' ? [g, ours] : [ours, g];
    for (const p of prompts) {
      const src = path.join(fromDir, p, fromKey.slice(0, 2), fromKey + '.json');
      const dst = path.join(toDir, p, toKey.slice(0, 2), toKey + '.json');
      if (fs.existsSync(src) && !fs.existsSync(dst)) { copyAtomic(src, dst); moved++; }
    }
  }
  return moved;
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

// Ollama 0.6+ lists what a model can do; older versions say nothing, so: no images.
async function ollamaSeesImages(model, env = process.env) {
  const host = (env.OLLAMA_HOST || 'http://localhost:11434').replace(/\/+$/, '');
  const base = /^https?:\/\//.test(host) ? host : 'http://' + host;
  try {
    const res = await fetch(base + '/api/show', { method: 'POST', body: JSON.stringify({ model }), signal: AbortSignal.timeout(3000) });
    return res.ok && ((await res.json()).capabilities || []).includes('vision');
  } catch (_) {
    return false;
  }
}

// current: graph.json now shows the code on disk. damaged: it had to be rebuilt.
async function refreshCode(root, messages) {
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
  return { current: update.code === 0 && typeof graphNodes(root) === 'number', damaged };
}

// Each doc chunk graphify sends through `claude -p` is a full Claude Code session: its system prompt,
// every tool, MCP server, skill and plugin hook came to ~48k input tokens for ~1k of graphify prompt.
// These flags keep only the Read tool (images) and a one-line system prompt: ~2.3k (R55). Not --bare:
// it ignores the user's Claude login. Settings stay loaded, so settings-based auth still works; hooks
// are off through a settings file, because inline JSON does not survive cmd.exe on Windows.
const SQ = v => "'" + v.replace(/'/g, `'"'"'`) + "'"; // graphify splits the value with Python's shlex
const DOC_READER_ARGS = [
  '--tools', 'Read', '--strict-mcp-config', '--disable-slash-commands',
  '--settings', SQ(path.join(__dirname, 'doc-reader-settings.json')),
  '--system-prompt', SQ('You extract knowledge graphs from source files and reply only with the JSON object the user asks for.'),
].join(' ');

async function readDocs(root, messages, onStart, damaged) {
  const settings = readSettings();
  if (settings.warning) messages.push(settings.warning);
  let backend = null;
  let extraEnv = {};
  if (settings.docsModel === 'claude') {
    if (claudeAvailable()) { backend = 'claude-cli'; extraEnv = { GRAPHIFY_CLAUDE_CLI_MODEL: 'haiku', GRAPHIFY_CLAUDE_CLI_ARGS: DOC_READER_ARGS }; }
    else messages.push('Docs were not read: the claude command was not found.');
  } else if (settings.docsModel === 'ollama') {
    const problem = await ollamaHasModel(settings.ollamaModel);
    if (problem) messages.push(`Docs were not read: Ollama ${problem}.`);
    else {
      backend = 'ollama';
      extraEnv = { OLLAMA_MODEL: settings.ollamaModel, OLLAMA_API_KEY: process.env.OLLAMA_API_KEY || 'local' };
      // graphify sends Ollama no pixels unless told the model can see them.
      if (await ollamaSeesImages(settings.ollamaModel)) extraEnv.GRAPHIFY_OLLAMA_VISION = '1';
    }
  }
  if (backend) {
    onStart();
    // Incremental: only new or changed docs reach the model. After a damaged graph the cache
    // brings back only part of the doc nodes, so that one run re-reads every doc.
    const local = path.join(root, OUT, 'cache', 'semantic');
    const store = docStore(root);
    if (!damaged) {
      if (store) copyMissing(store, local);
      shareReadings(root, 'in');
    }
    // A re-read doc often yields fewer nodes; without --allow-dedup-shrink graphify then refuses to save,
    // every session. It still refuses an incomplete read (that takes --allow-partial).
    const args = ['extract', '.', '--backend', backend, '--allow-dedup-shrink', ...(damaged ? ['--force'] : [])];
    const started = Date.now();
    let extract = await runGraphify(root, args, EXTRACT_CAP_MS, extraEnv);
    // A chunk that failed once (a model hiccup) fails the whole run; the chunks that worked are cached,
    // so one retry reads only what failed (R59).
    const left = EXTRACT_CAP_MS - (Date.now() - started);
    if (extract.code !== 0 && !extract.timedOut && left > 60 * 1000) extract = await runGraphify(root, args, left, extraEnv);
    if (store) copyMissing(local, store);
    shareReadings(root, 'out', { images: backend === 'claude-cli' || extraEnv.GRAPHIFY_OLLAMA_VISION === '1' });
    if (extract.code !== 0) {
      messages.push(extract.timedOut ? 'Reading docs took over 20 minutes and was stopped; it resumes next session.'
        : /incomplete|partial/i.test(extract.out) ? 'Reading docs failed for some files; they are retried next session.'
          : 'Reading docs failed: ' + lastLine(extract.out).slice(0, 160));
    }
  }
}

// mode: 'full' (session start: read docs too, retrying a doc read that failed or stopped),
// 'auto' (docs only when a doc or HEAD changed since the last read), 'code' (never docs).
async function worker(root, mode = 'full') {
  if (!acquireLock(root)) return;
  const prev = readStatus(root) || {};
  const status = {
    seq: (prev.seq || 0) + 1, state: 'running', started: Date.now(), messages: [],
    fingerprint: prev.fingerprint, docsFingerprint: prev.docsFingerprint,
  };
  const save = phase => writeStatus(root, { ...status, phase });
  try {
    save('code');
    if (spawnSync('uvx', ['--version'], { windowsHide: true, timeout: 15000 }).status !== 0) {
      status.messages.push('uv is not installed, so the project graph was not built.');
      status.state = 'failed';
      return;
    }
    // Files that change while a pass runs: go round again, up to MAX_PASSES.
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const fp = fingerprint(root) || {};
      status.messages = [];
      save('code');
      // A graph question may have refreshed the code already; then only the docs are due.
      const code = fp.code && fp.code === status.fingerprint && typeof graphNodes(root) === 'number'
        ? { current: true, damaged: false } : await refreshCode(root, status.messages);
      // Recorded only for a good refresh, so a graph question after a failed one tries again.
      status.fingerprint = code.current ? fp.code : undefined;
      const docsDue = mode === 'full' || (mode === 'auto' && (!fp.docs || fp.docs !== status.docsFingerprint));
      if (docsDue) {
        await readDocs(root, status.messages, () => save('docs'), code.damaged);
        status.docsFingerprint = fp.docs;
      }
      mode = mode === 'code' ? 'code' : 'auto';
      const now = fingerprint(root) || {};
      if (now.code === fp.code && now.docs === fp.docs) break;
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

// --- Requirements in the repo (R37, R44) ----------------------------------------------------
// A line that starts with an ID, after an optional list, heading or table marker: "- R12 ...", "## REQ-3".
const REQ_ID = /^\s*(?:[-*+|]\s*|#+\s*|\d+[.)]\s*)?\**\s*(R|REQ-|FR-|NFR-|US-)(\d+)([a-z]?)\b/;
// Folders too: requirements/, ADRs and PRDs. Not spec/: in Ruby repos that folder holds tests.
const REQ_NAME = /(^|\/)(REQUIREMENTS|SPEC|PRD)[^/]*$|(^|\/)docs\/requirements\/|(^|\/)(adrs?|prds?)\//i;
// Or by title: a doc whose first heading says it holds requirements, whatever its name or IDs (R37).
const REQ_TITLE = /^#\s+.*\b(requirements?|requisiti|specifications?|specifiche|specifica|PRD|user stories|storie utente)\b/i;
const firstHeading = text => text.split(/\r?\n/, 40).find(l => /^#\s/.test(l)) || '';
// The same names as git pathspecs, so the history scan also sees docs since moved or deleted (R54).
const REQ_PATHS = ['md', 'markdown', 'txt', 'rst'].flatMap(ext => [
  ...['REQUIREMENTS', 'SPEC', 'PRD'].map(n => `:(glob,icase)**/${n}*.${ext}`),
  ...['docs/requirements', 'adr', 'adrs', 'prd', 'prds'].map(d => `:(glob,icase)**/${d}/**/*.${ext}`),
]);

// The repo's requirement docs, how many numbered requirements they hold and the next free ID, so
// Claude can propose a new requirement before coding new behaviour. Read from the files each time.
// The next ID was never used: not in the docs now, not in their git history on any branch (R49).
// shortcut: docs found by content only near the top (depth 2, 200 KB each), to keep session start fast;
// search deeper once a repo keeps unnamed requirement docs further down.
function requirementDocs(root) {
  const r = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.', ':(exclude)' + OUT], 15000);
  if (r.status !== 0) return null;
  const docs = [];
  const all = []; // every ID line, for the organize check (R53)
  const unnumbered = []; // found by name or title, with no ID line
  const ids = new Map(); // prefix -> { count, max }
  for (const rel of r.stdout.split('\0')) {
    if (!/\.(md|markdown|txt|rst)$/i.test(rel)) continue;
    const byName = REQ_NAME.test(rel);
    if (!byName && rel.split('/').length > 2) continue;
    let text;
    try {
      if (fs.statSync(path.join(root, rel)).size > 200 * 1024) continue;
      text = fs.readFileSync(path.join(root, rel), 'utf8');
    } catch (_) { continue; }
    const found = text.split(/\r?\n/).map(line => REQ_ID.exec(line)).filter(Boolean);
    if (!byName && found.length < 3 && !REQ_TITLE.test(firstHeading(text))) continue;
    docs.push(rel);
    // An index (README, index) lists files, not requirements: it needs no IDs.
    if (!found.length && !/(^|\/)(README|index)[^/]*$/i.test(rel)) unnumbered.push(rel);
    for (const [, prefix, num, sub] of found) {
      all.push(prefix + num + sub);
      const seen = ids.get(prefix) || { count: 0, max: 0 };
      ids.set(prefix, { count: seen.count + 1, max: Math.max(seen.max, Number(num)) });
    }
  }
  if (!docs.length) return null;
  const [prefix, top] = [...ids].sort((a, b) => b[1].count - a[1].count)[0] || [];
  let max = top ? top.max : 0;
  if (prefix) {
    // Deleted or renumbered lines, moved or deleted docs and other branches' new lines still hold their IDs.
    const hist = git(root, ['log', '--all', '-p', '--format=', '--', ...docs, ...REQ_PATHS], 15000);
    for (const line of hist.status === 0 ? hist.stdout.split(/\r?\n/) : []) {
      if (!/^[+-]/.test(line) || /^(\+\+\+|---) /.test(line)) continue;
      const m = REQ_ID.exec(line.slice(1));
      if (m && m[1] === prefix) max = Math.max(max, Number(m[2]));
    }
  }
  return { docs: docs.sort(), unnumbered: unnumbered.sort(), numbered: all.length, ids: all.sort(), next: prefix ? prefix + (max + 1) : null };
}

// One line for Claude: where requirements live and the next free ID. withCheck adds what
// organizing must leave unchanged: the IDs' count and checksum, and any ID used twice (R53).
function requirementsLine(root, { withCheck = false } = {}) {
  const req = requirementDocs(root);
  if (!req) return null;
  const dirs = new Set(req.docs.map(d => path.posix.dirname(d)));
  const [dir] = dirs;
  const where = req.docs.length > 1 && dirs.size === 1 && dir !== '.'
    ? `${dir}/ (${req.docs.length} files)` // one folder: name it, not every file (R54)
    : req.docs.slice(0, 5).join(', ') + (req.docs.length > 5 ? ` and ${req.docs.length - 5} more` : '');
  const ids = req.next ? `${req.numbered} numbered lines; next free ID ${req.next}, never used on any branch` : 'not numbered';
  let line = `Ruminator: this repo keeps requirements in ${where} (${ids}).`;
  if (req.unnumbered.length && req.next) line += ` Without IDs: ${req.unnumbered.slice(0, 5).join(', ')}${req.unnumbered.length > 5 ? ` and ${req.unnumbered.length - 5} more` : ''}.`;
  if (withCheck && req.ids.length) {
    const twice = [...new Set(req.ids.filter((id, i) => req.ids[i + 1] === id))];
    line += ` ID check: ${req.ids.length} IDs, checksum ${sha(req.ids.join(',')).slice(0, 8)}` +
      (twice.length ? `; used twice: ${twice.join(', ')}.` : '; none used twice.');
  }
  return line;
}

// What this machine still has installed that Ruminator replaces.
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

const SYNC_CAP_MS = 90 * 1000;
const TOOL_CAP_MS = 20 * 1000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uvInstalled = () => spawnSync('uvx', ['--version'], { windowsHide: true, timeout: 15000 }).status === 0;

// Check before use: makes the code graph match the files on disk before Claude reads it.
// Runs before every graphify MCP tool call (quiet: says nothing when the graph is current) and
// before audit, review and requirements (90 s cap, always one line). Never waits for doc reading.
// Returns one line for Claude, or null. `run`, `uvOk` and `start` are swappable for tests.
async function syncRefresh(root, { capMs = SYNC_CAP_MS, quiet = false, run = runGraphify, uvOk = uvInstalled, start = startWorker } = {}) {
  if (!root) return 'Ruminator graph: none (not a git repo). Use Grep and Read.';
  const deadline = Date.now() + capMs;
  const current = nodes => quiet ? null : `Ruminator graph: code is current (${nodes} nodes).`;
  let fp = fingerprint(root);
  let wantDocs = false;
  const before = readStatus(root) || {};
  // Nothing changed since the last good refresh: no lock, no graphify run.
  if (fp && fp.code === before.fingerprint && typeof graphNodes(root) === 'number') {
    if (fp.docs !== before.docsFingerprint && before.state !== 'running') start(root, 'auto');
    return current(graphNodes(root));
  }
  while (!acquireLock(root)) {
    const status = readStatus(root) || {};
    if (status.phase === 'docs') {
      // The worker's code pass is done. It refreshes again when its doc read ends if files changed since.
      if (fp && fp.code === status.fingerprint) {
        return quiet ? null : `Ruminator graph: code is current (${graphNodes(root) || 0} nodes); docs are still being read in the background, so doc nodes may lag.`;
      }
      return 'Ruminator graph: behind the latest changes (a background doc read holds it and it refreshes when that ends). Treat its answers as possibly out of date: confirm callers with Grep.';
    }
    if (Date.now() > deadline) return 'Ruminator graph: a background refresh is still running; the graph may miss the newest changes. Confirm with Grep.';
    await sleep(500);
  }
  try {
    const status = readStatus(root) || {};
    fp = fingerprint(root);
    // A worker finished while we waited.
    if (fp && fp.code === status.fingerprint && typeof graphNodes(root) === 'number') return current(graphNodes(root));
    if (!uvOk()) return 'Ruminator graph: none (uv is not installed). Use Grep and Read.';
    if (graphNodes(root) === false) fs.unlinkSync(path.join(root, OUT, 'graph.json'));
    const update = await run(root, ['update', '.'], Math.max(deadline - Date.now(), 10000));
    const nodes = graphNodes(root);
    if (update.timedOut) {
      releaseLock(root);
      start(root, 'code');
      return `Ruminator graph: refreshing takes longer than ${Math.round(capMs / 1000)} s here; it continues in the background, and the graph may miss the newest changes. Confirm with Grep.`;
    }
    if (typeof nodes !== 'number') return 'Ruminator graph: none (refresh failed: ' + lastLine(update.out) + '). Use Grep and Read.';
    // An older graph.json survives a failed update: usable, but not current.
    if (update.code !== 0) return 'Ruminator graph: refresh failed (' + lastLine(update.out) + '), so it shows the code as of an earlier refresh. Treat its answers as possibly out of date: confirm callers with Grep.';
    // We hold the lock, so no worker runs: a 'running' status is left by one that died (sleep, crash).
    const { phase, ...last } = readStatus(root) || {};
    const ended = !last.state || last.state === 'running' ? { state: 'done', nodes } : {};
    writeStatus(root, { seq: 0, messages: [], ...last, ...ended, fingerprint: fp && fp.code });
    wantDocs = !!fp && fp.docs !== status.docsFingerprint;
    return quiet ? null : `Ruminator graph: code is current (${nodes} nodes, refreshed just now).`;
  } finally {
    releaseLock(root);
    if (wantDocs) start(root, 'auto');
  }
}

// Detached, so it outlives the hook. The lock makes extra starts free: a second worker exits at once.
function startWorker(root, mode = 'full') {
  spawn(process.execPath, [path.join(__dirname, 'ruminator-graph.js'), '--worker', root, mode], {
    detached: true, stdio: 'ignore', windowsHide: true,
  }).unref();
}

// At session start: runs that finished before this session are not news to it.
function markSeen(root, sessionId) {
  const status = readStatus(root);
  writeReported(sessionId, { seq: status ? status.seq - (status.state === 'running' ? 1 : 0) : 0, key: null });
}

function readReported(sessionId) {
  try { return JSON.parse(fs.readFileSync(reportedPath(sessionId), 'utf8')) || { seq: 0, key: null }; } catch (_) { return { seq: 0, key: null }; }
}

function writeReported(sessionId, seen) {
  const file = reportedPath(sessionId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(seen));
}

// One line per finished run per session when its outcome is news: what the background refresh produced.
function pendingReport(root, sessionId) {
  const status = readStatus(root);
  if (!status || status.state === 'running') return null;
  const seen = readReported(sessionId);
  if (status.seq <= (seen.seq || 0)) return null;
  // Same outcome as the last one this session heard (the same failure, or another clean refresh): stay quiet.
  const key = JSON.stringify([status.state, status.messages]);
  writeReported(sessionId, { seq: status.seq, key });
  if (key === seen.key) return null;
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
const FRESH_HINT = `Ruminator: this project has a knowledge graph (${OUT}/graph.json), checked against the files on disk before every graph question and refreshed when they differ. ` +
  `The graphify MCP tools (${MCP}*) find where things live and what connects to them in far fewer tokens than grep or reading whole files: ` +
  'query_graph (a question), get_neighbors and get_node (one symbol and what calls or uses it), affected (what a change would reach), ' +
  'shortest_path (how A reaches B). Grep and Read stay right for exact text and for the lines the graph points to.';
const STALE_HINT = 'Ruminator: the project graph is behind the latest edits; it catches up by itself before your next graph question. ' +
  `query_graph (${MCP}query_graph) and the other graph tools are safe to use; searching or reading directly is fine too.`;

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

// --- Status for /ruminator:help (R56) ------------------------------------------------------
const SHORTCUT_GREP = '(#|//|/\\*|--|;|<!--|\\*)[[:space:]]*(shortcut|ponytail):';

// Ruminator installed for the team: the repo's .claude/settings.json enables it (R30, R57).
function teamInstalled(root) {
  try {
    const plugins = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8')).enabledPlugins || {};
    return Object.entries(plugins).some(([id, on]) => on && /^ruminator@/.test(id));
  } catch (_) { return false; }
}

// --- Converting a repo and the team (R30, R61) -----------------------------------------------
function readMode(env = process.env) {
  const dir = env.CLAUDE_CONFIG_DIR || path.join(env.HOME || env.USERPROFILE || '', '.claude');
  try { return fs.readFileSync(path.join(dir, '.ruminator-active'), 'utf8').trim() || 'off'; } catch (_) { return 'off'; }
}

// A folder outside git that looks like a project gets one offer of `git init` (R63). Never the
// home folder or the usual dump folders, which R29 keeps unindexed.
const PROJECT_MARKS = /^(README[^/]*|Makefile|CMakeLists\.txt|package\.json|pyproject\.toml|setup\.py|requirements\.txt|Cargo\.toml|go\.mod|pom\.xml|build\.gradle(\.kts)?|Gemfile|composer\.json|[^/]+\.(sln|csproj)|src)$/i;
function looksLikeProject(dir, env = process.env) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const same = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === '';
  const resolved = path.resolve(dir);
  if (path.dirname(resolved) === resolved) return false; // a drive or filesystem root
  if ([home, ...['Desktop', 'Downloads', 'Documents', 'OneDrive'].map(d => path.join(home, d))].some(d => same(dir, d))) return false;
  try { return fs.readdirSync(dir).some(name => PROJECT_MARKS.test(name)); } catch (_) { return false; }
}

function gitInitAskedPath(dir, env = process.env) {
  const config = env.CLAUDE_CONFIG_DIR || path.join(env.HOME || env.USERPROFILE || os.homedir(), '.claude');
  return path.join(config, 'ruminator', 'git-init-asked', sha(path.resolve(dir).toLowerCase()).slice(0, 16));
}

// True once per folder and machine: the caller asks now, never again.
function takeGitInitQuestion(dir, env = process.env) {
  if (!looksLikeProject(dir, env)) return false;
  const mark = gitInitAskedPath(dir, env);
  if (fs.existsSync(mark)) return false;
  fs.mkdirSync(path.dirname(mark), { recursive: true });
  fs.writeFileSync(mark, path.resolve(dir) + '\n');
  return true;
}

function askedPath(root) {
  const store = docStore(root);
  return store && path.join(path.dirname(store), 'convert-asked');
}

// 'ruminator': the setup is committed (Ruminator's block in .graphifyignore at HEAD), so a fresh
// clone of a converted repo is never asked. 'empty': no commit yet. 'asked': asked on this machine.
function convertState(root) {
  if (git(root, ['rev-parse', '-q', '--verify', 'HEAD']).status !== 0) return 'empty';
  const committed = git(root, ['show', 'HEAD:.graphifyignore']);
  if (committed.status === 0 && hasIgnoreMark(committed.stdout)) return 'ruminator';
  const asked = askedPath(root);
  return asked && fs.existsSync(asked) ? 'asked' : 'ask';
}

// The band has no git: it reads the state from this file, rewritten at session start and on every
// prompt, so it shows only Convert until the setup is committed (R62).
function repoStatePath(root) { return path.join(root, OUT, '.ruminator-repo'); }
function writeRepoState(root) {
  const state = convertState(root);
  const file = repoStatePath(root);
  let old = null;
  try { old = fs.readFileSync(file, 'utf8').trim(); } catch (_) { /* first write */ }
  if (old !== state) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, state + '\n');
  }
  return state;
}

// Asked once per repo and machine, whatever the answer: /ruminator:convert does it later.
function markConvertAsked(root) {
  const asked = askedPath(root);
  if (!asked) return;
  fs.mkdirSync(path.dirname(asked), { recursive: true });
  fs.writeFileSync(asked, new Date().toISOString() + '\n');
}

// Where this Ruminator was installed from, if teammates can install it from there too: the plugin
// cache lives at <config>/plugins/cache/<marketplace>/ruminator/<version>.
function teamSource(pluginRoot, claudeDir) {
  const parts = path.resolve(pluginRoot).split(path.sep);
  const i = parts.lastIndexOf('cache');
  if (i < 1 || parts[i - 1] !== 'plugins' || parts[i + 2] !== 'ruminator' || !parts[i + 1]) return { why: `it is loaded from ${pluginRoot}, not installed from a marketplace` };
  const marketplace = parts[i + 1];
  let source = null;
  try { source = JSON.parse(fs.readFileSync(path.join(claudeDir, 'plugins', 'known_marketplaces.json'), 'utf8'))[marketplace]?.source; } catch (_) { /* below */ }
  // A local folder or file marketplace is on this machine only.
  if (!source || !['github', 'git', 'url'].includes(source.source)) return { why: `its marketplace "${marketplace}" is ${source ? 'a folder on this machine' : 'not recorded'}, which teammates cannot reach` };
  return { id: `ruminator@${marketplace}`, marketplace, source };
}

// Merges Ruminator's marketplace and plugin into the repo's .claude/settings.json, keeping the rest.
// Throws when the file is not JSON, so a hand-edited file is never overwritten.
function enableTeam(root, team) {
  const file = path.join(root, '.claude', 'settings.json');
  let current = '';
  try { current = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const settings = current.trim() ? JSON.parse(current) : {};
  if (teamInstalled(root)) return false;
  // autoUpdate: a third-party marketplace is off by default, so teammates would never get new versions.
  settings.extraKnownMarketplaces = { ...settings.extraKnownMarketplaces, [team.marketplace]: { source: team.source, autoUpdate: true } };
  settings.enabledPlugins = { ...settings.enabledPlugins, [team.id]: true };
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2).split('\n').join(eol) + eol);
  return true;
}

function teamLine(root, pluginRoot, claudeDir) {
  if (teamInstalled(root)) return 'Team: installed for the team (.claude/settings.json enables Ruminator).';
  const team = teamSource(pluginRoot, claudeDir);
  if (team.why) return `Team: not available here: ${team.why}. Teammates can be asked to install Ruminator once it is installed from a marketplace on GitHub, a git server or a URL.`;
  return `Team: ready. .claude/settings.json would get extraKnownMarketplaces.${team.marketplace} = ${JSON.stringify({ source: team.source, autoUpdate: true })} and enabledPlugins["${team.id}"] = true.`;
}

// Every other doc with its title, so convert looks at what the check cannot recognize: requirements
// without IDs under any name, specs, status against a spec. Docs and the top folder only.
const NOT_REQ_DOC = /(^|\/)(README|CHANGELOG|HISTORY|LICENSE|COPYING|NOTICE|CONTRIBUTING|CODE_OF_CONDUCT|SECURITY)[^/]*$/i;
function otherDocs(root, limit = 40) {
  const r = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.', ':(exclude)' + OUT], 15000);
  if (r.status !== 0) return 'Other docs: could not be listed.';
  const known = new Set((requirementDocs(root) || { docs: [] }).docs);
  const docs = r.stdout.split('\0').filter(rel => /\.(md|markdown|txt|rst|pdf|docx)$/i.test(rel)
    && (rel.split('/').length === 1 || /^docs?\//i.test(rel)) && !known.has(rel) && !NOT_REQ_DOC.test(rel));
  if (!docs.length) return 'Other docs: none.';
  const title = rel => {
    if (!/\.(md|markdown|txt|rst)$/i.test(rel)) return '';
    try { return firstHeading(fs.readFileSync(path.join(root, rel), 'utf8').slice(0, 4000)).replace(/^#+\s*/, '').slice(0, 80); } catch (_) { return ''; }
  };
  return `Other docs (${docs.length}; open any that may hold requirements before deciding there are none):\n` +
    docs.slice(0, limit).map(rel => `  - ${rel}${title(rel) ? ': ' + title(rel) : ''}`).join('\n') +
    (docs.length > limit ? `\n  - and ${docs.length - limit} more` : '');
}

// For /ruminator:convert: where the repo stands, one line each.
function convertReport(root, pluginRoot, claudeDir) {
  const state = convertState(root);
  const branch = git(root, ['branch', '--show-current']).stdout.trim() || '(detached HEAD)';
  const head = git(root, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const main = head.status === 0 ? head.stdout.trim().replace(/^origin\//, '') : ['main', 'master'].find(b => git(root, ['rev-parse', '-q', '--verify', 'refs/heads/' + b]).status === 0) || 'main';
  const setup = git(root, ['status', '--porcelain', '--', '.gitignore', '.graphifyrc', '.graphifyignore', OUT + '/readings']).stdout.split('\n').filter(Boolean).length;
  const other = git(root, ['status', '--porcelain', '--', '.', ':(exclude).gitignore', ':(exclude).graphifyrc', ':(exclude).graphifyignore', ':(exclude)' + OUT]).stdout.split('\n').filter(Boolean);
  return [
    `Repo: ${state === 'ruminator' ? 'already a Ruminator repo (its setup is committed)' : state === 'empty' ? 'no commits yet' : 'not a Ruminator repo yet'}.`,
    `Branch: ${branch}; default branch: ${main}.`,
    `Setup files changed and not committed: ${setup} (.gitignore, .graphifyrc, .graphifyignore, ${OUT}/readings/).`,
    `Other uncommitted changes: ${other.length}${other.length ? ' (' + other.slice(0, 5).map(l => l.slice(3)).join(', ') + (other.length > 5 ? ', …' : '') + '); leave them out of the commit' : ''}.`,
    requirementsLine(root, { withCheck: true }) || 'Requirements: no requirement docs found by name, title or ID lines.',
    otherDocs(root),
    teamLine(root, pluginRoot, claudeDir),
  ].join('\n');
}

function ago(ms) {
  const min = Math.round((Date.now() - ms) / 60000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : (d => `${d} day${d === 1 ? '' : 's'} ago`)(Math.round(min / 1440));
}

// What Ruminator is doing in this repo, as short Markdown lines.
function statusReport(cwd, env = process.env) {
  const root = projectRoot(cwd);
  const lines = [`- **Mode:** ${readMode(env)}`];
  if (!root) return [...lines, '- **Graph:** none: this folder is not in a git repo, so nothing is indexed.'].join('\n');
  const st = readStatus(root) || {};
  const nodes = graphNodes(root);
  const failed = (st.messages || []).filter(m => /fail|stopped|not read/i.test(m));
  lines.push('- **Graph:** ' + (st.state === 'running' ? 'being refreshed right now'
    : nodes === null ? 'not built yet; it starts with the next session'
    : nodes === false ? 'damaged; it is rebuilt at the next session start'
    : `current as of ${st.finished ? ago(st.finished) : 'the last refresh'}, ${nodes} nodes`) +
    (failed.length ? `. Last problem: ${failed[failed.length - 1]}` : ''));
  const settings = readSettings(env);
  lines.push('- **Docs:** ' + (settings.docsModel === 'claude' ? 'read by Claude (Haiku) on your plan'
    : settings.docsModel === 'ollama' ? `read locally by Ollama (${settings.ollamaModel})` : 'not read (Docs model is off)'));
  const req = requirementDocs(root);
  lines.push('- **Requirements:** ' + (!req ? 'none found; `/ruminator:capture` can draft them from the code'
    : requirementsLine(root).replace(/^Ruminator: this repo keeps requirements in /, '').replace(/\.$/, '')));
  const debt = git(root, ['grep', '--untracked', '-nE', SHORTCUT_GREP, '--', '.', ':(exclude)' + OUT], 15000);
  const count = debt.status === 0 ? debt.stdout.split('\n').filter(Boolean).length : 0;
  lines.push(`- **Shortcuts:** ${count}${count ? ' (`/ruminator:debt` lists them)' : ''}`);
  lines.push('- **Team:** ' + (teamInstalled(root) ? 'installed for the team (`.claude/settings.json`)' : 'only on this machine (`/ruminator:team`)'));
  const state = convertState(root);
  if (state !== 'ruminator') lines.push('- **Ruminator repo:** ' + (state === 'empty' ? 'not yet; the repo has no commits' : 'not yet; `/ruminator:convert` makes it one'));
  return lines.join('\n');
}

module.exports = {
  looksLikeProject, takeGitInitQuestion,
  teamInstalled, statusReport, readMode, convertState, writeRepoState, markConvertAsked, teamSource, enableTeam, teamLine, convertReport,
  guardKind, nudgesSpent, rewriteHint, isStaleHint, startWorker, syncRefresh, fingerprint, copyMissing, docStore, NUDGE_CAP, TOOL_CAP_MS,
  graphifyKey, sharedKey, shareReadings, READINGS,
  OUT, GRAPHIFY, graphifyEnv, readSettings, projectRoot, ensureGitignore, ensureGraphifyrc, ensureGraphifyignore, requirementDocs, requirementsLine, DOC_READER_ARGS, wantedDoc, ollamaSeesImages, acquireLock, releaseLock,
  readStatus, writeStatus, graphNodes, worker, leftovers, markSeen, pendingReport, reportedPath, STALE_LOCK_MS,
};
