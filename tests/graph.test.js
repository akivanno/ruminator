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

test('.gitignore: readings shared, the rest local; added once, keeps existing lines, respects a committed graph (R19, R31)', () => {
  const repo = gitRepo();
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules');
  assert.equal(lib.ensureGitignore(repo), 'added');
  assert.equal(fs.readFileSync(path.join(repo, '.gitignore'), 'utf8'), 'node_modules\n.abomasus/*\n!.abomasus/readings/\n');
  assert.equal(lib.ensureGitignore(repo), 'ignored');

  // An older Ruminator ignored the whole folder: that line is replaced, line endings kept (R31).
  const old = gitRepo();
  fs.writeFileSync(path.join(old, '.gitignore'), 'dist\r\n.abomasus/\r\n*.log\r\n');
  assert.equal(lib.ensureGitignore(old), 'added');
  assert.equal(fs.readFileSync(path.join(old, '.gitignore'), 'utf8'), 'dist\r\n.abomasus/*\r\n!.abomasus/readings/\r\n*.log\r\n');

  const hidden = gitRepo();
  fs.writeFileSync(path.join(hidden, '.git', 'info', 'exclude'), '.abomasus/\n');
  assert.equal(lib.ensureGitignore(hidden), 'blocked');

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

test('the fingerprint follows edits, new files and branch switches, not the graph folder (R3f)', () => {
  const root = gitRepo();
  const fp = () => lib.fingerprint(root);
  const empty = fp();
  fs.writeFileSync(path.join(root, 'a.py'), 'x = 1\n');
  const added = fp();
  assert.notEqual(added.code, empty.code, 'a new file');
  assert.equal(added.docs, empty.docs, 'a code file never changes the docs part');
  fs.mkdirSync(path.join(root, '.abomasus'));
  fs.writeFileSync(path.join(root, '.abomasus', 'graph.json'), '{}');
  assert.deepEqual(fp(), added, 'the graph folder is not part of the code');
  spawnSync('git', ['-C', root, 'add', 'a.py']);
  spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'one']);
  const committed = fp();
  assert.notEqual(committed.docs, added.docs, 'HEAD is part of the docs too');
  fs.writeFileSync(path.join(root, 'a.py'), 'x = 2\n');
  const edited = fp();
  fs.writeFileSync(path.join(root, 'a.py'), 'x = 33\n');
  assert.notEqual(fp().code, edited.code, 'a second edit of an already changed file');
  fs.writeFileSync(path.join(root, 'notes.md'), '# n\n');
  assert.notEqual(fp().docs, edited.docs, 'a doc');
  assert.equal(lib.fingerprint(tmp()), null, 'not a git repo');
});

test('audit/review refresh does not wait for doc reading (R26)', async () => {
  const root = gitRepo();
  assert.match(await lib.syncRefresh(null), /not a git repo/);
  assert.equal(lib.acquireLock(root), true); // a background worker holds the lock...
  fs.writeFileSync(path.join(root, '.abomasus', 'graph.json'), '{"nodes": [{}, {}, {}]}');
  fs.writeFileSync(path.join(root, 'a.py'), 'x = 1\n');
  const started = Date.now();
  const reading = fingerprint => lib.writeStatus(root, { seq: 1, state: 'running', phase: 'docs', fingerprint, messages: [] });
  reading('older'); // ...is past its code pass, but built its graph before a.py changed
  assert.match(await lib.syncRefresh(root), /behind the latest changes/);
  assert.match(await lib.syncRefresh(root, { quiet: true }), /behind/, 'never silent when behind');
  reading(lib.fingerprint(root).code);
  assert.match(await lib.syncRefresh(root), /code is current \(3 nodes\)/);
  assert.ok(Date.now() - started < 2000, 'returned without waiting');
  lib.releaseLock(root);
});

