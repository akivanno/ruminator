#!/usr/bin/env node
// Ruminator — wraps graphify's hint hooks (graphify hook-guard: PreToolUse hints, restate after
// compaction) so they run against .abomasus/ and send Claude to the MCP tools, not the graphify CLI.
// Adapted from graphify's hooks/hooks.json (Apache-2.0, see LICENSES/graphify-Apache-2.0.txt); modified by Ruminator.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const lib = require('./ruminator-graph-lib');

function handle(raw) {
  const data = JSON.parse(raw.replace(/^﻿/, '') || '{}');
  const kind = lib.guardKind(data);
  if (!kind) return;
  const root = lib.projectRoot(data.cwd || process.cwd());
  if (!root || !fs.existsSync(path.join(root, lib.OUT, 'graph.json'))) return;
  if (kind !== 'compact' && lib.nudgesSpent(root, data)) return;
  const r = spawnSync('uvx', [...lib.GRAPHIFY, 'hook-guard', kind], {
    cwd: root, input: raw, env: lib.graphifyEnv(), encoding: 'utf8', timeout: 8000, windowsHide: true,
  });
  if (r.status !== 0 || !r.stdout.trim()) return;
  const out = JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
  const spec = out.hookSpecificOutput || {};
  // graphify calls the graph stale when a file changed after the last build: refresh it now, not next session.
  if (lib.isStaleHint(String(spec.additionalContext || ''))) lib.startWorker(root);
  for (const key of ['additionalContext', 'permissionDecisionReason']) {
    if (typeof spec[key] === 'string') spec[key] = lib.rewriteHint(spec[key]);
  }
  process.stdout.write(JSON.stringify(out));
}

function main() {
  if (process.env.RUMINATOR_CHILD) process.exit(0);
  let input = '';
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    try { handle(input); } catch (_) { /* fail open: a hint must never block a tool call */ }
    process.exit(0);
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', c => { input += c; });
  process.stdin.on('end', finish);
  process.stdin.on('error', finish);
  setTimeout(finish, 1000); // ponytail #443: stdin can hang on Windows
}

main();
