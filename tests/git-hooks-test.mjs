import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  installGitHooks, gitHookStatus, readGitQueue, clearGitQueue, enqueueGitTrigger,
  gitChangedFiles, gitHead, KORDVANE_HOOK_EVENTS,
} from '../lib/git-hooks.js';

const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kv-git-hooks-'));
const git = (args) => execFileSync('git', args, {
  cwd: repo, encoding: 'utf8',
  env: {
    ...process.env,
    GIT_AUTHOR_NAME: 'Kordvane Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Kordvane Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
try {
  git(['init', '-q']);
  git(['config', 'user.name', 'Kordvane Test']);
  git(['config', 'user.email', 'test@example.invalid']);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  git(['add', 'a.txt']);
  git(['commit', '-q', '-m', 'first']);
  const first = gitHead(repo);

  // An existing project hook must be preserved and still execute after ours.
  const hooksDir = path.join(repo, '.git', 'hooks');
  const prePush = path.join(hooksDir, 'pre-push');
  fs.writeFileSync(prePush, '#!/bin/sh\n# project hook\nexit 0\n');
  fs.chmodSync(prePush, 0o755);

  const status0 = gitHookStatus(repo);
  assert.equal(status0.supported, true);
  assert.equal(status0.installed, false);
  const installed = installGitHooks(repo);
  assert.equal(installed.supported, true);
  assert.equal(installed.installed, true);
  assert.equal(installed.preservedExisting, true);
  const prePushText = fs.readFileSync(prePush, 'utf8');
  assert(prePushText.includes('kordvane_trigger pre-push'));
  assert(prePushText.includes('# project hook'));
  assert(prePushText.indexOf('kordvane git hooks') < prePushText.indexOf('# project hook'));
  const status1 = gitHookStatus(repo);
  assert.equal(status1.installed, true);
  assert.equal(status1.hooks.length, KORDVANE_HOOK_EVENTS.length);
  // Installing again must be idempotent.
  const before = fs.readFileSync(prePush, 'utf8');
  installGitHooks(repo);
  assert.equal(fs.readFileSync(prePush, 'utf8'), before);

  // Execute the installed hooks through Git itself; they queue local triggers.
  git(['hook', 'run', 'pre-push']);
  git(['hook', 'run', 'post-merge']);
  git(['hook', 'run', 'post-rewrite']);
  const q = readGitQueue(repo);
  assert.equal(q.events.length, 3);
  assert.deepEqual(q.events.map((e) => e.event).sort(), ['post-merge', 'post-rewrite', 'pre-push']);
  assert(q.events.every((e) => e.head === first));
  const removed = clearGitQueue(repo, q.files);
  assert.equal(removed, 3);
  assert.equal(readGitQueue(repo).events.length, 0);

  // Git diff range used by the hook-driven incremental path.
  fs.writeFileSync(path.join(repo, 'a.txt'), 'two\n');
  git(['add', 'a.txt']);
  git(['commit', '-q', '-m', 'second']);
  const second = gitHead(repo);
  assert.deepEqual(gitChangedFiles(repo, first, second), ['a.txt']);
  assert.deepEqual(gitChangedFiles(repo, second, second), []);

  const file = enqueueGitTrigger(repo, 'manual', second);
  assert(file && fs.existsSync(file));
  assert.equal(readGitQueue(repo).events[0].event, 'manual');
  clearGitQueue(repo);
  assert.equal(readGitQueue(repo).events.length, 0);

  console.log('GIT HOOKS TEST PASSED');
} finally {
  try { fs.rmSync(repo, { recursive: true, force: true }); } catch { /* ignore */ }
}
