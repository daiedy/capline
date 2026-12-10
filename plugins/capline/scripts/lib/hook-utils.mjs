/**
 * Shared helpers for Claude Code hook scripts (scripts/hooks/*.mjs).
 * Node built-ins only. Hook input arrives as JSON on stdin, see
 * https://code.claude.com/docs/en/hooks.md
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * The usual install locations of Node.js and its tools, tried behind the PATH a session has: a
 * session started from a desktop application may come without them. The same list as
 * bin/capline-hook.
 */
const NODE_BIN_DIRS = [
  '/opt/homebrew/bin',
  '/usr/local/bin',
  '/opt/homebrew/opt/node/bin',
  '/opt/homebrew/opt/node@22/bin',
];

/**
 * The largest hook string Claude Code hands to the model whole, in characters (probe fact F2,
 * Claude Code 2.1.322): a longer `additionalContext` is saved to a file and shown as a
 * 2,000-character preview. Per string, not per stdout; stderr and a deny reason are not cut (F6).
 */
export const HOOK_OUTPUT_MAX = 10_000;

/** Whole outputs and saved reports the hooks point to by path (ADR-0031), pruned by SessionStart. */
export const LOGS_DIR = '.pipeline/logs';
/**
 * Role briefs, `<agent-type>-<phase>.md` (ADR-0031 decision 2): written by feature-brief.mjs, read
 * by the agents and counted as brief characters by the context card (D18).
 */
export const BRIEF_DIR = '.pipeline/brief';
/** Age at which SessionStart prunes LOGS_DIR and the briefs, as the MCP audit. */
export const LOGS_RETENTION_DAYS = 14;

/**
 * The plugin folder, where the scripts, the agents and the templates live: scripts/lib is two
 * levels below it. Inside Claude Code CLAUDE_PLUGIN_ROOT names the same folder.
 */
export function pluginRoot() {
  return path.resolve(import.meta.dirname, '..', '..');
}

/**
 * The name of a plugin, from its manifest.
 * @param {string} [pluginDir] the plugin folder; this plugin by default
 * @returns {string} the name; '' when the folder has no readable manifest
 */
export function pluginName(pluginDir = pluginRoot()) {
  try {
    const manifest = path.join(pluginDir, '.claude-plugin', 'plugin.json');
    const { name } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    return typeof name === 'string' ? name : '';
  } catch {
    return '';
  }
}

/**
 * The role of an agent type: the type without the plugin it comes from. Claude Code names a plugin
 * agent `<plugin>:<type>` (nested folders add segments), a project's own agent by its bare type;
 * the role tables of the pipeline (briefs, phases) are keyed by the bare type.
 * @param {string} agentType the agent type as a hook input gives it
 * @returns {string} the last segment; '' for an empty type
 */
export function agentRole(agentType) {
  return String(agentType ?? '')
    .split(':')
    .pop();
}

/**
 * `require` as the project resolves it. A script of the plugin lives outside the project, so a
 * bare import of a package the project installs (`@sap/cds`) would not find it from here.
 * @param {string} root project root
 * @returns {NodeJS.Require} resolves from the project's node_modules
 */
export function projectRequire(root) {
  return createRequire(path.join(root, 'package.json'));
}

let cachedRoot = null;
/**
 * The project a script works on, never the folder the script lives in: CLAUDE_PROJECT_DIR when
 * Claude Code runs the script (a hook, a skill), else the top of the git checkout around the
 * working directory, else the working directory. Answered once per process and working directory.
 */
export function repoRoot() {
  const fromEnv = process.env.CLAUDE_PROJECT_DIR;
  if (fromEnv) return path.resolve(fromEnv);
  const cwd = process.cwd();
  if (cachedRoot?.cwd === cwd) return cachedRoot.root;
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' });
  const root = top.status === 0 && top.stdout.trim() ? top.stdout.trim() : cwd;
  cachedRoot = { cwd, root };
  return root;
}

/** Read the whole stdin and parse it as JSON; returns {} on any failure. */
/**
 * Reads the hook input JSON from stdin. `fs.readFileSync(0)` fails with EAGAIN when the parent
 * has not written to the pipe yet (observed with piped smoke tests), so read in a loop and wait
 * briefly on EAGAIN instead of silently returning `{}`.
 */
