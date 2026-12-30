import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { parseFile } from '../lib/parser.js';

const p = parseFile('src/b.ts', 'import { alpha } from "./a";\nexport function beta() { return alpha() + 1; }\n');
assert.equal(p.imports.length, 1);
assert.equal(p.imports[0].source, './a');
assert.equal(p.symbols[0].signature, 'export function beta() { return alpha() + 1; }');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-host-'));
fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'src/a.ts'), 'export function alpha() { return 1; }\n');
fs.writeFileSync(path.join(tmp, 'src/b.ts'), 'import { alpha } from "./a";\nexport function beta() { return alpha() + 1; }\n');

const { apply } = await import('../index.js');
const tools = new Map();
const sections = [];
let rpcHandler = null;
const fakeConn = { rpc: { handle: async (ch, h) => { rpcHandler = { ch, h }; return async () => {}; } } };
const ctx = {
  tools: { register: (t) => { tools.set(t.name, t); return () => {}; } },
  inject: (deps, cb) => cb(ctx),
  effect: (fn) => fn(),
  get: (k) => k === 'connection' ? fakeConn : k === 'systemPrompt' ? { section: (s) => { sections.push(s); return () => {}; }, context: (c) => { contexts.push(c); return () => {}; } } : undefined,
  connection: fakeConn,
  systemPrompt: { section: (s) => { sections.push(s); return () => {}; }, context: (c) => { contexts.push(c); return () => {}; } },
  provide: () => {},
};
const contexts = [];
apply(ctx, { outputDir: '.kordvane' });
await new Promise(r => setTimeout(r, 50));
assert(tools.has('kordvane') && tools.has('kordvane_build'));
assert(rpcHandler && rpcHandler.ch === '/kordvane');
await tools.get('kordvane_build').execute({ action: 'build', path: tmp, mode: 'static' }, {});
const imp = await tools.get('kordvane').execute({ action: 'impact', query: 'src/a.ts', path: tmp }, {});
console.log('impact output:\n' + imp.text);
assert(imp.text.includes('src/b.ts'), 'impact shows src/b.ts as dependent');
const sRes = await tools.get('kordvane').execute({ action: 'symbol', query: 'beta', path: tmp }, {});
assert(sRes.text.includes('export function beta()'), 'clean signature in symbol output');
const promptText = sections[0].text({ cwd: tmp });
assert(promptText.includes('kordvane'), 'prompt section active after wiki exists');
assert(contexts.length >= 1 && contexts.some((c) => c.name === 'kordvane-knowledge'), 'dynamic runtime context registered for default project knowledge');
const autoText = contexts.find((c) => c.name === 'kordvane-knowledge').text({ session: { header: { cwd: tmp } } });
assert(autoText.includes('已自动加载的项目上下文'), 'dynamic context loads session-scoped project knowledge');
assert(promptText.includes('action:"context"') && promptText.includes('ai/context.md'), 'prompt guides AI to compact context');
const sAll = await tools.get('kordvane').execute({ action: 'search', query: 'alpha', path: tmp }, {});
assert(sAll.text.includes('源码全文命中') && sAll.text.includes('src/a.ts'), 'full-text search matches source code');
const sWiki = await tools.get('kordvane').execute({ action: 'search', query: 'alpha', path: tmp }, {});
assert(sWiki.text.includes('Wiki 正文全文命中'), 'full-text search matches wiki prose');
const ctxRes = await tools.get('kordvane').execute({ action: 'context', query: 'alpha', budget: 1500, path: tmp }, {});
assert(ctxRes.text.length <= 1500, 'AI context honors budget');
assert(/#L\d+/.test(ctxRes.text) || ctxRes.text.includes('alpha'), 'AI context keeps citations/facts');
const ctxDefaultRes = await tools.get('kordvane').execute({ task: 'alpha', files: ['src/a.ts'], format: 'json', budget: 3000, path: tmp }, {});
const ctxDefaultData = JSON.parse(ctxDefaultRes.text);
assert.equal(ctxDefaultData.schema, 'kordvane.context.v1', 'context is the default action and supports JSON output');
assert(ctxDefaultData.evidence.every((e) => !e.file || e.file === 'src/a.ts'), 'context file scope applies through the tool');
const ctxAutoRes = await tools.get('kordvane').execute({ path: tmp }, {});
assert(ctxAutoRes.text.includes('AI 精简') || ctxAutoRes.text.includes('# '), 'omitting action defaults to context');
assert(fs.existsSync(path.join(tmp, '.kordvane', 'ai', 'context.md')), 'AI compact context file is generated');
assert(fs.existsSync(path.join(tmp, '.kordvane', 'ai', 'index.json')), 'AI compact index is generated');

// Project switching validation and knowledge-base import flow.
const target2 = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-import-target-'));
fs.mkdirSync(path.join(target2, 'src'), { recursive: true });
fs.writeFileSync(path.join(target2, 'src/main.ts'), 'export const answer = 42;\n');
const callRpc = (method, payload) => rpcHandler.h(method, payload || {});
const missingRes = await callRpc('open', { root: path.join(tmp, 'missing-project') });
assert.equal(missingRes.ok, false, 'switching to a missing project is rejected');
assert(missingRes.error.message.includes('不存在'), 'missing project error is readable');
const imp1 = await callRpc('importKnowledge', { source: tmp, target: target2, overwrite: false });
assert.equal(imp1.ok, true);
assert.equal(imp1.value.ok, true, 'import succeeds into a project without a KB');
assert(imp1.value.pages > 0);
assert(fs.existsSync(path.join(target2, '.kordvane', 'manifest.json')));
const open2 = await callRpc('open', { root: target2 });
assert.equal(open2.ok, true);
assert.equal(open2.value.hasWiki, true, 'imported project opens as a KB');
const sameKb = await callRpc('importKnowledge', { source: path.join(target2, '.kordvane'), target: target2, overwrite: false });
assert.equal(sameKb.ok, false, 'importing the same KB into itself is rejected');
assert(sameKb.error.message.includes('同一个知识库'));
const impFromTmp = await callRpc('importKnowledge', { source: tmp, target: target2, overwrite: false });
assert.equal(impFromTmp.ok, true);
assert.equal(impFromTmp.value.ok, false, 'existing target needs overwrite confirmation');
assert.equal(impFromTmp.value.needsOverwrite, true);
const overwrite = await callRpc('importKnowledge', { source: tmp, target: target2, overwrite: true });
assert.equal(overwrite.ok, true);
assert.equal(overwrite.value.ok, true, 'overwrite import succeeds');
assert(overwrite.value.backup && fs.existsSync(overwrite.value.backup), 'old KB is backed up before overwrite');
const badSrc = await callRpc('importKnowledge', { source: path.join(tmp, 'no-such-source'), target: target2 });
assert.equal(badSrc.ok, false, 'invalid import source is rejected');

// New-KB interaction backend chain: status(empty project) -> build -> open(hasWiki).
const newProj = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-new-project-'));
fs.mkdirSync(path.join(newProj, 'src'), { recursive: true });
fs.writeFileSync(path.join(newProj, 'src/hello.ts'), "export function hello() { return 'kordvane'; }\n");
const stNew = await callRpc('status', { root: newProj });
assert.equal(stNew.ok, true);
assert.equal(stNew.value.hasWiki, false, 'fresh project has no KB');
const started = await callRpc('build', { root: newProj, mode: 'static', incremental: false });
assert.equal(started.ok, true, 'new KB build starts');
let openedNew = null;
for (let i = 0; i < 80; i++) {
  await new Promise((r) => setTimeout(r, 150));
  openedNew = await callRpc('open', { root: newProj });
  if (openedNew.ok && openedNew.value.hasWiki) break;
}
assert(openedNew && openedNew.ok && openedNew.value.hasWiki, 'new project KB becomes visible after build');
assert(openedNew.value.meta.pages.length > 0);

fs.rmSync(newProj, { recursive: true, force: true });
fs.rmSync(target2, { recursive: true, force: true });
fs.rmSync(tmp, { recursive: true, force: true });
console.log('HOST SMOKE TEST PASSED');
