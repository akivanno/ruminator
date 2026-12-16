// Self-check for the graph hook logic. Run: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const lib = require('../hooks/ruminator-graph-lib');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ruminator-test-'));
const gitRepo = () => {
  const dir = tmp();
  spawnSync('git', ['init', '-q', dir]);
  return dir;
};

test('settings: defaults, case, unknown values (R16, R17, R18)', () => {
  assert.deepEqual(lib.readSettings({}), { docsModel: 'claude', ollamaModel: 'qwen2.5-coder:7b', warning: null });
  assert.equal(lib.readSettings({ CLAUDE_PLUGIN_OPTION_DOCSMODEL: ' Ollama ' }).docsModel, 'ollama');
  assert.equal(lib.readSettings({ CLAUDE_PLUGIN_OPTION_OLLAMAMODEL: 'llama3.2' }).ollamaModel, 'llama3.2');
  const bad = lib.readSettings({ CLAUDE_PLUGIN_OPTION_DOCSMODEL: 'gpt' });
  assert.equal(bad.docsModel, 'off');
  assert.match(bad.warning, /"gpt"/);
});

test('graph only inside git repos (R29)', () => {
  assert.equal(lib.projectRoot(tmp()), null);
  const repo = gitRepo();
  fs.mkdirSync(path.join(repo, 'sub'));
  assert.equal(lib.projectRoot(path.join(repo, 'sub')), fs.realpathSync(repo));
});

test('.gitignore: added once, keeps existing lines, respects a committed graph (R19)', () => {
  const repo = gitRepo();
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules');
  assert.equal(lib.ensureGitignore(repo), 'added');
  assert.equal(fs.readFileSync(path.join(repo, '.gitignore'), 'utf8'), 'node_modules\n.abomasus/\n');
  assert.equal(lib.ensureGitignore(repo), 'ignored');

  const team = gitRepo();
  fs.mkdirSync(path.join(team, '.abomasus'));
  fs.writeFileSync(path.join(team, '.abomasus', 'graph.json'), '{}');
  spawnSync('git', ['-C', team, 'add', '.abomasus/graph.json']);
  assert.equal(lib.ensureGitignore(team), 'tracked');
  assert.equal(fs.existsSync(path.join(team, '.gitignore')), false);
});

test('lock: one owner; dead, overrun or garbage locks are taken over (R3d, R23)', () => {
  const root = tmp();
  const lock = path.join(root, '.abomasus', '.ruminator.lock');
  assert.equal(lib.acquireLock(root), true);
  assert.equal(lib.acquireLock(root), false);
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  fs.writeFileSync(lock, JSON.stringify({ pid: dead, started: Date.now() }));
  assert.equal(lib.acquireLock(root), true);
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, started: Date.now() - lib.STALE_LOCK_MS - 1 }));
  assert.equal(lib.acquireLock(root), true);
  fs.writeFileSync(lock, '{"pid":');
  assert.equal(lib.acquireLock(root), true);
  lib.releaseLock(root);
  assert.equal(fs.existsSync(lock), false);
});

test('graph health: missing, damaged, readable (R23)', () => {
  const root = tmp();
  assert.equal(lib.graphNodes(root), null);
  fs.mkdirSync(path.join(root, '.abomasus'));
  fs.writeFileSync(path.join(root, '.abomasus', 'graph.json'), '{"nodes": [');
  assert.equal(lib.graphNodes(root), false);
  fs.writeFileSync(path.join(root, '.abomasus', 'graph.json'), '{"nodes": [{}, {}]}');
  assert.equal(lib.graphNodes(root), 2);
});

test('report: once per finished run per session, never while running (R3d)', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.abomasus'));
  const session = 'test-' + process.pid + '-' + Date.now();
  lib.writeStatus(root, { seq: 1, state: 'running', messages: [] });
  assert.equal(lib.pendingReport(root, session), null);
  lib.writeStatus(root, { seq: 1, state: 'done', nodes: 25, messages: ['Docs were not read: Ollama not running.'] });
  assert.match(lib.pendingReport(root, session), /up to date \(25 nodes\).*Ollama not running/);
  assert.equal(lib.pendingReport(root, session), null);
  lib.writeStatus(root, { seq: 2, state: 'failed', messages: ['uv is not installed, so the project graph was not built.'] });
  assert.match(lib.pendingReport(root, session), /could not be refreshed.*uv is not installed/);
  fs.rmSync(lib.reportedPath(session), { force: true });
});

