import fs from 'node:fs';
import path from 'node:path';
import { scanProject } from '../lib/scanner.js';
import { analyzeModules } from '../lib/modules.js';
import { buildKnowledgeCards } from '../lib/cards.js';
import { writeWikiArtifacts } from '../lib/writer.js';

const target = path.resolve('D:/project/kordvane');
const t0 = Date.now();
const scan = await scanProject(target, { outputDir: '.atlas-benchmark' });
const t1 = Date.now();
const analysis = analyzeModules(scan);
const cards = buildKnowledgeCards(scan, analysis, 'zh');
const t2 = Date.now();
const wr = writeWikiArtifacts(scan, analysis, cards, { language: 'zh', mode: 'static', outputDir: '.atlas-benchmark' }, {});
const t3 = Date.now();
console.log(`scan: ${t1 - t0}ms, analyze+cards: ${t2 - t1}ms, write: ${t3 - t2}ms`);
console.log(`files=${scan.totalFiles}, loc=${scan.totalLoc}, modules=${analysis.modules.length}, endpoints=${atlasEp(analysis)}, models=${cards.length} cards`);
function atlasEp(a) { return a.modules.reduce((s, m) => s + m.endpoints.length, 0); }
for (const m of analysis.modules) console.log(`  [${m.roleLabel}] ${m.shortName} (${m.fileCount} files, deps: ${m.dependencies.join(',')}, dependents: ${m.dependents.join(',')})`);
console.log('pages:', wr.atlas.pages.map(p => p.id).join(', '));
fs.rmSync(path.join(target, '.atlas-benchmark'), { recursive: true, force: true });
console.log('benchmark artifacts cleaned up');
