#!/usr/bin/env node
/**
 * The install command: writes into a project what the plugin cannot deliver itself, and updates it.
 *   capline init [--dry-run] [--force] [--no-registry]
 *
 * A plugin ships agents, skills, hooks and this command. It cannot ship the project's CLAUDE.md,
 * the path rules, the MCP servers, the project settings or the documents the pipeline maintains.
 * This command writes them, from the files under project/, rules/ and templates/ of the plugin:
 *   - `.claude/rules/*.md`: the path rules, as copies the command owns;
 *   - `templates/**`: the reference files the prompts, the rules and the hook messages name, as
 *     copies the command owns, so a project can read them and adapt them to its own conventions;
 *   - `CLAUDE.md`: the block between the capline markers; the rest of the file is the project's;
 *   - `.mcp.json`, `.claude/settings.json`: the servers and the read denials, merged in;
 *   - `.claude/pipeline.json`: the first configuration, from what the project shows;
 *   - `docs/`: STATE, CHANGELOG, LESSONS, the architecture documents, the ADR template, the wiki
 *     skeleton, each only when the project has no such file;
 *   - `.gitignore`: the lines for the pipeline's own state;
 *   - `docs/registry`: generated, when the project has a model and its CAP runtime installed.
 * It never overwrites a file the project wrote or changed: `.claude/capline.lock.json` records the
 * hash of every file the command wrote, and only a file that still has that hash is updated.
 * `--force` overwrites a changed copy of a rule or a template; `--dry-run` writes nothing and prints
 * the plan.
 * Runs in the project: the working directory, or CLAUDE_PROJECT_DIR.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pluginRoot, repoRoot } from './lib/hook-utils.mjs';
import { CONFIG_FILE, WIKI_BUILTIN_AREAS, wikiRuleAreas } from './lib/project-config.mjs';
import { capPackages, detectProject, firstConfig } from './lib/project-detect.mjs';
import { LOCK_FILE, fileHash, lockText, readLock, textHash, writeLock } from './lib/init-lock.mjs';

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const FORCE = args.includes('--force');
const REGISTRY = !args.includes('--no-registry');
const unknown = args.filter((a) => !['--dry-run', '--force', '--no-registry'].includes(a));
if (unknown.length) {
  process.stderr.write(
    `unknown argument ${unknown.join(' ')}\nusage: capline init [--dry-run] [--force] [--no-registry]\n`
  );
  process.exit(1);
}

const root = repoRoot();
const plugin = pluginRoot();
const version = JSON.parse(
  fs.readFileSync(path.join(plugin, '.claude-plugin', 'plugin.json'), 'utf8')
).version;
const START = '<!-- capline:start -->';
const END = '<!-- capline:end -->';

const facts = detectProject(root);
const lock = readLock(root);
const locked = { ...(lock?.files ?? {}) };
/** What happened to each path: [path, action, note]. */
const report = [];
const abs = (rel) => path.join(root, rel);
const read = (rel) => {
  try {
    return fs.readFileSync(abs(rel), 'utf8');
  } catch {
    return null;
  }
};
const source = (rel) => fs.readFileSync(path.join(plugin, rel), 'utf8');
function write(rel, text) {
  if (DRY) return;
  fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
  fs.writeFileSync(abs(rel), text);
}
/** Records a file the command owns from now on; its hash is the sanction of the gates. */
function own(rel, text) {
  locked[rel] = textHash(text);
}

/**
 * A file the command owns (a rule, a template): created when missing, updated while the project
 * has not changed the copy the command wrote, kept otherwise.
 */
function managed(rel, text) {
  const current = read(rel);
  if (current === null) {
    write(rel, text);
    own(rel, text);
    return report.push([rel, 'create', '']);
  }
  if (current === text) {
    own(rel, text);
    return report.push([rel, 'current', '']);
  }
  const untouched = lock?.files?.[rel] && fileHash(abs(rel)) === lock.files[rel];
  if (untouched || FORCE) {
    write(rel, text);
    own(rel, text);
    return report.push([rel, 'update', untouched ? '' : 'overwritten (--force)']);
  }
  delete locked[rel];
  report.push([
    rel,
    'keep',
    lock?.files?.[rel]
      ? 'changed in the project since the command wrote it (--force overwrites)'
      : 'the project has its own file of this name (--force overwrites)',
  ]);
}

/** A file of the project: written only when the project has none. */
function once(rel, text) {
  if (read(rel) !== null) return report.push([rel, 'keep', 'the project has it']);
  write(rel, text);
  report.push([rel, 'create', '']);
}

/** A JSON file of the project: `merge` returns the new object, or null when nothing is missing. */
function merged(rel, merge, what) {
  const current = read(rel);
  let json = {};
  if (current !== null) {
    try {
      json = JSON.parse(current);
    } catch {
      return report.push([rel, 'keep', 'not valid JSON: merge it by hand']);
    }
  }
  const next = merge(json);
  if (!next) return report.push([rel, 'current', '']);
  const text = JSON.stringify(next, null, 2) + '\n';
  write(rel, text);
  own(rel, text);
  report.push([rel, current === null ? 'create' : 'update', what]);
}