test('report: a new session hears only about runs that finish after it starts (R3d)', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.abomasus'));
  const session = 'test-seen-' + process.pid + '-' + Date.now();
  lib.writeStatus(root, { seq: 3, state: 'done', nodes: 9, messages: [] });
  lib.markSeen(root, session);
  assert.equal(lib.pendingReport(root, session), null);
  lib.writeStatus(root, { seq: 4, state: 'running', messages: [] });
  assert.equal(lib.pendingReport(root, session), null);
  lib.writeStatus(root, { seq: 4, state: 'done', nodes: 10, messages: [] });
  assert.match(lib.pendingReport(root, session), /10 nodes/);

  // Another session's worker was already running when this one started: its result is still news.
  const late = session + '-late';
  lib.writeStatus(root, { seq: 5, state: 'running', messages: [] });
  lib.markSeen(root, late);
  lib.writeStatus(root, { seq: 5, state: 'done', nodes: 11, messages: [] });
  assert.match(lib.pendingReport(root, late), /11 nodes/);
  fs.rmSync(lib.reportedPath(session), { force: true });
  fs.rmSync(lib.reportedPath(late), { force: true });
});

test('leftovers: old ponytail plugin, graphify skill and CLAUDE.md section (R11)', () => {
  const dir = tmp();
  assert.deepEqual(lib.leftovers(dir), []);
  fs.mkdirSync(path.join(dir, 'plugins'));
  fs.writeFileSync(path.join(dir, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'ponytail@ponytail': [] } }));
  fs.mkdirSync(path.join(dir, 'skills', 'graphify'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'skills', 'graphify', 'SKILL.md'), '---');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# notes\n\n# graphify\n- rules');
  assert.equal(lib.leftovers(dir).length, 3);
});

test('edits mark the graph dirty only inside a repo that has one (R3a)', () => {
  const root = tmp();
  assert.equal(lib.markDirtyIfProject(root, path.join(root, 'a.py')), false, 'no graph yet: the session start builds it');
  fs.mkdirSync(path.join(root, '.abomasus'));
  assert.equal(lib.markDirtyIfProject(root, path.join(os.tmpdir(), 'elsewhere.py')), false);
  assert.equal(lib.markDirtyIfProject(root, path.join(root, '.abomasus', 'graph.json')), false);
  assert.equal(lib.markDirtyIfProject(root, undefined), false);
  assert.equal(fs.existsSync(lib.dirtyPath(root)), false);
  assert.equal(lib.markDirtyIfProject(root, path.join(root, 'src', 'a.py')), true);
  assert.equal(lib.markDirtyIfProject(root, 'src/b.py'), true, 'relative paths resolve against the repo');
  assert.equal(fs.existsSync(lib.dirtyPath(root)), true);
});

test('audit/review refresh does not wait for doc reading (R26)', async () => {
  const root = tmp();
  assert.match(await lib.syncRefresh(null), /not a git repo/);
  assert.equal(lib.acquireLock(root), true); // a background worker holds the lock...
  lib.writeStatus(root, { seq: 1, state: 'running', phase: 'docs', messages: [] }); // ...and is past its code pass
  fs.writeFileSync(path.join(root, '.abomasus', 'graph.json'), '{"nodes": [{}, {}, {}]}');
  const started = Date.now();
  assert.match(await lib.syncRefresh(root), /code is current \(3 nodes\); docs are still being read/);
  assert.ok(Date.now() - started < 2000, 'returned without waiting');
  lib.releaseLock(root);
});