export function readStdinJson() {
  const chunks = [];
  const buf = Buffer.alloc(65536);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  let retries = 0;
  for (;;) {
    let n;
    try {
      n = fs.readSync(0, buf, 0, buf.length, null);
    } catch (e) {
      if (e.code === 'EAGAIN' && retries++ < 300) {
        Atomics.wait(pause, 0, 0, 10);
        continue;
      }
      break;
    }
    if (n === 0) break;
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  try {
    const raw = Buffer.concat(chunks).toString('utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/** Environment with the usual Node binary directories behind the PATH the process has. */
export function envWithNode(extra = {}) {
  const current = process.env.PATH || '';
  const parts = [...current.split(':'), ...NODE_BIN_DIRS].filter(Boolean);
  return { ...process.env, PATH: [...new Set(parts)].join(':'), ...extra };
}

/**
 * Run a command synchronously.
 * @returns {{code:number|null, stdout:string, stderr:string, timedOut:boolean}}
 */
export function run(cmd, args = [], { cwd = repoRoot(), timeoutMs = 60_000, env } = {}) {
  const res = spawnSync(cmd, args, {
    cwd,
    env: envWithNode(env),
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
  });
  const timedOut = res.error?.code === 'ETIMEDOUT';
  return {
    code: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || (res.error ? String(res.error.message) : ''),
    timedOut,
  };
}

/** Convert an absolute or relative path to a posix path relative to the repo root. */
export function rel(p, root = repoRoot()) {
  if (!p) return '';
  const abs = path.isAbsolute(p) ? p : path.resolve(root, p);
  return path.relative(root, abs).split(path.sep).join('/');
}

/** True when the relative path lies inside the repository. */
export function insideRepo(relPath) {
  return relPath !== '' && !relPath.startsWith('..') && !path.isAbsolute(relPath);
}

function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else {
          re += '.*';
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '{' && glob.indexOf('}', i) !== -1) {
      // Before the escape branch, which lists `{` too: in that order every brace glob had
      // matched nothing (CHANGELOG 2026-10-25). An unclosed `{` falls through and is escaped.
      const end = glob.indexOf('}', i);
      const alts = glob
        .slice(i + 1, end)
        .split(',')
        .map((s) => s.replace(/[.+^${}()|[\]\\*?]/g, '\\$&'));
      re += '(?:' + alts.join('|') + ')';
      i = end;
    } else if ('.+^${}()|[]\\'.includes(c)) {
      re += '\\' + c;
    } else {
      re += c;
    }
  }
  return new RegExp('^' + re + '$');
}

/**
 * Glob-like matcher: `**` any depth, `*` within a segment, `{a,b}` alternatives. Alternatives are
 * literal text (no wildcard, no nesting inside braces); an unclosed `{` and a lone `}` match
 * themselves. Patterns are matched against a posix path relative to the repo root.
 */
export function isUnder(relPath, patterns) {
  const list = Array.isArray(patterns) ? patterns : [patterns];
  return list.some((g) => globToRegExp(g).test(relPath));
}

/**
 * Changed files from `git status --porcelain -uall`, including untracked.
 * @returns {{status:string, path:string}[]}
 */
export function changedFiles(root = repoRoot(), pathspecs = []) {
  const res = run('git', ['status', '--porcelain', '-uall', '--', ...pathspecs], {
    cwd: root,
    timeoutMs: 20_000,
  });
  if (res.code !== 0) return [];
  return res.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const status = line.slice(0, 2);
      let p = line.slice(3);
      if (p.includes(' -> ')) p = p.split(' -> ').pop();
      return { status: status.trim(), path: p.replace(/^"|"$/g, '') };
    });
}

export function currentBranch(root = repoRoot()) {
  const res = run('git', ['branch', '--show-current'], { cwd: root, timeoutMs: 10_000 });
  return res.code === 0 ? res.stdout.trim() : '';
}

export function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/**
 * Cuts a field of a log record (the audit `subject`, a justification text) to `max` characters
 * with a visible marker. Never for output a hook relays to the model: that goes through relay().
 */
export function truncate(text, max = 1500) {
  if (!text) return '';
  return text.length > max
    ? text.slice(0, max) + `\n... (truncated, ${text.length} characters total)`
    : text;
}

