// The install command (`capline init`) writes into a project what the plugin cannot deliver: the
// path rules, the CLAUDE.md block, the MCP servers, the settings, the first configuration and the
// documents the pipeline maintains. It never overwrites what the project wrote or changed, and
// what it wrote is no protected write for the gates while nobody changed it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { plugin, sampleProject } from './fixtures/sample-project.mjs';
import { LOCK_FILE, readLock } from '../plugins/capline/scripts/lib/init-lock.mjs';
import { detectProject, firstConfig } from '../plugins/capline/scripts/lib/project-detect.mjs';
import { projectDifferences } from '../plugins/capline/scripts/lib/project-differences.mjs';
import { protectedWriteHit } from '../plugins/capline/scripts/lib/protected-paths.mjs';
import { stateShapeErrors } from '../plugins/capline/scripts/lib/doc-shapes.mjs';

const CAPLINE = path.join(plugin, 'bin', 'capline');
const RULES = fs.readdirSync(path.join(plugin, 'rules')).filter((n) => n.endsWith('.md'));

/** A small CAP project in a temp git repository, with the CAP runtime of the sample project. */
function project(files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'capline-init-')));
  const put = (entries) => {
    for (const [rel, text] of Object.entries(entries)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
    }
  };
  put({
    'package.json':
      '{ "name": "order-desk", "private": true, "dependencies": { "@sap/cds": "^10" }, "scripts": { "test": "node -e 0" } }\n',
    'db/schema.cds':
      "using { cuid } from '@sap/cds/common';\nnamespace my.orders;\n\nentity Orders : cuid {\n  orderNo : String(20);\n}\n",
    'srv/orders-service.cds':
      "using { my.orders as db } from '../db/schema';\n\nservice OrdersService {\n  entity Orders as projection on db.Orders;\n}\n",
    '_i18n/i18n.properties': 'Orders=Order\n',
    '_i18n/i18n_de.properties': 'Orders=Auftrag\n',
    ...files,
  });
  fs.symlinkSync(path.join(sampleProject(), 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  const git = (...args) =>
    spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], {
      cwd: dir,
      encoding: 'utf8',
    });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
  git('add', '-A');
  git('commit', '-qm', 'init');
  const init = (...args) => {
    const env = { ...process.env };
    delete env.CLAUDE_PROJECT_DIR;
    return spawnSync(process.execPath, [CAPLINE, 'init', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env,
    });
  };
  const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
  const has = (rel) => fs.existsSync(path.join(dir, rel));
  /** The action the command reported for a path. */
  const action = (res, rel) =>
    res.stdout.match(new RegExp(`^  (\\w+)\\s+${rel.replace(/[.\\/]/g, '\\$&')}(\\s|$)`, 'm'))?.[1];
  const remove = () => fs.rmSync(dir, { recursive: true, force: true });
  return { dir, put, git, init, read, has, action, remove };
}

