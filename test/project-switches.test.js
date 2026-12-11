// A project cannot disable one hook of a plugin in Claude Code, so the pipeline carries its own
// switches: `.claude/pipeline.json` of the project turns a hook, a part of the Stop gate or a file
// check off, names the test command, the languages of the text bundles and the tracker, and
// changes the list of protected paths. Each test runs the hooks of the plugin on a sandbox.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createSandbox, stateDoc } from './fixtures/hook-sandbox.mjs';
import { plugin } from './fixtures/sample-project.mjs';
import { runFileChecks } from '../plugins/capline/scripts/lib/file-checks.mjs';
import { pickLang } from '../plugins/capline/scripts/lib/i18n.mjs';
import { projectDifferences } from '../plugins/capline/scripts/lib/project-differences.mjs';
import { protectedHit } from '../plugins/capline/scripts/lib/protected-paths.mjs';

const SESSION = `test-switches-${process.pid}`;
const CONFIG = '.claude/pipeline.json';
const STOP = { hook_event_name: 'Stop', stop_hook_active: false };
const NO_NPM_NOTIFIER = { npm_config_update_notifier: 'false' };
const config = (o) => ({ [CONFIG]: JSON.stringify(o) });

/** A PreToolUse Edit on `file`: the decision of protect-files.mjs, 'allow' for no output. */
function editDecision(box, file) {
  const res = box.hook('protect-files.mjs', {
    hook_event_name: 'PreToolUse',
    tool_name: 'Edit',
    tool_input: { file_path: path.join(box.root, file) },
  });
  expect(res.status, res.stderr).toBe(0);
  return res.stdout.trim() ? JSON.parse(res.stdout).hookSpecificOutput.permissionDecision : 'allow';
}

describe('hook switches', () => {
  it('a hook switched off does nothing, the others keep working', () => {
    const box = createSandbox({ prefix: 'switch-hook', session: SESSION });
    try {
      expect(editDecision(box, '.mcp.json')).toBe('deny');
      box.put(config({ gates: { 'protect-files': false } }));
      expect(editDecision(box, '.mcp.json')).toBe('allow');
      // Only the named hook is off: the shell guard still answers for the same path.
      const bash = box.hook('protect-files-bash.mjs', {
        hook_event_name: 'PreToolUse',
        tool_name: 'Bash',
        tool_input: { command: 'echo x > .mcp.json' },
      });
      expect(JSON.parse(bash.stdout).hookSpecificOutput.permissionDecision).toBe('ask');
      // A broken configuration never switches a gate off.
      box.put({ [CONFIG]: '{ "gates": ' });
      expect(editDecision(box, '.mcp.json')).toBe('deny');
    } finally {
      box.remove();
    }
  });

  it('the project changes the list of protected paths', () => {
    const box = createSandbox({ prefix: 'switch-protected', session: SESSION });
    try {
      expect(editDecision(box, 'chart/values.yaml')).toBe('allow');
      expect(editDecision(box, 'mta.yaml')).toBe('deny');
      box.put(config({ protected: { add: ['chart/**'], remove: ['mta.yaml'] } }));
      expect(editDecision(box, 'chart/values.yaml')).toBe('deny');
      expect(editDecision(box, 'mta.yaml')).toBe('allow');
      expect(protectedHit('chart/values.yaml', box.root)).toBe('chart/**');
      // The configuration itself stays under .claude/**: an agent cannot switch its own gates.
      expect(editDecision(box, CONFIG)).toBe('deny');
    } finally {
      box.remove();
    }
  });
});

