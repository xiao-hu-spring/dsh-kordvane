import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { KordvaneService } from '../lib/service.js';
import { readGitQueue, gitHead } from '../lib/git-hooks.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kv-git-poll-'));
const git = (args) => execFileSync('git', args, {
  cwd: root, encoding: 'utf8',
  env: {
    ...process.env,
    GIT_AUTHOR_NAME: 'Kordvane Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Kordvane Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const keyOf = (p) => process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
const ctx = { get: () => undefined };
const service = new KordvaneService(ctx, { outputDir: '.kordvane', defaultMode: 'ai', gitHooks: true });
const waitJob = async (ignoreDone = false) => {
  for (let i = 0; i < 1200; i++) {
    const job = service.jobs.get(keyOf(root));
    if (job && !ignoreDone && job.status !== 'running') return job;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('job timed out');
};
try {
  git(['init', '-q']);
  git(['config', 'user.name', 'Kordvane Test']);
  git(['config', 'user.email', 'test@example.invalid']);
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/a.ts'), 'export function alpha() { return 1; }\n', 'utf8');
  git(['add', 'src/a.ts']);
  git(['commit', '-q', '-m', 'first']);
  const first = gitHead(root);

  await service.startBuild(root, { mode: 'static', language: 'zh' }, null, true);
  await waitJob();
  const initial = service.getState(root);
  assert.equal(initial.manifest.git.head, first);
  assert.equal(initial.manifest.mode, 'static');

  fs.writeFileSync(path.join(root, 'src/a.ts'), 'export function alpha() { return 2; }\n', 'utf8');
  git(['add', 'src/a.ts']);
  git(['commit', '-q', '-m', 'second']);
  const second = gitHead(root);
  assert.notEqual(first, second);

  // Execute the installed pre-push hook; it must create a durable trigger.
  git(['hook', 'run', 'pre-push']);
  assert.equal(readGitQueue(root).events.length, 1, 'pre-push hook queued one event');

  const polled = await service.pollGitHooks();
  assert(polled.checked >= 1, 'poll inspected the repository');
  assert.equal(polled.started, 1, 'git trigger starts one incremental build');
  const job = await waitJob();
  assert.equal(job.trigger, 'git', 'job records git trigger origin');
  assert(job.gitEvents.includes('pre-push'));
  assert.equal(job.incremental, true);
  assert.equal(job.summary.static.incrementalChanges.modified, 1, 'only the git-changed file is processed');
  assert(job.summary.quality && typeof job.summary.quality.score === 'number', 'quality report attached to git-triggered build');
  assert.equal(readGitQueue(root).events.length, 0, 'consumed trigger is cleared');

  // Wait briefly for the poller to settle; no second automatic build should start.
  await new Promise((r) => setTimeout(r, 50));
  const again = await service.pollGitHooks();
  assert.equal(again.started, 0, 'queue stays empty after consumption');

  console.log('GIT POLL TEST PASSED');
} finally {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
}