describe('capline init', () => {
  it('reads what the project shows and proposes its first configuration', () => {
    const p = project();
    try {
      const facts = detectProject(p.dir);
      expect(facts).toMatchObject({
        name: 'order-desk',
        runtime: 'node',
        hasModel: true,
        apps: [],
        translations: ['de'],
        testScript: true,
        github: false,
      });
      expect(facts.cds.declared).toBe('^10');
      expect(facts.cds.installed).toMatch(/^\d+\.\d+\.\d+/);
      // German beside the base bundle, and no GitHub remote: both are said, nothing else.
      expect(firstConfig(facts)).toEqual({ languages: ['en', 'de'], tracker: 'none' });
      expect(firstConfig({ ...facts, translations: [], github: true })).toEqual({});
    } finally {
      p.remove();
    }
  });

  it('a dry run writes nothing and prints the plan', () => {
    const p = project();
    try {
      const res = p.init('--dry-run');
      expect(res.status, res.stderr).toBe(0);
      expect(res.stdout).toMatch(/^capline init, dry run: nothing is written/);
      expect(p.action(res, '.claude/rules/data.md')).toBe('create');
      expect(p.git('status', '--porcelain').stdout).toBe('');
      const bad = p.init('--everything');
      expect(bad.status).toBe(1);
      expect(bad.stderr).toMatch(/^unknown argument --everything\nusage: capline init/);
    } finally {
      p.remove();
    }
  }, 60_000);

  it('sets a fresh project up, and a second run changes nothing', () => {
    const p = project();
    try {
      const res = p.init();
      expect(res.status, res.stderr).toBe(0);
      for (const name of RULES) {
        expect(p.action(res, `.claude/rules/${name}`), name).toBe('create');
        expect(p.read(`.claude/rules/${name}`)).toBe(
          fs.readFileSync(path.join(plugin, 'rules', name), 'utf8')
        );
      }
      // CLAUDE.md: the project's own head, then the block between the markers.
      const claude = p.read('CLAUDE.md');
      expect(claude).toMatch(
        /^# CLAUDE\.md\n\n## What this is\n\n`order-desk`: an SAP CAP project \(`@sap\/cds` \d/
      );
      expect(claude).toContain('<!-- capline:start -->\n## Pipeline: capline\n');
      expect(claude.trimEnd().endsWith('<!-- capline:end -->')).toBe(true);
      // The servers, the read denials, the first configuration.
      expect(Object.keys(JSON.parse(p.read('.mcp.json')).mcpServers).sort()).toEqual(
        Object.keys(
          JSON.parse(fs.readFileSync(path.join(plugin, 'project/mcp.json'), 'utf8')).mcpServers
        ).sort()
      );
      expect(JSON.parse(p.read('.claude/settings.json')).permissions.deny).toContain(
        'Read(./default-env.json)'
      );
      expect(JSON.parse(p.read('.claude/pipeline.json'))).toEqual({
        languages: ['en', 'de'],
        tracker: 'none',
      });
      // The documents: STATE keeps its shape and names the commit it starts from.
      expect(stateShapeErrors(p.read('docs/STATE.md'))).toEqual([]);
      expect(p.read('docs/STATE.md')).toMatch(/^- Last commit: [0-9a-f]{7,} init$/m);
      for (const rel of [
        'docs/CHANGELOG.md',
        'docs/LESSONS.md',
        'docs/architecture/PATTERNS.md',
        'docs/decisions/ADR-0000-template.md',
        'docs/wiki/Home.md',
      ])
        expect(p.has(rel), rel).toBe(true);
      expect(p.read('.gitignore')).toBe(
        'node_modules\n# capline: state of the pipeline, never committed\n.pipeline/\n.claude/.gate-state.json\n.claude/settings.local.json\n.claude/worktrees/\n'
      );
      // The registry is generated from the model, with the project's own CAP runtime.
      expect(res.stdout).toMatch(/^ {2}registry {2}generated$/m);
      expect(p.read('docs/registry/SERVICES.md')).toContain('## OrdersService');
      // The pipeline's own checks pass on what was written.
      for (const cmd of [['check-docs'], ['wiki', 'audit']]) {
        const check = spawnSync(process.execPath, [CAPLINE, ...cmd], {
          cwd: p.dir,
          encoding: 'utf8',
        });
        expect(check.status, `${cmd.join(' ')}: ${check.stdout}${check.stderr}`).toBe(0);
      }
      expect(projectDifferences(p.dir)).toEqual([]);

      // A second run: every file is current or the project's own, none is written again.
      const before = p.git('status', '--porcelain', '-uall').stdout;
      const again = p.init('--no-registry');
      expect(again.status, again.stderr).toBe(0);
      const actions = [...again.stdout.matchAll(/^ {2}(\w+)\s+\S/gm)].map((m) => m[1]);
      expect(new Set(actions)).toEqual(new Set(['current', 'keep', 'update', 'registry']));
      expect(again.stdout).toMatch(/^ {2}update\s+\.claude\/capline\.lock\.json/m);
      expect(p.git('status', '--porcelain', '-uall').stdout).toBe(before);
    } finally {
      p.remove();
    }
  }, 120_000);

  it('adds to what the project has and never overwrites what it wrote or changed', () => {
    const p = project({
      'CLAUDE.md': '# Order desk\n\nOur own instructions.\n',
      '.mcp.json':
        '{ "mcpServers": { "ours": { "command": "ours" }, "cds-mcp": { "command": "pinned-by-us" } } }\n',
      '.claude/settings.json':
        '{ "env": { "PIPELINE_LANG": "de" }, "permissions": { "deny": ["Read(./secrets/**)"] } }\n',
      '.claude/pipeline.json': '{ "tracker": "none" }\n',
      '.claude/rules/data.md': '# Our own data rule\n',
      'docs/STATE.md': '# Our state\n',
    });
    try {
      let res = p.init('--no-registry');
      expect(res.status, res.stderr).toBe(0);
      // The project's own text stays, the block comes after it.
      expect(p.read('CLAUDE.md')).toMatch(
        /^# Order desk\n\nOur own instructions\.\n\n<!-- capline:start -->\n## Pipeline: capline\n/
      );
      // A server the project has keeps its own definition; the missing ones are added.
      const servers = JSON.parse(p.read('.mcp.json')).mcpServers;
      expect(servers.ours).toEqual({ command: 'ours' });
      expect(servers['cds-mcp']).toEqual({ command: 'pinned-by-us' });
      expect(Object.keys(servers)).toContain('fiori-mcp');
      const settings = JSON.parse(p.read('.claude/settings.json'));
      expect(settings.env).toEqual({ PIPELINE_LANG: 'de' });
      expect(settings.permissions.deny).toEqual([
        'Read(./secrets/**)',
        'Read(./.env)',
        'Read(./.env.*)',
        'Read(./default-env.json)',
      ]);
      // Files of the project's own are kept, and the report says so.
      expect(p.read('.claude/pipeline.json')).toBe('{ "tracker": "none" }\n');
      expect(p.read('docs/STATE.md')).toBe('# Our state\n');
      expect(p.read('.claude/rules/data.md')).toBe('# Our own data rule\n');
      expect(p.action(res, '.claude/rules/data.md')).toBe('keep');
      expect(res.stdout).toContain(
        'the project has its own file of this name (--force overwrites)'
      );

      // A rule the command wrote and the project then changed is kept, until --force.
      const rule = '.claude/rules/db-model.md';
      const shipped = p.read(rule);
      p.put({ [rule]: `${shipped}\n- A line of our own.\n` });
      res = p.init('--no-registry');
      expect(p.action(res, rule)).toBe('keep');
      expect(p.read(rule)).toContain('- A line of our own.');
      res = p.init('--no-registry', '--force');
      expect(p.action(res, rule)).toBe('update');
      expect(p.read(rule)).toBe(shipped);
      // The block is rewritten in place: text after it stays where it is.
      p.put({
        'CLAUDE.md':
          p.read('CLAUDE.md').replace('## Pipeline: capline', '## Pipeline: old') + '\n## After\n',
      });
      res = p.init('--no-registry');
      expect(p.action(res, 'CLAUDE.md')).toBe('update');
      expect(p.read('CLAUDE.md')).toContain('## Pipeline: capline');
      expect(p.read('CLAUDE.md')).not.toContain('## Pipeline: old');
      expect(p.read('CLAUDE.md').trimEnd().endsWith('## After')).toBe(true);
    } finally {
      p.remove();
    }
  }, 120_000);

  it('what the command wrote is no protected write, until somebody changes it', () => {
    const p = project();
    try {
      // Before the set-up the session start says that the pipeline is not set up.
      expect(projectDifferences(p.dir)).toEqual([
        expect.stringMatching(
          /^The pipeline is not set up in this project \(no \.claude\/capline\.lock\.json\)/
        ),
      ]);
      expect(p.init('--no-registry').status).toBe(0);
      const lock = readLock(p.dir);
      expect(lock.version).toBe(
        JSON.parse(fs.readFileSync(path.join(plugin, '.claude-plugin/plugin.json'), 'utf8')).version
      );
      const written = [
        '.claude/rules/data.md',
        '.mcp.json',
        '.claude/settings.json',
        '.claude/pipeline.json',
      ];
      for (const rel of written) {
        expect(Object.keys(lock.files), rel).toContain(rel);
        expect(protectedWriteHit(p.dir, rel), rel).toBeNull();
      }
      expect(protectedWriteHit(p.dir, LOCK_FILE)).toBeNull();
      // A change after the set-up is a protected write again.
      p.put({ '.claude/rules/data.md': '# changed\n' });
      expect(protectedWriteHit(p.dir, '.claude/rules/data.md')).toBe('.claude/**');
      // A file the command never wrote was never sanctioned.
      p.put({ '.claude/agents/helper.md': '# helper\n' });
      expect(protectedWriteHit(p.dir, '.claude/agents/helper.md')).toBe('.claude/**');
      // Files written by another version of the plugin are named at session start.
      p.put({ [LOCK_FILE]: JSON.stringify({ version: '0.0.0', files: {} }) });
      expect(projectDifferences(p.dir)).toEqual([
        expect.stringMatching(
          /^The pipeline files of this project were written by capline 0\.0\.0, the plugin is /
        ),
      ]);
    } finally {
      p.remove();
    }
  }, 60_000);
});