test('a graph question refreshes first when anything changed, and only then (R3f)', async () => {
  const root = gitRepo();
  fs.mkdirSync(path.join(root, '.abomasus'));
  let runs = 0;
  const started = [];
  const opts = {
    quiet: true, uvOk: () => true, start: (r, mode) => started.push(mode),
    run: async () => { runs++; fs.writeFileSync(path.join(root, '.abomasus', 'graph.json'), '{"nodes": [{}]}'); return { code: 0, out: '', timedOut: false }; },
  };
  fs.writeFileSync(path.join(root, 'a.py'), 'x = 1\n');
  assert.equal(await lib.syncRefresh(root, opts), null, 'quiet when current');
  assert.equal(runs, 1, 'no graph yet: refreshed');
  assert.deepEqual(started, ['auto'], 'docs never read yet: one background read');
  await lib.syncRefresh(root, opts);
  assert.equal(runs, 1, 'nothing changed: no refresh');
  fs.writeFileSync(path.join(root, 'a.py'), 'x = 22\n'); // an editor save, not Claude
  await lib.syncRefresh(root, opts);
  assert.equal(runs, 2);
  spawnSync('git', ['-C', root, 'add', '.']);
  spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'one']); // a commit or checkout
  await lib.syncRefresh(root, opts);
  assert.equal(runs, 3);
  assert.equal(fs.existsSync(path.join(root, '.abomasus', '.ruminator.lock')), false, 'lock released');

  // A worker that died while reading docs left 'running' behind: the check clears it.
  lib.writeStatus(root, { ...lib.readStatus(root), state: 'running', phase: 'docs', fingerprint: 'older' });
  await lib.syncRefresh(root, opts);
  const after = lib.readStatus(root);
  assert.equal(after.state, 'done');
  assert.equal(after.phase, undefined);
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

test('a failed refresh is never called current (R26)', async () => {
  const root = gitRepo();
  fs.mkdirSync(path.join(root, '.abomasus'));
  fs.writeFileSync(path.join(root, '.abomasus', 'graph.json'), '{"nodes": [{}]}');

  // A failed update leaves the old graph.json: usable, but not current.
  const failing = async () => ({ code: 1, out: 'boom: parser crashed', timedOut: false });
  const line = await lib.syncRefresh(root, { run: failing, uvOk: () => true, start: () => {} });
  assert.match(line, /refresh failed \(boom: parser crashed\)/);
  assert.doesNotMatch(line, /current/);
  const working = async () => ({ code: 0, out: '', timedOut: false });
  assert.match(await lib.syncRefresh(root, { run: working, uvOk: () => true, start: () => {} }), /code is current \(1 nodes, refreshed just now\)/);
  assert.match(await lib.syncRefresh(root, { run: failing, uvOk: () => true, start: () => {} }), /code is current \(1 nodes\)/, 'nothing changed since');
});

test("doc reading keys match graphify's, and shared ones ignore line endings (R31)", () => {
  // Expected values computed by graphify 0.9.137's own cache.file_hash on these bytes.
  const key = (text, rel) => lib.graphifyKey(Buffer.from(text, 'utf8'), rel).slice(0, 12);
  assert.equal(key('---\r\ntitle: X\r\n---\r\n# H\u00e9llo\r\nbody\r\n', 'docs/fm.md'), 'ca3b9107bad5', 'front matter, CRLF');
  assert.equal(key('---  \nnot: closed\n# t\n', 'docs/open.md'), '084ce4bf10e0', 'front matter never closed');
  assert.equal(key('plain\r\n', 'docs/n.rst'), '82e61d120c5c');
  const crlf = Buffer.from('a\r\nb\r\n');
  const lf = Buffer.from('a\nb\n');
  assert.notEqual(lib.graphifyKey(crlf, 'x.md'), lib.graphifyKey(lf, 'x.md'));
  assert.equal(lib.sharedKey(crlf, 'x.md'), lib.sharedKey(lf, 'x.md'));
  assert.notEqual(lib.sharedKey(lf, 'x.md'), lib.sharedKey(lf, 'y.md'), 'the path counts');
});