describe('Stop gate switches', () => {
  /**
   * A sandbox with a code change and the documents touched, so the full gate runs. The tests
   * commit the configuration: an uncommitted file under .claude/ is a protected write, which the
   * gate itself blocks.
   */
  function gateSandbox(prefix, files) {
    const box = createSandbox({ prefix, session: SESSION, files });
    const init = box.rev();
    const state = (o = {}) => stateDoc({ lastCommit: `${init} init`, ...o });
    box.commit({ 'docs/STATE.md': state() }, 'state');
    // Every change adds a code file of its own: the gate passes at once when the list of changed
    // files is the one of its last pass, and a test commits between two runs.
    let n = 0;
    const change = () => {
      n += 1;
      box.put({
        [`srv/service-${n}.js`]: `export default ${n};\n`,
        'docs/STATE.md': state({ phase: `2: backend, run ${n}` }),
        'docs/CHANGELOG.md': `# Changelog\n\n- line ${n}\n`,
      });
    };
    const stop = () => {
      change();
      return box.hook('stop-gate.mjs', STOP, NO_NPM_NOTIFIER);
    };
    return { box, stop };
  }

  it("runs the project's own test command instead of npm test", () => {
    const { box, stop } = gateSandbox('switch-test-command', {
      'package.json': '{ "private": true, "scripts": { "test": "exit 1" } }\n',
      'test/a.test.js': '',
    });
    // The project's command leaves a file behind, so a run is told from a skipped one.
    const MARK = 'test-command-ran.txt';
    const command = (code) =>
      `node -e "require('fs').writeFileSync('${MARK}', 'x'); process.exit(${code})"`;
    const ran = () => {
      const there = fs.existsSync(path.join(box.root, MARK));
      fs.rmSync(path.join(box.root, MARK), { force: true });
      return there;
    };
    try {
      // The default: npm test, where test/ holds test files.
      let res = stop();
      expect(res.status).toBe(2);
      expect(res.stderr).toMatch(/^npm test failed \(exit code 1\)\./);
      expect(ran()).toBe(false);
      // The project names its command: it runs instead of npm test.
      box.commit(config({ test: { command: command(0) } }), 'config');
      res = stop();
      expect(res.status, res.stderr).toBe(0);
      expect(ran()).toBe(true);
      // A red run blocks under the name of the command.
      box.commit(config({ test: { command: command(3) } }), 'config');
      res = stop();
      expect(res.status).toBe(2);
      expect(res.stderr.startsWith('node -e ')).toBe(true);
      expect(res.stderr).toContain('failed (exit code 3).');
      expect(ran()).toBe(true);
      // Switched off, as `test: false` or as a part of the gate: no run at all.
      for (const off of [
        { test: false },
        { test: { command: command(3) }, gates: { 'stop-gate.tests': false } },
      ]) {
        box.commit(config(off), 'config');
        res = stop();
        expect(res.status, res.stderr).toBe(0);
        expect(ran()).toBe(false);
      }
    } finally {
      box.remove();
    }
  });

  it('runs again when a changed file changes again, and passes at once while nothing did', () => {
    const MARK = 'gate-ran.txt';
    const { box } = gateSandbox('switch-fingerprint', {
      [CONFIG]: JSON.stringify({
        test: { command: `node -e "require('fs').writeFileSync('${MARK}', 'x')"` },
      }),
    });
    const ran = () => {
      const there = fs.existsSync(path.join(box.root, MARK));
      fs.rmSync(path.join(box.root, MARK), { force: true });
      return there;
    };
    const stop = () => box.hook('stop-gate.mjs', STOP, NO_NPM_NOTIFIER);
    const edit = (text) =>
      box.put({
        'srv/service.js': text,
        'docs/STATE.md': stateDoc({ lastCommit: `${box.rev()} state`, phase: '2: backend' }),
        'docs/CHANGELOG.md': '# Changelog\n\n- a line\n',
      });
    try {
      edit('export default 1;\n');
      expect(stop().status).toBe(0);
      expect(ran()).toBe(true);
      // Nothing changed since the pass: no second run.
      expect(stop().status).toBe(0);
      expect(ran()).toBe(false);
      // The same file changes again: the list of changed files is the same, the code is not.
      edit('export default 2;\n');
      expect(stop().status).toBe(0);
      expect(ran()).toBe(true);
    } finally {
      box.remove();
    }
  });

  it('a part of the gate is switched off alone, and the whole gate with one word', () => {
    const { box, stop } = gateSandbox('switch-stop-parts', {});
    try {
      // Code changed and the documents not touched: the documentation part blocks.
      const untouched = () => {
        box.resetTree();
        box.put({ 'srv/service.js': `export default ${Date.now()};\n` });
        return box.hook('stop-gate.mjs', STOP, NO_NPM_NOTIFIER);
      };
      let res = untouched();
      expect(res.status).toBe(2);
      expect(res.stderr).toContain('but not updated: docs/STATE.md, docs/CHANGELOG.md');
      box.commit(config({ gates: { 'stop-gate.docs': false } }), 'config');
      res = untouched();
      expect(res.status, res.stderr).toBe(0);
      // The whole gate off: silent, whatever the tree holds.
      box.commit(config({ gates: { 'stop-gate': false } }), 'config');
      res = stop();
      expect(res.status).toBe(0);
      expect(res.stdout).toBe('');
      expect(res.stderr).toBe('');
    } finally {
      box.remove();
    }
  });
});

