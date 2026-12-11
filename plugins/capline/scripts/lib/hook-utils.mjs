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
import { LOCK_FILE } from './init-lock.mjs';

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
/** Whether a folder is the root of a CAP project: its package.json names `@sap/cds`, or it holds a model. */
function isCapRoot(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    if ({ ...pkg.dependencies, ...pkg.devDependencies }['@sap/cds'] !== undefined) return true;
  } catch {
    // no package.json: the model decides
  }
  return ['db', 'srv'].some((d) => {
    try {
      return fs.readdirSync(path.join(dir, d)).some((n) => n.endsWith('.cds'));
    } catch {
      return false;
    }
  });
}

/**
 * The project a script works on, never the folder the script lives in. CLAUDE_PROJECT_DIR when
 * Claude Code runs the script (a hook, a skill). From a terminal the answer is looked for from the
 * working directory up to the top of its git checkout, because a project may be one folder of a
 * repository (a package of a monorepo): the nearest folder the pipeline is set up in, else the
 * nearest root of a CAP project, else the top of the checkout, else the working directory.
 * Answered once per process and working directory.
 */
export function repoRoot() {
  const fromEnv = process.env.CLAUDE_PROJECT_DIR;
  if (fromEnv) return path.resolve(fromEnv);
  const cwd = process.cwd();
  if (cachedRoot?.cwd === cwd) return cachedRoot.root;
  const top = checkoutTop(cwd);
  const up = [];
  // Only inside the checkout: a folder above it is never this project.
  if (cwd === top || cwd.startsWith(top + path.sep))
    for (let d = cwd; ; d = path.dirname(d)) {
      up.push(d);
      if (d === top) break;
    }
  const root =
    up.find((d) => exists(path.join(d, LOCK_FILE))) ?? up.find((d) => isCapRoot(d)) ?? top;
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

const topCache = new Map();
/** The top of the git checkout around `dir`; `dir` itself outside a checkout. */
function checkoutTop(dir) {
  if (topCache.has(dir)) return topCache.get(dir);
  const res = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, encoding: 'utf8' });
  const top = res.status === 0 && res.stdout.trim() ? res.stdout.trim() : dir;
  topCache.set(dir, top);
  return top;
}

/**
 * The path of a command line tool the project can run, or null. The project's own install counts:
 * `node_modules/.bin` of `dir` or of a folder above it up to the top of its git checkout, where a
 * workspace keeps its tools. With `global` the command on the PATH counts too (`cds`, which CAP
 * installs globally). The pipeline runs a tool only from this path, never through `npx <tool>`:
 * without an install npx fetches the tool from the registry, and a hook would then run a
 * formatter or a linter the project never chose.
 * @param {string} dir the folder the tool runs in
 * @param {string} tool the command name
 * @param {{global?: boolean}} [options] also accept the command on the PATH
 * @returns {string|null} absolute path of the executable
 */
export function toolPath(dir, tool, { global = false } = {}) {
  const top = checkoutTop(dir);
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    const bin = path.join(d, 'node_modules', '.bin', tool);
    if (exists(bin)) return bin;
    if (d === top || path.dirname(d) === d) break;
  }
  if (!global) return null;
  for (const p of (envWithNode().PATH || '').split(':')) {
    if (p && exists(path.join(p, tool))) return path.join(p, tool);
  }
  return null;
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
  // git names a path from the top of the checkout whatever the working directory. A project that
  // is one folder of a repository gets its own files only, named from its own root, like every
  // pattern of the gates expects them.
  const shown = spawnSync('git', ['rev-parse', '--show-prefix'], { cwd: root, encoding: 'utf8' });
  const prefix = shown.status === 0 ? shown.stdout.trim() : '';
  const res = run(
    'git',
    ['status', '--porcelain', '-uall', '--', ...(pathspecs.length ? pathspecs : ['.'])],
    { cwd: root, timeoutMs: 20_000 }
  );
  if (res.code !== 0) return [];
  return res.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const status = line.slice(0, 2);
      let p = line.slice(3);
      if (p.includes(' -> ')) p = p.split(' -> ').pop();
      return { status: status.trim(), path: p.replace(/^"|"$/g, '') };
    })
    .filter((c) => c.path.startsWith(prefix))
    .map((c) => ({ ...c, path: c.path.slice(prefix.length) }));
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
  // Colour codes of a test runner or a compiler are noise for the reader of a hook's text.
  // eslint-disable-next-line no-control-regex
  const whole = String(text ?? '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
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
