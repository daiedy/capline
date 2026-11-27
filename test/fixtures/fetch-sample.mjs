#!/usr/bin/env node
// Fetches the sample project of the tests into .sample/Test_CAP at SAMPLE_COMMIT.
//   node test/fixtures/fetch-sample.mjs                      clone from GitHub, then `npm ci`
//   node test/fixtures/fetch-sample.mjs --from <repository>   clone from another URL or local path
//   node test/fixtures/fetch-sample.mjs --modules <checkout>  link node_modules of an existing
//                                                             checkout instead of `npm ci`
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SAMPLE_COMMIT, SAMPLE_REPOSITORY, repo } from './sample-project.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const from = option('--from') || SAMPLE_REPOSITORY;
const modules = option('--modules');
const dir = path.join(repo, '.sample', 'Test_CAP');

function run(cmd, cmdArgs, cwd) {
  const r = spawnSync(cmd, cmdArgs, { cwd, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`${cmd} ${cmdArgs.join(' ')} failed`);
    process.exit(1);
  }
}

fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
run('git', ['init', '-q'], dir);
run('git', ['remote', 'add', 'origin', from], dir);
run('git', ['fetch', '-q', '--depth', '1', 'origin', SAMPLE_COMMIT], dir);
run('git', ['checkout', '-q', '--detach', 'FETCH_HEAD'], dir);

if (modules) {
  // The application folders with a package.json of their own keep their own node_modules.
  for (const rel of ['', ...fs.readdirSync(path.join(dir, 'app')).map((a) => `app/${a}`)]) {
    const source = path.resolve(modules, rel, 'node_modules');
    if (fs.existsSync(source)) fs.symlinkSync(source, path.join(dir, rel, 'node_modules'), 'dir');
  }
} else {
  // The root and every application with a lock file of its own: the lint tests run the tools
  // an application installs for itself.
  const install = ['ci', '--ignore-scripts', '--no-audit', '--no-fund'];
  run('npm', install, dir);
  for (const app of fs.readdirSync(path.join(dir, 'app')))
    if (fs.existsSync(path.join(dir, 'app', app, 'package-lock.json')))
      run('npm', install, path.join(dir, 'app', app));
}
console.log(`sample project at ${dir} (${SAMPLE_COMMIT.slice(0, 7)})`);
