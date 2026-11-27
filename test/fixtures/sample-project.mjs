// The project the tests run the pipeline against. The plugin has no application of its own, so
// the tests use a checkout of its source project, daiedy/Test_CAP, at a pinned commit: a CAP and
// Fiori Elements application with a registry, a business-rules wiki and generated API documents.
// `npm run sample` fetches it into .sample/Test_CAP (test/fixtures/fetch-sample.mjs);
// CAPLINE_SAMPLE names another checkout. No test writes into it: a test that writes builds a
// temp project or a sandbox.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

export const SAMPLE_REPOSITORY = 'https://github.com/daiedy/Test_CAP.git';
/** The commit the tests are written against (the merge of pull request 72). */
export const SAMPLE_COMMIT = 'e027f9adb0a21347b5886bfe01dbbdf2d336eb3d';

/** The root of this repository. */
export const repo = path.resolve(import.meta.dirname, '..', '..');
/** The plugin folder: scripts, agents, skills, rules, templates. */
export const plugin = path.join(repo, 'plugins', 'capline');

/**
 * The root of the sample project.
 * @returns {string} absolute path
 * @throws {Error} when no checkout is there, with the command that fetches it
 */
export function sampleProject() {
  const dir = path.resolve(process.env.CAPLINE_SAMPLE || path.join(repo, '.sample', 'Test_CAP'));
  if (!fs.existsSync(path.join(dir, 'package.json')))
    throw new Error(`no sample project at ${dir}: run "npm run sample" (or set CAPLINE_SAMPLE)`);
  return dir;
}

/** `require` as the sample project resolves it: its own @sap/cds, never a second copy. */
export function sampleRequire() {
  return createRequire(path.join(sampleProject(), 'package.json'));
}
