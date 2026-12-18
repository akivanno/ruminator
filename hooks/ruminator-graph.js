#!/usr/bin/env node
// Ruminator — graph hook. SessionStart: .gitignore, then refresh .abomasus/ in a detached worker.
// PreToolUse on a graphify MCP tool: check before use, so the graph matches the files on disk.
// UserPromptSubmit: tell Claude once per session what the last background refresh produced.
// `--worker <root> [mode]`: the background refresh itself. `--sync`: the same check for the skills, prints one line.
'use strict';
const path = require('path');
const lib = require('./ruminator-graph-lib');
const { getClaudeDir } = require('./ruminator-config');

function say(event, text) {
  if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }));
}

function onSessionStart(data) {
  const lines = [];
  // After compaction Claude has forgotten it already told the user; don't make it say so again.
  const old = data.source === 'compact' ? [] : lib.leftovers(getClaudeDir());
  if (old.length) {
    lines.push(`Ruminator: this machine also has ${old.join(', ')}. Ruminator replaces them; running both duplicates hooks and builds a second graph. Tell the user once, in one line, that they can remove them.`);
  }
  const root = lib.projectRoot(data.cwd || process.cwd());
  if (root) {
    try {
      const ignore = lib.ensureGitignore(root);
      if (ignore === 'added') lines.push(`Ruminator set .gitignore in this repo: ${lib.OUT}/readings/ (doc readings shared with the team through git, so nobody pays to read the same doc twice) is committed, the rest of ${lib.OUT}/ stays on this machine. Mention it to the user once.`);
      if (ignore === 'tracked') lines.push(`Ruminator: ${lib.OUT}/ is committed in this repo, so .gitignore was left alone.`);
      if (ignore === 'blocked') lines.push(`Ruminator: another ignore rule (global, or .git/info/exclude) hides ${lib.OUT}/readings/, so doc readings are not shared with the team. Tell the user once.`);
    } catch (e) {
      lines.push(`Ruminator could not update .gitignore: ${e.message}`);
    }
    try {
      if (lib.ensureGraphifyrc(root)) lines.push('Ruminator wrote .graphifyrc in this repo so HTML is read as code, for free, instead of by a model. Mention it to the user once; it is meant to be committed.');
    } catch (e) {
      lines.push(`Ruminator could not update .graphifyrc: ${e.message}`);
    }
    try {
      if (lib.ensureGraphifyignore(root)) lines.push('Ruminator added rules to .graphifyignore in this repo saying what a model reads: images only in design and doc folders (mockups, wireframes, diagrams), and never licenses, changelogs, dependency lists, spreadsheets, templates or test inputs. Code is always read, for free. Mention it to the user once; it is meant to be committed.');
    } catch (e) {
      lines.push(`Ruminator could not update .graphifyignore: ${e.message}`);
    }
    try {
      const req = lib.requirementsLine(root);
      if (req) lines.push(req + ' Follow the requirements rules in Ruminator mode.');
    } catch (_) { /* no line this session */ }
    try {
      // Once per repo and machine, and only while the mode is on (R61).
      if (lib.writeRepoState(root) === 'ask' && lib.readMode() !== 'off') {
        lib.markConvertAsked(root);
        lines.push("Ruminator: this repo is not a Ruminator repo yet. Before you work on the user's first request, ask once, in one short question, whether to make it one now, naming the parts in one line each: gather its requirement docs into docs/requirements/ (or draft them from the code when it has none), explain and offer enabling Ruminator for the team, and commit the setup in one commit (on a new branch when on the default branch; nothing is pushed). On yes, run the ruminator:convert skill, then go on with the request. On no, go on with the request; it is not asked again in this repo, and /ruminator:convert does it later.");
      }
    } catch (_) { /* asked next session */ }
    try { lib.markSeen(root, data.session_id); } catch (_) { /* report may repeat once */ }
    lib.startWorker(root);
  }
  say('SessionStart', lines.join('\n'));
}

