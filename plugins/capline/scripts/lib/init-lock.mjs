/**
 * The record of what the install command wrote into a project: `.claude/capline.lock.json` with
 * the plugin version and the hash of every file it wrote. Two readers: the install command itself,
 * which updates a file only while the project has not changed it, and the git-based gates, which
 * do not count an unchanged file of the record as a protected write (the same reasoning as for a
 * generated file, ADR-0017: sanctioned by its content, not by the route that wrote it).
 * Node built-ins only.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** The record, relative to the project root. */
export const LOCK_FILE = '.claude/capline.lock.json';

/** Hash of a file's bytes; null when it cannot be read. */
export function fileHash(file) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
}

/** Hash of a text, as fileHash() gives it once the text is written. */
export function textHash(text) {
  return crypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

/**
 * The record of a project.
 * @param {string} root project root
 * @returns {{version: string, files: Record<string, string>}|null} null when the project has none
 *   or it cannot be read
 */
export function readLock(root) {
  try {
    const lock = JSON.parse(fs.readFileSync(path.join(root, LOCK_FILE), 'utf8'));
    if (!lock || typeof lock !== 'object' || typeof lock.files !== 'object') return null;
    return { version: String(lock.version ?? ''), files: lock.files ?? {} };
  } catch {
    return null;
  }
}

/**
 * Whether a file is one the install command wrote and the project has not changed since.
 * @param {string} root project root
 * @param {string} rel path relative to the root, forward slashes
 * @param {{files: Record<string, string>}|null} [lock] the record, read when left out
 * @returns {boolean}
 */
export function lockedUnchanged(root, rel, lock = readLock(root)) {
  const recorded = lock?.files?.[rel];
  return Boolean(recorded) && fileHash(path.join(root, rel)) === recorded;
}

/** Writes the record: the version and the files in path order. */
export function writeLock(root, version, files) {
  const file = path.join(root, LOCK_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lockText(version, files));
}

/** The content of the record for a version and its files: the same input gives the same text. */
export function lockText(version, files) {
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
  return JSON.stringify({ version, files: sorted }, null, 2) + '\n';
}