test('a doc read on Windows is reused by a Mac checkout of the same doc (R31)', () => {
  const win = gitRepo();
  fs.mkdirSync(path.join(win, 'docs'));
  fs.writeFileSync(path.join(win, 'docs', 'a.md'), '# A\r\nsays hi\r\n');
  fs.writeFileSync(path.join(win, 'main.py'), 'x = 1\r\n');
  const g = lib.graphifyKey(fs.readFileSync(path.join(win, 'docs', 'a.md')), 'docs/a.md');
  const entry = path.join(win, '.abomasus', 'cache', 'semantic', 'p1234', g.slice(0, 2), g + '.json');
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(entry, '{"nodes":[{"label":"A"}]}');
  assert.equal(lib.shareReadings(win, 'out'), 1, 'only the doc, not main.py');
  assert.equal(lib.shareReadings(win, 'out'), 0, 'nothing twice');

  const mac = gitRepo(); // same doc, LF, plus the readings folder as git would bring it
  fs.mkdirSync(path.join(mac, 'docs'));
  fs.writeFileSync(path.join(mac, 'docs', 'a.md'), '# A\nsays hi\n');
  fs.cpSync(path.join(win, lib.READINGS), path.join(mac, lib.READINGS), { recursive: true });
  assert.equal(lib.shareReadings(mac, 'in'), 1);
  const macKey = lib.graphifyKey(fs.readFileSync(path.join(mac, 'docs', 'a.md')), 'docs/a.md');
  assert.equal(fs.readFileSync(path.join(mac, '.abomasus', 'cache', 'semantic', 'p1234', macKey.slice(0, 2), macKey + '.json'), 'utf8'), '{"nodes":[{"label":"A"}]}');

  fs.writeFileSync(path.join(mac, 'docs', 'a.md'), '# A\nsays bye\n');
  assert.equal(lib.shareReadings(mac, 'in'), 0, 'a changed doc is read again, not given an old reading');
});

