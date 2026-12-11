// A small CAP project in a temp git repository, with the CAP runtime of the sample project linked
// in: what a test of the install command, the registry generator or the command line needs when
// it writes. `files` adds to or replaces the default files; `runtime: false` leaves the runtime out.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { plugin, sampleProject } from './sample-project.mjs';

export const CAPLINE = path.join(plugin, 'bin', 'capline');

const DEFAULT_FILES = {
  'package.json':
    '{ "name": "order-desk", "private": true, "dependencies": { "@sap/cds": "^10" }, "scripts": { "test": "node -e 0" } }\n',
  'db/schema.cds':
    "using { cuid } from '@sap/cds/common';\nnamespace my.orders;\n\nentity Orders : cuid {\n  orderNo : String(20);\n}\n",
  'srv/orders-service.cds':
    "using { my.orders as db } from '../db/schema';\n\nservice OrdersService {\n  entity Orders as projection on db.Orders;\n}\n",
  '_i18n/i18n.properties': 'Orders=Order\n',
  '_i18n/i18n_de.properties': 'Orders=Auftrag\n',
};

/**
 * @param {Record<string, string|null>} [files] path to content; null drops a default file
 * @param {{prefix?: string, runtime?: boolean}} [options] temp folder prefix, link the CAP runtime
 * @returns {object} the folder and helpers: put, git, capline, init, read, has, action, remove
 */
export function smallProject(files = {}, { prefix = 'capline-project', runtime = true } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`)));
  const put = (entries) => {
    for (const [rel, text] of Object.entries(entries)) {
      if (text === null) continue;
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
    }
  };
  put({ ...DEFAULT_FILES, ...files });
  if (runtime)
    fs.symlinkSync(
      path.join(sampleProject(), 'node_modules'),
      path.join(dir, 'node_modules'),
      'dir'
    );
  const git = (...args) =>
    spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], {
      cwd: dir,
      encoding: 'utf8',
    });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
  git('add', '-A');
  git('commit', '-qm', 'init');
  /** Runs `capline <args>` from a folder of the project, as a terminal would (no Claude Code). */
  const capline = (args, cwd = '.') => {
    const env = { ...process.env };
    delete env.CLAUDE_PROJECT_DIR;
    return spawnSync(process.execPath, [CAPLINE, ...args], {
      cwd: path.join(dir, cwd),
      encoding: 'utf8',
      env,
    });
  };
  const init = (...args) => capline(['init', ...args]);
  const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
  const has = (rel) => fs.existsSync(path.join(dir, rel));
  /** The action the install command reported for a path. */
  const action = (res, rel) =>
    res.stdout.match(new RegExp(`^  (\\w+)\\s+${rel.replace(/[.\\/]/g, '\\$&')}(\\s|$)`, 'm'))?.[1];
  const remove = () => fs.rmSync(dir, { recursive: true, force: true });
  return { dir, put, git, capline, init, read, has, action, remove };
}
