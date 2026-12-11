/**
 * Per-file-type quality checks shared by the PostToolUse hook (Edit/Write) and the
 * git-based gates (SubagentStop, Stop), so a file written through Bash is checked too.
 * ADR-0016. Every check is advisory and returns a string note or null; a note that relays tool
 * output goes through relay(): whole up to HOOK_OUTPUT_MAX, else a summary by structure with the
 * path of the whole under .pipeline/logs/ (ADR-0031 decision 4). The scopes, the install
 * check and the one JSON-report reader of the linters are exported for the blocking lint gate of
 * SubagentStop (ADR-0029 amendment D-F).
 */
import path from 'node:path';
import fs from 'node:fs';
import { isUnder, run, relay, countLines, findUp, exists, toolPath } from './hook-utils.mjs';
import {
  stateShapeErrors,
  statePrintedBytes,
  planShapeErrors,
  contextShapeErrors,
  wikiPageShapeErrors,
  STATE_PRINT_BUDGET,
  WIKI_GENERATED_MARK,
} from './doc-shapes.mjs';
import { CONFIG_FILE, bundleLanguages, gateOn, wikiRuleAreas } from './project-config.mjs';

const TIMEOUT = 60_000;
const STALE_SCOPE = ['db/**', 'srv/**', 'app/**'];
// An app's package files are not registry sources (sourcesHash in registry-sources.mjs).
const STALE_EXCLUDE = [
  'app/**/webapp/localService/**',
  'app/**/webapp/test/**',
  'app/*/package.json',
  'app/*/package-lock.json',
];
// The UI5 files of the edit checks and of the SubagentStop lint gate (ADR-0029 amendment D): what
// ui5lint lints. Of XML that is views and fragments only (`**/{*.view.xml,*.fragment.xml}` in
// @ui5/linter); a call naming any other XML, such as localService/metadata.xml, fails as a whole.
export const UI5_SCOPE = [
  'app/**/webapp/**/*.{js,ts,html}',
  'app/**/webapp/**/*.{view,fragment}.xml',
  'app/**/webapp/manifest.json',
];
// ADR-0029 decision 7: the app ESLint (JSDoc gate of webapp/ext) runs on the app's own JavaScript.
export const APP_ESLINT_SCOPE = ['webapp/**/*.{js,ts}'];
/**
 * The project's own code outside the apps, formatted and linted with the tools of the project
 * root: handlers and tests in JavaScript or TypeScript, and the project's scripts.
 */
export const ROOT_CODE_SCOPE = ['srv/**/*.{js,ts}', 'test/**/*.{js,ts}', 'scripts/**/*.{js,mjs}'];
export const APP_ESLINT_EXCLUDE = ['webapp/test/**', 'webapp/localService/**'];

function markStale(root, r) {
  const dir = path.join(root, 'docs', 'registry');
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, '.stale'), `${new Date().toISOString()} ${r}\n`);
}

/**
 * Compiles one model file with the CAP runtime of the project. Not with the `cds` command: that
 * is whatever @sap/cds-dk the machine has, and one of another major version than the project's
 * runtime fails on its own output although the model is sound (cds-dk 10 beside @sap/cds 9).
 * Exit 3: the project has no runtime installed.
 */
const COMPILE_ONE = `
let cds;
try {
  cds = require('@sap/cds');
} catch {
  process.exit(3);
}
cds.root = process.cwd();
cds.load(process.argv[1]).then(
  () => {},
  (e) => {
    process.stderr.write(String((e && e.message) || e) + '\\n');
    process.exit(1);
  }
);
`;

function checkCds(root, r) {
  const res = run(process.execPath, ['-e', COMPILE_ONE, r], { cwd: root, timeoutMs: TIMEOUT });
  if (res.timedOut) return `cds compile ${r}: 60 s limit exceeded.`;
  // Without a runtime the model cannot be compiled here; session start says so once.
  if (res.code === 3) return null;
  if (res.code !== 0)
    return relay(
      root,
      'cds-compile',
      `cds compile ${r} failed:\n${res.stderr || res.stdout}`,
      () => `cds compile ${r} failed (exit ${res.code}).`
    );
  return null;
}