// Whatever changed the files (Claude, an editor, a stash, a checkout), the graph catches up here.
async function onGraphTool(data) {
  const root = lib.projectRoot(data.cwd || process.cwd());
  if (root) say('PreToolUse', await lib.syncRefresh(root, { capMs: lib.TOOL_CAP_MS, quiet: true }));
}

function onPrompt(data) {
  const root = lib.projectRoot(data.cwd || process.cwd());
  if (!root) return;
  try { lib.writeRepoState(root); } catch (_) { /* the band keeps its last state */ }
  say('UserPromptSubmit', lib.pendingReport(root, data.session_id));
}

function main() {
  if (process.env.RUMINATOR_CHILD) process.exit(0);
  if (process.argv.includes('--status')) {
    // For /ruminator:help: what Ruminator is doing in this repo (R56).
    let text = null;
    try { text = lib.statusReport(process.cwd()); } catch (_) { /* below */ }
    process.stdout.write((text || '- Status not available.') + '\n');
    process.exit(0);
  }
  if (process.argv.includes('--convert') || process.argv.includes('--team') || process.argv.includes('--team-enable')) {
    // For /ruminator:convert and /ruminator:team (R61, R30). The plugin root is this file's parent.
    const root = lib.projectRoot(process.cwd());
    const pluginRoot = path.join(__dirname, '..');
    let text;
    try {
      if (!root) text = 'Ruminator: this folder is not in a git repo.';
      else if (process.argv.includes('--convert')) text = lib.convertReport(root, pluginRoot, getClaudeDir());
      else if (process.argv.includes('--team')) text = lib.teamLine(root, pluginRoot, getClaudeDir());
      else {
        const team = lib.teamSource(pluginRoot, getClaudeDir());
        text = team.why ? `Team: not enabled: ${team.why}.`
          : lib.enableTeam(root, team) ? 'Team: enabled. .claude/settings.json now names Ruminator\'s marketplace and turns Ruminator on.'
            : 'Team: already enabled in .claude/settings.json.';
      }
    } catch (e) { text = `Ruminator: ${e.message}`; }
    process.stdout.write(text + '\n');
    process.exit(0);
  }
  if (process.argv.includes('--requirements')) {
    // For /ruminator:capture: where requirements live and the next free ID, read when the skill loads.
    let line = null;
    try { line = lib.requirementsLine(lib.projectRoot(process.cwd()) || process.cwd(), { withCheck: true }); } catch (_) { /* below */ }
    process.stdout.write((line || 'Ruminator: no requirement docs found in this repo.') + '\n');
    process.exit(0);
  }
  if (process.argv.includes('--sync')) {
    lib.syncRefresh(lib.projectRoot(process.cwd()))
      .then(line => process.stdout.write(line + '\n'), e => process.stdout.write('Ruminator graph: refresh failed (' + e.message + '). Use Grep and Read.\n'))
      .finally(() => process.exit(0));
    return;
  }
  const w = process.argv.indexOf('--worker');
  if (w !== -1) {
    lib.worker(path.resolve(process.argv[w + 1]), process.argv[w + 2]).finally(() => process.exit(0));
    return;
  }
  let input = '';
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    // Fail open: a broken graph hook must never block the session.
    new Promise(resolve => {
      const data = JSON.parse(input.replace(/^﻿/, '') || '{}');
      if (data.hook_event_name === 'SessionStart') onSessionStart(data);
      else if (data.hook_event_name === 'UserPromptSubmit') onPrompt(data);
      else if (data.hook_event_name === 'PreToolUse') return resolve(onGraphTool(data));
      resolve();
    }).catch(() => {}).finally(() => process.exit(0));
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', c => { input += c; });
  process.stdin.on('end', finish);
  process.stdin.on('error', finish);
  setTimeout(finish, 1000); // ponytail #443: stdin can hang on Windows
}

main();