test('.graphifyrc makes HTML code; a line the repo already has wins (R41)', () => {
  const fresh = tmp();
  assert.equal(lib.ensureGraphifyrc(fresh), true);
  const text = fs.readFileSync(path.join(fresh, '.graphifyrc'), 'utf8');
  assert.match(text, /^# Ruminator.*\nlanguage\.html=\.vue\nlanguage\.htm=\.vue\n$/);
  assert.equal(lib.ensureGraphifyrc(fresh), false, 'added once');

  const own = tmp();
  fs.writeFileSync(path.join(own, '.graphifyrc'), 'query_depth=3\r\nlanguage.HTML = markdown');
  assert.equal(lib.ensureGraphifyrc(own), true);
  assert.equal(fs.readFileSync(path.join(own, '.graphifyrc'), 'utf8'), 'query_depth=3\r\nlanguage.HTML = markdown\r\nlanguage.htm=.vue\r\n');

  const typo = tmp(); // graphify ignores a capitalised key, so it is not the repo's setting
  fs.writeFileSync(path.join(typo, '.graphifyrc'), 'Language.html=markdown\n');
  lib.ensureGraphifyrc(typo);
  assert.match(fs.readFileSync(path.join(typo, '.graphifyrc'), 'utf8'), /\nlanguage\.html=\.vue\n/);
});

test('images: only design and doc folders are read; the block goes first and is added once (R42)', () => {
  assert.equal(lib.wantedDoc('design/mockups/cart.png'), true);
  assert.equal(lib.wantedDoc('docs/img/arch.svg'), true);
  assert.equal(lib.wantedDoc('public/logo.png'), false);
  assert.equal(lib.wantedDoc('src/ui/icons/x.png'), false);
  assert.equal(lib.wantedDoc('docs.png'), false, 'a file named docs is not a docs folder');
  assert.equal(lib.wantedDoc('README.md'), true, 'other docs are unaffected');

  const own = tmp();
  fs.writeFileSync(path.join(own, '.graphifyignore'), 'vendor/\r\n');
  assert.equal(lib.ensureGraphifyignore(own), true);
  const text = fs.readFileSync(path.join(own, '.graphifyignore'), 'utf8');
  assert.match(text, /^# Ruminator: what a model reads[^\n]*\r\n/);
  assert.doesNotMatch(text.split('# End of Ruminator rules.')[0], /\bR\d+\b/, 'no Ruminator requirement IDs in a user repo');
  assert.match(text, /\r\n\*\.png\r\n[\s\S]*!\*\*\/mockups\/\*\*\r\n[\s\S]*\r\nvendor\/\r\n$/, 'the repo rule stays last, so it wins');
  assert.equal(lib.ensureGraphifyignore(own), false, 'added once');

  const root = gitRepo();
  fs.mkdirSync(path.join(root, 'public'));
  const before = lib.fingerprint(root);
  fs.writeFileSync(path.join(root, 'public', 'logo.png'), 'x');
  assert.equal(lib.fingerprint(root).docs, before.docs, 'a new logo starts no doc read');
});

test('a reading made without seeing the image stays on this machine (R42)', () => {
  const root = gitRepo();
  fs.mkdirSync(path.join(root, 'design'));
  fs.writeFileSync(path.join(root, 'design', 'cart.png'), 'png bytes');
  fs.writeFileSync(path.join(root, 'notes.md'), '# n\n');
  for (const rel of ['design/cart.png', 'notes.md']) {
    const g = lib.graphifyKey(fs.readFileSync(path.join(root, rel)), rel);
    const entry = path.join(root, '.abomasus', 'cache', 'semantic', 'p1', g.slice(0, 2), g + '.json');
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, '{}');
  }
  assert.equal(lib.shareReadings(root, 'out', { images: false }), 1, 'only the doc');
  assert.equal(lib.shareReadings(root, 'out'), 1, 'the image, once it was really seen');
});

test('Ollama: images only for a model that says it can see them (R42)', async () => {
  const http = require('http');
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => { body += d; }).on('end', () => {
      const { model } = JSON.parse(body);
      res.end(JSON.stringify({ capabilities: model === 'llava' ? ['completion', 'vision'] : ['completion'] }));
    });
  }).listen(0);
  const env = { OLLAMA_HOST: '127.0.0.1:' + server.address().port };
  try {
    assert.equal(await lib.ollamaSeesImages('llava', env), true);
    assert.equal(await lib.ollamaSeesImages('qwen2.5-coder:7b', env), false);
    assert.equal(await lib.ollamaSeesImages('llava', { OLLAMA_HOST: '127.0.0.1:1' }), false, 'not running');
  } finally {
    server.close();
  }
});

test('never read: licenses, changelogs, dependency lists, spreadsheets, templates, test inputs (R43)', () => {
  for (const f of ['requirements.txt', 'requirements-dev.txt', 'LICENSE.md', 'CHANGELOG.md', 'CMakeLists.txt',
    'templates/page.j2', 'report.xlsx', 'tests/unit/input.txt', 'spec/README.md', 'fixtures/sample.md', 'docs/fixtures/a.png', 'src/__snapshots__/a.txt']) {
    assert.equal(lib.wantedDoc(f), false, f);
  }
  for (const f of ['NOTES.txt', 'docs/guide.md', 'my-requirements.md', 'tests/docs/flow.png', 'latest/notes.md']) {
    assert.equal(lib.wantedDoc(f), true, f);
  }
});

