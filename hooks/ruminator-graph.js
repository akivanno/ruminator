#!/usr/bin/env node
// Ruminator — graph hook. SessionStart: .gitignore, then refresh .abomasus/ in a detached worker.
// UserPromptSubmit: tell Claude once per session what the last refresh produced.
// `--worker <root>`: the background refresh itself.
'use strict';
const path = require('path');
const { spawn } = require('child_process');
const lib = require('./ruminator-graph-lib');
const { getClaudeDir } = require('./ruminator-config');

function say(event, text) {
  if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }));
}

function onSessionStart(data) {
  const lines = [];
  const old = lib.leftovers(getClaudeDir());
  if (old.length) {
    lines.push(`Ruminator: this machine also has ${old.join(', ')}. Ruminator replaces them; running both duplicates hooks and builds a second graph. Tell the user once, in one line, that they can remove them.`);
  }
  const root = lib.projectRoot(data.cwd || process.cwd());
  if (root) {
    try {
      const ignore = lib.ensureGitignore(root);
      if (ignore === 'added') lines.push(`Ruminator added ${lib.OUT}/ to .gitignore in this repo; mention it to the user once.`);
      if (ignore === 'tracked') lines.push(`Ruminator: ${lib.OUT}/ is committed in this repo, so .gitignore was left alone.`);
    } catch (e) {
      lines.push(`Ruminator could not update .gitignore: ${e.message}`);
    }
    try { lib.markSeen(root, data.session_id); } catch (_) { /* report may repeat once */ }
    const child = spawn(process.execPath, [path.join(__dirname, 'ruminator-graph.js'), '--worker', root], {
      detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.unref();
  }
  say('SessionStart', lines.join('\n'));
}

function onPrompt(data) {
  const root = lib.projectRoot(data.cwd || process.cwd());
  if (root) say('UserPromptSubmit', lib.pendingReport(root, data.session_id));
}

function main() {
  if (process.env.RUMINATOR_CHILD) process.exit(0);
  const w = process.argv.indexOf('--worker');
  if (w !== -1) {
    lib.worker(path.resolve(process.argv[w + 1])).finally(() => process.exit(0));
    return;
  }
  let input = '';
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    try {
      const data = JSON.parse(input.replace(/^﻿/, '') || '{}');
      if (data.hook_event_name === 'SessionStart') onSessionStart(data);
      else if (data.hook_event_name === 'UserPromptSubmit') onPrompt(data);
    } catch (e) {
      // Fail open: a broken graph hook must never block the session.
    }
    process.exit(0);
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', c => { input += c; });
  process.stdin.on('end', finish);
  process.stdin.on('error', finish);
  setTimeout(finish, 1000); // ponytail #443: stdin can hang on Windows
}

main();