/** The npm package that brings a lint tool of an app. */
const TOOL_PACKAGE = { ui5lint: '@ui5/linter', eslint: 'eslint' };

/** The parsed package.json of a folder; `{}` without one. */
function packageOf(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) || {};
  } catch {
    return {};
  }
}

/** Whether the package.json of `dir` lists the folder `child` among its npm workspaces. */
function isWorkspaceOf(dir, child) {
  const set = packageOf(dir).workspaces;
  const patterns = Array.isArray(set) ? set : Array.isArray(set?.packages) ? set.packages : [];
  const rel = path.relative(dir, child).split(path.sep).join('/');
  return patterns.some((p) => typeof p === 'string' && isUnder(rel, [p.replace(/\/+$/, '')]));
}

/**
 * How an app stands to a lint tool (`ui5lint`, `eslint`), which decides what an edit says:
 * - `undeclared`: the app's package.json does not name the tool's package. The app never chose
 *   the tool: nothing runs and nothing is said on an edit (session start names it once).
 * - `missing`: declared and not installed. The edit says so, because `npm install` fixes it.
 * - `ready`: declared and installed, with `bin` the executable: the app's own install, or the
 *   root of an npm workspace the app belongs to, where npm keeps the tools of its packages. Any
 *   other install above the app does not count: it is another package's tool with another
 *   configuration, and npx would fetch a missing one from the registry (ADR-0029 amendment F).
 * @param {string} appDir absolute path of the app folder
 * @param {string} tool `ui5lint` or `eslint`
 * @returns {{state: 'undeclared'|'missing'|'ready', bin: string|null}} the state
 */
export function appTool(appDir, tool) {
  const pkg = packageOf(appDir);
  const declared = { ...pkg.dependencies, ...pkg.devDependencies }[TOOL_PACKAGE[tool]];
  if (declared === undefined) return { state: 'undeclared', bin: null };
  const own = path.join(appDir, 'node_modules', '.bin', tool);
  if (exists(own)) return { state: 'ready', bin: own };
  for (let d = path.dirname(appDir); path.dirname(d) !== d; d = path.dirname(d)) {
    const bin = path.join(d, 'node_modules', '.bin', tool);
    if (isWorkspaceOf(d, appDir) && exists(bin)) return { state: 'ready', bin };
    if (exists(path.join(d, '.git'))) break;
  }
  return { state: 'missing', bin: null };
}

/** The note of a skipped check: the app has not installed `tool`. */
export function notInstalledNote(root, appDir, tool) {
  const app = path.relative(root, appDir).split(path.sep).join('/') || '.';
  return `${app}: ${tool} is declared in ${app}/package.json and not installed, its check was skipped; run \`npm install\` in ${app}.`;
}

/**
 * The one reader of a linter's JSON report (ESLint, ui5lint) for the edit notes and the SubagentStop
 * gate. A run is clean only when its stdout parses as a report without messages; a run without a
 * report, an empty stdout included, is a failure with the exit code and the whole stderr (the
 * relay of the note or the block text decides the short form, ADR-0031 decision 4).
 * @param {{code: number|null, stdout: string, stderr: string, timedOut: boolean}} res the run
 * @param {string} cwd the directory the run started in; ui5lint paths are relative to it
 * @returns {{messages: object[]} | {failure: string}} findings with an absolute `file`, or the failure
 */
export function readLintReport(res, cwd) {
  if (res.timedOut) return { failure: 'failed: time limit exceeded' };
  let report;
  try {
    report = JSON.parse(res.stdout);
  } catch {
    report = null;
  }
  // ESLint: an array with absolute paths; ui5lint: an array or `{ files }`, paths relative to cwd.
  const files = Array.isArray(report) ? report : report?.files;
  if (!Array.isArray(files)) {
    const err = (res.stderr || res.stdout || '').trim() || 'no output';
    return { failure: `failed (exit ${res.code}) without a JSON report: ${err}` };
  }
  return {
    messages: files.flatMap((f) =>
      (f.messages || []).map((m) => ({ ...m, file: path.resolve(cwd, f.filePath || '') }))
    ),
  };
}

/**
 * `<tool> --format json <targets>` in `cwd`, read by `readLintReport`. The tool is the one the
 * project installed (`toolPath()`); a project without it has no findings of it.
 */
