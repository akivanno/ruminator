// Self-check for the hint wrapper. Run: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const lib = require('../hooks/ruminator-graph-lib');

// Real graphify 0.9.130 hook-guard output, captured on the sample repo.
const SEARCH = 'graphify: this project has a knowledge graph at .abomasus/graph.json. `graphify query "<question>"` returns the files and relations that matter for a question, usually in far fewer tokens than grepping raw files. Finding where something lives is what the graph answers; grep finds exact text in files the graph has already named.\nStart with: `graphify explain "apply_tax()"`\nWhat the graph already has for this call:\n- apply_tax() (py/tax.py L3)';
const READ = 'graphify: this project has a knowledge graph at .abomasus/graph.json. `graphify query "<question>"` (scoped subgraph), `graphify explain "<concept>"` and `graphify path "<A>" "<B>"` show which files and lines matter — usually in far fewer tokens than reading source files one by one. Reading a file directly works best once the graph has pointed to the exact lines.\nStart with: `graphify explain "tax.py"`\nWhat the graph already has for this call:\n- apply_tax() (py/tax.py L3)';
const STALE = 'graphify-out/graph.json exists but may be STALE (pending changes since the last build). Prefer `graphify query "<question>"` for orientation once the graph is current; run `graphify update` to refresh it. Searching directly is fine.';
const QUERY_HINT = 'graphify: this project has a knowledge graph.\nStart with: `graphify query "cart total"`\nWhat the graph already has for this call:\n- total() (web/math.js L2)';

test('hints point at the MCP tools and keep the call-specific nodes (R27)', () => {
  for (const text of [SEARCH, READ, STALE, QUERY_HINT]) {
    const out = lib.rewriteHint(text);
    assert.doesNotMatch(out, /`graphify /, 'no graphify CLI advice left');
    assert.doesNotMatch(out, /graphify-out/);
    assert.match(out, /mcp__plugin_ruminator_graphify__/);
  }
  assert.match(lib.rewriteHint(SEARCH), /Start with: get_neighbors with label "apply_tax\(\)" \(if that matches more than one node, prefix its file: FILE::label\)\nWhat the graph already has for this call:\n- apply_tax\(\) \(py\/tax\.py L3\)$/);
  assert.match(lib.rewriteHint(READ), /get_neighbors with label "tax\.py"/);
  assert.match(lib.rewriteHint(QUERY_HINT), /query_graph with question "cart total"/);
  assert.match(lib.rewriteHint(STALE), /catches up by itself before your next graph question/);
  assert.match(lib.rewriteHint(SEARCH), /FILE::label/, 'ambiguous labels: say how to narrow them');
  assert.equal(lib.isStaleHint(STALE), true);
  assert.equal(lib.isStaleHint(SEARCH), false, 'a node named "stale" further down is not a stale graph');
});

test('which calls get a hint (R4)', () => {
  const pre = (tool_name, tool_input = {}) => lib.guardKind({ hook_event_name: 'PreToolUse', tool_name, tool_input });
  assert.equal(pre('Grep'), 'search');
  assert.equal(pre('Read'), 'read');
  assert.equal(pre('Glob'), 'read');
  assert.equal(pre('Bash', { command: 'grep -rn apply_tax py/' }), 'search');
  assert.equal(pre('Bash', { command: 'git status && cat py/tax.py' }), 'search');
  assert.equal(pre('Bash', { command: 'Get-Content py/tax.py' }), 'search');
  assert.equal(pre('Bash', { command: 'git status' }), null);
  assert.equal(pre('Bash', { command: 'git gc' }), null);
  assert.equal(pre('Bash', { command: 'cat > notes.md <<EOF' }), null, 'writing a file is not reading one');
  assert.equal(pre('Bash', { command: 'cat py/tax.py > copy.py' }), 'search');
  assert.equal(pre('PowerShell', { command: 'Get-Content py/tax.py' }), 'search');
  assert.equal(pre('PowerShell', { command: 'git log -1' }), null);
  assert.equal(pre('Bash', { command: 'npm run catalog' }), null);
  assert.equal(pre('Edit'), null);
  assert.equal(lib.guardKind({ hook_event_name: 'SessionStart', source: 'compact' }), 'compact');
  assert.equal(lib.guardKind({ hook_event_name: 'SessionStart', source: 'startup' }), null);
});

test('skip graphify once the agent has had its hints (R4)', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruminator-guard-'));
  const dir = path.join(root, '.abomasus', 'cache', 'hook_sessions');
  fs.mkdirSync(dir, { recursive: true });
  const data = { session_id: 'abc-1', agent_id: 'agent-9' };
  assert.equal(lib.nudgesSpent(root, data), false);
  const key = 'abc-1-' + require('crypto').createHash('sha256').update('agent-9').digest('hex').slice(0, 16);
  fs.writeFileSync(path.join(dir, key + '.nudges'), String(lib.NUDGE_CAP - 1));
  assert.equal(lib.nudgesSpent(root, data), false);
  fs.writeFileSync(path.join(dir, key + '.nudges'), String(lib.NUDGE_CAP));
  assert.equal(lib.nudgesSpent(root, data), true);
  assert.equal(lib.nudgesSpent(root, { session_id: 'abc-1' }), false, 'the main agent has its own budget');
});
