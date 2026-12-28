import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { KordvaneService } from '../lib/service.js';
import { applyAiSectionToPage } from '../lib/writer.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kv-features-'));
const ctx = { get: () => undefined };
const service = new KordvaneService(ctx, { outputDir: '.kordvane', defaultMode: 'static', gitHooks: false });
try {
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/order.ts'), [
    '/** 创建委托单 */',
    'export function createEntrustOrder(id: string) { return id; }',
    '/** 获取委托单详情 */',
    'export function getEntrustOrderDetail(id: string) { return id; }',
    '/** 校验合同条件 */',
    'export function checkContract(id: string) { return Boolean(id); }',
  ].join('\n'), 'utf8');

  const res = await service.startBuild(root, { mode: 'static', language: 'zh' }, null, true);
  assert.equal(res.started, true);
  const state = service.getState(root);
  assert(state.atlas && state.manifest, 'static wiki generated');
  const concepts = state.atlas.concepts || [];
  assert(concepts.length > 0, 'concept index is persisted in atlas');
  const entrust = concepts.find((c) => c.term === '委托单');
  assert(entrust, 'business term 委托单 derived from Chinese doc');
  assert(entrust.identifiers.some((i) => i.name === 'createEntrustOrder' || i.name === 'getEntrustOrderDetail'), 'term maps to identifiers');
  assert(fs.existsSync(path.join(root, '.kordvane/ai/concepts.json')), 'ai/concepts.json written');
  const glossary = fs.readFileSync(path.join(root, '.kordvane/wiki/glossary.md'), 'utf8');
  assert(glossary.includes('业务用语 → 代码标识符'), 'glossary has business term mapping section');
  assert(glossary.includes('委托单'), 'glossary contains extracted business term');

  const search = service.searchAll(root, '委托单', 10);
  assert(search.symbols.some((s) => s.name === 'createEntrustOrder' || s.name === 'getEntrustOrderDetail'), 'concept query expansion reaches identifiers');

  const report0 = await service.checkQuality(root);
  assert(report0.schemaVersion === 1 && typeof report0.score === 'number', 'quality report shape');
  assert(report0.summary.missingAiPages > 0, 'static wiki is flagged for missing AI coverage');
  assert(report0.issues.some((i) => i.code === 'missing-ai-coverage'), 'quality reports missing AI coverage');
  assert(fs.existsSync(path.join(root, '.kordvane/quality.json')), 'quality.json written');
  assert(fs.existsSync(path.join(root, '.kordvane/quality.md')), 'quality.md written');

  const mod = (state.atlas.modules || []).find((m) => m.role !== 'root');
  assert(mod, 'module exists');
  const pageId = `modules/${mod.id}`;
  const ok = applyAiSectionToPage(root, '.kordvane', pageId, [
    '## 实现说明',
    '引用 `src/order.ts#L9999` 和 `missing.ts#L1` 作为错误示例。',
  ].join('\n'));
  assert.equal(ok, true, 'AI section injected into a module page');
  const report1 = await service.checkQuality(root);
  assert(report1.summary.brokenCitations >= 2, 'broken citations are detected');
  assert(report1.details.brokenCitations.some((x) => x.includes('#L9999') || x.includes('missing.ts')), 'broken citation details include source location');
  assert(report1.summary.aiPages >= 1, 'AI coverage counts enhanced pages');

  console.log('FEATURES TEST PASSED');
} finally {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
}