test('requirement docs and the next free ID are found from the files (R37, R44)', () => {
  const root = gitRepo();
  assert.equal(lib.requirementDocs(root), null, 'no docs');
  fs.writeFileSync(path.join(root, 'REQUIREMENTS.md'), '# Reqs\n- R1 one\n- R3a sub\n- **R12** bold\n| R2 | table |\nA mention mid-line is not a requirement: see R99\n');
  fs.mkdirSync(path.join(root, 'docs', 'deep', 'er'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'billing.md'), '## REQ-1 a\n## REQ-2 b\n1. REQ-7 c\n');
  fs.writeFileSync(path.join(root, 'docs', 'deep', 'er', 'x.md'), '- R1 a\n- R2 b\n- R3 c\n');
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), '- R1 fixed\n- R2 fixed\n');
  const found = lib.requirementDocs(root);
  assert.deepEqual(found.docs, ['REQUIREMENTS.md', 'docs/billing.md'], 'by name, or by 3+ ID lines near the top');
  assert.equal(found.numbered, 7);
  assert.equal(found.next, 'R13', 'the most used scheme, highest number plus one');

  const plain = gitRepo();
  fs.writeFileSync(path.join(plain, 'SPEC.md'), 'The app must export CSV.\n');
  assert.deepEqual(lib.requirementDocs(plain), { docs: ['SPEC.md'], unnumbered: ['SPEC.md'], numbered: 0, ids: [], next: null });
});

test('a deleted ID or one taken on another branch is never handed out again (R49)', () => {
  const root = gitRepo();
  const run = (...args) => spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  const doc = path.join(root, 'REQUIREMENTS.md');
  fs.writeFileSync(doc, '- R1 a\n- R2 b\n- R5 c\n');
  run('add', '.'); run('commit', '-q', '-m', 'reqs');
  fs.writeFileSync(doc, '- R1 a\n- R2 b\n'); // R5 deleted
  run('commit', '-qam', 'drop R5');
  assert.equal(lib.requirementDocs(root).next, 'R6');
  run('checkout', '-qb', 'feature');
  fs.writeFileSync(doc, '- R1 a\n- R2 b\n- R9 new on a branch\n');
  run('commit', '-qam', 'R9');
  run('checkout', '-q', '-');
  assert.equal(lib.requirementDocs(root).next, 'R10', 'the other branch took R9');
  assert.match(lib.requirementsLine(root), /REQUIREMENTS\.md \(2 numbered lines; next free ID R10, never used on any branch\)/);
});

test('organizing keeps the ID check: same IDs in any order, a doubled ID is named (R53)', () => {
  const root = gitRepo();
  const doc = path.join(root, 'REQUIREMENTS.md');
  const check = () => lib.requirementsLine(root, { withCheck: true }).match(/ID check: .*/)[0];
  fs.writeFileSync(doc, '# Reqs\n## Billing\n- R2 b\n- R1 a\n## Setup\n- R3a sub\n- R3 c\n');
  const before = check();
  assert.match(before, /4 IDs, checksum \w{8}; none used twice/);
  fs.writeFileSync(doc, '# Reqs\n## Setup\n- R3 c\n  - details stay under it\n- R3a sub\n## Billing\n- R1 a\n- R2 b\n## Notes\nMeasured fast.\n');
  assert.equal(check(), before, 'moved, not changed');
  fs.writeFileSync(doc, '# Reqs\n- R1 a\n- R2 b\n- R2 copy\n- R3 c\n');
  assert.match(check(), /used twice: R2\./);
  assert.doesNotMatch(lib.requirementsLine(root), /ID check/, 'session start stays short');
});

