// What the run on other CAP projects showed (docs/extraction/PROOF.md, step 8 of the extraction):
// checks that fired on choices of the source project, and places that assumed its shape. Each
// test names the kind of project that showed it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { plugin } from './fixtures/sample-project.mjs';
import { CAPLINE, smallProject } from './fixtures/small-project.mjs';
import { createSandbox, stateDoc } from './fixtures/hook-sandbox.mjs';
import { appTool, runFileChecks } from '../plugins/capline/scripts/lib/file-checks.mjs';
import { changedFiles } from '../plugins/capline/scripts/lib/hook-utils.mjs';
import { LOCK_FILE } from '../plugins/capline/scripts/lib/init-lock.mjs';
import { CONFIG_FILE } from '../plugins/capline/scripts/lib/project-config.mjs';
import { firstConfig } from '../plugins/capline/scripts/lib/project-detect.mjs';
import { projectDifferences } from '../plugins/capline/scripts/lib/project-differences.mjs';

/** A temp folder holding the given files (relative path to content). */
function folder(files = {}, prefix = 'other-projects') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`)));
  const put = (entries) => {
    for (const [rel, text] of Object.entries(entries)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
    }
  };
  put(files);
  return { dir, put, remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

const json = (value) => JSON.stringify(value, null, 2) + '\n';
const LINTERS = { '@ui5/linter': '^1', eslint: '^10' };
const check = (root, r) => runFileChecks(root, r, { markRegistryStale: false });

describe('the linters of an app are the choice of the app', () => {
  it('tells an app that never declared a linter from one that has not installed it', () => {
    const plain = folder({
      'package.json': json({ name: 'root', devDependencies: { eslint: '^10' } }),
      // An install above the app that is not a workspace of it: another package's tool.
      'node_modules/.bin/eslint': '',
      'node_modules/.bin/ui5lint': '',
      'app/none/package.json': json({ name: 'none' }),
      'app/declared/package.json': json({ name: 'declared', devDependencies: LINTERS }),
      'app/own/package.json': json({ name: 'own', devDependencies: LINTERS }),
      'app/own/node_modules/.bin/ui5lint': '',
    });
    const workspace = folder({
      'package.json': json({ name: 'root', workspaces: ['app/*'] }),
      'node_modules/.bin/eslint': '',
      'app/ui/package.json': json({ name: 'ui', devDependencies: LINTERS }),
      'other/x/package.json': json({ name: 'x', devDependencies: LINTERS }),
    });
    try {
      const at = (p, app, tool) => appTool(path.join(p.dir, app), tool);
      for (const tool of ['ui5lint', 'eslint'])
        expect(at(plain, 'app/none', tool)).toEqual({ state: 'undeclared', bin: null });
      for (const tool of ['ui5lint', 'eslint'])
        expect(at(plain, 'app/declared', tool)).toEqual({ state: 'missing', bin: null });
      expect(at(plain, 'app/own', 'ui5lint')).toEqual({
        state: 'ready',
        bin: path.join(plain.dir, 'app/own/node_modules/.bin/ui5lint'),
      });
      expect(at(plain, 'app/own', 'eslint').state).toBe('missing');

      // npm keeps the tools of a workspace's packages at the workspace root.
      expect(at(workspace, 'app/ui', 'eslint')).toEqual({
        state: 'ready',
        bin: path.join(workspace.dir, 'node_modules/.bin/eslint'),
      });
      expect(at(workspace, 'app/ui', 'ui5lint').state).toBe('missing');
      // A folder the workspace does not list gets nothing from its root.
      expect(at(workspace, 'other/x', 'eslint').state).toBe('missing');
    } finally {
      plain.remove();
      workspace.remove();
    }
  });

  it('says nothing on an edit in an app without a linter, and names the app once at session start', () => {
    const p = folder({
      'package.json': json({ name: 'incidents' }),
      'app/ui/package.json': json({ name: 'ui' }),
      'app/ui/ui5.yaml': 'specVersion: "4.0"\ntype: application\n',
      'app/ui/webapp/ext/x.js': 'sap.ui.define([], function () {\n  return {};\n});\n',
      'app/lint/package.json': json({ name: 'lint', devDependencies: LINTERS }),
      'app/lint/ui5.yaml': 'specVersion: "4.0"\ntype: application\n',
      'app/lint/webapp/ext/x.js': 'sap.ui.define([], function () {\n  return {};\n});\n',
    });
    try {
      expect(check(p.dir, 'app/ui/webapp/ext/x.js').filter((n) => /install/.test(n))).toEqual([]);
      // Declared and not installed is worth saying: `npm install` fixes it.
      expect(check(p.dir, 'app/lint/webapp/ext/x.js').filter((n) => /install/.test(n))).toEqual([
        'app/lint: ui5lint is declared in app/lint/package.json and not installed, its check was skipped; run `npm install` in app/lint.',
        'app/lint: eslint is declared in app/lint/package.json and not installed, its check was skipped; run `npm install` in app/lint.',
      ]);
      expect(projectDifferences(p.dir)).toEqual(
        expect.arrayContaining([
          'Apps that declare no linter of their own, so their UI5 files are not linted on an edit or a hand-over: app/ui (ui5lint, eslint).',
        ])
      );
    } finally {
      p.remove();
    }
  });
});

describe('ui5.yaml and the extensions it names', () => {
  const YAML =
    'specVersion: "3.0"\ntype: application\nserver:\n  customMiddleware:\n    - name: fiori-tools-appreload\n      afterMiddleware: compression\n';
  const app = (devDependencies) =>
    folder({
      'app/ui/ui5.yaml': YAML,
      'app/ui/package.json': json({ name: 'ui', devDependencies }),
    });
  const notes = (p) => check(p.dir, 'app/ui/ui5.yaml').filter((n) => /ui5\.yaml/.test(n));

  it('asks for package.json > ui5.dependencies only where the app declares UI5 CLI 1 or 2', () => {
    // Since UI5 CLI 3 the list is obsolete and ignored: the CLI reads the dependencies themselves.
    const cli4 = app({ '@sap/ux-ui5-tooling': '1', '@ui5/cli': '^4.0.0' });
    const cli2 = app({ '@sap/ux-ui5-tooling': '1', '@ui5/cli': '^2.14.0' });
    const noCli = app({ '@sap/ux-ui5-tooling': '1' });
    const noProvider = app({ '@ui5/cli': '^4.0.0' });
    try {
      expect(notes(cli4)).toEqual([]);
      expect(notes(noCli)).toEqual([]);
      expect(notes(cli2)).toEqual([
        'app/ui/ui5.yaml: "@sap/ux-ui5-tooling" must also be listed in package.json > ui5.dependencies, otherwise UI5 CLI 2 does not load "fiori-tools-appreload".',
      ]);
      // The package itself is needed whatever the CLI.
      expect(notes(noProvider)).toEqual([
        'app/ui/ui5.yaml: middleware "fiori-tools-appreload" needs "@sap/ux-ui5-tooling" in devDependencies.',
      ]);
    } finally {
      for (const p of [cli4, cli2, noCli, noProvider]) p.remove();
    }
  });
});

describe('text bundles of a project that also keeps a bundle of its base language', () => {
  it('compares a bundle of the base language where it exists and never requires it', () => {
    const p = folder({
      [CONFIG_FILE]: json({ languages: ['en', 'de'] }),
      '_i18n/i18n.properties': 'A=a\nB=b\n',
      '_i18n/i18n_de.properties': 'A=a\nB=b\n',
      '_i18n/i18n_en.properties': 'A=a\n',
      'app/ui/webapp/i18n/i18n.properties': 'A=a\n',
      'app/ui/webapp/i18n/i18n_de.properties': 'A=a\n',
    });
    try {
      const i18n = (r) => check(p.dir, r).filter((n) => n.startsWith('i18n'));
      expect(i18n('_i18n/i18n.properties')).toEqual([
        'i18n _i18n: missing in i18n_en.properties: B',
      ]);
      // No i18n_en beside this base bundle: nothing is missing.
      expect(i18n('app/ui/webapp/i18n/i18n.properties')).toEqual([]);
    } finally {
      p.remove();
    }
  });

  it('names every language once in the first configuration', () => {
    expect(firstConfig({ translations: ['de', 'en', 'fr'], github: true })).toEqual({
      languages: ['en', 'de', 'fr'],
    });
  });
});

describe('a CAP project that is one folder of a repository', () => {
  /** A repository with a CAP project in `bookshop/` and a file of its own beside it. */
  function monorepo() {
    const p = folder({
      'package.json': json({ name: 'samples', workspaces: ['*'] }),
      'readme.md': '# samples\n',
      'bookshop/package.json': json({ name: 'bookshop', dependencies: { '@sap/cds': '>=9' } }),
      'bookshop/db/schema.cds': 'entity Books { key ID : Integer; }\n',
      'bookshop/srv/cat-service.js': 'module.exports = {};\n',
      'bookshop/app/ui/package.json': json({ name: 'ui' }),
      'docs/notes.md': 'notes\n',
    });
    const git = (...args) =>
      spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
        cwd: p.dir,
        encoding: 'utf8',
      });
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('commit', '-qm', 'init');
    return { ...p, git };
  }

  it('lists the changed files of the project alone, named from its own root', () => {
    const p = monorepo();
    try {
      p.put({
        'readme.md': '# changed\n',
        'bookshop/srv/cat-service.js': 'module.exports = { changed: true };\n',
        'bookshop/.claude/rules/x.md': 'rule\n',
      });
      const project = path.join(p.dir, 'bookshop');
      const paths = (list) => list.map((c) => `${c.status} ${c.path}`).sort();
      // git names both from the top of the checkout; the gates match patterns from the project root.
      expect(paths(changedFiles(project))).toEqual([
        '?? .claude/rules/x.md',
        'M srv/cat-service.js',
      ]);
      expect(paths(changedFiles(project, ['srv']))).toEqual(['M srv/cat-service.js']);
      // At the top of the checkout nothing changes.
      expect(paths(changedFiles(p.dir))).toEqual([
        '?? bookshop/.claude/rules/x.md',
        'M bookshop/srv/cat-service.js',
        'M readme.md',
      ]);
    } finally {
      p.remove();
    }
  });

  it('finds the project from a terminal: the folder set up, else the CAP project, else the top', () => {
    const p = monorepo();
    const utils = path.join(plugin, 'scripts', 'lib', 'hook-utils.mjs');
    const rootFrom = (cwd, env = {}) => {
      const childEnv = { ...process.env, ...env };
      if (!('CLAUDE_PROJECT_DIR' in env)) delete childEnv.CLAUDE_PROJECT_DIR;
      return spawnSync(
        process.execPath,
        ['-e', `import(${JSON.stringify(utils)}).then((m) => console.log(m.repoRoot()))`],
        { cwd: path.join(p.dir, cwd), encoding: 'utf8', env: childEnv }
      ).stdout.trim();
    };
    try {
      const bookshop = path.join(p.dir, 'bookshop');
      expect(rootFrom('bookshop/srv')).toBe(bookshop);
      // An app folder with its own package.json is no CAP project.
      expect(rootFrom('bookshop/app/ui')).toBe(bookshop);
      expect(rootFrom('docs')).toBe(p.dir);
      // The folder the pipeline is set up in answers before a CAP project: here the top of the
      // repository, which somebody set up as one project.
      p.put({ [LOCK_FILE]: json({ version: '0.0.1', files: {} }) });
      expect(rootFrom('bookshop/srv')).toBe(p.dir);
      fs.rmSync(path.join(p.dir, LOCK_FILE));
      // And the nearest one set up answers before a folder below it that looks like a project.
      p.put({ [`bookshop/${LOCK_FILE}`]: json({ version: '0.0.1', files: {} }) });
      p.put({ 'bookshop/app/ui/db/x.cds': 'entity X { key ID : Integer; }\n' });
      expect(rootFrom('bookshop/app/ui')).toBe(bookshop);
      // Claude Code names the project itself.
      expect(rootFrom('bookshop/srv', { CLAUDE_PROJECT_DIR: p.dir })).toBe(p.dir);
    } finally {
      p.remove();
    }
  });

  it('gates the project alone: its protected files, its code and its documents', () => {
    const p = monorepo();
    const project = path.join(p.dir, 'bookshop');
    const stop = () => {
      const env = { ...process.env, CLAUDE_PROJECT_DIR: project, CLAUDE_PLUGIN_ROOT: plugin };
      for (const k of ['PIPELINE_ALLOW_PROTECTED', 'PIPELINE_SKIP_GATE']) delete env[k];
      return spawnSync(process.execPath, [path.join(plugin, 'scripts/hooks/stop-gate.mjs')], {
        cwd: project,
        encoding: 'utf8',
        env,
        input: JSON.stringify({ session_id: 'mono', cwd: project, hook_event_name: 'Stop' }),
      });
    };
    try {
      p.put({
        'bookshop/.gitignore': '.pipeline/\n.claude/.gate-state.json\n',
        'bookshop/docs/STATE.md': stateDoc({ lastCommit: 'none' }),
        'bookshop/docs/CHANGELOG.md': '# Changelog\n',
      });
      p.git('add', '-A');
      p.git('commit', '-qm', 'documents');

      // A protected file of the project, written by hand: seen although git names it bookshop/...
      p.put({ 'bookshop/.claude/settings.json': '{}\n' });
      const guarded = stop();
      expect(guarded.status, guarded.stderr).toBe(2);
      expect(guarded.stderr).toMatch(/^ {2}\.claude\/settings\.json \(untracked; /m);
      fs.rmSync(path.join(project, '.claude'), { recursive: true });

      // Code changed and the documents not: blocked; a file of the repository beside the project
      // is none of the project's business.
      p.put({ 'bookshop/srv/cat-service.js': 'module.exports = { changed: true };\n' });
      p.put({ 'readme.md': '# changed\n' });
      const undocumented = stop();
      expect(undocumented.status).toBe(2);
      expect(undocumented.stderr).toContain('but not updated: docs/STATE.md, docs/CHANGELOG.md');

      p.put({
        'bookshop/docs/STATE.md': stateDoc({ lastCommit: 'none', phase: '5: docs' }),
        'bookshop/docs/CHANGELOG.md': '# Changelog\n\n- the catalogue handler changed\n',
      });
      const documented = stop();
      expect(documented.status, documented.stderr).toBe(0);
    } finally {
      p.remove();
    }
  });

  it('points from a root without a model to the CAP projects below it', () => {
    const p = monorepo();
    try {
      const expected =
        /No CAP model at (this|the project) root, but CAP projects in bookshop: the pipeline serves one CAP project/;
      expect(projectDifferences(p.dir)).toEqual(
        expect.arrayContaining([expect.stringMatching(expected)])
      );
      const env = { ...process.env, CLAUDE_PROJECT_DIR: p.dir };
      const run = (args, cwd) =>
        spawnSync(process.execPath, [CAPLINE, ...args], { cwd, encoding: 'utf8', env });
      const plan = run(['init', '--dry-run'], p.dir);
      expect(plan.status, plan.stderr).toBe(0);
      expect(plan.stdout).toMatch(expected);
      // Nothing to compare where there is no model and no registry.
      const fresh = run(['check-docs'], p.dir);
      expect(fresh.status, fresh.stderr).toBe(0);
      expect(fresh.stdout).toBe('No CAP model under db/ or srv/: there is no registry to check.\n');
    } finally {
      p.remove();
    }
  });
});

describe('the command line works on the project, whatever folder it is called from', () => {
  it('runs a command in the project root and says so when called from a folder below it', () => {
    const p = smallProject({}, { prefix: 'capline-cli' });
    try {
      expect(p.init().status).toBe(0);
      const below = p.capline(['check-docs'], 'srv');
      expect(below.status, below.stderr).toBe(0);
      expect(below.stdout).toBe('docs/registry is fresh.\n');
      expect(below.stderr).toBe(`capline: project ${p.dir}\n`);
      const atRoot = p.capline(['check-docs']);
      expect(atRoot.stderr).toBe('');
    } finally {
      p.remove();
    }
  });

  it('derives no project folder from the place of a script', () => {
    // ADR-0034 decision 1. The release watcher kept its state one level above itself, which is
    // the plugin folder once the script lives in a plugin. Only pluginRoot() may look there.
    const scripts = path.join(plugin, 'scripts');
    const offenders = fs
      .readdirSync(scripts, { recursive: true })
      .filter((f) => f.endsWith('.mjs') && f !== path.join('lib', 'hook-utils.mjs'))
      .filter((f) =>
        /import\.meta\.dirname,\s*'\.\.'/.test(fs.readFileSync(path.join(scripts, f), 'utf8'))
      );
    expect(offenders).toEqual([]);
  });
});

describe('the registry of a project with TypeScript handlers and a relative service address', () => {
  it('lists the handlers of a .ts file and finds the service behind a relative URI', () => {
    const p = smallProject(
      {
        'srv/orders-service.ts':
          "import cds from '@sap/cds';\n\nexport class OrdersService extends cds.ApplicationService {\n  init() {\n    this.before('CREATE', 'Orders', (req) => req.data);\n    return super.init();\n  }\n}\n",
        'srv/types.d.ts': 'export type Order = { orderNo: string };\n',
        'app/orders/webapp/manifest.json': json({
          _version: '1.60.0',
          'sap.app': {
            id: 'orders',
            title: 'Orders',
            dataSources: {
              mainService: {
                uri: 'odata/v4/orders/',
                type: 'OData',
                settings: { odataVersion: '4.0', localUri: 'localService/metadata.xml' },
              },
            },
          },
          'sap.ui5': { dependencies: { minUI5Version: '1.120.0', libs: { 'sap.m': {} } } },
        }),
      },
      { prefix: 'capline-ts' }
    );
    try {
      const res = p.capline(['registry']);
      expect(res.status, res.stderr).toBe(0);
      const handlers = p.read('docs/registry/HANDLERS.md');
      expect(handlers).toMatch(/^\| srv\/orders-service\.ts:5 \| before \| CREATE \| Orders \|$/m);
      expect(handlers).toMatch(/^Handler files: `srv\/orders-service\.ts`\.$/m);
      expect(p.read('docs/registry/UI-ARTIFACTS.md')).toMatch(
        // The manifest names a local metadata file this project never generated.
        /^\| mainService \| odata\/v4\/orders\/ \| 4\.0 \| OrdersService \| app\/orders\/webapp\/localService\/metadata\.xml \(named in the manifest, not in the project\) \|$/m
      );
    } finally {
      p.remove();
    }
  });

  it('does not call the logic of a Java project declarative', () => {
    const p = smallProject({ 'pom.xml': '<project/>\n' }, { prefix: 'capline-java' });
    try {
      expect(p.capline(['registry']).status).toBe(0);
      expect(p.read('docs/registry/HANDLERS.md')).toMatch(
        /^Handler files: none in JavaScript or TypeScript; the Java handlers of this project are not listed here\.$/m
      );
    } finally {
      p.remove();
    }
  });
});

describe('the wiki audit of an entity two services expose', () => {
  it('names a constrained element once', () => {
    const p = smallProject(
      {
        'db/schema.cds':
          "using { cuid } from '@sap/cds/common';\nnamespace my.orders;\n\nentity Orders : cuid {\n  orderNo : String(20) @mandatory;\n}\n",
        'srv/admin-service.cds':
          "using { my.orders as db } from '../db/schema';\n\nservice AdminService {\n  entity Orders as projection on db.Orders;\n}\n",
      },
      { prefix: 'capline-audit' }
    );
    try {
      expect(p.init().status).toBe(0);
      const audit = p.capline(['wiki', 'audit']);
      const lines = `${audit.stdout}${audit.stderr}`
        .split('\n')
        .filter((l) => l.includes('Orders.orderNo'));
      expect(lines).toEqual(["- Orders.orderNo (@mandatory) is in no rule page's elements"]);
    } finally {
      p.remove();
    }
  });
});

describe("what was changed before a session is not the session's write", () => {
  const SESSION = 'baseline-session';
  const start = (box, source, extra = {}) =>
    box.hook('session-start.mjs', { hook_event_name: 'SessionStart', source, ...extra });
  const stop = (box, extra = {}) =>
    box.hook('stop-gate.mjs', { hook_event_name: 'Stop', stop_hook_active: false, ...extra });

  it('leaves a lockfile changed before the session alone until it changes again', () => {
    const box = createSandbox({ prefix: 'baseline', session: SESSION });
    try {
      box.commit({ 'package-lock.json': '{ "lockfileVersion": 3 }\n' }, 'lockfile');
      // `npm install` on another machine rewrote it before the session began.
      box.put({ 'package-lock.json': '{ "lockfileVersion": 3, "packages": {} }\n' });

      // A session that never recorded its start counts every protected change.
      const strict = stop(box, { session_id: 'no-start' });
      expect(strict.status).toBe(2);
      expect(strict.stderr).toContain('package-lock.json');

      const first = start(box, 'startup');
      expect(first.status, first.stderr).toBe(0);
      expect(first.stdout).toContain(
        'Changed before this session, so the gates leave it alone until changed again: package-lock.json.'
      );
      const passed = stop(box);
      expect(passed.status, passed.stderr).toBe(0);

      // The same file changed again is a write of this session.
      box.put({ 'package-lock.json': '{ "lockfileVersion": 3, "packages": { "x": {} } }\n' });
      const blocked = stop(box);
      expect(blocked.status).toBe(2);
      expect(blocked.stderr).toContain('package-lock.json');

      // A resume or a compaction of the session keeps its record: it must not bless the write.
      for (const source of ['resume', 'compact']) {
        expect(start(box, source).status).toBe(0);
        expect(stop(box).status, source).toBe(2);
      }
    } finally {
      box.remove();
    }
  });

  it('compares the toolchain with what STACK.md states, and with nothing where it states nothing', () => {
    const box = createSandbox({ prefix: 'baseline-env', session: SESSION });
    try {
      // Nothing is expected of the machine where the project states nothing. (A machine without
      // a cds command gets its own warning, so the line is not asserted whole.)
      const silent = start(box, 'startup');
      expect(silent.stdout).not.toContain('Matches STACK.md');
      expect(silent.stdout).not.toMatch(/expected \d+\.x/);
      box.put({
        'docs/architecture/STACK.md':
          '# Stack\n\n| Component | Version | Where it is set |\n|---|---|---|\n| Node.js | 1 | nowhere |\n',
      });
      expect(start(box, 'startup').stdout).toMatch(/WARNING: Node \S+, expected 1\.x/);
    } finally {
      box.remove();
    }
  });
});

describe('the compile check of a model file', () => {
  it('compiles with the CAP runtime of the project and reports what the compiler says', () => {
    // The `cds` command of the machine is not asked: one of another major version than the
    // project's runtime fails on its own output although the model is sound.
    const p = smallProject({}, { prefix: 'capline-compile' });
    try {
      const cds = (r) => check(p.dir, r).filter((n) => n.startsWith('cds compile'));
      expect(cds('srv/orders-service.cds')).toEqual([]);
      p.put({ 'srv/broken.cds': 'entity Broken { key ID : UUID; x : NoSuchType; }\n' });
      const [note, ...rest] = cds('srv/broken.cds');
      expect(rest).toEqual([]);
      expect(note).toMatch(/^cds compile srv\/broken\.cds failed:\n/);
      expect(note).toMatch(/^srv\/broken\.cds:1:\d+-\d+: Error: .*NoSuchType/m);
    } finally {
      p.remove();
    }
  });

  it('says it once at session start, not on an edit, where the project has no runtime installed', () => {
    const p = folder({
      'package.json': json({ name: 'not-installed', dependencies: { '@sap/cds': '^10' } }),
      'db/schema.cds': 'entity Broken { key ID : UUID; x : NoSuchType; }\n',
    });
    try {
      expect(check(p.dir, 'db/schema.cds').filter((n) => n.startsWith('cds compile'))).toEqual([]);
      expect(projectDifferences(p.dir)).toEqual(
        expect.arrayContaining([
          expect.stringMatching(
            /^The CAP runtime \(@sap\/cds\) is not installed in the project: an edited \.cds file is not compiled/
          ),
        ])
      );
    } finally {
      p.remove();
    }
  });
});
