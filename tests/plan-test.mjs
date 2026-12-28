import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { scanProject } from '../lib/scanner.js';
import { analyzeModules } from '../lib/modules.js';
import { buildDossiers } from '../lib/dossier.js';
import { loadPlanConfig, parseWikiPlanYaml, autoPlanDocuments, attachEvidence, matchModulesForText, planConfigSignature } from '../lib/planner.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-plan-'));
const w = (rel, text) => { const abs = path.join(root, rel); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, text); };
w('package.json', JSON.stringify({ name: 'plan-demo', scripts: { dev: 'vite' }, dependencies: { express: '^4.0.0' } }));
w('backend/src/main/java/com/x/order/OrderController.java', `package com.x.order;\n@RestController\n@RequestMapping("/api/orders")\npublic class OrderController {\n @GetMapping("/{id}") public String detail(@PathVariable String id) { return "ok"; }\n}\n`);
w('backend/src/test/java/com/x/order/OrderControllerTest.java', `package com.x.order;\npublic class OrderControllerTest {}\n`);
w('backend/src/main/java/com/x/other/FooController.java', `package com.x.other;\n@RestController\npublic class FooController {}\n`);
w('frontend/src/app.js', `import { createApp } from 'vue'\nconsole.log(createApp)\n`);

const yaml = `version: 1

repowiki:
  template: "architecture"
  notes:
    - text: "聚焦订单与支付"
      author: "架构组"
  documents:
    - title: "订单系统"
      goal: "说明订单全生命周期"
      hints: "包含状态机"
    - title: "支付链路"
      goal: "说明支付实现"
      parent: "订单系统"

knowledgecard:
  notes:
    - text: "重点建模支付和订单"

scope:
  include:
    - "backend/src/**"
  exclude:
    - "**/test/**"
`;
w('.kordvane/wiki_plan.yaml', yaml);

const parsed = parseWikiPlanYaml(yaml);
assert.equal(parsed.template, 'architecture');
assert.equal(parsed.notes[0].text, '聚焦订单与支付');
assert.equal(parsed.notes[0].author, '架构组');
assert.equal(parsed.documents.length, 2);
assert.equal(parsed.documents[0].hints, '包含状态机');
assert.equal(parsed.documents[1].parent, '订单系统');
assert.equal(parsed.cardNotes[0].text, '重点建模支付和订单');
assert.deepEqual(parsed.include, ['backend/src/**']);
assert.deepEqual(parsed.exclude, ['**/test/**']);

const cfg = loadPlanConfig(root, '.kordvane');
assert.equal(cfg.source, '.kordvane/wiki_plan.yaml');
assert.equal(cfg.documents.length, 2);
const sig1 = planConfigSignature(cfg);
const sig2 = planConfigSignature(parseWikiPlanYaml(yaml.replace('聚焦订单与支付', '聚焦结算')));
assert.notEqual(sig1, sig2, 'signature changes with notes');

const scan = await scanProject(root, { outputDir: '.kordvane', includeGlobs: cfg.include, extraIgnores: cfg.exclude });
console.log('scanned files:', scan.files.map((f) => f.path));
assert(scan.files.some((f) => f.path.endsWith('OrderController.java')), 'included file present');
assert(scan.files.some((f) => f.path.endsWith('FooController.java')), 'in-scope controller present');
assert(!scan.files.some((f) => f.path.includes('frontend/src/app.js')), 'out-of-scope frontend file excluded');
assert(!scan.files.some((f) => /\/test\//.test(f.path)), 'excluded test dir filtered');
const ep = scan.files.flatMap((f) => f.endpoints);
assert(ep.some((e) => e.path === '/api/orders/{id}' && e.method === 'GET'), 'endpoint parsed in scope');
const analysis = analyzeModules(scan);
const dossiers = buildDossiers(scan, analysis);
const docs = autoPlanDocuments(analysis, dossiers, cfg, true);
assert.equal(docs.length, 2, 'white-list documents honored');
assert(docs[0].moduleIds.some((id) => /order/.test(id)), 'order document matched order module');
assert.equal(docs[0].origin, 'wiki_plan');
attachEvidence(docs, analysis, dossiers, true, 5000);
assert(docs[0].evidence.includes('OrderController'), 'evidence contains dossier facts');
const matched = matchModulesForText('支付与订单', analysis, 5);
console.log('matched modules for 支付与订单:', matched);
console.log('PLAN + SCOPE TEST PASSED');
fs.rmSync(root, { recursive: true, force: true });