test('gathering into docs/requirements keeps the IDs and never frees a moved doc\'s old IDs (R54)', () => {
  const root = gitRepo();
  const run = (...args) => spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  fs.writeFileSync(path.join(root, 'REQUIREMENTS.md'), '- R1 a\n- R2 b\n- R7 gone soon\n');
  fs.writeFileSync(path.join(root, 'SPEC.md'), '# Spec\n- R3 c\n');
  run('add', '.'); run('commit', '-q', '-m', 'reqs');
  fs.writeFileSync(path.join(root, 'REQUIREMENTS.md'), '- R1 a\n- R2 b\n');
  run('commit', '-qam', 'drop R7');
  const check = () => lib.requirementsLine(root, { withCheck: true }).match(/ID check: .*/)[0];
  const before = check();
  fs.mkdirSync(path.join(root, 'docs', 'requirements'), { recursive: true });
  run('mv', 'REQUIREMENTS.md', 'docs/requirements/billing.md');
  fs.writeFileSync(path.join(root, 'docs', 'requirements', 'setup.md'), '# Setup\n- R3 c\n');
  fs.writeFileSync(path.join(root, 'docs', 'requirements', 'README.md'), '# Requirements\n- [billing](billing.md)\n- [setup](setup.md)\n');
  fs.rmSync(path.join(root, 'SPEC.md'));
  run('add', '-A'); run('commit', '-q', '-m', 'gather');
  const req = lib.requirementDocs(root);
  assert.deepEqual(req.docs, ['docs/requirements/README.md', 'docs/requirements/billing.md', 'docs/requirements/setup.md']);
  assert.equal(check(), before, 'same IDs after the move');
  assert.equal(req.next, 'R8', 'R7, deleted before the move, stays taken');
  assert.match(lib.requirementsLine(root), /requirements in docs\/requirements\/ \(3 files\) \(3 numbered lines/);
});

test('doc reads through claude -p start trimmed: Read only, no MCP, skills or hooks (R55)', () => {
  const args = lib.DOC_READER_ARGS;
  for (const flag of ['--tools Read', '--strict-mcp-config', '--disable-slash-commands', '--system-prompt ']) assert.ok(args.includes(flag), flag);
  assert.doesNotMatch(args, /--bare/, '--bare would ignore the user\'s Claude login');
  const file = args.match(/--settings '([^']+)'/)[1];
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).disableAllHooks, true);
});

test('help status names the mode, graph, docs, requirements, shortcuts and team (R56)', () => {
  const root = gitRepo();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rum-home-'));
  fs.writeFileSync(path.join(home, '.ruminator-active'), 'lite\n');
  fs.writeFileSync(path.join(root, 'a.js'), '// short' + 'cut: no cache, add one past 1k users\n');
  const env = { CLAUDE_CONFIG_DIR: home, CLAUDE_PLUGIN_OPTION_DOCSMODEL: 'off' };
  let text = lib.statusReport(root, env);
  assert.match(text, /\*\*Mode:\*\* lite/);
  assert.match(text, /\*\*Graph:\*\* not built yet/);
  assert.match(text, /\*\*Docs:\*\* not read/);
  assert.match(text, /\*\*Requirements:\*\* none found/);
  assert.match(text, /\*\*Shortcuts:\*\* 1 /);
  assert.match(text, /\*\*Team:\*\* only on this machine/);
  fs.mkdirSync(path.join(root, '.claude'));
  fs.writeFileSync(path.join(root, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'ruminator@acme': true } }));
  assert.equal(lib.teamInstalled(root), true);
  assert.match(lib.statusReport(root, env), /\*\*Team:\*\* installed for the team/);
  assert.match(lib.statusReport(os.tmpdir(), env), /not in a git repo/);
});

test('a repo is asked once to convert; a committed setup is already a Ruminator repo (R61)', () => {
  const dir = gitRepo();
  const run = (...a) => spawnSync('git', ['-C', dir, '-c', 'user.email=t@t', '-c', 'user.name=t', ...a]);
  assert.equal(lib.convertState(dir), 'empty');
  fs.writeFileSync(path.join(dir, 'a.js'), 'x\n');
  run('add', '.'); run('commit', '-qm', 'one');
  assert.equal(lib.convertState(dir), 'ask');
  lib.markConvertAsked(dir);
  assert.equal(lib.convertState(dir), 'asked');
  // A fresh clone has no "asked" mark: the committed setup is what tells.
  fs.rmSync(path.join(dir, '.git', 'ruminator'), { recursive: true });
  lib.ensureGraphifyignore(dir);
  assert.equal(lib.convertState(dir), 'ask'); // written, not committed yet
  run('add', '.graphifyignore'); run('commit', '-qm', 'setup');
  assert.equal(lib.convertState(dir), 'ruminator');
  // The band reads the state from a file the hooks keep current (R62).
  assert.equal(lib.writeRepoState(dir), 'ruminator');
  assert.equal(fs.readFileSync(path.join(dir, '.abomasus', '.ruminator-repo'), 'utf8'), 'ruminator\n');
  // A PRD in a prd/ folder is a requirement doc: its IDs are taken.
  fs.mkdirSync(path.join(dir, 'docs', 'prd'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'REQUIREMENTS.md'), '- R1 a\n- R2 b\n');
  fs.writeFileSync(path.join(dir, 'docs', 'prd', 'checkout.md'), '# Checkout\n- R4 c\n- R5 d\n');
  const req = lib.requirementDocs(dir);
  assert.deepEqual(req.docs, ['REQUIREMENTS.md', 'docs/prd/checkout.md']);
  assert.equal(req.next, 'R6');
});

