// Deterministic quality checks for a generated Kordvane knowledge base.
// Checks: AI coverage, citation integrity, thin/empty AI sections, Mermaid presence,
// missing page files, navigation references, and code freshness.

import fs from 'node:fs';
import path from 'node:path';

const AI_START = '<!-- atlas:ai:start -->';
const AI_END = '<!-- atlas:ai:end -->';
const AI_EXPECTED_IDS = new Set(['01-overview', '02-architecture']);
const AI_EXPECTED_GROUPS = new Set(['modules', 'topics']);

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function posix(p) { return String(p || '').replace(/\\/g, '/'); }

function aiSectionOf(text) {
  const s = text.indexOf(AI_START);
  const e = text.indexOf(AI_END, s + AI_START.length);
  if (s === -1 || e === -1 || e < s) return null;
  return text.slice(s + AI_START.length, e);
}

function collectNavPageIds(nodes, out = []) {
  for (const node of nodes || []) {
    if (node && node.pageId) out.push(node.pageId);
    if (node?.children) collectNavPageIds(node.children, out);
  }
  return out;
}

function validateCitationSet(text, root, fileMeta, lineCache) {
  const refs = [];
  const byHash = /([A-Za-z0-9_@./\-\u4e00-\u9fa5]+\.[A-Za-z0-9]{1,8})#L(\d+)(?:-L?(\d+))?/g;
  for (const m of String(text || '').matchAll(byHash)) {
    refs.push({ file: m[1], line: Number(m[2]), end: m[3] ? Number(m[3]) : null });
  }
  const byColon = /([A-Za-z0-9_@./\-\u4e00-\u9fa5]+\.[A-Za-z0-9]{1,8}):(\d+)(?:-(\d+))?/g;
  for (const m of String(text || '').matchAll(byColon)) {
    if (refs.some((r) => r.file === m[1] && r.line === Number(m[2]))) continue;
    refs.push({ file: m[1], line: Number(m[2]), end: m[3] ? Number(m[3]) : null });
  }
  const keys = Object.keys(fileMeta || {});
  const broken = [];
  const seen = new Set();
  for (const ref of refs) {
    if (/:\/\//.test(ref.file) || /^(?:https?|mailto)$/i.test(ref.file)) continue;
    let file = posix(ref.file).replace(/^\.\//, '');
    let abs = path.resolve(root, file);
    let exists = fs.existsSync(abs);
    if (!exists) {
      const suffix = keys.find((k) => k === file || k.endsWith('/' + file) || k.endsWith(file));
      if (suffix) { file = suffix; abs = path.resolve(root, suffix); exists = fs.existsSync(abs); }
    }
    const key = `${file}#L${ref.line}-${ref.end || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!exists) { broken.push(`未找到文件 ${ref.file}`); continue; }
    let lines = lineCache.get(abs);
    if (lines === undefined) {
      try { lines = fs.readFileSync(abs, 'utf8').split('\n').length; } catch { lines = 0; }
      lineCache.set(abs, lines);
    }
    if (ref.line < 1 || ref.line > lines + 1) broken.push(`${file}#L${ref.line} 超出文件行数（${lines}）`);
    if (ref.end && (ref.end < ref.line || ref.end > lines + 1)) broken.push(`${file}#L${ref.line}-L${ref.end} 超出文件行数`);
  }
  return { total: refs.length, broken };
}

export function analyzeQuality(rootInput, options = {}) {
  const root = path.resolve(rootInput);
  const outputDir = options.outputDir || '.kordvane';
  const base = path.resolve(root, outputDir);
  const wikiDir = path.join(base, 'wiki');
  const manifest = options.manifest || readJson(path.join(base, 'manifest.json'));
  const atlas = options.atlas || readJson(path.join(base, 'atlas.json'));
  const changes = options.changes || null;
  const generatedAt = new Date().toISOString();
  const issues = [];
  const details = {
    brokenCitations: [], missingAiPages: [], thinAiPages: [],
    missingMermaidPages: [], missingPageFiles: [], badNavPageIds: [],
  };
  if (!manifest || !atlas) {
    const report = {
      schemaVersion: 1, generatedAt, root, language: options.language || 'zh', score: 0, grade: 'D',
      summary: { pages: 0, aiPages: 0, aiExpected: 0, aiCoverage: 0, totalCitations: 0, brokenCitations: 0, missingAiPages: 0, missingMermaidPages: 0, thinAiPages: 0, missingPageFiles: 0, userModified: 0, stale: false },
      issues: [{ code: 'no-wiki', severity: 'error', message: '尚未生成知识库清单（manifest.json / atlas.json）' }],
      details,
    };
    return report;
  }
  const pages = Object.entries(manifest.pages || {});
  const pageIds = new Set(pages.map(([id]) => id));
  const expectedAi = pages.filter(([id, p]) => AI_EXPECTED_IDS.has(id) || AI_EXPECTED_GROUPS.has(p.group)).map(([id]) => id);
  const aiPages = pages.filter(([, p]) => p.aiEnhanced);
  const fileMeta = manifest.fileMeta || {};
  const lineCache = new Map();
  let totalCitations = 0;
  let aiPagesWithoutCitations = 0;
  let thinAi = 0;
  let missingMermaid = 0;
  const missingAiPages = expectedAi.filter((id) => !manifest.pages[id].aiEnhanced);
  for (const id of missingAiPages) details.missingAiPages.push(id);
  for (const [id, page] of pages) {
    const abs = path.join(wikiDir, page.file || '');
    if (!page.file || !fs.existsSync(abs)) {
      details.missingPageFiles.push(page.file || id);
      continue;
    }
    if (!page.aiEnhanced) continue;
    const text = fs.readFileSync(abs, 'utf8');
    const aiText = aiSectionOf(text);
    if (aiText === null) {
      details.thinAiPages.push(id);
      thinAi++;
      continue;
    }
    const citations = validateCitationSet(aiText, root, fileMeta, lineCache);
    totalCitations += citations.total;
    if (citations.total === 0) aiPagesWithoutCitations++;
    if (citations.broken.length) {
      for (const msg of citations.broken) if (details.brokenCitations.length < 40) details.brokenCitations.push(`${page.file || id}: ${msg}`);
    }
    if (aiText.replace(/\s+/g, '').length < 180) { details.thinAiPages.push(id); thinAi++; }
    if (!/```mermaid\b/.test(aiText)) { details.missingMermaidPages.push(id); missingMermaid++; }
  }
  const navIds = collectNavPageIds(manifest.nav || atlas.nav || []);
  for (const id of [...new Set(navIds)]) if (!pageIds.has(id)) details.badNavPageIds.push(id);
  const userModified = pages.filter(([, p]) => p.userModified).map(([id]) => id);
  const stale = Boolean(changes?.stale);
  const addedCount = changes?.addedCount || 0;
  const modifiedCount = changes?.modifiedCount || 0;
  const removedCount = changes?.removedCount || 0;
  const aiCoverage = expectedAi.length ? Math.round((expectedAi.length - missingAiPages.length) / expectedAi.length * 100) : 100;

  const coverage = breakdown();
  function breakdown() {
    const missingFiles = details.missingPageFiles.length;
    const broken = details.brokenCitations.length;
    let penalty = 0;
    penalty += Math.min(40, missingFiles * 20);
    penalty += Math.min(30, broken * 2);
    penalty += Math.min(30, missingAiPages.length * 4);
    penalty += Math.min(12, aiPagesWithoutCitations * 2);
    penalty += Math.min(15, thinAi * 3);
    penalty += Math.min(5, missingMermaid);
    if (stale) penalty += 10;
    if (details.badNavPageIds.length) penalty += Math.min(10, details.badNavPageIds.length * 2);
    return Math.max(0, 100 - penalty);
  }
  const score = coverage;
  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : 'D';

  if (details.missingPageFiles.length) issues.push({ code: 'missing-page-files', severity: 'error', message: `${details.missingPageFiles.length} 个清单页面文件不存在`, details: details.missingPageFiles.slice(0, 20) });
  if (details.brokenCitations.length) issues.push({ code: 'broken-citations', severity: 'warn', message: `${details.brokenCitations.length} 处源码引用文件或行号无效`, details: details.brokenCitations.slice(0, 20) });
  if (missingAiPages.length) issues.push({ code: 'missing-ai-coverage', severity: 'warn', message: `${missingAiPages.length} 个核心页面尚未包含 AI 深度正文`, details: missingAiPages.slice(0, 30) });
  if (aiPagesWithoutCitations) issues.push({ code: 'no-citations', severity: 'warn', message: `${aiPagesWithoutCitations} 个 AI 页面没有可定位的源码引用` });
  if (thinAi) issues.push({ code: 'thin-ai-pages', severity: 'warn', message: `${thinAi} 个 AI 页面正文过短或仅有占位内容`, details: details.thinAiPages.slice(0, 30) });
  if (missingMermaid) issues.push({ code: 'missing-mermaid', severity: 'warn', message: `${missingMermaid} 个 AI 页面缺少 Mermaid 图` });
  if (stale) issues.push({ code: 'stale', severity: 'warn', message: `代码在生成后发生变化：新增 ${addedCount}、修改 ${modifiedCount}、删除 ${removedCount}`, details: [changes?.gitRange ? `Git ${changes.gitRange.from?.slice(0, 10)}..${changes.gitRange.to?.slice(0, 10)}` : '可运行增量更新'] });
  if (details.badNavPageIds.length) issues.push({ code: 'bad-nav', severity: 'warn', message: `${details.badNavPageIds.length} 个导航节点指向不存在的页面`, details: details.badNavPageIds.slice(0, 20) });
  if (userModified.length) issues.push({ code: 'user-modified', severity: 'info', message: `${userModified.length} 个页面被手动编辑（增量更新会保留）`, details: userModified.slice(0, 20) });
  if (!issues.length) issues.push({ code: 'healthy', severity: 'info', message: '知识库质量检测通过，未发现明显问题' });

  return {
    schemaVersion: 1,
    generatedAt,
    root,
    language: options.language || manifest.language || 'zh',
    score,
    grade,
    summary: {
      pages: pages.length, aiPages: aiPages.length, aiExpected: expectedAi.length, aiCoverage,
      totalCitations, brokenCitations: details.brokenCitations.length,
      missingAiPages: missingAiPages.length, missingMermaidPages: missingMermaid,
      thinAiPages: thinAi, missingPageFiles: details.missingPageFiles.length,
      userModified: userModified.length, stale,
      changedFiles: { added: addedCount, modified: modifiedCount, removed: removedCount },
    },
    issues,
    details,
  };
}

export function formatQualityReport(report, zh = true) {
  if (!report) return zh ? '尚无质量报告' : 'No quality report yet';
  const s = report.summary || {};
  const lines = zh ? [
    `# 项目知识指北 质量检测报告（${report.score}/100，等级 ${report.grade}）`,
    `页面 ${s.pages ?? 0}，AI 页面 ${s.aiPages ?? 0}/${s.aiExpected ?? 0}（覆盖 ${s.aiCoverage ?? 0}%）`,
    `引用 ${s.totalCitations ?? 0} 处，失效 ${s.brokenCitations ?? 0} 处；缺失 AI 页面 ${s.missingAiPages ?? 0}，缺图 ${s.missingMermaidPages ?? 0}，过短 ${s.thinAiPages ?? 0}`,
    s.stale ? `代码已变更：+${s.changedFiles?.added ?? 0} ~${s.changedFiles?.modified ?? 0} -${s.changedFiles?.removed ?? 0}` : '代码与最近一次生成一致',
    '',
    '## 问题',
    ...(report.issues || []).map((issue) => `- [${issue.severity}] ${issue.message}${issue.details?.length ? `：${issue.details.slice(0, 5).join('；')}` : ''}`),
  ] : [
    `# Project Knowledge Compass Quality Report (${report.score}/100, grade ${report.grade})`,
    `Pages ${s.pages ?? 0}, AI pages ${s.aiPages ?? 0}/${s.aiExpected ?? 0} (coverage ${s.aiCoverage ?? 0}%)`,
    `Citations ${s.totalCitations ?? 0}, broken ${s.brokenCitations ?? 0}; missing AI pages ${s.missingAiPages ?? 0}, missing diagrams ${s.missingMermaidPages ?? 0}, thin ${s.thinAiPages ?? 0}`,
    s.stale ? `Code changed: +${s.changedFiles?.added ?? 0} ~${s.changedFiles?.modified ?? 0} -${s.changedFiles?.removed ?? 0}` : 'Code matches the latest generation',
    '',
    '## Issues',
    ...(report.issues || []).map((issue) => `- [${issue.severity}] ${issue.message}${issue.details?.length ? `: ${issue.details.slice(0, 5).join('; ')}` : ''}`),
  ];
  return lines.join('\n');
}

export function writeQualityReport(rootInput, outputDir, report) {
  const base = path.resolve(rootInput, outputDir || '.kordvane');
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, 'quality.json'), JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(path.join(base, 'quality.md'), `${formatQualityReport(report, (report?.language || 'zh') !== 'en')}\n`, 'utf8');
  return { json: path.join(base, 'quality.json'), markdown: path.join(base, 'quality.md') };
}