/** Writes `text` to a new `LOGS_DIR/<name>-<UTC stamp>.log` under `root`; the absolute path. */
function writeLog(root, name, text) {
  const dir = path.join(root, LOGS_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = `${String(name).replace(/[^A-Za-z0-9_.-]/g, '_')}-${stamp}`;
  for (let i = 1; ; i++) {
    const file = path.join(dir, `${base}${i > 1 ? `-${i}` : ''}.log`);
    try {
      fs.writeFileSync(file, text, { flag: 'wx' });
      return file;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}

/**
 * Relays tool output into a hook string without a cut (ADR-0031 decision 4): the text whole when it
 * has at most HOOK_OUTPUT_MAX characters; otherwise the whole goes to a log under LOGS_DIR and the
 * result is `summarize(text)`, the writer's summary by structure (counts per rule or file, the
 * failed test names), followed by one line with the log path. No head, no tail, and the summary is
 * returned whole whatever its length (stderr and a deny reason are not cut by Claude Code, F6).
 * A log that cannot be written leaves the text whole: longer, but nothing is lost.
 * With `keep` the log is written for a text that fits as well, and the whole text is followed by
 * one line with its path (the Stop gate's red `npm test`: the path is always printed).
 * @param {string} root repo root; the log lands under it
 * @param {string} name log name prefix; characters outside `[A-Za-z0-9_.-]` become `_`
 * @param {string} text the whole output
 * @param {(text: string) => string} summarize the summary by structure of `text`, without the path
 * @param {{keep?: boolean}} [options] `keep`: write the log whatever the length
 * @returns {string} the text, or the summary, with the repo-relative log path when one was written
 */
export function relay(root, name, text, summarize, { keep = false } = {}) {
  const whole = String(text ?? '');
  const fits = whole.length <= HOOK_OUTPUT_MAX;
  if (fits && !keep) return whole;
  let file;
  try {
    file = writeLog(root, name, whole);
  } catch {
    return whole;
  }
  const bytes = Buffer.byteLength(whole);
  const [body, tail] = fits
    ? [whole, `The whole output (${bytes} bytes) is also saved in ${rel(file, root)}.`]
    : [
        summarize(whole),
        `The whole output (${bytes} bytes) is in ${rel(file, root)}; read it there.`,
      ];
  return body.endsWith('\n') ? `${body}${tail}\n` : `${body}\n${tail}`;
}

/**
 * The counts of `keys` as lines `  <key>: <n>`, the most frequent first, ties by key: the body of a
 * relay() summary by structure.
 * @param {string[]} keys one key per finding (a rule, a file, a reason)
 * @returns {string} the lines joined with `\n`
 */
export function countLines(keys) {
  const counts = new Map();
  for (const k of keys) counts.set(k, (counts.get(k) || 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `  ${k}: ${n}`)
    .join('\n');
}

/** Print JSON to stdout for Claude Code to parse. */
export function emitJson(obj) {
  process.stdout.write(JSON.stringify(obj));
}

/** Find the nearest ancestor directory (inclusive) that contains `marker`. */
export function findUp(startDir, marker, stopAt = repoRoot()) {
  let dir = startDir;
  for (;;) {
    if (fs.existsSync(path.join(dir, marker))) return dir;
    if (dir === stopAt || dir === path.dirname(dir)) return null;
    dir = path.dirname(dir);
  }
}

/**
 * A Markdown section by its exact heading line, from the heading to the line before the next
 * `## ` heading; '' when absent. Reading by structure, never by a line count (ADR-0018).
 */
export function readSection(file, heading) {
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    const start = lines.findIndex((l) => l.trim() === heading);
    if (start < 0) return '';
    let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
    if (end < 0) end = lines.length;
    return lines.slice(start, end).join('\n');
  } catch {
    return '';
  }
}

/**
 * The one JSONL reader of the pipeline: the MCP audit, the metrics event log and the Claude Code
 * transcripts (ADR-0014, ADR-0022). Missing file: []; unparsable lines are skipped. `map` runs per
 * parsed line, so a caller that keeps only a few fields never holds the whole raw record set.
 */
export function readJsonl(file, map = (x) => x) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  return text
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [map(JSON.parse(line))];
      } catch {
        return [];
      }
    });
}

export function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}