test('team: only a marketplace teammates can reach; settings merged, never overwritten (R30)', () => {
  const claude = tmp();
  const cache = mkt => path.join(claude, 'plugins', 'cache', mkt, 'ruminator', '1.0.0');
  fs.mkdirSync(path.join(claude, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(claude, 'plugins', 'known_marketplaces.json'), JSON.stringify({
    rum: { source: { source: 'github', repo: 'o/ruminator' } },
    local: { source: { source: 'directory', path: 'C:/x' } },
  }));
  assert.match(lib.teamSource('C:/dev/Ruminator', claude).why, /not installed from a marketplace/);
  assert.match(lib.teamSource(cache('local'), claude).why, /folder on this machine/);
  const team = lib.teamSource(cache('rum'), claude);
  assert.deepEqual(team, { id: 'ruminator@rum', marketplace: 'rum', source: { source: 'github', repo: 'o/ruminator' } });

  const repo = gitRepo();
  fs.mkdirSync(path.join(repo, '.claude'));
  const file = path.join(repo, '.claude', 'settings.json');
  fs.writeFileSync(file, '{\n  "permissions": { "allow": ["Bash(npm test)"] },\n  "enabledPlugins": { "other@x": true }\n}\n');
  assert.equal(lib.enableTeam(repo, team), true);
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(after.permissions, { allow: ['Bash(npm test)'] });
  assert.deepEqual(after.enabledPlugins, { 'other@x': true, 'ruminator@rum': true });
  assert.deepEqual(after.extraKnownMarketplaces.rum, { source: { source: 'github', repo: 'o/ruminator' }, autoUpdate: true });
  assert.equal(lib.teamInstalled(repo), true);
  assert.equal(lib.enableTeam(repo, team), false);
  fs.writeFileSync(file, '{ broken');
  assert.throws(() => lib.enableTeam(repo, team));
  assert.equal(fs.readFileSync(file, 'utf8'), '{ broken');
});

test('requirement docs without IDs are found by title; convert lists every other doc (R37, R61)', () => {
  const dir = gitRepo();
  fs.mkdirSync(path.join(dir, 'docs', 'requirements'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', 'signing.md'), '# Document Signing — Requirements\n\nThe signer must see every page before signing.\n');
  fs.writeFileSync(path.join(dir, 'docs', 'specifiche.md'), 'intro\n# Specifiche del preventivo\nIl totale deve includere l\'IVA.\n');
  fs.writeFileSync(path.join(dir, 'docs', 'status.md'), '# AI Receptionist: implementation status\n');
  fs.writeFileSync(path.join(dir, 'docs', 'requirements', 'README.md'), '# Requirements\n\n- [deals](deals.md)\n');
  fs.writeFileSync(path.join(dir, 'docs', 'requirements', 'deals.md'), '- R1 a\n- R2 b\n- R3 c\n');
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\n');
  const req = lib.requirementDocs(dir);
  assert.deepEqual(req.docs, ['docs/requirements/README.md', 'docs/requirements/deals.md', 'docs/signing.md', 'docs/specifiche.md']);
  assert.deepEqual(req.unnumbered, ['docs/signing.md', 'docs/specifiche.md']); // an index needs no IDs
  assert.match(lib.requirementsLine(dir), /Without IDs: docs\/signing\.md, docs\/specifiche\.md\./);
  const report = lib.convertReport(dir, dir, tmp());
  assert.match(report, /Other docs \(1; open any/);
  assert.match(report, /docs\/status\.md: AI Receptionist: implementation status/);
  assert.doesNotMatch(report, /- CHANGELOG/);
});


test('a project folder outside git is offered git init once; home and dump folders never (R63)', () => {
  const home = tmp();
  const env = { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude') };
  const project = path.join(home, 'Documents', 'console-os');
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, 'Makefile'), 'all:\n');
  fs.writeFileSync(path.join(home, 'README.md'), '# notes\n'); // the home folder holds a README too
  fs.mkdirSync(path.join(home, 'Downloads'));
  fs.writeFileSync(path.join(home, 'Downloads', 'package.json'), '{}');
  const plain = path.join(home, 'photos');
  fs.mkdirSync(plain);
  fs.writeFileSync(path.join(plain, 'a.jpg'), '');
  assert.equal(lib.takeGitInitQuestion(project, env), true);
  assert.equal(lib.takeGitInitQuestion(project, env), false); // once per folder and machine
  assert.equal(lib.takeGitInitQuestion(home, env), false);
  assert.equal(lib.takeGitInitQuestion(path.join(home, 'Downloads'), env), false);
  assert.equal(lib.takeGitInitQuestion(plain, env), false);
});

test('a repo with the old .graphifyignore header is still a Ruminator repo; only that line is reworded (R42, R61)', () => {
  const old = '# Ruminator (R42, R43): what a model reads. Code is always read, for free.';
  for (const header of [old, '# Ruminator: what a model reads. Code is always read, for free.']) {
    const dir = gitRepo();
    const rest = '\r\n*.png\r\n# End of Ruminator rules.\r\n# R42 is this repo\'s music library\r\nvendor/\r\n';
    fs.writeFileSync(path.join(dir, '.graphifyignore'), header + rest);
    spawnSync('git', ['-C', dir, 'add', '-A']);
    spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'setup']);
    assert.equal(lib.convertState(dir), 'ruminator', header);
    assert.equal(lib.ensureGraphifyignore(dir), header === old ? 'tidied' : false);
    const text = fs.readFileSync(path.join(dir, '.graphifyignore'), 'utf8');
    assert.equal(text, '# Ruminator: what a model reads. Code is always read, for free.' + rest, 'not added twice; the repo lines untouched');
    assert.equal(lib.ensureGraphifyignore(dir), false);
  }
});

test('a second .graphifyignore block added by an older Ruminator is removed (R42)', () => {
  const dir = tmp();
  const file = path.join(dir, '.graphifyignore');
  for (const eol of ['\n', '\r\n']) {
    fs.writeFileSync(file, `mine/${eol}`);
    lib.ensureGraphifyignore(dir);
    const good = fs.readFileSync(file, 'utf8');
    const block = good.slice(0, good.indexOf('mine/'));
    const oldBlock = block.replace('# Ruminator:', '# Ruminator (R42, R43):');
    fs.writeFileSync(file, oldBlock + good); // what 0.1.4 and earlier do
    assert.equal(lib.ensureGraphifyignore(dir), 'tidied');
    assert.equal(fs.readFileSync(file, 'utf8'), good);
    assert.equal(lib.ensureGraphifyignore(dir), false);
    const edited = good + block.replace('*.xlsx' + eol, '');
    fs.writeFileSync(file, edited);
    assert.equal(lib.ensureGraphifyignore(dir), false, 'an edited copy is the user\'s');
    assert.equal(fs.readFileSync(file, 'utf8'), edited);
  }
});
