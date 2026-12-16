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

test('settings: defaults, case, unknown values', () => {
  assert.deepEqual(lib.readSettings({}), { docsModel: 'claude', ollamaModel: 'qwen2.5-coder:7b', warning: null });
  assert.equal(lib.readSettings({ CLAUDE_PLUGIN_OPTION_DOCSMODEL: ' Ollama ' }).docsModel, 'ollama');
  assert.equal(lib.readSettings({ CLAUDE_PLUGIN_OPTION_OLLAMAMODEL: 'llama3.2' }).ollamaModel, 'llama3.2');
  const bad = lib.readSettings({ CLAUDE_PLUGIN_OPTION_DOCSMODEL: 'gpt' });
  assert.equal(bad.docsModel, 'off');
  assert.match(bad.warning, /"gpt"/);
});

test('graph only inside git repos', () => {
  assert.equal(lib.projectRoot(tmp()), null);
  const repo = gitRepo();
  fs.mkdirSync(path.join(repo, 'sub'));
  assert.equal(lib.projectRoot(path.join(repo, 'sub')), fs.realpathSync(repo));
});

test('.gitignore: added once, keeps existing lines, respects a committed graph', () => {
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

test('lock: one owner; dead, overrun or garbage locks are taken over', () => {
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

test('graph health: missing, damaged, readable', () => {
  const root = tmp();
  assert.equal(lib.graphNodes(root), null);
  fs.mkdirSync(path.join(root, '.abomasus'));
  fs.writeFileSync(path.join(root, '.abomasus', 'graph.json'), '{"nodes": [');
  assert.equal(lib.graphNodes(root), false);
  fs.writeFileSync(path.join(root, '.abomasus', 'graph.json'), '{"nodes": [{}, {}]}');
  assert.equal(lib.graphNodes(root), 2);
});

test('report: once per finished run per session, never while running', () => {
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

test('report: a new session hears only about runs that finish after it starts', () => {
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

test('leftovers: old ponytail plugin, graphify skill and CLAUDE.md section', () => {
  const dir = tmp();
  assert.deepEqual(lib.leftovers(dir), []);
  fs.mkdirSync(path.join(dir, 'plugins'));
  fs.writeFileSync(path.join(dir, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'ponytail@ponytail': [] } }));
  fs.mkdirSync(path.join(dir, 'skills', 'graphify'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'skills', 'graphify', 'SKILL.md'), '---');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# notes\n\n# graphify\n- rules');
  assert.equal(lib.leftovers(dir).length, 3);
});

test('edits mark the graph dirty only inside a repo that has one', () => {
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
