/**
 * Project configuration of the pipeline (ADR-0033): what the pipeline needs and cannot read from
 * the project itself, and the switches a project sets. It lives in `.claude/pipeline.json` of the
 * project, never in a script, a prompt or a rule, so the same plugin serves every project. Names
 * the project already states (services, applications, paths) are not configuration: they are in
 * docs/registry, generated from the model and the manifests.
 *
 * Shape of the file, every key optional:
 *   {
 *     "wiki":      { "areas": ["ORDERS", "BILLING"] },
 *     "languages": ["en", "de"],
 *     "test":      { "command": "npm test", "timeoutMinutes": 10 },
 *     "tracker":   "github",
 *     "gates":     { "read-gate": false, "stop-gate.tests": false, "checks.cyrillic": false },
 *     "protected": { "add": ["chart/**"], "remove": ["mta.yaml"] }
 *   }
 * `root` is the project root the caller works on, never this script's own location. Node built-ins
 * only and no other module of the pipeline: every hook loads this file.
 */
import fs from 'node:fs';
import path from 'node:path';

/** The configuration file, relative to the project root. */
export const CONFIG_FILE = '.claude/pipeline.json';
/**
 * The area of a rule id `BR-<AREA>-NNN` every project has (ADR-0030 decision 2): who reaches a
 * service. The areas of a project's own domain are `wiki.areas`.
 */
export const WIKI_BUILTIN_AREAS = ['ACCESS'];
/** The trackers a backlog can live in; `none` switches the backlog off. */
export const TRACKERS = ['github', 'none'];
/** Minutes a test run may take when `test.timeoutMinutes` is not set. */
export const TEST_TIMEOUT_MINUTES = 10;
/** An area of a rule id `BR-<AREA>-NNN`: one upper-case word. */
const AREA = /^[A-Z][A-Z0-9]*$/;
/** A language of a text bundle as its file name carries it: `en`, `de`, `pt_BR`. */
const LANGUAGE = /^[a-z]{2}(_[A-Z]{2})?$/;

/**
 * The name a project gives itself: `name` of its package.json, else the name of its folder.
 * @param {string} root project root
 * @returns {string} the name
 */
export function projectName(root) {
  try {
    const { name } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (typeof name === 'string' && name.trim()) return name.trim();
  } catch {
    // no package.json, or not JSON: the folder name answers
  }
  return path.basename(path.resolve(root));
}

/**
 * The parsed configuration of a project; `{}` when the project has no file.
 * @param {string} root project root
 * @returns {object} the configuration
 * @throws {Error} when the file is not a JSON object, with the file named
 */
export function projectConfig(root) {
  const file = path.join(root, CONFIG_FILE);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return {};
  }
  let config;
  try {
    config = JSON.parse(text);
  } catch (e) {
    throw new Error(`${CONFIG_FILE}: not valid JSON (${e.message})`, { cause: e });
  }
  if (!config || typeof config !== 'object' || Array.isArray(config))
    throw new Error(`${CONFIG_FILE}: must hold a JSON object`);
  return config;
}

