/**
 * What was already changed when a session started. The git-based gates see the working tree, not
 * who wrote it: a lockfile that `npm install` rewrote before the session, or a deployment file the
 * user is editing by hand, would block every session of the project and invite an agent to revert
 * work that is not its own. Session start records the protected files that are changed at that
 * moment with their hashes; the gates leave such a file alone while its content is still the
 * recorded one, and count it again once it changes.
 * The record lives beside the other per-session state under `.pipeline/` (gitignored).
 */
import fs from 'node:fs';
import path from 'node:path';
import { changedFiles } from './hook-utils.mjs';
import { fileHash } from './init-lock.mjs';
import { protectedWriteHit } from './protected-paths.mjs';

const safe = (id) => String(id || 'unknown').replace(/[^A-Za-z0-9_.-]/g, '_');

/** The record of a session, absolute. */
export function baselineFile(root, sessionId) {
  return path.join(root, '.pipeline', `baseline-${safe(sessionId)}.json`);
}

/** The protected files changed in the working tree right now, with the hash of each. */
function protectedNow(root) {
  const files = {};
  for (const c of changedFiles(root)) {
    if (c.status.startsWith('D') || !protectedWriteHit(root, c.path)) continue;
    const hash = fileHash(path.join(root, c.path));
    if (hash) files[c.path] = hash;
  }
  return files;
}

/**
 * Record the state at the start of a session. A session has one record: a resume or a compaction
 * of the same session keeps it, or the session's own writes would become "there before".
 * @param {string} root project root
 * @param {string} sessionId the session
 * @returns {string[]} the recorded paths, sorted
 */
export function recordBaseline(root, sessionId) {
  if (!sessionId) return [];
  const file = baselineFile(root, sessionId);
  let record = null;
  try {
    record = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // no record yet: this is the start
  }
  if (!record || typeof record.protected !== 'object' || !record.protected) {
    record = { protected: protectedNow(root) };
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
    } catch {
      return []; // nothing recorded: the gates count every protected change
    }
  }
  return Object.keys(record.protected).sort();
}

/**
 * Whether a protected file is as it was when the session started.
 * @param {string} root project root
 * @param {string} sessionId the session
 * @param {string} r project-relative path
 * @returns {boolean} true only for a recorded file whose content has not changed since
 */
export function unchangedSinceStart(root, sessionId, r) {
  if (!sessionId) return false;
  let record;
  try {
    record = JSON.parse(fs.readFileSync(baselineFile(root, sessionId), 'utf8'));
  } catch {
    return false;
  }
  const recorded = record?.protected?.[r];
  return typeof recorded === 'string' && recorded === fileHash(path.join(root, r));
}
