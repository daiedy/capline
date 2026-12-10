/**
 * UserPromptSubmit hook: marks `/capline:spec` and `/capline:feature` commands in the metrics event log (D10, the
 * feature join); counts nothing (D13: prompts, hand-backs and notifications come from the
 * transcript). ADR-0022, docs/metrics/data-flow.md section 2. Record:
 *   { event: 'prompt', command?, arg? }
 * `command` is the leading `/<skill>` token without the slash; `arg` is the token after it, kept
 * only for `spec` and `feature` and only when it is an issue id (`#14`) or a lowercase kebab name
 * (`pipeline-metrics`); any other command records `command` alone. Nothing else of the prompt is
 * read or stored: a plain prompt yields `{ event: 'prompt' }`.
 * Never blocks and never prints: plain stdout of this event is added to Claude's context.
 */
import { pluginName, readStdinJson, repoRoot } from '../lib/hook-utils.mjs';
import { appendMetric } from '../lib/metrics-log.mjs';
import { gateOn } from '../lib/project-config.mjs';

// A project cannot disable one hook of a plugin in Claude Code: its own switch does (gates in
// .claude/pipeline.json).
if (!gateOn(repoRoot(), 'user-prompt')) process.exit(0);

/** A skill or command token: lowercase, plugin scope allowed (`ui5:ui5-best-practices`). */
const COMMAND = /^\/([a-z][a-z0-9:_-]{0,63})(?=\s|$)/;
const ARG = /^(?:#\d{1,9}|[a-z0-9-]{1,80})$/;
/** The commands whose argument names a feature (D10, `promptWindows`). */
const FEATURE_COMMANDS = new Set(['spec', 'feature']);

/** The metrics fields of a prompt: the command token and a safe argument, never the text. */
function promptMarker(prompt) {
  const text = typeof prompt === 'string' ? prompt.trimStart() : '';
  const m = text.match(COMMAND);
  if (!m) return {};
  // A skill of this plugin is typed with the plugin's name before it; the marker carries the
  // skill alone, as the metrics read it. Another plugin's command keeps its scope.
  const own = `${pluginName()}:`;
  const command = m[1].startsWith(own) ? m[1].slice(own.length) : m[1];
  if (!FEATURE_COMMANDS.has(command)) return { command };
  const first = text.slice(m[0].length).trimStart().split(/\s/, 1)[0];
  return ARG.test(first) ? { command, arg: first } : { command };
}

try {
  const input = readStdinJson();
  appendMetric(repoRoot(), input.session_id, { event: 'prompt', ...promptMarker(input.prompt) });
} catch {
  // metrics are best effort: never block a prompt
}
process.exit(0);