export function runLinter(tool, cwd, targets, timeoutMs = TIMEOUT, bin = toolPath(cwd, tool)) {
  if (!bin) return { messages: [] };
  const res = run(bin, ['--format', 'json', ...targets], { cwd, timeoutMs });
  return readLintReport(res, cwd);
}

/**
 * The advisory note of one linted file `r` (repo path); null without findings. Every finding, or
 * above HOOK_OUTPUT_MAX the counts per severity and rule with the path of the whole (relay()); a
 * run without a report likewise whole, or its verdict with the path.
 */
function lintNote(root, tool, r, result) {
  if (result.failure)
    return relay(
      root,
      `lint-${tool}`,
      `${tool} ${r}: ${result.failure}`,
      () => `${tool} ${r}: ${result.failure.split(':')[0]}.`
    );
  const msgs = result.messages;
  if (!msgs.length) return null;
  const errors = msgs.filter((m) => m.severity === 2).length;
  const head =
    tool === 'ui5lint'
      ? `${errors} errors, ${msgs.length - errors} warnings`
      : `${msgs.length} findings`;
  const severity = (m) => (m.severity === 2 ? 'error' : 'warn ');
  const lines = msgs.map(
    (m) =>
      `  ${severity(m)} ${m.line ?? '?'}:${m.column ?? '?'} ${m.message} (${m.ruleId || 'parse'})`
  );
  return relay(
    root,
    `lint-${tool}`,
    `${tool} ${r}: ${head}\n${lines.join('\n')}`,
    () =>
      `${tool} ${r}: ${head}, counted by severity and rule:\n` +
      countLines(msgs.map((m) => `${severity(m).trim()} ${m.ruleId || 'parse'}`))
  );
}

function checkJs(root, r) {
  const notes = [];
  // Formatting is the project's choice: only with its own Prettier, never one fetched for it.
  const prettier = toolPath(root, 'prettier');
  const fmt = prettier
    ? run(prettier, ['--write', r], { cwd: root, timeoutMs: TIMEOUT })
    : { code: 0 };
  if (fmt.code !== 0)
    notes.push(
      relay(
        root,
        'prettier',
        `prettier ${r}: ${fmt.stderr || fmt.stdout}`,
        () => `prettier ${r}: failed (exit ${fmt.code}).`
      )
    );
  // The root install is the precondition of every hook: no install check here (amendment F).
  const lint = lintNote(root, 'eslint', r, runLinter('eslint', root, [r]));
  if (lint) notes.push(lint);
  return notes;
}

function checkUi5(root, r) {
  const abs = path.resolve(root, r);
  const appDir = findUp(path.dirname(abs), 'ui5.yaml', root);
  if (!appDir) return [];
  const relToApp = path.relative(appDir, abs).split(path.sep).join('/');
  const lint = (tool) => {
    const { state, bin } = appTool(appDir, tool);
    if (state === 'undeclared') return null;
    if (state === 'missing') return notInstalledNote(root, appDir, tool);
    return lintNote(root, tool, r, runLinter(tool, appDir, [relToApp], TIMEOUT, bin));
  };
  const notes = [lint('ui5lint')];
  if (isUnder(relToApp, APP_ESLINT_SCOPE) && !isUnder(relToApp, APP_ESLINT_EXCLUDE))
    notes.push(lint('eslint'));
  return notes.filter(Boolean);
}

// Project language rule (CONVENTIONS, Languages): code and docs are English. Cyrillic is allowed
// only in i18n bundles, .texts.csv data and asserted test values (test files are skipped here).
const CYRILLIC_SCOPE = [
  'db/**',
  'srv/**',
  'app/**/annotations/**',
  'app/**/annotations.cds',
  'app/**/webapp/ext/**',
  'scripts/**',
  'templates/**',
  'docs/**',
  'CLAUDE.md',
  'README.md',
  '.claude/**',
];
const CYRILLIC_EXCLUDE = [
  '**/*_ru.properties',
  '**/*.texts.csv',
  '**/*.snap',
  'docs/ai-pipeline-plan.md',
  'scripts/build-plan-page.py',
  'test/**',
  'app/**/webapp/test/**',
  // quoted rendered UI is the evidence of a verification scenario (CONVENTIONS, Languages)
  'docs/features/*/VERIFICATION.md',
  'app/**/webapp/i18n/**',
  '_i18n/**',
  'docs/registry/**',
];