describe('languages, tracker and file checks', () => {
  it('compares the bundles that exist, or the languages the project names', () => {
    const box = createSandbox({
      prefix: 'switch-languages',
      session: SESSION,
      files: {
        '_i18n/i18n.properties': 'Orders=Order\nOrders.total=Total\n',
        '_i18n/i18n_de.properties': 'Orders=Auftrag\n',
      },
    });
    const check = () =>
      runFileChecks(box.root, '_i18n/i18n.properties', { markRegistryStale: false });
    try {
      // No language named: the translation that exists is held to the base bundle.
      expect(check()).toEqual(['i18n _i18n: missing in i18n_de.properties: Orders.total']);
      box.put({ '_i18n/i18n_de.properties': 'Orders=Auftrag\nOrders.total=Summe\n' });
      expect(check()).toEqual([]);
      // Languages named: each of them must have its bundle.
      box.put(config({ languages: ['en', 'de', 'fr'] }));
      expect(check()).toEqual([
        'i18n _i18n: i18n_fr.properties is missing (languages in .claude/pipeline.json: en, de, fr)',
      ]);
      // The check has its own switch.
      box.put(config({ languages: ['en', 'de', 'fr'], gates: { 'checks.i18n': false } }));
      expect(check()).toEqual([]);
    } finally {
      box.remove();
    }
  });

  it('a project without a tracker has no queue, and the command line says so', () => {
    const box = createSandbox({ prefix: 'switch-tracker', session: SESSION });
    const briefing = () => {
      const res = box.hook(
        'session-start.mjs',
        { hook_event_name: 'SessionStart', source: 'startup' },
        { PIPELINE_LANG: 'en' }
      );
      expect(res.status, res.stderr).toBe(0);
      return JSON.parse(res.stdout).hookSpecificOutput.additionalContext;
    };
    try {
      expect(briefing()).not.toContain('tracker is switched off');
      box.put(config({ tracker: 'none' }));
      const text = briefing();
      expect(text).toContain(
        'Backlog: the tracker is switched off for this project (tracker in .claude/pipeline.json).'
      );
      expect(text).not.toMatch(/^Queue:/m);
      const cli = spawnSync(
        process.execPath,
        [path.join(plugin, 'bin', 'capline'), 'backlog', 'list'],
        {
          cwd: box.root,
          encoding: 'utf8',
          env: { ...process.env, CLAUDE_PROJECT_DIR: box.root },
        }
      );
      expect(cli.status).toBe(1);
      expect(cli.stderr).toContain('The backlog tracker is switched off for this project');
    } finally {
      box.remove();
    }
  });

  it('SessionStart names where the project differs from what the checks cover', () => {
    // A project the pipeline is set up in: it has the record of the install command.
    const version = JSON.parse(
      fs.readFileSync(path.join(plugin, '.claude-plugin', 'plugin.json'), 'utf8')
    ).version;
    const box = createSandbox({
      prefix: 'switch-differences',
      session: SESSION,
      files: { '.claude/capline.lock.json': JSON.stringify({ version, files: {} }) },
    });
    const start = () => {
      const res = box.hook(
        'session-start.mjs',
        { hook_event_name: 'SessionStart', source: 'startup' },
        { PIPELINE_LANG: 'en' }
      );
      expect(res.status, res.stderr).toBe(0);
      return JSON.parse(res.stdout);
    };
    const HEADING = '## Where this project differs from what the pipeline checks';
    try {
      // A project the checks cover: no section, no line for the user.
      expect(projectDifferences(box.root)).toEqual([]);
      expect(start().hookSpecificOutput.additionalContext).not.toContain(HEADING);

      box.put({
        'pom.xml': '<project/>\n',
        'srv/orders-service.ts': 'export default class OrdersService {}\n',
        'srv/types.d.ts': 'export {};\n',
        'package.json': '{ "private": true, "dependencies": { "@sap/cds": "^10" } }\n',
        [CONFIG]: '{ "tracker": "jira" }',
      });
      const found = projectDifferences(box.root);
      expect(found).toEqual([
        '.claude/pipeline.json: tracker must be one of github, none',
        expect.stringMatching(/^CAP Java project \(pom\.xml\): /),
        expect.stringMatching(/^TypeScript sources under srv\/: /),
        'Not installed in the project, so the edit hook does not run them: prettier, eslint.',
        expect.stringMatching(/^No test command: package\.json has no "test" script /),
        expect.stringMatching(/^The CAP runtime \(@sap\/cds\) is not installed in the project: /),
      ]);
      const out = start();
      const context = out.hookSpecificOutput.additionalContext;
      expect(context).toContain(HEADING);
      for (const d of found) {
        expect(context).toContain(`- ${d}`);
        expect(out.systemMessage).toContain(`Pipeline: ${d}`);
      }
      // A declaration file alone is no TypeScript source, and a named test command is one.
      fs.rmSync(path.join(box.root, 'srv/orders-service.ts'));
      fs.rmSync(path.join(box.root, 'pom.xml'));
      box.put({ [CONFIG]: '{ "test": { "command": "npx jest" } }' });
      expect(projectDifferences(box.root)).toEqual([
        'Not installed in the project, so the edit hook does not run them: prettier, eslint.',
        expect.stringMatching(/^The CAP runtime \(@sap\/cds\) is not installed in the project: /),
      ]);
    } finally {
      box.remove();
    }
  });

  it('a file check is switched off alone', () => {
    const box = createSandbox({ prefix: 'switch-checks', session: SESSION });
    const WORD = String.fromCodePoint(0x442, 0x435, 0x441, 0x442);
    const check = () => runFileChecks(box.root, 'docs/notes.md', { markRegistryStale: false });
    try {
      box.put({ 'docs/notes.md': `# Notes\n\n${WORD}\n` });
      expect(check().join('\n')).toMatch(/docs\/notes\.md/);
      box.put(config({ gates: { 'checks.cyrillic': false } }));
      expect(check()).toEqual([]);
    } finally {
      box.remove();
    }
  });

  it('the language of the pipeline: the project setting, then the option of the plugin', () => {
    expect(pickLang({}, null)).toBe('en');
    expect(pickLang({ CLAUDE_PLUGIN_OPTION_LANGUAGE: 'RU' }, null)).toBe('ru');
    expect(
      pickLang({ CLAUDE_PLUGIN_OPTION_LANGUAGE: 'ru' }, { env: { PIPELINE_LANG: 'de' } })
    ).toBe('de');
    expect(pickLang({ PIPELINE_LANG: 'en', CLAUDE_PLUGIN_OPTION_LANGUAGE: 'ru' }, null)).toBe('en');
    const manifest = JSON.parse(
      fs.readFileSync(path.join(plugin, '.claude-plugin', 'plugin.json'), 'utf8')
    );
    expect(manifest.userConfig.language).toMatchObject({ type: 'string', default: 'en' });
  });
});