/** The configuration for a caller that must not fail: `{}` for a missing or a broken file. */
function safeConfig(root) {
  try {
    return projectConfig(root);
  } catch {
    return {}; // reported by projectConfigErrors()
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isList = (v, test) => Array.isArray(v) && v.every(test);
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isLanguage = (v) => typeof v === 'string' && LANGUAGE.test(v);

/**
 * What is wrong with the configuration of a project, for a check that reports instead of throwing.
 * @param {string} root project root
 * @returns {string[]} findings; empty for a missing or a valid file
 */
export function projectConfigErrors(root) {
  let config;
  try {
    config = projectConfig(root);
  } catch (e) {
    return [e.message];
  }
  const errors = [];
  const say = (text) => errors.push(`${CONFIG_FILE}: ${text}`);
  const { wiki, languages, test, tracker, gates } = config;

  const areas = wiki?.areas;
  if (areas !== undefined && !Array.isArray(areas)) say('wiki.areas must be a list of words');
  for (const a of Array.isArray(areas) ? areas : [])
    if (typeof a !== 'string' || !AREA.test(a))
      say(`wiki.areas entry ${JSON.stringify(a)} must be one upper-case word`);

  if (languages !== undefined && !(isList(languages, isLanguage) && languages.length))
    say('languages must be a list of bundle languages such as ["en", "de"], the base one first');

  if (test !== undefined && test !== false) {
    if (!isObject(test)) say('test must be an object or false');
    else {
      if (test.command !== undefined && !isText(test.command))
        say('test.command must be a command');
      const m = test.timeoutMinutes;
      if (m !== undefined && !(Number.isFinite(m) && m > 0))
        say('test.timeoutMinutes must be a positive number');
    }
  }

  if (tracker !== undefined && !TRACKERS.includes(tracker))
    say(`tracker must be one of ${TRACKERS.join(', ')}`);

  if (gates !== undefined) {
    if (!isObject(gates)) say('gates must be an object of switches');
    else
      for (const [name, on] of Object.entries(gates))
        if (typeof on !== 'boolean') say(`gates.${name} must be true or false`);
  }

  for (const key of ['add', 'remove']) {
    const list = config.protected?.[key];
    if (list !== undefined && !isList(list, isText))
      say(`protected.${key} must be a list of path patterns`);
  }
  return errors;
}

/**
 * The areas a rule id of the project may carry: the built-in ones, then `wiki.areas` of the
 * configuration in its order. An entry that is no upper-case word is left out here and reported by
 * projectConfigErrors(); a broken file leaves the built-in areas, so a hook never fails on it.
 * @param {string} root project root
 * @returns {string[]} area words, unique
 */
export function wikiRuleAreas(root) {
  const areas = safeConfig(root).wiki?.areas;
  const configured = Array.isArray(areas)
    ? areas.filter((a) => typeof a === 'string' && AREA.test(a))
    : [];
  return [...new Set([...WIKI_BUILTIN_AREAS, ...configured])];
}

/**
 * Whether a gate or a check of the pipeline is on for the project. A project cannot disable one
 * hook of a plugin in Claude Code, so every hook asks here first. The name is the hook script
 * without `.mjs` (`read-gate`, `stop-gate`, `protect-files`), a part of the Stop gate
 * (`stop-gate.registry`, `stop-gate.docs`, `stop-gate.tests`, `stop-gate.protected`) or a file
 * check (`checks.cds`, `checks.format`, `checks.ui5`, `checks.i18n`, `checks.cyrillic`). On unless
 * `gates` of the configuration says `false`; a part is off with its hook.
 * @param {string} root project root
 * @param {string} name the switch
 * @returns {boolean} true unless switched off
 */
export function gateOn(root, name) {
  const gates = safeConfig(root).gates;
  if (!isObject(gates)) return true;
  if (gates[name] === false) return false;
  const dot = name.indexOf('.');
  return dot < 0 || gates[name.slice(0, dot)] !== false;
}

/**
 * The languages of the text bundles the project keeps in step, the base one first; null when the
 * project names none, and then the bundles that exist beside each other are compared.
 * @param {string} root project root
 * @returns {string[]|null} language codes as in the file names
 */
export function bundleLanguages(root) {
  const languages = safeConfig(root).languages;
  return isList(languages, isLanguage) && languages.length ? languages : null;
}

/**
 * The test run of the Stop gate.
 * @param {string} root project root
 * @returns {{command: string|null, timeoutMinutes: number}|null} null when the project switched
 *   the run off (`"test": false`); `command` null when it names none and the default applies
 */
export function testRun(root) {
  const test = safeConfig(root).test;
  if (test === false) return null;
  const set = isObject(test) ? test : {};
  const m = set.timeoutMinutes;
  return {
    command: isText(set.command) ? set.command.trim() : null,
    timeoutMinutes: Number.isFinite(m) && m > 0 ? m : TEST_TIMEOUT_MINUTES,
  };
}

/**
 * Where the backlog of the project lives.
 * @param {string} root project root
 * @returns {string} one of TRACKERS; `github` unless the project says otherwise
 */
export function backlogTracker(root) {
  const tracker = safeConfig(root).tracker;
  return TRACKERS.includes(tracker) ? tracker : 'github';
}

/**
 * The project's changes to the list of protected paths.
 * @param {string} root project root
 * @returns {{add: string[], remove: string[]}} path patterns
 */
export function protectedChanges(root) {
  const set = safeConfig(root).protected;
  const list = (v) => (isList(v, isText) ? v : []);
  return { add: list(set?.add), remove: list(set?.remove) };
}
