/**
 * Where a project differs from what the pipeline checks. The checks were written for a CAP
 * Node.js project with JavaScript handlers; on another shape they would check nothing and say
 * nothing. This module says it instead: the SessionStart hook prints the list, so a difference is
 * known before the first edit, not found after a missed check. Node built-ins only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pluginRoot, projectRequire } from './hook-utils.mjs';
import { readLock } from './init-lock.mjs';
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
      'CAP Java project (pom.xml): the checks of handlers, the MCP audit of srv/**/*.js and the registry of handlers do not apply.'
    );
  if (hasTypeScript(path.join(root, 'srv')))
    out.push(
      'TypeScript sources under srv/: the edit checks, the MCP audit and the registry of handlers read .js files only.'
    );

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
          'The CAP runtime (@sap/cds) is not installed in the project: the registry and the wiki audit cannot read the model until npm install has run.'
        );
      }
    }
  }
  return out;
}
