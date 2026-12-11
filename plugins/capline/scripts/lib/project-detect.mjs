/**
 * What the install command reads from a project before it writes anything: the facts that decide
 * the first configuration and the text of the project's CLAUDE.md. Cheap and read-only: file
 * names, package.json, the git remote. The names of the services and applications are not read
 * here; they are in docs/registry, generated from the model (ADR-0033). Node built-ins only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { projectRequire, run } from './hook-utils.mjs';
import { projectName } from './project-config.mjs';

const LANG = '[a-z]{2}(?:_[A-Z]{2})?';

/** Translations found beside a base bundle in `dir`: the `<lang>` of `<family>_<lang>.properties`. */
function translationsIn(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .map((n) => n.match(new RegExp(`^(?:i18n|messages)_(${LANG})\\.properties$`))?.[1])
    .filter(Boolean);
}

/** Whether a folder holds a CAP model where CAP looks for one: a .cds file under db/ or srv/. */
export function hasCapModel(root) {
  return ['db', 'srv'].some((d) => {
    try {
      return fs.readdirSync(path.join(root, d)).some((n) => n.endsWith('.cds'));
    } catch {
      return false;
    }
  });
}

/**
 * The folders directly under `root` that are CAP projects of their own (the packages of a
 * monorepo): the pipeline serves one CAP project, so a root without a model names them.
 * @param {string} root project root
 * @returns {string[]} folder names, sorted
 */
export function capPackages(root) {
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
    .map((e) => e.name)
    .filter((n) => hasCapModel(path.join(root, n)))
    .sort();
}

/** Folders under `app/` that hold a UI5 application (`webapp/manifest.json`). */
function applications(root) {
  const dir = path.join(root, 'app');
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((a) => fs.existsSync(path.join(dir, a, 'webapp', 'manifest.json'))).sort();
}

/**
 * The facts of a project.
 * @param {string} root project root
 * @returns {{name: string, runtime: 'node'|'java'|'unknown', cds: {declared: string|null,
 *   installed: string|null}, hasModel: boolean, apps: string[], translations: string[],
 *   testScript: boolean, github: boolean}} `translations` are the languages that have a bundle
 *   beside a base one, sorted; `github` is true when the `origin` remote is on github.com
 */
export function detectProject(root) {
  const has = (rel) => fs.existsSync(path.join(root, rel));
  let pkg = null;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch {
    // no package.json: not a Node.js project, or not a project yet
  }
  const declared = { ...pkg?.devDependencies, ...pkg?.dependencies }['@sap/cds'] ?? null;
  let installed = null;
  try {
    installed = projectRequire(root)('@sap/cds/package.json').version;
  } catch {
    // not installed, or not resolvable from the project
  }
  const java = has('pom.xml') || has('srv/pom.xml');
  const apps = applications(root);
  const translations = [
    ...new Set([
      ...translationsIn(path.join(root, '_i18n')),
      ...translationsIn(path.join(root, 'i18n')),
      ...apps.flatMap((a) => translationsIn(path.join(root, 'app', a, 'webapp', 'i18n'))),
    ]),
  ].sort();
  const remote = run('git', ['remote', 'get-url', 'origin'], { cwd: root, timeoutMs: 5_000 });
  return {
    name: projectName(root),
    runtime: java ? 'java' : declared || installed ? 'node' : 'unknown',
    cds: { declared, installed },
    hasModel: hasCapModel(root),
    apps,
    translations,
    testScript: Boolean(pkg?.scripts?.test),
    github: remote.code === 0 && /github\.com[:/]/.test(remote.stdout),
  };
}

/**
 * The first configuration of a project, from its facts: only what differs from a default or what
 * the project plainly shows. An empty object means the defaults fit.
 * @param {ReturnType<typeof detectProject>} facts the facts of the project
 * @returns {object} the content for `.claude/pipeline.json`
 */
export function firstConfig(facts) {
  const config = {};
  // The base bundle has no suffix; `en` names it (the install report says it is an assumption),
  // the translations follow. A bundle `_en` beside the base one adds nothing to the list.
  if (facts.translations.length) config.languages = [...new Set(['en', ...facts.translations])];
  if (!facts.github) config.tracker = 'none';
  return config;
}
