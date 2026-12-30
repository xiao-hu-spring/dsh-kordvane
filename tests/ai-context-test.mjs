import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { KordvaneService } from '../lib/service.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kv-ai-context-'));
fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'ctx-demo', version: '1.0.0', main: 'src/index.ts', scripts: { test: 'node test.js' } }, null, 2));
fs.writeFileSync(path.join(tmp, 'src/index.ts'), 'import { alpha } from "./a";\nconsole.log(alpha());\n');
fs.writeFileSync(path.join(tmp, 'src/a.ts'), 'export function alpha() { return 1; }\n');
fs.writeFileSync(path.join(tmp, 'src/b.ts'), 'import { alpha } from "./a";\nexport function beta() { return alpha() + 1; }\n');

const service = new KordvaneService({ get: () => undefined }, {
  outputDir: '.kordvane', defaultMode: 'static', gitHooks: false, promptContextChars: 1400,
});
try {
  await service.startBuild(tmp, { mode: 'static', language: 'zh' }, null, true);

  // 1) Default system-prompt context is auto-loaded and contains project orientation.
  const prompt = service.buildAiPromptSection({ cwd: tmp });
  assert(prompt.includes('已自动加载的项目上下文'), 'default prompt includes auto-loaded project context');
  assert(prompt.includes('核心模块'), 'default prompt includes module orientation');
  assert(prompt.includes('关键入口'), 'default prompt includes entry points section');
  assert(prompt.includes('src'), 'default prompt includes fixture module');
  assert(prompt.includes('ai/context.md'), 'default prompt still points to compact AI package');
  assert(prompt.includes('action:"context"'), 'default prompt keeps tool guidance');
  assert(prompt.includes('format:"json"'), 'default prompt advertises structured output');
  assert(prompt.includes('includeTests'), 'default prompt advertises task context options');
  // DSH AssembleContext supplies { session } (not { cwd }).
  const promptFromSession = service.buildAiPromptSection({ session: { header: { cwd: tmp } } });
  assert(promptFromSession.includes('已自动加载的项目上下文') && promptFromSession.includes('ctx-demo'), 'prompt resolves cwd from DSH session object');
  const autoCtx = service.buildAutoContext({ session: { header: { cwd: tmp } } });
  assert(autoCtx.includes('已自动加载的项目上下文') && autoCtx.includes('ctx-demo') && autoCtx.length <= 1900, 'buildAutoContext returns compact session-scoped brief');

  // 2) Freshness check catches changed indexed files.
  const fresh0 = service.quickFreshness(tmp, 0);
  assert.equal(fresh0.stale, false, 'fresh index initially considered current');
  fs.appendFileSync(path.join(tmp, 'src/a.ts'), '\n// changed after wiki generation\n');
  const fresh1 = service.quickFreshness(tmp, 0);
  assert.equal(fresh1.stale, true, 'modified indexed file marks context stale');
  assert(fresh1.modifiedCount >= 1, 'modified file count reported');

  // 3) Budgeted context keeps exact symbols + live snippets + stale warning.
  const ctx = service.aiContext(tmp, { query: 'alpha', budget: 1500 });
  assert(ctx.length <= 1500, 'context honors character budget');
  assert(ctx.includes('相关符号'), 'context includes exact symbols before module narrative');
  assert(ctx.includes('src/a.ts#L1'), 'context keeps verified file#line citations');
  assert(ctx.includes('实时源码片段'), 'context includes live source excerpts');
  const fenceCount = (ctx.match(/```/g) || []).length;
  assert.equal(fenceCount % 2, 0, 'context never leaves unclosed code fences when budget is tight');
  // Snippets should not be starved by module briefs even at budget=2000.
  const budgetCtx = service.aiContext(tmp, { task: 'alpha beta', budget: 2000 });
  assert(budgetCtx.includes('实时源码片段') && /```/.test(budgetCtx), 'source snippets take priority over module briefs at small budgets');
  assert(ctx.includes('可能滞后'), 'context warns when index is stale');
  assert(ctx.includes('alpha'), 'context keeps query-relevant facts');

  // 4) JSON mode returns machine-readable evidence and never exceeds the total budget.
  const jsonStr = service.aiContext(tmp, { task: 'alpha', files: ['src/a.ts'], format: 'json', budget: 3000 });
  assert(jsonStr.length <= 3000, 'JSON context honors total budget');
  const data = JSON.parse(jsonStr);
  assert.equal(data.schema, 'kordvane.context.v1');
  assert.equal(data.freshness.stale, true, 'JSON context exposes stale state');
  assert(data.citations.checked > 0, 'JSON context reports checked citations');
  assert(data.evidence.some((e) => e.kind === 'symbol' && e.label === 'alpha' && e.file === 'src/a.ts' && e.verified === true), 'JSON evidence includes verified symbol');
  assert(data.evidence.every((e) => !e.file || e.file === 'src/a.ts'), 'file scope restricts evidence');
  assert(data.snippets.some((s) => s.file === 'src/a.ts' && s.text.includes('alpha')), 'JSON includes live source snippet');
  assert(data.modules.some((m) => m.id === 'src'), 'JSON includes relevant module metadata');
  assert(data.citations.valid > 0, 'JSON citations retain verified references');
  const tight = JSON.parse(service.aiContext(tmp, { task: 'alpha', format: 'json', budget: 1500 }));
  assert(tight.evidence.length >= 1 && tight.snippets.length >= 1, 'tight JSON budget keeps top evidence and a live snippet');

  // 5) Symbol scope filters exact evidence.
  const scopedStr = service.aiContext(tmp, { query: 'alpha beta', symbols: ['alpha'], format: 'json', budget: 3000 });
  const scoped = JSON.parse(scopedStr);
  const scopedSymbols = scoped.evidence.filter((e) => e.kind === 'symbol');
  assert(scopedSymbols.length > 0, 'symbol-scoped query returns symbols');
  assert(scopedSymbols.every((e) => e.label === 'alpha'), 'symbol scope excludes other symbols');

  // 6) Citation validation distinguishes valid and invalid references.
  const refs = service.validateContextRefs(tmp, '`src/a.ts#L1` `src/a.ts#L999` `missing-file.ts#L1`');
  assert.equal(refs.checked, 3, 'citation validator counted all references');
  assert.equal(refs.valid, 1, 'citation validator accepts one live reference');
  assert.equal(refs.invalid, 2, 'citation validator rejects out-of-range and missing references');

  // 7) When source drifts past an indexed line, markdown warns and JSON counts invalid refs.
  fs.writeFileSync(path.join(tmp, 'src/b.ts'), '// beta was removed');
  service.quickFreshness(tmp, 0);
  const invalidMd = service.aiContext(tmp, { query: 'beta', budget: 2500 });
  assert(/引用校验|失效/.test(invalidMd), 'markdown context warns about invalidated citations');
  const invalidJson = JSON.parse(service.aiContext(tmp, { query: 'beta', budget: 3000, format: 'json' }));
  assert(invalidJson.citations.invalid > 0, 'JSON context reports invalid citations after source drift');

  console.log('AI CONTEXT TEST PASSED');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
