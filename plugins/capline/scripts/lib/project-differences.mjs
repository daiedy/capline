/**
 * Where a project differs from what the pipeline checks. The checks were written for a CAP
 * Node.js project with JavaScript handlers; on another shape they would check nothing and say
 * nothing. This module says it instead: the SessionStart hook prints the list, so a difference is
 * known before the first edit, not found after a missed check. Node built-ins only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pluginRoot, projectRequire, toolPath } from './hook-utils.mjs';
import { appTool } from './file-checks.mjs';
import { readLock } from './init-lock.mjs';
import { capPackages, hasCapModel } from './project-detect.mjs';
import { CONFIG_FILE, projectConfigErrors, testRun } from './project-config.mjs';

/** How deep and how wide the look into srv/ goes: enough to tell the language, never a scan. */
const DEPTH = 3;
const ENTRIES = 400;

/** Whether `dir` holds a TypeScript source (not a declaration file) within DEPTH levels. */
function hasTypeScript(dir) {
  let seen = 0;
  const walk = (d, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const e of entries) {
      if ((seen += 1) > ENTRIES) return false;
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      if (e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) return true;
      if (e.isDirectory() && depth < DEPTH && walk(path.join(d, e.name), depth + 1)) return true;
    }
    return false;
  };
  return walk(dir, 1);
}

/** The version of this plugin, from its manifest; '' when it cannot be read. */
function pluginVersion() {
  try {
    const manifest = path.join(pluginRoot(), '.claude-plugin', 'plugin.json');
    return String(JSON.parse(fs.readFileSync(manifest, 'utf8')).version ?? '');
  } catch {
    return '';
  }
}

/**
 * The differences of a project, one sentence each; empty for a project the checks cover.
 * @param {string} root project root
 * @returns {string[]} findings, the configuration errors first
 */
export function projectDifferences(root) {
  const out = [...projectConfigErrors(root)];
  const has = (rel) => fs.existsSync(path.join(root, rel));

  const lock = readLock(root);
  const current = pluginVersion();
  if (!lock)
    out.push(
      'The pipeline is not set up in this project (no .claude/capline.lock.json): /capline:init writes its rules, CLAUDE.md block and documents.'
    );
  else if (current && lock.version !== current)
    out.push(
      `The pipeline files of this project were written by capline ${lock.version}, the plugin is ${current}: run capline init to update them.`
    );

  if (has('pom.xml') || has('srv/pom.xml'))
    out.push(
      'CAP Java project (pom.xml): the edit checks, the MCP audit and the registry of handlers read JavaScript and TypeScript under srv/; Java handlers are not checked, audited or listed.'
    );
  if (hasTypeScript(path.join(root, 'srv')))
    out.push(
      'TypeScript sources under srv/: the hooks and the registry read them like JavaScript; the rules, the templates and the patterns of the pipeline describe JavaScript handlers.'
    );

  // Only where there is a model to draw and to document: a project without one misses nothing.
  if (hasCapModel(root) && !toolPath(root, 'cds', { global: true }))
    out.push(
      'No cds command, in the project or on the PATH (@sap/cds-dk): the diagram of the domain model and the API documents are not generated.'
    );
  const absent = ['prettier', 'eslint'].filter((tool) => !toolPath(root, tool));
  if (absent.length && has('package.json'))
    out.push(
      `Not installed in the project, so the edit hook does not run ${absent.length > 1 ? 'them' : 'it'}: ${absent.join(', ')}.`
    );

  // An app that never declared a linter is not linted: said once here, not on every edit.
  const unlinted = [];
  let apps = [];
  try {
    apps = fs.readdirSync(path.join(root, 'app'), { withFileTypes: true });
  } catch {
    // no app folder
  }
  for (const e of apps) {
    const appDir = path.join(root, 'app', e.name);
    if (!e.isDirectory() || !fs.existsSync(path.join(appDir, 'ui5.yaml'))) continue;
    const none = ['ui5lint', 'eslint'].filter((t) => appTool(appDir, t).state === 'undeclared');
    if (none.length) unlinted.push(`app/${e.name} (${none.join(', ')})`);
  }
  if (unlinted.length)
    out.push(
      `Apps that declare no linter of their own, so their UI5 files are not linted on an edit or a hand-over: ${unlinted.join('; ')}.`
    );

  if (!hasCapModel(root)) {
    const packages = capPackages(root);
    if (packages.length)
      out.push(
        `No CAP model at the project root, but CAP projects in ${packages.join(', ')}: the pipeline serves one CAP project. Start Claude Code in that folder and set the pipeline up there.`
      );
  }

  let pkg = null;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch {
    // no package.json: the two notes below are about a Node.js project
  }
  if (pkg) {
    const run = testRun(root);
    if (run && !run.command && !pkg.scripts?.test)
      out.push(
        `No test command: package.json has no "test" script and test.command is not set in ${CONFIG_FILE}; the Stop gate runs no tests.`
      );
    const usesCds = { ...pkg.dependencies, ...pkg.devDependencies }['@sap/cds'];
    if (usesCds) {
      try {
        projectRequire(root).resolve('@sap/cds');
      } catch {
        out.push(
          'The CAP runtime (@sap/cds) is not installed in the project: an edited .cds file is not compiled, and the registry and the wiki audit cannot read the model until npm install has run.'
        );
      }
    }
  }
  return out;
}
