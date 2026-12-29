import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { KordvaneService } from '../lib/service.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kv-ai-cache-'));
let calls = 0;
const fakeLlm = {
  async *stream(req) {
    calls++;
    if (/知识架构师|knowledge architect/i.test(String(req.system || ''))) {
      yield { type: 'text-delta', text: '{"sections":[]}' };
      yield { type: 'usage', usage: { inputTokens: 7, outputTokens: 3 } };
      yield { type: 'finish', kind: 'stop' };
      return;
    }
    yield { type: 'text-delta', text: '## 测试\n\n```mermaid\nflowchart LR\n  A[入口] --> B[实现]\n```\n\n**图表来源**\n- `src/demo.ts#L1`\n\n验证缓存' };
    yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 2 } };
    yield { type: 'finish', kind: 'stop' };
  },
};
const ctx = {
  get: (key) => key === 'llm' ? fakeLlm : key === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'test-provider', model: 'fake-model' }) } : undefined,
};
const service = new KordvaneService(ctx, { outputDir: '.kordvane', defaultMode: 'ai', gitHooks: false });
const key = process.platform === 'win32' ? path.resolve(root).toLowerCase() : path.resolve(root);
const waitJob = async () => {
  for (let i = 0; i < 600; i++) {
    const job = service.jobs.get(key);
    if (job && job.status !== 'running') return job;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('build timed out');
};
try {
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/demo.ts'), '/** 创建订单 */\nexport function createOrder(id: string) { return id; }\n', 'utf8');
  const opts = { mode: 'ai', language: 'zh' };
  let r = await service.startBuild(root, opts);
  assert.equal(r.started, true);
  let job = await waitJob();
  assert(job.summary?.ai?.tasks > 0, 'AI tasks were generated');
  assert.equal(job.summary.ai.cached, 0);
  assert.equal(job.summary.ai.failed, 0, 'first AI build has no failed tasks');
  assert(job.summary.ai.usage?.inputTokens > 0, 'token usage is captured from usage chunks');
  const firstTasks = job.summary.ai.tasks;
  const manifestAfterFirst = JSON.parse(fs.readFileSync(path.join(root, '.kordvane/manifest.json'), 'utf8'));
  assert.equal(manifestAfterFirst.aiStats?.tasks, firstTasks, 'AI run stats persisted in manifest');
  assert(manifestAfterFirst.aiStats.usage?.inputTokens > 0, 'AI usage persisted in manifest');
  const callsAfterFirst = calls;
  const quality = job.summary.quality;
  assert(quality && typeof quality.score === 'number', 'quality report attached to AI job');

  // Same source, same plan/model/prompt: every AI page must be reused from cache.
  calls = 0;
  r = await service.startBuild(root, opts);
  assert.equal(r.started, true);
  job = await waitJob();
  assert.equal(job.summary.ai.cached, firstTasks, 'second run reuses every AI page');
  assert.equal(job.summary.ai.tasks, firstTasks);
  assert.equal(calls, 0, 'second run makes no LLM calls (plan + page cache reused)');
  assert.equal(job.summary.ai.usage?.inputTokens || 0, 0, 'second run records zero token usage');

  // Explicit full rebuild bypasses the AI cache.
  calls = 0;
  r = await service.startBuild(root, { ...opts, forceAi: true, force: false });
  assert.equal(r.started, true);
  job = await waitJob();
  assert.equal(job.summary.ai.cached, 0, 'forceAi regenerates all pages');
  assert(calls >= firstTasks, 'forceAi calls the model again');

  console.log('AI CACHE TEST PASSED');
} finally {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
}