test('a branch switch marks the graph for refresh (R3f)', () => {
  const root = gitRepo();
  assert.equal(lib.followHead(root), false, 'no graph yet: nothing to follow');
  spawnSync('git', ['-C', root, 'commit', '-q', '--allow-empty', '-m', 'one']);
  const head = spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  assert.equal(lib.acquireLock(root), true); // so the worker it starts exits at once
  lib.writeStatus(root, { seq: 1, state: 'done', head, messages: [] });
  assert.equal(lib.followHead(root), false, 'same commit');
  spawnSync('git', ['-C', root, 'commit', '-q', '--allow-empty', '-m', 'two']);
  assert.equal(lib.followHead(root), true);
  assert.ok(fs.existsSync(lib.dirtyPath(root)));
  lib.releaseLock(root);
});

test('doc readings survive a branch switch and reach other worktrees (R3g)', () => {
  const root = gitRepo();
  const store = lib.docStore(root);
  assert.ok(store.includes(path.join('.git', 'ruminator')), store);
  const local = path.join(root, '.abomasus', 'cache', 'semantic');
  fs.mkdirSync(path.join(local, 'pabc', 'ff'), { recursive: true });
  fs.writeFileSync(path.join(local, 'pabc', 'ff', 'ff01.json'), '{"a":1}');
  fs.writeFileSync(path.join(local, 'pabc', 'ff', 'ff02.json.tmp'), 'half');
  assert.equal(lib.copyMissing(local, store), 1, 'temp files stay behind');
  fs.rmSync(local, { recursive: true }); // what graphify's prune does after a branch switch
  assert.equal(lib.copyMissing(store, local), 1);
  assert.equal(fs.readFileSync(path.join(local, 'pabc', 'ff', 'ff01.json'), 'utf8'), '{"a":1}');
  assert.equal(lib.copyMissing(store, local), 0, 'nothing copied twice');
});

test('the same failure or another clean refresh is not repeated (R23, R18)', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.abomasus'));
  const session = 'test-once-' + process.pid + '-' + Date.now();
  const uv = ['uv is not installed, so the project graph was not built.'];
  lib.writeStatus(root, { seq: 1, state: 'failed', messages: uv });
  assert.match(lib.pendingReport(root, session), /uv is not installed/);
  lib.writeStatus(root, { seq: 2, state: 'failed', messages: uv });
  assert.equal(lib.pendingReport(root, session), null, 'same failure again');
  lib.writeStatus(root, { seq: 3, state: 'done', nodes: 5, messages: [] });
  assert.match(lib.pendingReport(root, session), /up to date \(5 nodes\)/, 'recovery is news');
  lib.writeStatus(root, { seq: 4, state: 'done', nodes: 6, messages: [] });
  assert.equal(lib.pendingReport(root, session), null, 'another clean refresh');
  lib.writeStatus(root, { seq: 5, state: 'failed', messages: uv });
  assert.match(lib.pendingReport(root, session), /uv is not installed/, 'failing again after a recovery is news');
  fs.rmSync(lib.reportedPath(session), { force: true });
});

test('audit/review never call a graph current when it is behind (R26)', async () => {
  const root = tmp();
  assert.equal(lib.acquireLock(root), true); // a background worker reading docs...
  lib.writeStatus(root, { seq: 1, state: 'running', phase: 'docs', messages: [] });
  fs.writeFileSync(path.join(root, '.abomasus', 'graph.json'), '{"nodes": [{}]}');
  fs.writeFileSync(lib.dirtyPath(root), '1'); // ...and an edit made since its code pass
  assert.match(await lib.syncRefresh(root), /behind the latest changes/);
  lib.releaseLock(root);

  // A failed update leaves the old graph.json: usable, but not current.
  const failing = async () => ({ code: 1, out: 'boom: parser crashed', timedOut: false });
  const line = await lib.syncRefresh(root, { run: failing, uvOk: () => true });
  assert.match(line, /refresh failed \(boom: parser crashed\)/);
  assert.doesNotMatch(line, /current/);
  const working = async () => ({ code: 0, out: '', timedOut: false });
  assert.match(await lib.syncRefresh(root, { run: working, uvOk: () => true }), /code is current \(1 nodes, refreshed just now\)/);
});