function checkCyrillic(root, r) {
  if (!isUnder(r, CYRILLIC_SCOPE) || isUnder(r, CYRILLIC_EXCLUDE)) return null;
  const lines = fs.readFileSync(path.resolve(root, r), 'utf8').split('\n');
  const hits = [];
  lines.forEach((l, i) => {
    // skill/agent descriptions keep Russian trigger words in parentheses on purpose
    if (/^description:/.test(l)) return;
    if (/[\u0400-\u04FF]/.test(l)) hits.push(i + 1);
  });
  if (!hits.length) return null;
  const rule =
    'Code, comments and docs must be English (CONVENTIONS, Languages); only i18n bundles, .texts.csv and asserted test values may hold Russian.';
  return relay(
    root,
    'cyrillic',
    `Language rule: ${r} contains Cyrillic on line(s) ${hits.join(', ')}. ${rule}`,
    () => `Language rule: ${r} contains Cyrillic on ${hits.length} lines. ${rule}`
  );
}

// sap-fe-mockserver (@sap-ux/fe-mockserver-core) iterates every mockdata file with forEach, so a
// singleton fixture is a one-element array too. The object form answers a bare GET correctly and
// throws "tenantJsonData.forEach is not a function" on FE's $batch path (measured 2026-09-16 on
// a draft-enabled Object Page: Create and Delete stayed, Edit vanished).
function checkMockdata(root, r) {
  if (!isUnder(r, ['app/**/webapp/localService/mockdata/*.json'])) return null;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(path.resolve(root, r), 'utf8'));
  } catch (e) {
    return `${r}: not valid JSON (${e.message}).`;
  }
  if (Array.isArray(data)) return null;
  return `${r}: mock data must be a JSON array, also for a singleton (\`[{ ... }]\`): sap-fe-mockserver calls forEach on the file, and an object form throws on the $batch path Fiori elements uses while a bare GET still looks fine (rule ui5-webapp.md).`;
}

// Lessons turned into checks (docs/LESSONS.md triage, 2026-09-07).
function checkSandboxHtml(root, r) {
  if (!/webapp\/(test\/)?(flpSandbox|index)\.html$/.test(r)) return null;
  const html = fs.readFileSync(path.resolve(root, r), 'utf8');
  const notes = [];
  if (/ushell\/bootstrap\/sandbox\.js/.test(html) && !/id="sap-ushell-bootstrap"/.test(html)) {
    notes.push(
      `${r}: the sandbox bootstrap <script> needs id="sap-ushell-bootstrap"; without it sandbox.js takes the last script tag (livereload) and the config URL breaks on :8080.`
    );
  }
  return notes.length ? notes.join('\n') : null;
}

function checkSandboxConfig(root, r) {
  if (!/webapp\/(test\/flpSandboxConfig|sandboxConfig)\.js$/.test(r)) return null;
  const src = fs.readFileSync(path.resolve(root, r), 'utf8');
  const notes = [];
  if (/"url":\s*"\/[^"]*\/webapp\/?"/.test(src))
    notes.push(
      `${r}: the app intent url must be relative ("../" or "./"), an absolute /<app>/webapp only works behind CAP.`
    );
  if (/"LaunchPage"/.test(src))
    notes.push(
      `${r}: tile groups belong in webapp/appconfig/fioriSandboxConfig.json (merged last); a LaunchPage block here is overridden by the SAP demo tiles.`
    );
  return notes.length ? notes.join('\n') : null;
}