// ---------- the path rules ----------
for (const name of fs.readdirSync(path.join(plugin, 'rules')).sort())
  if (name.endsWith('.md')) managed(`.claude/rules/${name}`, source(`rules/${name}`));

// ---------- the reference files ----------
// The prompts, the rules and the hook messages name `templates/<file>`. A plugin has no path a
// prompt could name, so the project gets its own copies, owned like the rules.
for (const entry of fs
  .readdirSync(path.join(plugin, 'templates'), { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => path.relative(plugin, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
  .sort())
  managed(entry, source(entry));

// ---------- CLAUDE.md: the block between the markers ----------
{
  const block = `${START}\n${source('project/CLAUDE.md').trimEnd()}\n${END}\n`;
  const current = read('CLAUDE.md');
  if (current === null) {
    const apps = facts.apps.length
      ? `, ${facts.apps.length} UI5 application${facts.apps.length > 1 ? 's' : ''} under \`app/\` (${facts.apps.map((a) => `\`app/${a}\``).join(', ')})`
      : '';
    const cds = facts.cds.installed || facts.cds.declared;
    const head =
      `# CLAUDE.md\n\n## What this is\n\n\`${facts.name}\`: an SAP CAP project` +
      (cds ? ` (\`@sap/cds\` ${cds})` : '') +
      `${apps}. The names of its services, applications and paths are in \`docs/registry/\`.\n\n`;
    write('CLAUDE.md', head + block);
    report.push(['CLAUDE.md', 'create', 'review the section "What this is"']);
  } else if (current.includes(START) && current.includes(END)) {
    const next =
      current.slice(0, current.indexOf(START)) +
      block +
      current.slice(current.indexOf(END) + END.length).replace(/^\n/, '');
    if (next === current) report.push(['CLAUDE.md', 'current', '']);
    else {
      write('CLAUDE.md', next);
      report.push(['CLAUDE.md', 'update', 'the capline block']);
    }
  } else {
    write('CLAUDE.md', `${current.trimEnd()}\n\n${block}`);
    report.push(['CLAUDE.md', 'update', 'the capline block added at the end']);
  }
}

// ---------- MCP servers and settings: merged in ----------
merged(
  '.mcp.json',
  (json) => {
    const servers = JSON.parse(source('project/mcp.json')).mcpServers;
    const missing = Object.keys(servers).filter((s) => !json.mcpServers?.[s]);
    if (!missing.length) return null;
    const add = Object.fromEntries(missing.map((s) => [s, servers[s]]));
    return { ...json, mcpServers: { ...json.mcpServers, ...add } };
  },
  'MCP servers added'
);
merged(
  '.claude/settings.json',
  (json) => {
    const deny = JSON.parse(source('project/settings.json')).permissions.deny;
    const have = json.permissions?.deny ?? [];
    const missing = deny.filter((d) => !have.includes(d));
    if (!missing.length) return null;
    return { ...json, permissions: { ...json.permissions, deny: [...have, ...missing] } };
  },
  'read denials for .env and default-env.json'
);

// ---------- the first configuration ----------
{
  const config = firstConfig(facts);
  if (read(CONFIG_FILE) !== null) report.push([CONFIG_FILE, 'keep', 'the project has it']);
  else if (!Object.keys(config).length)
    report.push([CONFIG_FILE, 'skip', 'the defaults fit: nothing to configure']);
  else {
    const text = JSON.stringify(config, null, 2) + '\n';
    write(CONFIG_FILE, text);
    own(CONFIG_FILE, text);
    const said = Object.keys(config).map((k) =>
      k === 'languages'
        ? `languages ${config.languages.join(', ')} (the first names the base bundle, taken as en)`
        : k === 'tracker'
          ? 'tracker none (no GitHub remote)'
          : k
    );
    report.push([CONFIG_FILE, 'create', said.join('; ')]);
  }
}

