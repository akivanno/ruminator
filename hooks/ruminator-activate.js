#!/usr/bin/env node
// Adapted from ponytail (MIT, see LICENSES/ponytail-MIT.txt); renamed for Ruminator.
// Ruminator: graphify's own `claude -p` runs carry RUMINATOR_CHILD; stay out of them.
if (process.env.RUMINATOR_CHILD) process.exit(0);
// ruminator — Claude Code SessionStart activation hook (also Codex, Copilot,
// Grok, CodeBuddy and Cursor sessionStart)
//
// Runs on every session start:
//   1. Writes flag file at $CLAUDE_CONFIG_DIR/.ruminator-active (defaults to ~/.claude)
//   2. Emits ruminator ruleset as hidden SessionStart context
// Modified by Ruminator: ponytail's status line setup nudge removed.

const path = require('path');
const { execFileSync } = require('child_process');
const { getDefaultMode } = require('./ruminator-config');
const { getRuminatorInstructions } = require('./ruminator-instructions');
const {
  clearMode,
  cursorRuleNotice,
  cursorRulePath,
  isCursor,
  readMode,
  setMode,
  writeHookOutput,
} = require('./ruminator-runtime');

function activate(mode) {
  // "off" mode — skip activation entirely, don't write flag or emit rules
  if (mode === 'off') {
    clearMode();
    process.exit(0);
  }

  // Cursor with the always-on rule in the workspace: the rule already carries the
  // ruleset and would contradict any other level, so leave the flag alone and
  // hand the model a one-line notice instead of a second copy (#817).
  if (isCursor) {
    const rule = cursorRulePath();
    if (rule) {
      try {
        writeHookOutput('SessionStart', mode, cursorRuleNotice(rule));
      } catch (e) {
        // Silent fail — stdout closed/EPIPE at hook exit must not surface as a hook failure
      }
      process.exit(0);
    }
  }

  // 1. Write flag file
  try {
    setMode(mode);
  } catch (e) {
    // Silent fail -- flag is best-effort, don't block the hook
  }

  // 2. Emit the ruminator ruleset, filtered to the active intensity level.
  let output = getRuminatorInstructions(mode);

  // 2b. Codebase map: what already exists, so "reuse first" costs no search. Fail open: the map
  // gets 3 s, well inside the 15 s hook limit, so a stalled map never costs the rules (#1079, #1157).
  // shortcut: a map slower than 3 s is still dropped; a cached per-repo map would lift that if it shows up.
  if (mode !== 'review' && process.env.RUMINATOR_MAP !== '0') try {
    const map = execFileSync(process.execPath, [path.join(__dirname, 'ruminator-map.js')], {
      encoding: 'utf8', timeout: 3000, maxBuffer: 64 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    }).trimEnd();
    if (map) output += '\n\n' + map;
  } catch (e) { /* no map */ }

  try {
    writeHookOutput('SessionStart', mode, output);
  } catch (e) {
    // Silent fail — stdout closed/EPIPE at hook exit must not surface as a hook failure
  }
}

// Compaction re-runs SessionStart inside the same conversation, so it keeps the
// live level (or stays off after "stop ruminator") instead of resetting to the
// default. Claude Code and Codex pass the trigger as `source` on stdin; reading
// it there keeps the hook entry, and the trust Codex gave it, unchanged.
let input = '';
let done = false;

function finish() {
  if (done) return;
  done = true;
  let source = '';
  try {
    // Strip UTF-8 BOM some shells prepend when piping (breaks JSON.parse)
    source = JSON.parse(input.replace(/^\uFEFF/, '')).source;
  } catch (e) {
    // No payload, or an unparseable one: treat it as a fresh session
  }
  activate(source === 'compact' ? (readMode() || 'off') : getDefaultMode());
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
// Never hang the session start (#443, #790): like the mode tracker, recover on a
// stdin error or after a short ref'd fallback, and start at the default level.
process.stdin.on('end', () => { finish(); process.exit(0); });
process.stdin.on('error', () => { finish(); process.exit(0); });
setTimeout(() => { finish(); process.exit(0); }, 1000);