function checkUi5Yaml(root, r) {
  if (!/app\/[^/]+\/ui5[^/]*\.ya?ml$/.test(r)) return null;
  const appDir = path.dirname(path.resolve(root, r));
  const yaml = fs.readFileSync(path.resolve(root, r), 'utf8');
  const known = {
    'fiori-tools-proxy': '@sap/ux-ui5-tooling',
    'fiori-tools-appreload': '@sap/ux-ui5-tooling',
    'sap-fe-mockserver': '@sap-ux/ui5-middleware-fe-mockserver',
  };
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const ui5deps = (pkg.ui5 && pkg.ui5.dependencies) || [];
  // UI5 CLI 2 and older load an extension only when package.json > ui5.dependencies names its
  // package. Since 3 the CLI reads the dependencies themselves and ignores the list (UI5 CLI,
  // "Migrate to v3"), so the list is asked for only where the app declares an older CLI.
  const cliMajor = Number(String(deps['@ui5/cli'] ?? '').match(/\d+/)?.[0]);
  const needsList = cliMajor > 0 && cliMajor < 3;
  const notes = [];
  for (const m of yaml.matchAll(/^\s*-\s*name:\s*([\w-]+)/gm)) {
    const name = m[1];
    const provider = known[name];
    if (!provider) continue;
    if (!deps[provider])
      notes.push(`${r}: middleware "${name}" needs "${provider}" in devDependencies.`);
    else if (needsList && !ui5deps.includes(provider))
      notes.push(
        `${r}: "${provider}" must also be listed in package.json > ui5.dependencies, otherwise UI5 CLI ${cliMajor} does not load "${name}".`
      );
  }
  return notes.length ? notes.join('\n') : null;
}

function checkTemplateNamespace(root, r) {
  if (!/^templates\/.*\.cds$/.test(r)) return null;
  const src = fs.readFileSync(path.resolve(root, r), 'utf8');
  const m = src.match(/^namespace\s+([\w.]+)\s*;/m);
  if (!m)
    return `${r}: a standalone .cds template needs its own namespace (tpl.<name>); cds-mcp compiles every .cds in the project and fails on duplicate definitions.`;
  const dir = path.join(root, 'templates');
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.cds') || path.join(dir, f) === path.resolve(root, r)) continue;
    const other = fs.readFileSync(path.join(dir, f), 'utf8').match(/^namespace\s+([\w.]+)\s*;/m);
    if (other && other[1] === m[1])
      return `${r}: namespace ${m[1]} is also used by templates/${f}; templates must not share a namespace.`;
  }
  return null;
}

function readKeys(file) {
  if (!exists(file)) return null;
  const keys = new Set();
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const m = line.match(/^([^=:\s]+)\s*[=:]/);
    if (m) keys.add(m[1]);
  }
  return keys;
}

/**
 * The bundles of one family hold the same keys. The base bundle is `<family>.properties`; the
 * translations are the languages the project names (`languages` of the configuration, the base one
 * first), each of which must exist, or, when it names none, the `<family>_<lang>.properties` files
 * that exist beside the base.
 */
function checkI18n(root, r) {
  const dir = path.dirname(path.resolve(root, r));
  const base = path.basename(r);
  const LANG = '[a-z]{2}(?:_[A-Z]{2})?';
  const isBundle = new RegExp(`^(i18n|messages)(_${LANG})?\\.properties$`).test(base);
  if (!isBundle) return null;
  const family = base.replace(new RegExp(`(_${LANG})?\\.properties$`), '');
  const where = path.relative(root, dir);
  const main = readKeys(path.join(dir, `${family}.properties`));
  const named = bundleLanguages(root);
  // The first named language is the one of the base bundle. A bundle of that language beside the
  // base one (`i18n_en` beside an English `i18n`) is compared where it exists and never required.
  const own = named && exists(path.join(dir, `${family}_${named[0]}.properties`)) ? [named[0]] : [];
  const languages = named
    ? [...new Set([...named.slice(1).filter((l) => l !== named[0]), ...own])]
    : fs
        .readdirSync(dir)
        .map((n) => n.match(new RegExp(`^${family}_(${LANG})\\.properties$`))?.[1])
        .filter(Boolean)
        .sort();
  if (!main)
    return languages.length || named
      ? `i18n: ${where} lacks the base bundle ${family}.properties.`
      : null;
  const parts = [];
  for (const lang of languages) {
    const file = `${family}_${lang}.properties`;
    const keys = readKeys(path.join(dir, file));
    if (!keys) {
      parts.push(`${file} is missing (languages in ${CONFIG_FILE}: ${named.join(', ')})`);
      continue;
    }
    const absent = [...main].filter((k) => !keys.has(k));
    const extra = [...keys].filter((k) => !main.has(k));
    if (absent.length) parts.push(`missing in ${file}: ${absent.join(', ')}`);
    if (extra.length) parts.push(`missing in ${family}.properties: ${extra.join(', ')}`);
  }
  return parts.length ? `i18n ${where}: ${parts.join('; ')}` : null;
}