// ---------- the documents the pipeline maintains ----------
{
  const today = new Date().toISOString().slice(0, 10);
  const branch =
    spawnSync('git', ['branch', '--show-current'], {
      cwd: root,
      encoding: 'utf8',
    }).stdout?.trim() || 'main';
  // The commit the documents start from: STATE names it, so the first session sees no drift.
  const head =
    spawnSync('git', ['log', '-1', '--format=%h %s'], {
      cwd: root,
      encoding: 'utf8',
    }).stdout?.trim() || 'none';
  const state = source('templates/STATE.md')
    .replace('- Date: YYYY-MM-DD', `- Date: ${today}`)
    .replace('- Branch: main', `- Branch: ${branch}`)
    .replace('- Last commit: <hash> <subject>', `- Last commit: ${head}`)
    .replace(
      '- Next: <one sentence: the next step for the next session>',
      '- Next: review what `capline init` wrote; then the first `/capline:feature`'
    )
    .replace(
      '| <what is known and not done> | <how it will be closed> | <user, architect, upstream-watcher> |\n',
      ''
    )
    .replace('- <one line per verified capability, with the command or test that proves it>\n', '');
  once('docs/STATE.md', state);
  for (const rel of [
    'docs/CHANGELOG.md',
    'docs/LESSONS.md',
    'docs/architecture/ARCHITECTURE.md',
    'docs/architecture/CONVENTIONS.md',
    'docs/architecture/PATTERNS.md',
    'docs/architecture/STACK.md',
    'docs/architecture/TESTING.md',
    'docs/wiki/Home.md',
    'docs/wiki/Glossary.md',
  ])
    once(rel, source(`project/${rel}`));
  once('docs/decisions/ADR-0000-template.md', source('templates/adr.md'));
}

// ---------- .gitignore ----------
{
  const lines = source('project/gitignore').split('\n').filter(Boolean);
  const current = read('.gitignore') ?? '';
  const have = new Set(current.split('\n').map((l) => l.trim()));
  const missing = lines.filter((l) => !l.startsWith('#') && !have.has(l));
  if (!missing.length) report.push(['.gitignore', 'current', '']);
  else {
    const add = [lines.find((l) => l.startsWith('#')), ...missing].filter(Boolean).join('\n');
    write(
      '.gitignore',
      (current && !current.endsWith('\n') ? current + '\n' : current) + add + '\n'
    );
    report.push(['.gitignore', current ? 'update' : 'create', missing.join(', ')]);
  }
}

// ---------- the record of this run ----------
// A run that changes nothing leaves the record as it is, and says so.
const recordIsCurrent = read(LOCK_FILE) === lockText(version, locked);
if (!DRY && !recordIsCurrent) writeLock(root, version, locked);
report.push([
  LOCK_FILE,
  recordIsCurrent ? 'current' : lock ? 'update' : 'create',
  recordIsCurrent ? '' : `capline ${version}`,
]);

// ---------- the registry ----------
let registry;
if (!REGISTRY) registry = 'not generated (--no-registry)';
else if (!facts.hasModel) registry = 'not generated: no .cds file under db/ or srv/ yet';
else if (!facts.cds.installed)
  registry =
    'not generated: @sap/cds is not installed in the project (npm install, then capline registry)';
else if (DRY) registry = 'would be generated';
else {
  const r = spawnSync(process.execPath, [path.join(plugin, 'scripts', 'gen-registry.mjs')], {
    cwd: root,
    encoding: 'utf8',
    timeout: 180_000,
  });
  registry =
    r.status === 0
      ? 'generated'
      : `failed; run capline registry to see why: ${(r.stderr || r.stdout || '').trim().split('\n')[0]}`;
}

// ---------- the report ----------
const out = [];
out.push(
  `${DRY ? 'capline init, dry run: nothing is written' : 'capline init'} (capline ${version}, project ${facts.name})`
);
const width = Math.max(...report.map(([p]) => p.length));
for (const [p, action, note] of report)
  out.push(`  ${action.padEnd(8)} ${note ? `${p.padEnd(width)}  ${note}` : p}`);
out.push(`  registry  ${registry}`);
const next = [];
const packages = facts.hasModel ? [] : capPackages(root);
if (packages.length)
  next.push(
    `No CAP model at this root, but CAP projects in ${packages.join(', ')}: the pipeline serves one CAP project, so run capline init in that folder instead.`
  );
if (report.some(([, a]) => a === 'keep'))
  next.push('Files marked "keep" are the project\'s own and were not touched.');
// What the settings of the project already say is not asked for again.
const enabled = (() => {
  try {
    return JSON.parse(read('.claude/settings.json') ?? '{}').enabledPlugins ?? {};
  } catch {
    return {};
  }
})();
if (!enabled['capline@capline'])
  next.push(
    'Enable the plugin for everyone who opens the project: extraKnownMarketplaces and enabledPlugins in .claude/settings.json (README of the plugin, "Enabling the plugin in a project").'
  );
if (!enabled['ui5@claude-plugins-official'] || !enabled['cap-developer@cap'])
  next.push(
    'The pipeline uses skills of the plugins ui5 (marketplace claude-plugins-official) and cap-developer (marketplace cap): enable them for this project.'
  );
if (facts.github) next.push('Create the backlog labels once: capline backlog setup-labels');
if (wikiRuleAreas(root).length === WIKI_BUILTIN_AREAS.length)
  next.push(
    `Name the business areas of the wiki rule ids in ${CONFIG_FILE} ("wiki": { "areas": [...] }) before the first rule page.`
  );
next.push(
  'Commit the new files; a later capline init updates only what the project left unchanged.'
);
out.push('', 'Next:', ...next.map((n) => `  - ${n}`));
process.stdout.write(out.join('\n') + '\n');