// ADR-0018: the documents every agent reads keep a shape, so narrative cannot accumulate in them.
function checkDocShapes(root, r) {
  const text = () => fs.readFileSync(path.resolve(root, r), 'utf8');
  if (r === 'docs/STATE.md') {
    const errors = stateShapeErrors(text());
    const bytes = statePrintedBytes(text());
    if (bytes > STATE_PRINT_BUDGET)
      errors.push(
        `Now plus Open debt is ${bytes} bytes, budget ${STATE_PRINT_BUDGET}: shorten, or move items to docs/CHANGELOG.md`
      );
    return errors.length
      ? `docs/STATE.md must keep the shape of templates/STATE.md (ADR-0018); the Stop gate blocks until it does:\n  ${errors.join('\n  ')}`
      : null;
  }
  // ADR-0030 decision 6: a wiki page keeps its folder's shape; generated files and _*.md are no pages.
  if (isUnder(r, ['docs/wiki/**/*.md'])) {
    const t = text();
    if (path.posix.basename(r).startsWith('_') || t.startsWith(WIKI_GENERATED_MARK)) return null;
    const errors = wikiPageShapeErrors(t, r, wikiRuleAreas(root));
    return errors.length
      ? `${r} must keep the page shape of its wiki folder (ADR-0030 decision 1); capline check-docs blocks until it does:\n  ${errors.join('\n  ')}`
      : null;
  }
  const m = r.match(/^docs\/features\/[^/]+\/(PLAN|CONTEXT)\.md$/);
  if (!m) return null;
  const errors = m[1] === 'PLAN' ? planShapeErrors(text()) : contextShapeErrors(text());
  return errors.length
    ? `${r} must keep the shape of templates/feature/${m[1]}.md (ADR-0018); the phase 1 gate runs capline check-feature:\n  ${errors.join('\n  ')}`
    : null;
}

/**
 * Runs every check that applies to one repo-relative file and returns the notes.
 * markRegistryStale=false is used by the late gates, where the marker is already set.
 */
export function runFileChecks(root, r, { markRegistryStale = true } = {}) {
  const notes = [];
  if (!exists(path.resolve(root, r))) return notes;

  // Every check has a switch (`gates` of the configuration): a project turns off the one that
  // does not fit it and keeps the rest.
  const on = (name) => gateOn(root, `checks.${name}`);
  if (r.endsWith('.cds')) {
    const n = on('cds') && checkCds(root, r);
    if (n) notes.push(n);
  } else if (isUnder(r, ROOT_CODE_SCOPE)) {
    if (on('format')) notes.push(...checkJs(root, r));
  } else if (isUnder(r, UI5_SCOPE)) {
    if (on('ui5')) notes.push(...checkUi5(root, r));
  }
  if (isUnder(r, ['_i18n/**/*.properties', 'app/**/webapp/i18n/**/*.properties'])) {
    const n = on('i18n') && checkI18n(root, r);
    if (n) notes.push(n);
  }
  {
    const n = on('cyrillic') && checkCyrillic(root, r);
    if (n) notes.push(n);
  }
  for (const [name, check] of [
    ['sandbox', checkSandboxHtml],
    ['sandbox', checkSandboxConfig],
    ['ui5yaml', checkUi5Yaml],
    ['templates', checkTemplateNamespace],
    ['mockdata', checkMockdata],
    ['docs', checkDocShapes],
  ]) {
    const n = on(name) && check(root, r);
    if (n) notes.push(n);
  }

  if (isUnder(r, STALE_SCOPE) && !isUnder(r, STALE_EXCLUDE)) {
    if (markRegistryStale) markStale(root, r);
    notes.push(
      'The docs/registry registry is marked stale; before finishing the task run `capline registry` and update docs/STATE.md and docs/CHANGELOG.md.'
    );
  }
  return notes;
}
