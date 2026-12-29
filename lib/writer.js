// Kordvane Markdown + Knowledge Cards + atlas.json + incremental manifest writer.
// Writes shareable files into <repo>/.kordvane/ (or configured outputDir).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { listProjectFiles } from './scanner.js';
import { cardsToMarkdown } from './cards.js';
import { dossierToText } from './dossier.js';
import { buildAiIndexJson, buildGlobalAiContext, buildModuleBrief } from './aibrief.js';
import { buildConcepts } from './concepts.js';
import {
  buildCleanSequence, buildModuleLayeredDiagram, buildArchitectureFlowchart,
  buildEntityErMermaid as buildErMermaid, buildTopicDiagram, moduleDisplayName, shortClass,
} from './diagrams.js';

export const ATLAS_VERSION = 1;
const PAGE_MARKER = (id) => `<!-- atlas:page=${id} -->`;
const AI_START = '<!-- atlas:ai:start -->';
const AI_END = '<!-- atlas:ai:end -->';

export function sha1Short(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 16);
}

export function outputPaths(root, outputDir = '.kordvane') {
  const base = path.resolve(root, outputDir || '.kordvane');
  return {
    base,
    wikiDir: path.join(base, 'wiki'),
    modulesDir: path.join(base, 'wiki', 'modules'),
    cardsDir: path.join(base, 'cards'),
    aiDir: path.join(base, 'ai'),
    aiModulesDir: path.join(base, 'ai', 'modules'),
    aiContextFile: path.join(base, 'ai', 'context.md'),
    aiIndexFile: path.join(base, 'ai', 'index.json'),
    aiConceptsFile: path.join(base, 'ai', 'concepts.json'),
    manifestFile: path.join(base, 'manifest.json'),
    atlasFile: path.join(base, 'atlas.json'),
    dossiersFile: path.join(base, 'dossiers.json'),
    configFile: path.join(base, 'kordvane.yaml'),
  };
}

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function escMd(s) {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function escMermaid(s) {
  return String(s ?? '').replace(/"/g, "'").replace(/[\r\n]+/g, ' ').replace(/[<>]/g, '').slice(0, 70);
}

function cite(file, line = 1, endLine = null) {
  return endLine && endLine > line ? `${file}#L${line}-L${endLine}` : `${file}#L${line}`;
}

function pageLink(targetId, text) {
  return `[${text}](${targetId}.md)`;
}

// ---------------- Mermaid builders ----------------

export function buildArchitectureMermaid(analysis, maxNodes = 26) {
  const scored = analysis.modules.filter((m) => m.role !== 'root' && m.role !== 'config')
    .map((m) => ({ m, score: (m.importance || 0) + (m.role === 'domain' ? 45 : m.role === 'api' ? 25 : m.role === 'ui' ? 10 : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, maxNodes).map((x) => x.m);
  const picked = scored;
  if (picked.length > 0 && picked.length < analysis.modules.filter((m) => m.role !== 'root').length) {
    // ensure root/entry hub modules included
  }
  const ids = new Set(picked.map((m) => m.id));
  const mid = (id) => 'm_' + id.replace(/[^A-Za-z0-9]/g, '_');
  const lines = ['flowchart TB'];
  const layers = new Map();
  for (const m of picked) {
    if (!layers.has(m.layer)) layers.set(m.layer, []);
    layers.get(m.layer).push(m);
  }
  const sortedLayers = [...layers.entries()].sort((a, b) => b[0] - a[0]); // top-level/high-layer first
  let li = 0;
  for (const [layer, mods] of sortedLayers) {
    lines.push(`  subgraph L${li++}["第 ${layer + 1} 层 · ${layer === 0 ? '基础支撑层' : layer >= sortedLayers.length - 1 ? '入口与顶层' : '领域与服务层'}"]`);
    for (const m of mods) {
      lines.push(`    ${mid(m.id)}["${escMermaid(m.shortName)}<br/>${escMermaid(m.roleLabel)} · ${m.fileCount}f"]`);
    }
    lines.push('  end');
  }
  let edgeCount = 0;
  const seenEdge = new Set();
  for (const m of picked) {
    for (const d of m.dependencyEdges) {
      if (!ids.has(d.to)) continue;
      const k = `${m.id}->${d.to}`;
      if (seenEdge.has(k)) continue;
      seenEdge.add(k);
      lines.push(`  ${mid(m.id)} -->|${Math.round(d.weight)}| ${mid(d.to)}`);
      if (++edgeCount >= 70) break;
    }
    if (edgeCount >= 70) break;
  }
  return lines.join('\n');
}

function buildModuleRelationMermaid(m, analysis) {
  const byId = new Map(analysis.modules.map((x) => [x.id, x]));
  const mid = (id) => 'm_' + id.replace(/[^A-Za-z0-9]/g, '_');
  const lines = ['flowchart LR', `  focus["${escMermaid(moduleDisplayName(m))}<br/>${escMermaid(m.roleLabel)}"]`];
  const deps = m.dependencyEdges.slice(0, 8).map((e) => e.to).filter((id) => byId.has(id));
  const dependents = m.dependentEdges.slice(0, 8).map((e) => e.from).filter((id) => byId.has(id));
  for (const id of deps) {
    lines.push(`  ${mid(id)}["${escMermaid(moduleDisplayName(byId.get(id)))}"]`);
    lines.push(`  focus --> ${mid(id)}`);
  }
  for (const id of dependents) {
    if (deps.includes(id)) continue;
    lines.push(`  ${mid(id)}["${escMermaid(moduleDisplayName(byId.get(id)))}"]`);
    lines.push(`  ${mid(id)} --> focus`);
  }
  if (!deps.length && !dependents.length) lines.push(`  note["相对独立模块"] -.-> focus`);
  return lines.join('\n');
}

function buildInnerFileMermaid(m, fileMap) {
  const files = new Set(m.keyFiles.slice(0, 10));
  if (files.size < 2) return null;
  const edges = [];
  for (const rel of files) {
    const f = fileMap.get(rel);
    for (const d of f?.dependsOn || []) {
      if (files.has(d)) edges.push([rel, d]);
    }
  }
  if (!edges.length) return null;
  const idOf = (p) => 'f_' + sha1Short(p);
  const short = (p) => p.split('/').slice(-2).join('/');
  const lines = ['flowchart LR'];
  for (const rel of files) lines.push(`  ${idOf(rel)}["${escMermaid(short(rel))}"]`);
  for (const [a, b] of edges.slice(0, 25)) lines.push(`  ${idOf(a)} --> ${idOf(b)}`);
  return lines.join('\n');
}

export function buildWorkflowSequence(workflow) {
  const clean = buildCleanSequence(workflow.steps || [], true);
  if (clean) return clean;
  const steps = (workflow.steps || []).slice(0, 3);
  const lines = ['sequenceDiagram'];
  if (steps.length) {
    const cls = shortClass(steps[0].file) || '入口';
    lines.push(`  participant P0 as ${escMermaid(cls)}`);
    lines.push(`  P0->>P0: ${escMermaid(steps[0].label || '流程')}`);
  }
  return lines.join('\n');
}

// ---------------- Static page renderers ----------------

function mermaidBlock(code) {
  return '```mermaid\n' + code + '\n```';
}

function aiSectionPlaceholder(text) {
  return `${AI_START}\n${text}\n${AI_END}`;
}

function buildStaticModuleDeep(m, d, zh, byId, L) {
  const out = [];
  out.push(m.summary, '');
  if (m.role === 'domain') out.push(L('该模块是一个完整的业务领域切片，同时包含 REST 接口、业务服务与数据实体/仓储。建议按照「接口 → 服务 → 实体 → 仓储」的顺序阅读，并参考下方由方法体调用解析出的真实调用链。', 'This module is a full business-domain slice with controllers, services, entities and repositories.'));
  else if (m.role === 'ui') out.push(L('该模块承载前端页面/组件与交互逻辑。下方列出路由、页面使用的 Composition API 及调用到的后端接口。', 'Frontend pages/components with routes and backend API calls.'));
  else if (m.role === 'api') out.push(L('该模块是前端与后端之间的 API 客户端层：每个导出函数封装了一条 HTTP 请求，并已与后端 Controller 进行跨端路径匹配。', 'Frontend API client layer mapped to backend controllers.'));
  out.push('');
  if (m.key?.includes(':java:') && d?.packages?.length) out.push(`${L('Java 包路径', 'Java packages')}: ${d.packages.map((p) => `\`${p}\``).join('、')}`, '');

  if (d?.controllers?.length) {
    out.push(`## ${L('REST 接口清单', 'REST Endpoints')}`, '');
    for (const c of d.controllers) {
      out.push(`### ${c.name}${c.tag ? ` — ${escMd(c.tag)}` : ''}（\`${cite(c.file, c.line)}\`）`, '');
      out.push('| 方法 | 路径 | 处理方法 | 参数 | 权限 | 摘要 | 源码 |', '|---|---|---|---|---|---|---|');
      for (const e of c.endpoints.slice(0, 120)) {
        const params = (e.params || []).slice(0, 10).map((p) => `${p.name}${p.required ? '' : '?'}`).join(', ');
        out.push(`| ${e.method} | \`${escMd(e.path)}\` | \`${escMd(e.handler)}\` | ${escMd(params)} | ${e.permission ? escMd(e.permission.join(', ')) : '-'} | ${escMd((e.summary || '').slice(0, 70))} | \`${cite(c.file, e.line)}\` |`);
      }
      out.push('');
    }
  }

  if (d?.services?.length) {
    out.push(`## ${L('业务服务与关键方法', 'Services & Key Methods')}`, '');
    let totalShown = 0;
    for (const s of d.services) {
      if (totalShown >= 90) { out.push(L(`（还有 ${d.services.length - d.services.indexOf(s)} 个服务未展开，完整方法/调用见 \`dossiers.json\` 或 kordvane 工具）`, '(more services in dossiers.json)')); break; }
      out.push(`### ${s.name}（\`${cite(s.file, s.line)}\`）${s.doc ? ` — ${escMd(s.doc)}` : ''}`, '');
      if (s.injected.length) out.push(`${L('依赖注入 / 协作对象', 'Injected collaborators')}: ${s.injected.slice(0, 15).map((x) => `\`${x.field}: ${x.type}\``).join('、')}`, '');
      out.push('| 方法 | 返回类型 | 位置 | 事务 | 摘要 / 关键调用目标 |', '|---|---|---|---|---|');
      const take = Math.min(30, s.methods.length, Math.max(0, 90 - totalShown));
      for (const mm of s.methods.slice(0, take)) {
        totalShown++;
        const desc = escMd((mm.summary || mm.doc || '').slice(0, 80));
        const calls = (mm.calls || []).slice(0, 5).map((c) => `\`${escMd(c)}\``).join(' ');
        out.push(`| \`${escMd(mm.name)}(${escMd(mm.params.map((p) => p.name).join(', '))})\` | \`${escMd(mm.returns || 'void')}\` | \`L${mm.line}-${mm.endLine}\` | ${mm.transactional ? '✔' : ''} | ${escMd(desc || (mm.signature || '').slice(0, 70))}${calls ? ` · ${L('调用', 'calls')} ${calls}` : ''} |`);
      }
      if (s.methods.length > take) out.push('', L(`（该服务另有 ${s.methods.length - take} 个方法未展开）`, ''));
      out.push('');
    }
  }

  if (d?.entities?.length) {
    out.push(`## ${L('数据实体与表结构', 'Entities & Tables')}`, '');
    for (const e of d.entities) {
      out.push(`### ${e.name}${e.table ? ` → ${L('表', 'table')} \`${e.table}\`` : ''}（\`${cite(e.file, e.line)}\`）`, '');
      out.push(`| ${L('列名', 'Column')} | ${L('字段', 'Field')} | ${L('类型', 'Type')} | ${L('备注', 'Notes')} |`, '|---|---|---|---|');
      for (const f of e.fields.slice(0, 45)) out.push(`| \`${escMd(f.column || f.name)}\` | \`${escMd(f.name)}\` | \`${escMd(f.type)}\` | ${[f.id ? L('主键', 'PK') : '', f.relation ? `${L('关联', 'ref')} ${f.relation}` : ''].filter(Boolean).join('，') || '-'} |`);
      out.push('');
    }
  }

  if (d?.repositories?.length) {
    out.push(`## ${L('数据仓储接口', 'Repositories')}`, '');
    for (const r of d.repositories) {
      out.push(`- **${r.name}**（\`${cite(r.file, r.line)}\`）extends \`${escMd(r.extends || '-')}\` → ${L('实体', 'entity')} \`${r.entity || '-'}\`；${L('方法', 'methods')}: ${r.methods.slice(0, 16).map((mm) => `\`${mm.name}\``).join('、') || '-'}`);
    }
    out.push('');
  }

  if (d?.enums?.length) {
    out.push(`## ${L('枚举与状态值', 'Enums & Status Values')}`, '');
    for (const e of d.enums.slice(0, 14)) {
      out.push(`- **${e.name}**（\`${cite(e.file, e.line)}\`）: ${e.values.slice(0, 24).map((v) => `\`${v.name}${v.value !== '' ? '=' + v.value : ''}\``).join('、')}`);
    }
    out.push('');
  }

  if (d?.triggers?.length) {
    out.push(`## ${L('定时任务、事件监听与异步触发器', 'Scheduled Jobs & Event Listeners')}`, '');
    for (const tr of d.triggers.slice(0, 14)) out.push(`- **@${tr.kind}** \`${tr.className}.${tr.method}\`（\`${cite(tr.file, tr.line)}\`）${escMd((tr.args || '').slice(0, 90))}`);
    out.push('');
  }

  if (d?.callChains?.length) {
    out.push(`## ${L('典型调用链（解析自 Controller 方法体真实调用）', 'Representative Call Chains')}`, '');
    for (const ch of d.callChains.slice(0, 8)) {
      out.push(`### ${ch.endpoint} → \`${ch.handler}\`${ch.summary ? ` · ${escMd(ch.summary)}` : ''}`, '');
      for (const s of ch.steps) out.push(`- **${s.role}**：\`${s.label}\`${s.detail ? ` — ${escMd(String(s.detail).slice(0, 70))}` : ''}（\`${cite(s.file, s.line)}\`）`);
      out.push('');
    }
  }

  if (d?.frontendPages?.length) {
    out.push(`## ${L('前端页面与组件', 'Frontend Pages')}`, '');
    for (const pg of d.frontendPages.slice(0, 25)) out.push(`- **${pg.title || pg.name}** \`${pg.file}\`${pg.route ? ` · 路由 \`${pg.route}\`` : ''}${pg.hooks.length ? ` · composables: ${pg.hooks.slice(0, 6).map((hk) => `\`${hk}\``).join(' ')}` : ''}${pg.apiCalls.length ? ` · 接口: ${pg.apiCalls.slice(0, 4).map((c) => `\`${c.method} ${c.path}\``).join(' ')}` : ''}`);
    out.push('');
  }

  if (d?.frontendApiCalls?.length) {
    out.push(`## ${L('前端 API 封装与后端映射', 'Frontend API Calls → Backend')}`, '');
    out.push('| 方法 | 路径 | 前端函数 | 匹配的后端处理 | 源码 |', '|---|---|---|---|---|');
    for (const c of d.frontendApiCalls.slice(0, 45)) out.push(`| ${c.method} | \`${escMd(c.path)}\` | \`${escMd(c.handler)}\` | ${c.matched ? `\`${c.matched.controller}.${c.matched.handler}\` ` : '-'} | \`${cite(c.file, c.line)}\` |`);
    out.push('');
  }

  if (d?.routes?.length) {
    out.push(`## ${L('前端路由', 'Frontend Routes')}`, '');
    for (const r of d.routes.slice(0, 20)) out.push(`- \`${r.path}\`${r.name ? ` (name: ${r.name})` : ''}${r.title ? ` · 「${escMd(r.title)}」` : ''}${r.component ? ` → \`${r.component}\`` : ''}`);
    out.push('');
  }

  out.push(`## ${L('模块依赖与上下游', 'Dependencies')}`, '');
  out.push(`- ${L('下游依赖', 'Depends on')} (${m.dependencies.length}): ${m.dependencies.slice(0, 12).map((depId) => { const t = byId.get(depId); return t ? `[${t.title}](${depId}.md)` : depId; }).join('、') || L('无', 'none')}`);
  out.push(`- ${L('上游调用方（改动影响面）', 'Depended on by')} (${m.dependents.length}): ${m.dependents.slice(0, 12).map((depId) => { const t = byId.get(depId); return t ? `[${t.title}](${depId}.md)` : depId; }).join('、') || L('无', 'none')}`);
  if (m.cyclesWith.length) out.push(`- ⚠️ ${L('与以下模块存在循环依赖', 'Circular with')}: ${m.cyclesWith.map((c) => byId.get(c)?.title || c).join(', ')}`);
  if (m.externalDeps.length) out.push(`- ${L('主要外部库', 'External libraries')}: ${m.externalDeps.slice(0, 10).map((d) => `\`${d.name}\``).join('、')}`);
  out.push('');
  return out.join('\n');
}

function buildEntityErMermaid(allEntities) {
  const list = allEntities.slice(0, 18);
  if (!list.length) return null;
  const names = new Set(list.map((e) => e.name));
  const lines = ['erDiagram'];
  for (const e of list) {
    lines.push(`  ${e.name} {`);
    for (const f of (e.fields || []).slice(0, 14)) {
      const t = String(f.type || 'string').replace(/<.*>|\s+/g, '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 24) || 'field';
      const fn = String(f.column || f.name).replace(/[^A-Za-z0-9_]/g, '_');
      lines.push(`    ${t} ${fn}${f.id ? ' PK' : ''}`);
    }
    lines.push('  }');
  }
  const seen = new Set();
  for (const e of list) {
    for (const f of e.fields || []) {
      if (!f.relation) continue;
      const rel = String(f.relation).split('.').pop();
      if (!names.has(rel) || rel === e.name) continue;
      const k = `${e.name}->${rel}`;
      if (seen.has(k)) continue;
      seen.add(k);
      lines.push(`  ${e.name} }o--|| ${rel} : "关联"`);
    }
  }
  return lines.join('\n');
}

function safeMermaidLabel(s) { return String(s || '').replace(/[\[\]{}()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40); }

export function renderAllPages(scan, analysis, cards, language = 'zh', mode = 'static', existingPages = null, dossiers = null, planDocuments = null, force = false, concepts = null) {
  const zh = language !== 'en';
  const out = new Map();
  const put = (p) => out.set(p.id, p);
  const oldPage = (id) => existingPages?.get?.(id) || (existingPages && typeof existingPages === 'object' ? existingPages[id] : null);
  const dossierBy = dossiers?.dossierByModule || new Map();
  const workflowsData = (dossiers?.workflows?.length ? dossiers.workflows : analysis.workflows) || [];
  const allDossierEntities = [...dossierBy.values()].flatMap((d) => d.entities || []);
  const conceptList = Array.isArray(concepts) ? concepts : buildConcepts(scan, analysis, dossiers, planDocuments || [], cards, language);

  const L = (zhText, enText) => (zh ? zhText : enText);
  const projectName = scan.pkg?.name || scan.root.split(/[\\/]/).pop();
  const langSummary = Object.entries(scan.languageStats || {}).sort((a, b) => b[1] - a[1]).slice(0, 8);

  // ---- README index ----
  const globalIndex = [
    ['01-overview.md', L('项目概览与快速上手', 'Overview & Quick Start'), L('项目定位、核心能力、技术栈速览与启动命令', 'Positioning, capabilities, tech stack and quick start')],
    ['02-architecture.md', L('架构设计', 'Architecture Design'), L('分层架构图、模块依赖拓扑、循环依赖检测与核心枢纽', 'Layered architecture, dependency topology and hotspots')],
    ['03-module-map.md', L('代码导航地图', 'Code Navigation Map'), L('模块角色矩阵、入口地图、高被引文件排行与目录树', 'Module matrix, entry map, hub files and annotated tree')],
    ['api-reference.md', L('API 接口手册', 'API Reference'), L(`全部已识别接口路由与处理函数（共 ${analysis.modules.reduce((s, m) => s + m.endpoints.length, 0)} 处记录）`, 'All detected routes and handlers')],
    ['data-models.md', L('数据模型与结构', 'Data Models'), L('ORM 模型、Schema、表结构与核心类型契约', 'ORM models, schemas, tables and type contracts')],
    ['workflows.md', L('核心业务流程', 'Core Workflows & Flows'), L('核心业务链路与跨模块调用时序图', 'Business workflows and cross-module call sequences')],
    ['conventions.md', L('代码规约与工程规范', 'Conventions & Engineering Spec'), L('命名、导入、导出、测试、异步与提交规范', 'Naming, imports, exports, testing and commit conventions')],
    ['config-deploy.md', L('配置、环境变量与部署', 'Config, Env & Deployment'), L('环境变量清单、npm/Make 命令、Docker 与 CI/CD', 'Env vars, scripts, Docker and CI/CD')],
    ['tech-debt.md', L('技术债与代码健康度', 'Tech Debt & Code Health'), L('TODO/FIXME、超大文件、循环依赖、孤儿模块与测试分布', 'TODOs, large files, cycles, orphans and test coverage')],
    ['glossary.md', L('项目术语与缩略词', 'Glossary'), L('项目核心概念、领域模块与高频标识符速查', 'Core concepts, domain modules and frequent identifiers')],
  ];
  const modulePagesList = analysis.modules.map((m) => [`modules/${m.id}.md`, `${m.title} · ${m.roleLabel}`, m.fileCount]);

  const readmeMd = [
    PAGE_MARKER('README'), `# ${L('项目知识指北', 'Project Knowledge Compass')}`, '',
    `> ${L('本文档库由项目知识指北自动生成，随代码仓库保存在 Git 中，可直接提交共享、手工编辑并通过增量更新保持同步。', 'Generated by Project Knowledge Compass. Lives in Git next to your code — commit, share, edit manually, and keep in sync incrementally.')}`,
    '',
    `- ${L('项目根目录', 'Project Root')}: \`${scan.root}\``,
    `- ${L('生成方式', 'Generator')}: ${L('项目知识指北', 'Project Knowledge Compass')} · ${mode === 'ai' ? 'AI Deep' : 'Static Structured'}`,
    `- ${L('Git 版本', 'Git Revision')}: ${scan.git?.head ? `\`${scan.git.head.slice(0, 10)}\` (${scan.git.branch || 'detached'})` : L('非 Git 仓库', 'Not a Git repository')}`,
    `- ${L('代码规模', 'Scale')}: ${scan.totalFiles} ${L('文件', 'files')} · ${scan.totalLoc.toLocaleString()} ${L('行代码', 'LOC')} · ${analysis.modules.length} ${L('个模块', 'modules')} · ${(scan.files || []).reduce((s, f) => s + f.endpoints.length, 0)} ${L('个接口', 'endpoints')}`,
    `- ${L('生成模式', 'Mode')}: ${mode === 'ai' ? 'AI Deep (LLM)' : 'Static Structured'} · ${L('语言', 'Language')}: ${language}`,
    '',
    `## ${L('文档目录', 'Contents')}`, '',
    `| ${L('页面', 'Page')} | ${L('内容说明', 'Description')} |`,
    '|---|---|',
    ...globalIndex.map(([f, t, d]) => `| [${t}](${f}) | ${d} |`),
    ...((planDocuments && planDocuments.length) ? [
      '',
      `## ${L('专题深入文档', 'Deep-dive Topics')}`, '',
      `| ${L('专题文档', 'Topic')} | ${L('写作意图', 'Goal')} |`, '|---|---|',
      ...planDocuments.map((doc) => `| [${escMd(doc.title)}](${doc.id}.md) | ${escMd(doc.goal || '')} |`),
    ] : []),
    '',
    `## ${L('模块百科（按重要度排序）', 'Module Wiki (by importance)')}`, '',
    `| ${L('模块文档', 'Module Page')} | ${L('规模(文件数)', 'Files')} |`,
    '|---|---|',
    ...modulePagesList.map(([f, t, c]) => `| [${t}](${f}) | ${c} |`),
    '',
    `## ${L('给 AI 编码助手的提示', 'For AI Coding Agents')}`, '',
    L('本仓库已启用项目知识指北。你可以直接使用 `kordvane` 工具检索 Wiki 全文、模块详情、符号定义、影响面与知识卡片，避免在大仓中盲目全文搜索。',
      'This repository is indexed by Project Knowledge Compass. Use the `kordvane` tool to query wiki pages, module details, symbols, impact analysis and knowledge cards before broad searches.'),
    '',
  ].join('\n');
  put({ id: 'README', file: 'README.md', title: L('Wiki 首页与导航', 'Wiki Home & Index'), group: 'core', markdown: readmeMd, sourceFiles: [] });

  // ---- 01 Overview ----
  const desc = scan.pkg?.description || (scan.readmeExcerpt ? scan.readmeExcerpt.split('\n').find((l) => l.trim().length > 20 && !l.startsWith('#')) || '' : '');
  const runCmd = (scriptKey) => `${scan.packageManager === 'npm' ? 'npm run' : scan.packageManager} ${scriptKey}`;
  const keyScripts = ['dev', 'start', 'build', 'test', 'lint', 'typecheck', 'preview'].filter((k) => scan.scripts && scan.scripts[k]);
  const overviewBody = [
    desc ? (zh ? `**项目定位**：${desc}` : `**About**: ${desc}`) : (zh ? '本页总结了仓库的整体定位、目录结构、技术选型与快速启动方式。' : 'This page summarizes the repository overview and quick start.'),
    '',
    zh ? `从代码结构看，这是一个以 ${langSummary.slice(0, 3).map(([k]) => `\`${k}\``).join('、')} 为主要语言的项目。核心模块分为 ${[...new Set(analysis.modules.map((m) => m.roleLabel))].slice(0, 8).join('、')} 等部分。` : `Primary languages: ${langSummary.map(([k]) => k).join(', ')}.`,
    '',
  ].join('\n');
  const quickCommands = [
    scan.packageManager ? (scan.packageManager === 'pnpm' ? 'pnpm install' : scan.packageManager === 'yarn' ? 'yarn' : scan.packageManager === 'bun' ? 'bun install' : 'npm install') : null,
    ...keyScripts.map((k) => `${runCmd(k)}  # ${escMd(scan.scripts[k]).slice(0, 60)}`),
    ...scan.makeTargets.slice(0, 6).map((t) => `make ${t}`),
  ].filter(Boolean);
  const coreReadList = analysis.modules.filter((m) => m.role === 'domain').slice(0, 6);
  const readList = coreReadList.length ? coreReadList : analysis.modules.filter((m) => m.role !== 'root').slice(0, 6);

  put({
    id: '01-overview',
    file: '01-overview.md',
    title: L('项目概览与快速上手', 'Overview & Quick Start'),
    group: 'core',
    sourceFiles: ['package.json', 'README.md', 'pyproject.toml', 'go.mod'].filter(Boolean),
    markdown: [
      PAGE_MARKER('01-overview'), `# ${L('项目概览与快速上手', 'Project Overview & Quick Start')}`, '',
      overviewBody,
      `${AI_START}\n${overviewBody}\n${AI_END}`, '',
      `## ${L('系统概览：核心业务领域与组成', 'System Overview: Core Domains & Components')}`, '',
      L(`本仓库由 **${analysis.modules.length}** 个领域/分层模块组成，共识别 **${scan.files.reduce((s, f) => s + (f.endpoints?.length || 0), 0)}** 个服务端接口、**${allDossierEntities.length}** 个 JPA 实体、**${(scan.subProjects || []).length}** 个子项目。下表按重要度列出核心业务领域：`, 'Key domains by importance:'), '',
      '| 模块 | 角色 | 规模 | 接口数 | 实体数 | 核心职责（基于代码事实） |', '|---|---|---|---|---|---|',
      ...analysis.modules.filter((m) => m.role !== 'root' && m.role !== 'config').slice(0, 14).map((m) => {
        const dd = dossierBy.get(m.id);
        const epCount = dd ? dd.controllers.reduce((s, c) => s + c.endpoints.length, 0) : m.endpoints.length;
        const sum = m.summary.replace(/\|/g, '/').replace(/^[^：]+：/, '').slice(0, 110);
        return `| ${pageLink(`modules/${m.id}`, escMd(m.title))} | ${m.roleLabel} | ${m.fileCount} 文件 / ${m.loc.toLocaleString()} 行 | ${epCount} | ${dd?.entities?.length || m.models.length} | ${escMd(sum)} |`;
      }), '',
      `## ${L('推荐阅读路线（新成员/AI 上手顺序）', 'Suggested Reading Path')}`, '',
      ...readList.map((m, i) => `${i + 1}. ${pageLink(`modules/${m.id}`, m.title)} — ${m.summary.split('。')[0]}。`),
      '',
      `> ${L('所有带行号的引用（如 `file#L12`）均来自当前源码解析，点击即可在面板中查看对应代码。', 'Line references come from the live source scan.')}`, '',
      `## ${L('快速启动命令', 'Quick Start Commands')}`, '',
      quickCommands.length ? mermaidOrCode('bash', quickCommands.join('\n')) : L('未识别到标准启动脚本，请查看各子包 package.json 或 README。', 'No standard scripts found. Check package.json or README.'), '',
      (scan.scripts && Object.keys(scan.scripts).length > keyScripts.length) ? mermaidOrCode('text', Object.entries(scan.scripts).slice(0, 18).map(([k, v]) => `${k}: ${String(v).slice(0, 120)}`).join('\n')) : '',
      `## ${L('技术栈概览', 'Tech Stack Summary')}`, '',
      '| 分类 | 技术 / 版本 |', '|---|---|',
      ...groupTechRows(scan.techStack), '',
      (scan.subProjects && scan.subProjects.length) ? [`## ${L('子项目与模块组成', 'Sub-projects')}`, '', '| 子项目 | 类型 | 目录 |', '|---|---|---|', ...scan.subProjects.slice(0, 30).map((sp) => `| ${escMd(sp.name)} | ${sp.type} | \`${sp.dir}\` |`), ''] : [],
      `## ${L('语言分布', 'Language Breakdown')}`, '',
      '| 语言 | 文件数 |', '|---|---|',
      ...langSummary.map(([k, v]) => `| ${k} | ${v} |`), '',
      `## ${L('目录结构速览', 'Top-level Layout')}`, '',
      mermaidOrCode('text', renderTreeLines(analysis.tree, 2, 80)), '',
    ].join('\n'),
  });

  // ---- 02 Architecture ----
  const topHubMods = [...analysis.modules].sort((a, b) => b.dependents.length - a.dependents.length).slice(0, 10);
  const layersMap = new Map();
  for (const m of analysis.modules) {
    if (!layersMap.has(m.layer)) layersMap.set(m.layer, []);
    layersMap.get(m.layer).push(m);
  }
  const archDiag = buildArchitectureFlowchart(analysis, { zh, dir: 'TB', maxDomains: 12 });
  const archStatic = [
    L('本架构分析基于真实源码 import/引用关系计算（非凭空猜测）：模块按分层依赖关系排布，箭头方向为「调用方 → 被调用方」。', 'Computed from real import/reference edges. Arrows point from dependent to dependency.'),
    '',
    archDiag ? diagramBlock(archDiag.code, archDiag.sources, scan, zh) : diagramBlock(buildArchitectureMermaid(analysis), analysis.modules.filter((mm) => mm.role !== 'root').slice(0, 12).flatMap((mm) => (mm.keyFiles || []).slice(0, 1)), scan, zh),
    '',
    L(`模块图共 ${analysis.modules.length} 个节点、${analysis.edges.length} 条有向依赖边。`, `${analysis.modules.length} nodes and ${analysis.edges.length} dependency edges.`),
  ].join('\n');
  put({
    id: '02-architecture', file: '02-architecture.md',
    title: L('架构设计', 'Architecture Design'), group: 'core',
    sourceFiles: analysis.modules.slice(0, 15).map((m) => m.keyFiles[0]).filter(Boolean),
    markdown: [
      PAGE_MARKER('02-architecture'), `# ${L('架构设计', 'Architecture Design')}`, '',
      aiSectionPlaceholder(archStatic), '',
      `## ${L('核心模块依赖（基于真实 import 解析）', 'Key Module Dependencies (real imports)')}`, '',
      '| 调用方 → 被调用方 | 引用强度 | 代表性调用/引用位置 |', '|---|---|---|',
      ...analysis.edges.slice(0, 32).map((e) => {
        const fromM = analysis.moduleById.get(e.from);
        const edge = fromM?.dependencyEdges?.find((x) => x.to === e.to);
        const sample = edge?.samples?.[0];
        return `| ${escMd(analysis.moduleById.get(e.from)?.title || e.from)} → ${escMd(analysis.moduleById.get(e.to)?.title || e.to)}${e.crossStack ? L('（跨端 API）', ' (cross-stack)') : ''} | ${e.weight} | ${sample ? `\`${sample.fromFile}#L1\` → \`${sample.toFile}#L1\`${sample.api ? ` (${escMd(sample.names?.[0] || '')})` : ''}` : '-'} |`;
      }), '',
      ((scan.frontendApiCalls || []).length ? [
        `## ${L('前后端交互：前端 API 封装 → 后端接口', 'Frontend → Backend Interaction')}`, '',
        L(`前端共识别 ${scan.frontendApiCalls.length} 处 HTTP 调用，其中 **${scan.frontendApiCalls.filter((c) => c.matchedEndpoint).length}** 处精确匹配到后端 Spring 接口（跨端路径规范化后比对）。`, 'Frontend API calls matched to backend controllers.'), '',
        '| 前端模块 → 后端模块 | 权重 | 代表接口 |', '|---|---|---|',
        ...analysis.edges.filter((e) => e.crossStack).slice(0, 20).map((e) => {
          const fromM = analysis.moduleById.get(e.from); const edge = fromM?.dependencyEdges?.find((x) => x.to === e.to);
          const sample = edge?.samples?.find((s) => s.api) || edge?.samples?.[0];
          return `| ${escMd(fromM?.title || e.from)} → ${escMd(analysis.moduleById.get(e.to)?.title || e.to)} | ${e.weight} | ${sample ? `\`${escMd(sample.names?.[0] || '')}\`` : '-'} |`;
        }), '',
      ] : []),
      `## ${L('架构分层视图（自底层依赖向上）', 'Layered View (bottom-up)')}`, '',
      ...[...layersMap.entries()].sort((a, b) => a[0] - b[0]).map(([layer, mods]) =>
        `### Layer ${layer} · ${layer === 0 ? L('基础层（不依赖内部其他层）', 'Foundation (no internal deps)') : `L${layer}`}\n\n${mods.map((m) => `- **${m.title}** (${m.roleLabel}, ${m.fileCount} 文件, 被依赖 ${m.dependents.length} 次)`).join('\n')}\n`
      ), '',
      `## ${L('循环依赖与耦合风险', 'Circular Dependencies & Coupling Risks')}`, '',
      ...(analysis.cycles.length
        ? analysis.cycles.map((cyc) => `- ⚠️ **循环依赖组**：${cyc.map((x) => `\`${x.shortName}\``).join(' ↔ ')}。建议通过抽取公共接口/类型、依赖注入或合并内聚模块来解耦。`)
        : [`✅ ${L('未检测到跨模块循环依赖（强连通分量大小均不超过 1）。', 'No multi-module circular dependencies detected.')}`]),
      ...(analysis.fileCycles?.length ? [
        '',
        `### ${L('文件级循环引用（同模块内部也需注意）', 'File-level Circular Imports')}`, '',
        ...analysis.fileCycles.slice(0, 12).map((grp) => `- 🔁 ${grp.map((p) => `\`${cite(p, 1)}\``).join(' ↔ ')}`),
      ] : []),
      '',
      `- ${L('模块内聚度均值', 'Average cohesion')}: ${(analysis.modules.reduce((s, m) => s + m.cohesion, 0) / Math.max(1, analysis.modules.length) * 100).toFixed(0)}%`,
      `- ${L('高扇出（依赖众多）模块', 'High fan-out modules')}: ${[...analysis.modules].sort((a, b) => b.dependencies.length - a.dependencies.length).slice(0, 5).map((m) => `${m.shortName}(${m.dependencies.length})`).join('、')}`,
      '',
      `## ${L('核心枢纽模块 Top 10（被最多模块依赖）', 'Top 10 Hub Modules')}`, '',
      '| 模块 | 角色 | 上游依赖者数 | 下游依赖数 | 内聚度 |', '|---|---|---|---|---|',
      ...topHubMods.map((m) => `| ${pageLink(`modules/${m.id}`, m.title)} | ${m.roleLabel} | ${m.dependents.length} | ${m.dependencies.length} | ${m.cohesion} |`),
      '',
      `## ${L('关键入口文件', 'Entry Points')}`, '',
      ...analysis.entryPoints.slice(0, 20).map((e) => `- \`${cite(e.file, 1)}\` — ${e.reason}`), '',
    ].join('\n'),
  });

  // ---- 03 Module Map (Navigation Map) ----
  put({
    id: '03-module-map', file: '03-module-map.md',
    title: L('代码导航地图', 'Code Navigation Map'), group: 'core',
    sourceFiles: analysis.modules.slice(0, 20).map((m) => m.keyFiles[0]).filter(Boolean),
    markdown: [
      PAGE_MARKER('03-module-map'), `# ${L('代码导航地图', 'Code Navigation Map')}`, '',
      L('当你需要快速定位代码时：先按「模块角色矩阵」找到对应领域模块，再查看「高被引枢纽文件」与「入口地图」，最后用 `kordvane` 的 `symbol` / `impact` 精确定位。', 'Find the domain in the role matrix, then jump via entry points or high fan-in hub files.'), '',
      `## ${L('模块角色矩阵', 'Module Role Matrix')}`, '',
      '| 模块 | 角色分类 | 文件数 | 代码行数 | 核心职责摘要 |', '|---|---|---|---|---|',
      ...analysis.modules.map((m) => `| ${pageLink(`modules/${m.id}`, escMd(m.title))} | ${m.roleLabel} | ${m.fileCount} | ${m.loc.toLocaleString()} | ${escMd(m.summary.split('。')[1] || m.summary.slice(0, 45))} |`), '',
      `## ${L('高被引核心文件（Hub Files Top 30）', 'Most Imported Hub Files (Top 30)')}`, '',
      L('被引次数越高，修改该文件的影响面通常越大。', 'Higher fan-in means wider blast radius when changing the file.'), '',
      '| 文件 | 被引用文件数 | 依赖文件数 | 行数 | 内容提示 |', '|---|---|---|---|---|',
      ...analysis.topHubFiles.slice(0, 30).map((f) => `| \`${cite(f.path, 1)}\` | ${f.fanIn} | ${f.fanOut} | ${f.lines} | ${escMd(f.summary)} |`), '',
      `## ${L('入口文件地图', 'Entry Point Map')}`, '',
      ...analysis.entryPoints.slice(0, 40).map((e) => `- **${e.reason}**：\`${cite(e.file, 1)}\``), '',
      `## ${L('带注释的目录树', 'Annotated Directory Tree')}`, '',
      mermaidOrCode('text', renderTreeLines(analysis.tree, 4, 220)),
    ].join('\n'),
  });

  // ---- Module pages ----
  const byId = new Map(analysis.modules.map((m) => [m.id, m]));
  for (const m of analysis.modules) {
    const id = `modules/${m.id}`;
    const relLink = (targetId) => `./${targetId}.md`;
    const d = dossierBy.get(m.id);
    const modStatic = buildStaticModuleDeep(m, d, zh, byId, L);
    const old = oldPage(id);
    // Preserve AI-authored deep narrative inside the AI block; regenerate static facts only for pages without AI text
    const aiText = (old?.aiEnhanced && old?.aiText && !force && !dossiers?.forceStaticText) ? old.aiText : modStatic;

    const innerMmd = buildInnerFileMermaid(m, scan.fileMap);
    const layered = buildModuleLayeredDiagram(d, m, zh, { dir: 'TB', maxNodes: 18 });
    const hasRel = (m.dependencies.length + m.dependents.length) > 0;
    put({
      id, file: `modules/${m.id}.md`,
      title: m.title, group: 'modules', moduleId: m.id,
      aiText,
      sourceFiles: m.files,
      markdown: [
        PAGE_MARKER(id), `# ${L('模块', 'Module')}：${m.title}`, '',
        `> ${L('角色', 'Role')}: **${m.roleLabel}** · ${L('文件数', 'Files')}: ${m.fileCount} · ${L('代码行数', 'LOC')}: ${m.loc.toLocaleString()} · ${L('内聚度', 'Cohesion')}: ${(m.cohesion * 100).toFixed(0)}%`,
        '',
        aiSectionPlaceholder(aiText), '',
        ...(layered ? [`## ${L('模块内部分层与调用关系', 'Module Layers & Call Relationships')}`, '', diagramBlock(layered.code, layered.sources, scan, zh), ''] : []),
        ...(hasRel ? [`## ${L('模块关系图', 'Module Relationships')}`, '', diagramBlock(buildModuleRelationMermaid(m, analysis), (m.keyFiles || []).slice(0, 8), scan, zh), ''] : []),
        ...(innerMmd ? [`## ${L('内部核心文件依赖', 'Core Internal File Graph')}`, '', diagramBlock(innerMmd, (m.keyFiles || []).slice(0, 10), scan, zh), ''] : []),
        `## ${L('核心文件导览', 'Key Files Guide')}`, '',
        '| 文件 | 行数 | 类型/角色 | 主要定义 |', '|---|---|---|---|',
        ...m.fileDetails.slice(0, 40).sort((a, b) => b.hubScore - a.hubScore).map((f) => `| \`${cite(f.path, 1)}\` | ${f.lines} | ${f.roleTag} | ${escMd(f.symbols.slice(0, 5).join(', '))} |`), '',
        `## ${L('公开符号清单（带精确行号）', 'Exported Symbols (with line numbers)')}`, '',
        m.exports.length ? [
          '| 符号 | 类型 | 定义位置 | 说明 / 签名 |', '|---|---|---|---|',
          ...m.exports.slice(0, 45).map((s) => `| \`${escMd(s.name)}\` | ${s.kind} | \`${cite(s.file, s.line, s.endLine)}\` | ${escMd(s.doc || s.signature).slice(0, 80)} |`),
        ].join('\n') : L('该模块无显式命名导出符号（可能以脚本、样式或默认导出为主）。', 'No named exports detected.'), '',
        ...(m.endpoints.length && !d?.controllers?.length ? [
          `## ${L('本模块 API 接口', 'Module Endpoints')}`, '',
          '| 方法 | 路径 | 处理函数 | 源码位置 |', '|---|---|---|---|',
          ...m.endpoints.map((e) => `| ${e.method} | \`${e.path}\` | \`${escMd(e.handler)}\` | \`${cite(e.file, e.line)}\` |`), '',
        ] : []),
        ...(m.models.length && !d?.entities?.length ? [
          `## ${L('本模块数据模型 / 结构', 'Module Data Models')}`, '',
          ...m.models.slice(0, 30).map((mo) => `- **${mo.name}** (${mo.framework || mo.kind}, \`${cite(mo.file, mo.line)}\`)${mo.fields?.length ? `：字段 ${mo.fields.slice(0, 10).map((f) => `\`${escMd(f.split(':')[0])}\``).join(', ')}` : ''}`), '',
        ] : []),
        `## ${L('模块间依赖', 'Inter-module Dependencies')}`, '',
        `**${L('本模块依赖（下游）', 'Depends on')}**：`,
        m.dependencies.length ? m.dependencies.map((d) => `- [${byId.get(d)?.shortName || d}](${relLink(d)}) (${byId.get(d)?.roleLabel || ''})`).join('\n') : '- 无',
        '',
        `**${L('依赖本模块（上游调用方）', 'Depended on by')}**：`,
        m.dependents.length ? m.dependents.map((d) => `- [${byId.get(d)?.shortName || d}](${relLink(d)}) (${byId.get(d)?.roleLabel || ''})`).join('\n') : '- 无',
        '',
        ...(m.externalDeps.length ? [`${L('外部依赖库', 'External Libraries')}: ${m.externalDeps.slice(0, 15).map((d) => `\`${d.name}\``).join('、')}`, ''] : []),
        ...(m.envVars.length ? [`${L('引用环境变量', 'Environment Variables')}: ${m.envVars.map((v) => `\`${v}\``).join('、')}`, ''] : []),
        ...(m.todos.length ? [`## ${L('待办与技术债标记', 'TODOs & Markers')}`, '', ...m.todos.slice(0, 15).map((t) => `- \`${t.tag}\` ${escMd(t.text)}（\`${cite(t.file, t.line)}\`）`), ''] : []),
      ].join('\n'),
    });
  }

  // ---- API Reference (server endpoints with params / permissions / frontend callers) ----
  const allEndpoints = scan.files.flatMap((f) => (f.endpoints || []).filter((e) => !e.side || e.side !== 'frontend').map((e) => ({ ...e, file: f.path, moduleId: analysis.fileToModule.get(f.path) })));
  const epByModule = new Map();
  for (const e of allEndpoints) {
    const k = e.moduleId || '_';
    if (!epByModule.has(k)) epByModule.set(k, []);
    epByModule.get(k).push(e);
  }
  put({
    id: 'api-reference', file: 'api-reference.md',
    title: L('API 接口手册', 'API Reference'), group: 'reference',
    sourceFiles: [...new Set(allEndpoints.map((e) => e.file))],
    markdown: [
      PAGE_MARKER('api-reference'), `# ${L('API 接口手册', 'API Reference')}`, '',
      L(`共从源码解析出 **${allEndpoints.length}** 个服务端接口（Spring/Express/FastAPI/Flask/Django 等），含路径、处理方法、参数与权限信息；并与前端 API 封装做了跨端映射。`, `Detected ${allEndpoints.length} server endpoints with params/permissions and frontend mapping.`), '',
      `## ${L('按业务领域 / 模块分组', 'Grouped by Module')}`, '',
      ...[...epByModule.entries()].sort((a, b) => (analysis.moduleById.get(a[0])?.importance || 0) - (analysis.moduleById.get(b[0])?.importance || 0)).map(([mid, list]) => {
        const m = analysis.moduleById.get(mid);
        const title = m ? pageLink(`modules/${m.id}`, m.title) : mid;
        return [
          `### ${title}（${list.length} 个接口）`, '',
          L('| 方法 | 完整路径 | 处理方法 | 摘要 | 关键参数 | 权限 | 前端调用方 | 源码位置 |', '| Method | Path | Handler | Summary | Params | Permission | Frontend caller | Source |'),
          '|---|---|---|---|---|---|---|---|',
          ...list.slice(0, 160).map((e) => `| ${e.method} | \`${escMd(e.path)}\` | \`${escMd((e.controller ? e.controller + '.' : '') + e.handler)}\` | ${escMd((e.summary || '').slice(0, 80))} | ${escMd((e.params || []).filter((p) => p.in !== 'pageable').slice(0, 8).map((p) => `${p.in || 'q'}:${p.name}`).join(', '))} | ${e.permission ? escMd(e.permission.join(', ')) : '-'} | ${(e.frontendCallers || []).slice(0, 3).map((c) => `\`${escMd(c.handler)}\``).join('<br/>') || '-'} | \`${cite(e.file, e.line)}\` |`),
          '',
        ].join('\n');
      }),
      ...((scan.frontendApiCalls || []).length ? [
        `## ${L('前端 API 封装与后端映射校验', 'Frontend API Client Mapping')}`, '',
        L(`前端共识别 ${scan.frontendApiCalls.length} 处 HTTP 调用，其中 **${scan.frontendApiCalls.filter((c) => c.matchedEndpoint).length}** 处映射到了后端接口。`, 'Frontend calls matched to backend endpoints.'), '',
        ...(() => {
          const unmatched = scan.frontendApiCalls.filter((c) => !c.matchedEndpoint);
          return unmatched.length ? [L('未匹配到后端路由的前端调用（可能为外部服务、动态路径或前端 mock）：', 'Unmatched calls:'), '', ...unmatched.slice(0, 40).map((c) => `- \`${c.method} ${escMd(c.path)}\` ← \`${escMd(c.handler)}\` (${c.file}#L${c.line})`), ''] : [];
        })(),
      ] : []),
    ].join('\n'),
  });

  // ---- Data Models (ER diagram, entities with columns, enums) ----
  const allModels = scan.files.flatMap((f) => (f.models || []).map((mm) => ({ ...mm, file: f.path })));
  const extraTypeSymbols = scan.files.flatMap((f) => (f.symbols || []).filter((s) => (s.kind === 'interface' || s.kind === 'type' || s.kind === 'struct' || s.kind === 'record') && s.exported).map((s) => ({ ...s, file: f.path })));
  const jpaEntities = allDossierEntities;
  const nonJpaModels = allModels.filter((mm) => mm.framework !== 'JPA' && mm.kind !== 'entity');
  const allEnums = [...dossierBy.values()].flatMap((d) => d.enums || []).filter((e, i, a) => a.findIndex((x) => x.name === e.name && x.file === e.file) === i);
  const erMmd = buildErMermaid(jpaEntities);
  put({
    id: 'data-models', file: 'data-models.md',
    title: L('数据模型与结构', 'Data Models'), group: 'reference',
    sourceFiles: [...new Set([...jpaEntities.map((e) => e.file), ...allModels.map((mm) => mm.file), ...extraTypeSymbols.slice(0, 80).map((s) => s.file)])],
    markdown: [
      PAGE_MARKER('data-models'), `# ${L('数据模型与结构', 'Data Models & Schemas')}`, '',
      ...(jpaEntities.length ? [
        `## ${L('核心数据实体与表结构', 'Entities & Tables')}`, '',
        erMmd && erMmd.split('\n').length > 4 ? [diagramBlock(erMmd, jpaEntities.map((e) => e.file), scan, zh), ''] : [],
        ...[].concat(...jpaEntities.slice(0, 120).map((e) => [
          `### ${e.name}${e.table ? ` → ${L('表', 'table')} \`${e.table}\`` : ''}（\`${cite(e.file, e.line)}\`）`, '',
          `| ${L('列名', 'Column')} | ${L('字段', 'Field')} | ${L('类型', 'Type')} | ${L('备注', 'Notes')} |`, '|---|---|---|---|',
          ...e.fields.slice(0, 48).map((f) => `| \`${escMd(f.column || f.name)}\` | \`${escMd(f.name)}\` | \`${escMd(f.type)}\` | ${[f.id ? L('主键', 'PK') : '', f.relation ? `${L('关联', 'ref')} ${f.relation}` : ''].filter(Boolean).join('，') || '-'} |`),
          '',
        ].join('\n'))),
      ] : []),
      ...(allEnums.length ? [
        `## ${L('枚举、状态码与常量字典', 'Enums & Status Codes')}`, '',
        '| 名称 | 来源 | 取值 | 源码 |', '|---|---|---|---|',
        ...allEnums.slice(0, 90).map((e) => `| \`${escMd(e.name)}\` | ${e.framework || ''} | ${escMd(e.values.slice(0, 20).map((v) => `${v.name}${v.value !== '' ? '=' + v.value : ''}`).join(', '))} | \`${cite(e.file, e.line)}\` |`),
        '',
      ] : []),
      ...(nonJpaModels.length ? [
        `## ${L('其他数据模型 / Schema（识别到 ' + nonJpaModels.length + ' 个）', 'Other Models (' + nonJpaModels.length + ')')}`, '',
        ...nonJpaModels.slice(0, 80).map((mo) => `- **${mo.name}** (${mo.framework || mo.kind}, \`${cite(mo.file, mo.line)}\`): ${escMd((mo.fields || []).slice(0, 12).join(', '))}`), '',
      ] : []),
      `## ${L('核心类型契约（Interface / Type / Struct / Record）', 'Type Contracts')}`, '',
      '| 名称 | 类型 | 定义位置 | 代表字段 |', '|---|---|---|---|',
      ...extraTypeSymbols.slice(0, 110).map((s) => `| \`${escMd(s.name)}\` | ${s.kind} | \`${cite(s.file, s.line, s.endLine)}\` | ${escMd((s.fields || []).slice(0, 8).join(', '))} |`),
      '',
    ].join('\n'),
  });

  // ---- Workflows (real controller -> service -> repository call chains) ----
  const workflowsStatic = [
    L('以下调用链由各 Controller 方法体中的真实调用（注入字段 → 方法）逐层解析到 Service / Repository / 实体，每一步都附源码位置；Mermaid 时序图由首条代表链生成。', 'Call chains parsed from real method-body calls.'), '',
    ...(workflowsData.length ? workflowsData.map((w) => [
      `## ${w.name} — ${w.summary}`, '',
      ...(w.chains && w.chains.length ? w.chains.slice(0, 3).map((ch) => [
        `### ${ch.endpoint} → \`${ch.handler}\`${ch.summary ? ` · ${escMd(ch.summary)}` : ''}`, '',
        `**${L('调用链', 'Call Chain')}**：${ch.steps.map((s) => `\`${s.label}\``).join(' → ')}`, '',
        ...ch.steps.slice(1).map((s) => `- **${s.role}** \`${s.label}\`（\`${cite(s.file, s.line)}\`）${s.detail ? ` — ${escMd(String(s.detail).slice(0, 80))}` : ''}`),
        '',
      ].join('\n')) : [w.steps.map((s) => `- **${s.role}** \`${s.label}\`（\`${cite(s.file, s.line)}\`）`).join('\n'), '']),
      ...(w.flowchart ? [`### ${L('执行流程图', 'Workflow Flowchart')}`, '', diagramBlock(w.flowchart, ((w.chains && w.chains[0] && w.chains[0].steps) || w.steps || []).map((s) => s.file), scan, zh)] : []),
      ...(w.sequenceDiagram || (w.chains && w.chains[0]) ? [`### ${L('调用时序图', 'Call Sequence Diagram')}`, '', diagramBlock(w.sequenceDiagram || buildWorkflowSequence((w.chains && w.chains[0]) || w), ((w.chains && w.chains[0] && w.chains[0].steps) || w.steps || []).map((s) => s.file), scan, zh)] : []),
      '',
    ].join('\n')) : [L('未识别到足够成组的 API 调用链。请查看模块文档与 API 手册了解实现路径。', 'No grouped call chains found.')].join('\n')),
  ].join('\n');
  put({
    id: 'workflows', file: 'workflows.md',
    title: L('核心业务流程', 'Core Workflows'), group: 'reference',
    sourceFiles: [...new Set(workflowsData.flatMap((w) => (w.chains && w.chains.length ? w.chains.flatMap((c) => c.steps) : w.steps || []).map((s) => s.file)))],
    markdown: [
      PAGE_MARKER('workflows'), `# ${L('核心业务流程与跨模块调用链', 'Core Workflows & Call Chains')}`, '',
      aiSectionPlaceholder(workflowsStatic),
    ].join('\n'),
  });

  // ---- Conventions ----
  const specCards = cards.filter((c) => c.type === 'spec');
  put({
    id: 'conventions', file: 'conventions.md',
    title: L('代码规约与工程规范', 'Conventions & Spec'), group: 'reference',
    sourceFiles: [...new Set(specCards.flatMap((c) => c.files))],
    markdown: [
      PAGE_MARKER('conventions'), `# ${L('代码规约与工程规范', 'Code Conventions & Engineering Spec')}`, '',
      L('本页内容同时生成为「知识卡片（Spec Cards）」，编码智能体在新增或修改代码时会优先遵循这些约定。', 'Also published as Knowledge Cards for AI agents.'), '',
      ...specCards.map((c) => [`## ${c.title}`, '', c.summary, '', ...c.points.map((p) => `- ${p}`), '', c.files.length ? `**${L('参考文件', 'Reference files')}**：${c.files.map((f) => `\`${f}\``).join('、')}` : '', ''].join('\n')),
      ...(scan.git?.recentCommits?.length ? [`## ${L('近期提交记录参考', 'Recent Git Commits')}`, '', mermaidOrCode('text', scan.git.recentCommits.join('\n'))] : []),
    ].join('\n'),
  });

  // ---- Config & Deploy ----
  const envMap = new Map();
  for (const f of scan.files) {
    for (const e of f.envRefs || []) {
      if (!envMap.has(e.name)) envMap.set(e.name, { name: e.name, refs: [] });
      envMap.get(e.name).refs.push(cite(f.path, e.line));
    }
  }
  for (const e of scan.envExampleKeys || []) {
    if (!envMap.has(e.name)) envMap.set(e.name, { name: e.name, refs: [`${e.source} 模板`] });
  }
  put({
    id: 'config-deploy', file: 'config-deploy.md',
    title: L('配置、环境变量与部署', 'Config & Deployment'), group: 'reference',
    sourceFiles: [...scan.docker.files.map((d) => d.path), ...scan.ciWorkflows.map((c) => c.path), '.env.example'].filter((p) => scan.fileMap.has(p) || envMap.size > 0),
    markdown: [
      PAGE_MARKER('config-deploy'), `# ${L('配置、环境变量与部署', 'Configuration, Environment & Deployment')}`, '',
      `## ${L('环境变量清单', 'Environment Variables')}`, '',
      L(`共发现 ${envMap.size} 个被代码引用的环境变量（出于安全考虑，插件不会读取真实 .env 文件的值）。`, `Found ${envMap.size} referenced env vars.`), '',
      '| 变量名 | 代码引用位置（示例） |', '|---|---|',
      ...[...envMap.values()].sort((a, b) => b.refs.length - a.refs.length).slice(0, 120).map((e) => `| \`${e.name}\` | ${e.refs.slice(0, 3).map((r) => `\`${r}\``).join('<br/>')} |`), '',
      `## ${L('脚本命令', 'Scripts & Tasks')}`, '',
      Object.keys(scan.scripts || {}).length ? mermaidOrCode('json', JSON.stringify(scan.scripts, null, 2)) : L('无 package.json scripts。', 'No package.json scripts.'),
      scan.makeTargets.length ? `\n**Make Targets**: ${scan.makeTargets.map((t) => `\`make ${t}\``).join('、')}` : '', '',
      `## ${L('容器与编排', 'Docker & Compose')}`, '',
      scan.docker.files.length ? scan.docker.files.map((d) => `- \`${d.path}\` (基础镜像: \`${d.baseImage || 'unknown'}\`)`).join('\n') : L('未发现 Dockerfile。', 'No Dockerfile found.'),
      scan.docker.composeServices.length ? `\nCompose 服务：${scan.docker.composeServices.map((s) => `\`${s.name}\`${s.image ? ` (${s.image})` : ''}`).join('、')}` : '', '',
      `## ${L('持续集成 CI/CD', 'CI/CD Workflows')}`, '',
      scan.ciWorkflows.length ? scan.ciWorkflows.map((w) => `- \`${w.path}\`（${w.name}）`).join('\n') : L('未发现 GitHub Actions / GitLab CI 配置。', 'No CI configs found.'), '',
    ].join('\n'),
  });

  // ---- Tech Debt ----
  const bigFiles = [...scan.files].sort((a, b) => b.lines - a.lines).slice(0, 20);
  const allTodos = scan.files.flatMap((f) => f.todos.map((t) => ({ ...t, file: f.path })));
  const fanoutRisk = [...scan.files].sort((a, b) => b.fanOut - a.fanOut).slice(0, 12);
  put({
    id: 'tech-debt', file: 'tech-debt.md',
    title: L('技术债与代码健康度', 'Tech Debt & Code Health'), group: 'reference',
    sourceFiles: [...new Set([...allTodos.map((t) => t.file), ...bigFiles.map((f) => f.path)])],
    markdown: [
      PAGE_MARKER('tech-debt'), `# ${L('技术债与代码健康度报告', 'Tech Debt & Code Health Report')}`, '',
      `## ${L('结构健康指标', 'Structural Metrics')}`, '',
      `- 循环依赖组数: **${analysis.cycles.length}**`,
      `- 文件级循环引用组数: **${(analysis.fileCycles || []).length}**`,
      `- 完全孤立模块数: **${analysis.orphanModules.length}**${analysis.orphanModules.length ? ` (${analysis.orphanModules.slice(0, 6).map((id) => `\`${id}\``).join('、')})` : ''}`,
      `- 低内聚高耦合模块（内聚度 < 30%）: ${analysis.modules.filter((m) => m.cohesion < 0.3 && m.fileCount >= 5).map((m) => m.shortName).slice(0, 8).join('、') || L('无', 'None')}`,
      `- 测试文件占代码文件比例: **${(scan.files.filter((f) => /\.(test|spec)\.|_test\.go$|test_[^/]+\.py$/.test(f.path)).length / Math.max(1, scan.files.length) * 100).toFixed(1)}%**`, '',
      `## ${L('TODO / FIXME 标记（前 80 条）', 'TODO / FIXME Markers (Top 80)')}`, '',
      allTodos.length ? allTodos.slice(0, 80).map((t) => `- **${t.tag}** ${escMd(t.text)} — \`${cite(t.file, t.line)}\``).join('\n') : L('未检测到 TODO/FIXME 注释标记。', 'No TODO/FIXME markers found.'), '',
      `## ${L('最大文件 Top 20（潜在上帝文件/复杂度热点）', 'Largest Files (Top 20)')}`, '',
      '| 文件 | 行数 | 导出符号数 | 入度(被引) |', '|---|---|---|---|',
      ...bigFiles.map((f) => `| \`${cite(f.path, 1)}\` | ${f.lines} | ${f.exports.length} | ${f.fanIn} |`), '',
      `## ${L('扇出最高文件 Top 12（依赖过重风险）', 'Highest Fan-out Files')}`, '',
      ...fanoutRisk.map((f) => `- \`${cite(f.path, 1)}\` — 直接依赖 ${f.fanOut} 个内部文件`), '',
    ].join('\n'),
  });

  // ---- Glossary ----
  const termMap = new Map();
  for (const m of analysis.modules) {
    if (m.role === 'root') continue;
    const word = m.shortName.split('/').pop();
    termMap.set(word.toLowerCase(), { term: word, def: `${m.roleLabel}模块：${m.summary.slice(0, 90)}…`, link: `modules/${m.id}.md`, kind: L('领域模块', 'Module') });
  }
  const symbolFreq = new Map();
  for (const f of scan.files) {
    for (const s of f.symbols) {
      if (!s.exported || s.kind === 'method' || s.name.length < 4 || s.name.length > 32) continue;
      const key = s.name;
      if (!symbolFreq.has(key)) symbolFreq.set(key, { count: 0, sym: s, file: f.path });
      symbolFreq.get(key).count++;
    }
  }
  const topTerms = [...symbolFreq.entries()].sort((a, b) => b[1].count - a[1].count || b[1].sym.hubScore - a[1].sym.hubScore).slice(0, 50);
  put({
    id: 'glossary', file: 'glossary.md',
    title: L('项目术语与缩略词', 'Glossary'), group: 'reference',
    sourceFiles: topTerms.slice(0, 20).map(([, v]) => v.file),
    markdown: [
      PAGE_MARKER('glossary'), `# ${L('项目术语与核心概念速查', 'Glossary & Core Concepts')}`, '',
      `## ${L('领域与模块术语', 'Domain & Module Terms')}`, '',
      '| 术语 / 模块名 | 类型 | 含义说明 |', '|---|---|---|',
      ...[...termMap.values()].slice(0, 50).map((t) => `| \`${escMd(t.term)}\` | ${t.kind} | [${escMd(t.def)}](${t.link}) |`), '',
      `## ${L('高频核心标识符', 'High-Frequency Identifiers')}`, '',
      L('在代码中被广泛引用或高频出现的核心抽象名称（排查与理解业务词汇时优先检索）：', 'Frequently referenced abstractions in the codebase:'), '',
      '| 标识符 | 类别 | 代表定义位置 |', '|---|---|---|',
      ...topTerms.map(([name, v]) => `| \`${escMd(name)}\` | ${v.sym.kind} | \`${cite(v.file, v.sym.line)}\` |`), '',
      ...(conceptList.length ? [
        `## ${L('业务用语 → 代码标识符', 'Business Terms → Code Identifiers')}`, '',
        L('把自然语言需求中的业务用语映射到真实类、方法和接口，供搜索与 AI 上下文扩展使用：', 'Maps business terms to real symbols and endpoints for search and AI context expansion:'), '',
        '| 业务用语 | 代码标识符 | 代表位置 |', '|---|---|---|',
        ...conceptList.filter((c) => c.identifiers?.length).slice(0, 80).map((c) => {
          const first = c.identifiers[0];
          return `| \`${escMd(c.term)}\` | ${c.identifiers.slice(0, 4).map((x) => `\`${escMd(x.name)}\``).join('、')} | \`${cite(first.file, first.line)}\` |`;
        }), '',
      ] : []),
    ].join('\n'),
  });

  // ---- Planned topic pages (LLM-plan / wiki_plan.yaml white list) ----
  if (Array.isArray(planDocuments)) {
    const docsList = planDocuments.filter((d) => d && d.title);
    const usedMermaidCodes = new Set();
    for (const pp of out.values()) {
      for (const mm of String(pp.markdown || '').matchAll(/```mermaid\n([\s\S]*?)```/g)) usedMermaidCodes.add(mm[1].trim());
    }
    const childrenByParent = new Map();
    for (const d of docsList) {
      if (d.parentId) {
        if (!childrenByParent.has(d.parentId)) childrenByParent.set(d.parentId, []);
        childrenByParent.get(d.parentId).push(d);
      }
    }
    for (const doc of docsList) {
      if (!doc || !doc.title) continue;
      const id = doc.id || `topics/${slugifyTitle(doc.title)}`;
      const file = doc.file || `${id}.md`;
      const old = oldPage(id);
      const kids = (childrenByParent.get(doc.id) || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
      let evidence = doc.evidence || '';
      if (!evidence && Array.isArray(doc.moduleIds)) {
        evidence = doc.moduleIds.map((mid) => {
          const mm = analysis.moduleById.get(mid);
          const dd = dossierBy.get(mid);
          if (!mm) return '';
          const parts = [`### ${mm.title}（${mm.roleLabel}，${mm.fileCount} 文件）`, '', mm.summary];
          if (dd) parts.push('', dossierToText({ ...dd, callChains: dd.callChains.slice(0, 6), services: dd.services.map((s) => ({ ...s, methods: s.methods.slice(0, 20) })) }, zh));
          return parts.join('\n');
        }).filter(Boolean).join('\n\n');
      }
      const hubBody = kids.length ? [
        doc.goal ? `${doc.goal}` : '',
        '',
        `## ${L('本章节包含以下深入子页面', 'In this section')}`,
        '',
        ...kids.map((k) => `- [${k.title}](${k.id}.md) — ${k.goal || ''}`),
        '',
      ].filter((v, i) => !(i === 0 && !v)).join('\n') : '';
      const lite = kids.length ? '' : (doc.staticBody ? '' : buildTopicStaticLite(doc, analysis, dossiers, scan, zh, usedMermaidCodes));
      const body = kids.length ? hubBody : ((old?.aiEnhanced && old?.aiText && !force) ? old.aiText : (doc.staticBody || lite));
      put({
        id, file, title: doc.title, group: 'topics', topic: true, aiText: body || undefined,
        sourceFiles: doc.sourceFiles || [], planDoc: doc,
        markdown: [
          PAGE_MARKER(id), `# ${doc.title}`, '',
          `> ${L('写作意图', 'Goal')}：${doc.goal || ''}`, '',
          body ? aiSectionPlaceholder(body) : `${AI_START}\n${AI_END}`, '',
          `## ${L('相关代码与证据（自动收集，可点击行号定位源码）', 'Related Code Evidence')}`, '',
          evidence || L('（暂无额外证据，可调用 kordvane 工具检索相关模块。）', '(no additional evidence)'), '',
        ].join('\n'),
      });
    }
  }

  return out;
}

function mermaidOrCode(lang, body) {
  return '```' + lang + '\n' + body + '\n```';
}
function entryTitle(prevMeta, page) { return prevMeta?.title || page.title; }
function slugifyTitle(s) { return String(s || '').replace(/[^A-Za-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'topic'; }

// Mermaid diagram followed by clickable "Diagram sources" list (Kordvane style)
function diagramBlock(code, sources, scan, zh = true) {
  const lines = ['```mermaid', code, '```', '', `**${zh ? '图表来源' : 'Diagram sources'}**`, ''];
  const seen = new Set();
  for (const s of sources || []) {
    const f = typeof s === 'string' ? s : s.file;
    if (!f || seen.has(f)) continue;
    seen.add(f);
    const node = scan.fileMap?.get(f);
    const a = typeof s === 'string' ? 1 : (s.line || 1);
    const b = typeof s === 'string' ? (node ? node.lines : 1) : (s.endLine || (node ? node.lines : a));
    lines.push(`- \`${cite(f, a, Math.max(a, b))}\``);
    if (seen.size >= 10) break;
  }
  if (!seen.size) lines.push(`- ${zh ? '（由模块依赖解析结果生成，无直接源码引用）' : '(generated from module dependency analysis)'}`);
  lines.push('');
  return lines.join('\n');
}

// Static (no-LLM) content for a leaf topic page: a real call-chain / module graph diagram with sources + involved modules
function buildTopicStaticLite(doc, analysis, dossiers, scan, zh, usedCodes) {
  const mods = (doc.moduleIds || []).map((id) => analysis.moduleById.get(id)).filter(Boolean);
  if (!mods.length) return '';
  const L = (a, b) => (zh ? a : b);
  const lines = [];
  const diag = buildTopicDiagram(doc, analysis, dossiers, usedCodes || new Set(), zh);
  if (diag) {
    const HEAD = {
      architecture: ['核心架构图', 'Core Architecture Diagram'],
      er: ['核心实体关系（ER）', 'Entity Relationships (ER)'],
      sequence: ['代表业务链路时序', 'Representative Business Flow (Sequence)'],
      'module-layered': ['领域内部分层与调用', 'Domain Layers & Calls'],
      'module-graph': ['模块协作关系', 'Module Collaboration'],
    };
    const h = HEAD[diag.type] || ['结构图', 'Structure Diagram'];
    lines.push(`## ${L(h[0], h[1])}`, '', diagramBlock(diag.code, diag.sources, scan, zh));
  }
  lines.push(`### ${L('涉及模块', 'Involved Modules')}`, '', ...mods.map((m) => `- [${m.title}](modules/${m.id}.md) — ${m.summary.slice(0, 130)}`), '');
  return lines.join('\n');
}

export function buildNavigation(pagesMeta, planDocuments, analysis, zh = true) {
  const pageById = new Map((pagesMeta || []).map((p) => [p.id, p]));
  const used = new Set();
  const L = (a, b) => (zh ? a : b);
  const pageNode = (id, label) => {
    const p = pageById.get(id);
    if (!p || used.has(id)) return null;
    used.add(id);
    return { id: `n-${id}`, pageId: id, label: label || p.title };
  };
  const sectionNode = (id, label, children, extra = {}) => children && children.length
    ? { id: `sec-${id}`, type: 'section', label, children, ...extra } : null;
  const byImportance = (a, b) => ((analysis.moduleById.get(b.moduleId)?.importance || 0) - (analysis.moduleById.get(a.moduleId)?.importance || 0)) || String(a.title).localeCompare(String(b.title));
  const nav = [];

  const overview = pageNode('01-overview', L('项目概览与快速上手', 'Overview & Quick Start'));
  if (overview) nav.push(overview);
  const docs = (Array.isArray(planDocuments) ? planDocuments : []).filter((d) => d && d.title && pageById.has(d.id));

  if (docs.length) {
    const childrenOf = new Map();
    for (const d of docs) {
      const p = d.parentId && docs.some((x) => x.id === d.parentId) ? d.parentId : null;
      if (!childrenOf.has(p)) childrenOf.set(p, []);
      childrenOf.get(p).push(d);
    }
    const build = (d) => {
      const node = pageNode(d.id, d.title);
      if (!node) return null;
      const kids = (childrenOf.get(d.id) || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)).map(build).filter(Boolean);
      if (kids.length) node.children = kids;
      return node;
    };
    for (const d of (childrenOf.get(null) || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0))) {
      const n = build(d);
      if (n) nav.push(n);
    }
    // reference pages not used by plan
    const hasArchPlan = docs.some((d) => (!d.parentId || d.depth === 0) && /架构总览|architecture/i.test(d.title));
    const refIds = ['02-architecture', '03-module-map', 'api-reference', 'data-models', 'workflows', 'conventions', 'config-deploy', 'tech-debt', 'glossary'];
    const refChildren = refIds.filter((id) => !(id === '02-architecture' && hasArchPlan) && pageById.has(id) && !used.has(id)).map((id) => pageNode(id)).filter(Boolean);
    const refSec = sectionNode('reference', L('参考资料与手册', 'References'), refChildren, { defaultCollapsed: false });
    if (refSec) nav.push(refSec);
    const mods = (pagesMeta || []).filter((p) => p.group === 'modules' && !used.has(p.id)).sort(byImportance).map((p) => pageNode(p.id)).filter(Boolean);
    const modSec = sectionNode('modules', L('模块百科索引', 'Module Index'), mods, { defaultCollapsed: true });
    if (modSec) nav.push(modSec);
  } else {
    // Static semantic hierarchy derived from module roles
    const arch = pageNode('02-architecture', L('架构总览', 'Architecture Overview'));
    if (arch) {
      const kids = ['03-module-map', 'workflows', 'api-reference', 'data-models'].map((id) => pageNode(id)).filter(Boolean);
      if (kids.length) arch.children = kids;
      nav.push(arch);
    }
    const modulesPages = (pagesMeta || []).filter((p) => p.group === 'modules' && !used.has(p.id)).sort(byImportance);
    const domainMods = [], frontMods = [], baseMods = [], otherMods = [];
    for (const p of modulesPages) {
      const m = p.moduleId ? analysis.moduleById.get(p.moduleId) : null;
      const keyId = `${m?.key || ''} ${m?.id || p.id}`;
      const isBackend = /:java:/.test(keyId) || /backend\//.test(keyId);
      const isFront = m && !isBackend && /frontend|apps[\/-]|packages[\/-]|views\/|details|components|ui-kit|shadcn|common-ui|effects|router|store|:api\b|components-/.test(keyId);
      if (m && m.role === 'domain') domainMods.push(p);
      else if (isFront) frontMods.push(p);
      else if (m && ['util', 'data', 'type', 'middleware', 'config', 'mixed', 'api', 'service', 'script', 'infra', 'state', 'hook'].includes(m.role)) baseMods.push(p);
      else otherMods.push(p);
    }
    const bizSec = sectionNode('features', L('核心业务功能', 'Core Business Functions'), domainMods.map((p) => pageNode(p.id)).filter(Boolean));
    if (bizSec) nav.push(bizSec);
    if (frontMods.length) {
      const uiP = frontMods.filter((p) => /views|details|components|layout|ui-kit|effects|shadcn|common-ui|packages/.test(p.id));
      const apiP = frontMods.filter((p) => /-api$|api-|request/.test(p.id));
      const stP = frontMods.filter((p) => /store|router|config|locales/.test(p.id));
      const rest = frontMods.filter((p) => !uiP.includes(p) && !apiP.includes(p) && !stP.includes(p));
      const kids = [];
      const mk = (label, arr) => { const c = arr.map((p) => pageNode(p.id)).filter(Boolean); return c.length ? { id: `sec-${label}`, type: 'section', label, children: c } : null; };
      if (uiP.length) kids.push(mk(L('页面、组件与 UI 库', 'Pages, Components & UI Libraries'), uiP));
      if (apiP.length) kids.push(mk(L('API 客户端层', 'API Client Layer'), apiP));
      if (stP.length) kids.push(mk(L('状态管理与路由', 'State & Routing'), stP));
      if (rest.length) kids.push(mk(L('其他前端模块', 'Other Frontend Modules'), rest));
      nav.push({ id: 'sec-frontend', type: 'section', label: L('前端应用架构', 'Frontend Architecture'), children: kids.filter(Boolean) });
    }
    const baseSec = sectionNode('base', L('公共基础与支撑模块', 'Shared & Supporting Modules'), baseMods.map((p) => pageNode(p.id)).filter(Boolean));
    if (baseSec) nav.push(baseSec);
    const otherSec = sectionNode('other', L('其他模块', 'Other Modules'), otherMods.map((p) => pageNode(p.id)).filter(Boolean));
    if (otherSec) nav.push(otherSec);
    const refChildren = ['conventions', 'config-deploy', 'tech-debt', 'glossary'].map((id) => pageNode(id)).filter(Boolean);
    const refSec = sectionNode('reference', L('工程规范与参考', 'Engineering & References'), refChildren);
    if (refSec) nav.push(refSec);
    const restPages = (pagesMeta || []).filter((p) => !used.has(p.id) && p.group !== 'topics').map((p) => pageNode(p.id)).filter(Boolean);
    const moreSec = sectionNode('more', L('其他页面', 'More'), restPages);
    if (moreSec) nav.push(moreSec);
  }
  return nav.filter(Boolean);
}

function groupTechRows(techStack) {
  const groups = new Map();
  for (const t of techStack || []) {
    if (!groups.has(t.category)) groups.set(t.category, []);
    groups.get(t.category).push(`${t.name}${t.version ? ` \`${t.version}\`` : ''}`);
  }
  return [...groups.entries()].map(([cat, items]) => `| ${cat} | ${items.slice(0, 12).join('、')}${items.length > 12 ? ` 等 ${items.length} 项` : ''} |`);
}

export function renderTreeLines(node, maxDepth, maxLines) {
  const lines = [];
  const visit = (n, prefix, depth) => {
    if (lines.length >= maxLines) return;
    if (n.path === '') {
      lines.push(`${n.name}/`);
    }
    const children = (n.children || []).filter((c) => c.type === 'dir' || depth < maxDepth).slice(0, depth === 0 ? 40 : 16);
    children.forEach((c, i) => {
      if (lines.length >= maxLines) return;
      const last = i === children.length - 1;
      const branch = prefix + (last ? '└── ' : '├── ');
      if (c.type === 'dir') {
        lines.push(`${branch}${c.name}/ (${c.fileCount} files)`);
        if (depth + 1 <= maxDepth) visit(c, prefix + (last ? '    ' : '│   '), depth + 1);
      } else {
        lines.push(`${branch}${c.name}${c.isEntry ? '  [入口]' : ''}`);
      }
    });
    if (depth === 0 && (node.children || []).length > children.length) {
      lines.push(`└── ... 其余 ${node.children.length - children.length} 项见目录原貌`);
    }
  };
  visit(node, '', 0);
  return lines.join('\n');
}

// ---------------- Change detection & incremental manifest ----------------

export function readManifest(root, outputDir = '.kordvane') {
  return readJson(outputPaths(root, outputDir).manifestFile, null);
}

export async function detectChanges(root, options = {}) {
  const outputDir = options.outputDir || '.kordvane';
  const manifest = readManifest(root, outputDir);
  if (!manifest || !manifest.fileMeta) {
    return { hasWiki: false, stale: false, added: [], modified: [], removed: [], affectedModuleIds: [], affectedPages: [], gitHeadChanged: false };
  }
  const { foundPaths } = await listProjectFiles(root, { ...options, outputDir });
  const onDisk = new Set(foundPaths);
  const oldMeta = manifest.fileMeta || {};
  const added = [];
  const modified = [];
  const removed = [];
  const gitChanged = Array.isArray(options.changedPaths)
    ? new Set(options.changedPaths.map((p) => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '')).filter(Boolean))
    : null;

  const checkCandidate = async (rel) => {
    const meta = oldMeta[rel];
    if (!onDisk.has(rel)) { if (meta) removed.push(rel); return; }
    if (!meta) { added.push(rel); return; }
    try {
      const st = await fs.promises.stat(path.resolve(root, rel));
      if (st.size === meta.s && Math.abs(st.mtimeMs - meta.m) < 2) return;
      const buf = await fs.promises.readFile(path.resolve(root, rel));
      if (buf.subarray(0, 1024).includes(0)) return;
      const h = crypto.createHash('sha1').update(buf.toString('utf8')).digest('hex').slice(0, 16);
      if (h !== meta.h) modified.push(rel);
    } catch { /* ignore */ }
  };

  if (gitChanged) {
    for (const rel of gitChanged) await checkCandidate(rel);
  } else {
    for (const rel of foundPaths) await checkCandidate(rel);
    for (const rel of Object.keys(oldMeta)) if (!onDisk.has(rel)) removed.push(rel);
  }

  const affectedModuleIds = new Set();
  const modulesMeta = manifest.modules || [];
  const resolveModuleForPath = (rel) => {
    if (oldMeta[rel]?.mod) return oldMeta[rel].mod;
    const dir = path.posix.dirname(rel);
    // find module with longest matching key prefix or most files in same dir
    let best = null, bestScore = 0;
    for (const mm of modulesMeta) {
      if (!mm.key || mm.key === '__root__') continue;
      if (dir === mm.key || dir.startsWith(mm.key + '/') || mm.key.startsWith(dir + '/')) {
        if (mm.key.length > bestScore) { best = mm.id; bestScore = mm.key.length; }
      }
    }
    return best;
  };
  for (const rel of [...added, ...modified]) { const mid = resolveModuleForPath(rel); if (mid) affectedModuleIds.add(mid); }
  for (const rel of removed) { const mid = oldMeta[rel]?.mod; if (mid) affectedModuleIds.add(mid); }

  const affectedPages = new Set();
  for (const mid of affectedModuleIds) affectedPages.add(`modules/${mid}`);
  if (added.length || removed.length || modified.length) {
    for (const gid of ['README', '01-overview', '02-architecture', '03-module-map', 'glossary', 'tech-debt']) affectedPages.add(gid);
  }
  // if api/model/config file changed also mark reference pages
  const refDirty = [...added, ...modified, ...removed].some((p) => /route|controller|api|model|schema|entity|\.env|docker|workflow|config/i.test(p));
  if (refDirty) for (const gid of ['api-reference', 'data-models', 'conventions', 'config-deploy', 'workflows']) affectedPages.add(gid);

  let gitHeadChanged = false;
  if (manifest.git?.head) {
    try {
      const head = execFileSyncGit(root);
      gitHeadChanged = Boolean(head && head !== manifest.git.head);
    } catch { /* ignore */ }
  }

  return {
    hasWiki: true,
    stale: added.length + modified.length + removed.length > 0,
    added: added.slice(0, 200), addedCount: added.length,
    modified: modified.slice(0, 200), modifiedCount: modified.length,
    removed: removed.slice(0, 200), removedCount: removed.length,
    affectedModuleIds: [...affectedModuleIds],
    affectedPages: [...affectedPages],
    gitHeadChanged,
    lastGeneratedAt: manifest.generatedAt,
    lastGitHead: manifest.git?.head || null,
    gitChanged: Boolean(gitChanged),
  };
}

import { execFileSync } from 'node:child_process';
function execFileSyncGit(root) {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, timeout: 2500, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }).trim(); }
  catch { return ''; }
}

const DEFAULT_KORDVANE_YAML = `# 项目知识指北 知识库生成配置（可手工编辑后重新生成）
# language: zh 或 en（页面默认输出语言）
language: zh

# ignore: 额外排除的文件/目录 glob（相对仓库根目录）
# ignore:
#   - "fixtures/**"
#   - "**/*.generated.ts"

# instructions: 给 AI 深度撰写器的额外要求（例如重点关注某些业务、术语风格）
instructions: |
  
`;

export function ensureSteeringConfig(root, outputDir = '.kordvane') {
  const p = outputPaths(root, outputDir).configFile;
  if (!fs.existsSync(p)) {
    if (fs.existsSync(path.join(path.dirname(p), 'repowiki.yaml'))) return; // keep legacy config in place
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, DEFAULT_KORDVANE_YAML, 'utf8');
  }
}

export function buildAtlasIndex(scan, analysis, cards, extra = {}) {
  const allEndpoints = [];
  const allModels = [];
  const allEnv = new Map();
  for (const f of scan.files) {
    for (const e of f.endpoints || []) if (!e.side || e.side !== 'frontend') allEndpoints.push({ ...e, file: f.path, moduleId: analysis.fileToModule.get(f.path) });
    for (const m of f.models || []) allModels.push({ ...m, file: f.path });
    for (const ev of f.envRefs || []) {
      if (!allEnv.has(ev.name)) allEnv.set(ev.name, { name: ev.name, refs: [] });
      allEnv.get(ev.name).refs.push(`${f.path}#L${ev.line}`);
    }
  }

  return {
    schemaVersion: ATLAS_VERSION,
    generator: 'dsh-kordvane',
    generatedAt: extra.generatedAt || new Date().toISOString(),
    git: scan.git,
    project: {
      root: scan.root,
      name: scan.pkg?.name || '',
      version: scan.pkg?.version || '',
      description: scan.pkg?.description || '',
      packageManager: scan.packageManager,
      scripts: scan.scripts,
      makeTargets: scan.makeTargets,
      readmePath: scan.readmePath,
      readmeExcerpt: scan.readmeExcerpt?.slice(0, 2000) || '',
    },
    stats: {
      files: scan.totalFiles,
      loc: scan.totalLoc,
      languages: scan.languageStats,
      modules: analysis.modules.length,
      endpoints: allEndpoints.length,
      frontendApiCalls: (scan.frontendApiCalls || []).length,
      matchedApiCalls: (scan.frontendApiCalls || []).filter((c) => c.matchedEndpoint).length,
      models: allModels.length,
      symbols: scan.files.reduce((s, f) => s + f.symbols.length, 0),
    },
    mode: extra.mode || 'static',
    language: extra.language || 'zh',
    techStack: scan.techStack,
    workspacePackages: scan.workspacePackages?.map(({ name, dir, version, description }) => ({ name, dir, version, description })) || [],
    subProjects: (scan.subProjects || []).map(({ name, type, dir, version, description }) => ({ name, type, dir, version, description })),
    docker: scan.docker,
    ciWorkflows: scan.ciWorkflows,
    entryPoints: analysis.entryPoints,
    topHubFiles: analysis.topHubFiles,
    cycles: analysis.cycles.map((grp) => grp.map((m) => ({ id: m.id, shortName: m.shortName }))),
    fileCycles: analysis.fileCycles || [],
    modules: analysis.modules.map((m) => ({
      id: m.id, key: m.key, shortName: m.shortName, title: m.title,
      role: m.role, roleLabel: m.roleLabel, roleLabelEn: m.roleLabelEn,
      fileCount: m.fileCount, loc: m.loc, layer: m.layer, cohesion: m.cohesion,
      summary: m.summary, summaryEn: m.summaryEn,
      aiSummary: m.aiSummary || null,
      files: m.fileDetails,
      keyFiles: m.keyFiles,
      exports: m.exports.slice(0, 60),
      endpoints: m.endpoints.slice(0, 80),
      models: m.models.slice(0, 40),
      envVars: m.envVars,
      externalDeps: m.externalDeps,
      dependencies: m.dependencies,
      dependents: m.dependents,
      dependencyEdges: m.dependencyEdges,
      dependentEdges: m.dependentEdges,
      cyclesWith: m.cyclesWith,
      dossier: (() => {
        const dd = extra.dossiers?.dossierByModule?.get(m.id);
        if (!dd) return null;
        return {
          controllers: dd.controllers.map((c) => ({ name: c.name, file: c.file, line: c.line, tag: c.tag, endpointCount: c.endpoints.length, endpoints: c.endpoints.slice(0, 60) })),
          services: dd.services.map((s) => ({ name: s.name, file: s.file, line: s.line, injected: s.injected, methodCount: s.methods.length, methods: s.methods.slice(0, 40).map((mm) => ({ name: mm.name, line: mm.line, returns: mm.returns, summary: mm.summary || mm.doc || '', calls: mm.calls.slice(0, 10) })) })),
          repositories: dd.repositories.map((r) => ({ name: r.name, file: r.file, line: r.line, extends: r.extends, entity: r.entity, methods: r.methods.slice(0, 20).map((mm) => mm.name) })),
          entities: dd.entities.map((e) => ({ name: e.name, file: e.file, line: e.line, table: e.table, fields: e.fields })),
          enums: dd.enums.map((e) => ({ name: e.name, file: e.file, values: e.values.slice(0, 20) })),
          triggers: dd.triggers.slice(0, 20),
          callChainsCount: dd.callChains.length,
          callChainSamples: dd.callChains.slice(0, 6).map((ch) => ({ endpoint: ch.endpoint, handler: ch.handler, steps: ch.steps })),
          frontendPagesCount: dd.frontendPages.length,
          frontendApiCalls: dd.frontendApiCalls.slice(0, 30),
          routes: dd.routes.slice(0, 20),
        };
      })(),
    })),
    edges: analysis.edges,
    workflows: extra.workflows || (extra.dossiers?.workflows || []),
    frontendApiCalls: (scan.frontendApiCalls || []).slice(0, 800).map((c) => ({ method: c.method, path: c.path, handler: c.handler, file: c.file, line: c.line, matched: c.matchedEndpoint || null })),
    frontendRoutes: (scan.frontendRoutes || []).slice(0, 300),
    planDocuments: extra.planDocuments || [],
    concepts: extra.concepts || [],
    endpoints: allEndpoints,
    models: allModels,
    envVars: [...allEnv.values()],
    fileGraph: Object.fromEntries(scan.files
      .filter((f) => (f.dependsOn && f.dependsOn.length) || (f.importedBy && f.importedBy.length))
      .map((f) => [f.path, { d: (f.dependsOn || []).slice(0, 80), r: (f.importedBy || []).slice(0, 150) }])),
    // Symbol index (all exported & public symbols, compact) for fast symbol/definition lookup across restarts
    symbols: scan.files.flatMap((f) => f.symbols
      .filter((s) => s.kind !== 'method' || s.exported || f.symbols.length < 15)
      .slice(0, 80)
      .map((s) => ({ name: s.name, kind: s.kind, line: s.line, endLine: s.endLine, sig: s.signature, doc: s.doc, file: f.path, exported: s.exported, parent: s.parent, moduleId: analysis.fileToModule.get(f.path) }))),
    // Field / property index (Java class & entity fields, TS interface fields) for identifier-level full-text search
    fields: scan.files.flatMap((f) => {
      const modId = analysis.fileToModule.get(f.path);
      const out = [];
      if (f.java) for (const t of f.java.types) for (const fl of t.fields || []) out.push({ name: fl.name, type: fl.type, owner: t.name, file: f.path, line: fl.line || t.line || 1, column: fl.column || '', moduleId: modId });
      for (const s of f.symbols || []) if (Array.isArray(s.fields)) for (const fd of s.fields) {
        const m = String(fd).match(/^([A-Za-z_$][\w$]*)/);
        if (m) out.push({ name: m[1], type: String(fd).slice(m[1].length).replace(/^[\s:?]+/, ''), owner: s.name, file: f.path, line: s.line || 1, moduleId: modId });
      }
      return out;
    }),
    cards,
    tree: analysis.tree,
    pages: extra.pagesMeta || [],
    nav: extra.nav || [],
  };
}

export function writeWikiArtifacts(scan, analysis, cards, options = {}, state = {}) {
  const root = scan.root;
  const outputDir = options.outputDir || '.kordvane';
  const paths = outputPaths(root, outputDir);
  const zh = (options.language || 'zh') !== 'en';
  const mode = options.mode || 'static';
  ensureSteeringConfig(root, outputDir);

  fs.mkdirSync(paths.wikiDir, { recursive: true });
  fs.mkdirSync(paths.modulesDir, { recursive: true });
  fs.mkdirSync(paths.cardsDir, { recursive: true });

  const oldManifest = state.manifest || readManifest(root, outputDir) || { pages: {}, fileMeta: {} };
  const concepts = state.concepts || buildConcepts(scan, analysis, state.dossiers, state.planDocuments || [], cards, options.language || 'zh');
  const rendered = renderAllPages(scan, analysis, cards, options.language || 'zh', mode, state.renderedPages || oldManifest.pages || null, state.dossiers || null, state.planDocuments || null, Boolean(state.force), concepts);

  const nextPagesMeta = {};
  const writtenPages = [];
  const skippedUnchanged = [];
  const preservedUserEdited = [];
  const userEditedNeedsReview = [];
  const changedModuleSet = state.changedModuleIds ? new Set(state.changedModuleIds) : null;

  for (const [id, page] of rendered) {
    const absFile = path.join(paths.wikiDir, page.file);
    fs.mkdirSync(path.dirname(absFile), { recursive: true });
    const exists = fs.existsSync(absFile);
    const diskText = exists ? fs.readFileSync(absFile, 'utf8') : null;
    const diskHash = diskText !== null ? sha1Short(diskText) : null;
    const prevMeta = oldManifest.pages?.[id] || {};
    const userModified = exists && prevMeta.generatedHash && diskHash !== prevMeta.generatedHash;

    // Preserve previously AI-authored narrative unless explicitly forced; new AI writing updates the manifest later via applyAiSectionToPage
    const aiEnhanced = Boolean(prevMeta.aiEnhanced) && !state.force;

    let textToWrite = page.markdown;
    // If preserving an AI-enhanced page that was not regenerated, do not overwrite disk
    const mustSkipForIncremental = Boolean(changedModuleSet && !state.force && (
      (page.moduleId && !changedModuleSet.has(page.moduleId) && exists) ||
      (page.topic && exists && prevMeta.aiEnhanced && !(state.aiPages?.has(id)))
    ));

    if (userModified && !state.force) {
      preservedUserEdited.push(page.file);
      if ((changedModuleSet && page.moduleId && changedModuleSet.has(page.moduleId)) || (!page.moduleId && changedModuleSet && changedModuleSet.size > 0)) {
        userEditedNeedsReview.push(page.file);
      }
      nextPagesMeta[id] = {
        file: page.file, title: entryTitle(prevMeta, page), group: page.group, moduleId: page.moduleId || null,
        hash: diskHash, generatedHash: prevMeta.generatedHash,
        userModified: true, aiEnhanced: Boolean(prevMeta.aiEnhanced),
        aiText: prevMeta.aiText || undefined,
        aiSignature: prevMeta.aiSignature || undefined,
        sourceFiles: prevMeta.sourceFiles || page.sourceFiles || [],
        updatedAt: prevMeta.updatedAt || oldManifest.generatedAt || new Date().toISOString(),
      };
      continue;
    } else if (mustSkipForIncremental || (!state.force && diskText === textToWrite)) {
      skippedUnchanged.push(page.file);
      nextPagesMeta[id] = {
        file: page.file, title: page.title, group: page.group, moduleId: page.moduleId || null,
        hash: diskHash, generatedHash: prevMeta.generatedHash || diskHash,
        userModified: Boolean(userModified),
        aiEnhanced,
        aiText: aiEnhanced ? (prevMeta.aiText || null) : undefined,
        aiSignature: prevMeta.aiSignature || undefined,
        sourceFiles: page.sourceFiles || prevMeta.sourceFiles || [],
        updatedAt: prevMeta.updatedAt || oldManifest.generatedAt || new Date().toISOString(),
      };
      continue;
    }

    fs.writeFileSync(absFile, textToWrite, 'utf8');
    const h = sha1Short(textToWrite);
    writtenPages.push(page.file);
    nextPagesMeta[id] = {
      file: page.file, title: page.title, group: page.group, moduleId: page.moduleId || null,
      hash: h, generatedHash: h, userModified: false, aiEnhanced,
      aiText: aiEnhanced ? (prevMeta.aiText || page.aiText || undefined) : (page.aiText || undefined),
      aiSignature: prevMeta.aiSignature || undefined,
      sourceFiles: page.sourceFiles || [],
      updatedAt: new Date().toISOString(),
    };
  }

  // Write Knowledge Cards markdown & index
  for (const c of cards) {
    const sub = c.type === 'architecture' ? 'architecture' : c.type === 'spec' ? 'spec' : 'stack';
    const dir = path.join(paths.cardsDir, sub);
    fs.mkdirSync(dir, { recursive: true });
    const slug = c.id.replace(/^(architecture|arch|spec|stack)-/, '').replace(/[^A-Za-z0-9_-]/g, '-');
    const md = [
      `# ${c.title}`, '',
      `> ${zh ? '知识卡片' : 'Knowledge Card'}: ${c.type === 'architecture' ? (zh ? '架构设计' : 'Architecture') : c.type === 'spec' ? (zh ? '代码规约' : 'Spec') : (zh ? '技术栈' : 'Tech Stack')}`, '',
      c.summary, '',
      `## ${zh ? '关键要点' : 'Key Points'}`, '',
      ...c.points.map((p) => `- ${p}`), '',
      ...(c.files.length ? [`## ${zh ? '关联代码文件' : 'Related Files'}`, '', ...c.files.map((f) => `- \`${f}\``), ''] : []),
    ].join('\n');
    c.file = `cards/${sub}/${slug}.md`;
    const abs = path.join(dir, `${slug}.md`);
    if (!fs.existsSync(abs) || fs.readFileSync(abs, 'utf8') !== md) fs.writeFileSync(abs, md, 'utf8');
  }
  fs.writeFileSync(path.join(paths.cardsDir, 'index.json'), JSON.stringify(cards, null, 2), 'utf8');

  // Remove stale module pages whose modules disappeared (only generated & never user-edited)
  const validModuleFiles = new Set(analysis.modules.map((m) => `modules/${m.id}.md`));
  if (fs.existsSync(paths.modulesDir)) {
    for (const fname of fs.readdirSync(paths.modulesDir)) {
      if (!fname.endsWith('.md') || validModuleFiles.has(`modules/${fname}`)) continue;
      const abs = path.join(paths.modulesDir, fname);
      const disk = fs.readFileSync(abs, 'utf8');
      const oldEntry = Object.values(oldManifest.pages || {}).find((p) => p.file === `modules/${fname}`);
      const isGenerated = oldEntry ? (!oldEntry.userModified && sha1Short(disk) === oldEntry.generatedHash) : disk.startsWith('<!-- atlas:page=modules/');
      if (isGenerated) {
        try { fs.unlinkSync(abs); } catch { /* ignore */ }
      }
    }
  }
  // Remove stale topic pages from previous plan (keep user-edited files)
  const validTopicFiles = new Set(Object.values(nextPagesMeta).filter((p) => p.group === 'topics').map((p) => p.file));
  const topicsDir = path.join(paths.wikiDir, 'topics');
  if (fs.existsSync(topicsDir)) {
    for (const fname of fs.readdirSync(topicsDir)) {
      if (!fname.endsWith('.md') || validTopicFiles.has(`topics/${fname}`)) continue;
      const abs = path.join(topicsDir, fname);
      const disk = fs.readFileSync(abs, 'utf8');
      const oldEntry = Object.values(oldManifest.pages || {}).find((p) => p.file === `topics/${fname}`);
      const isGenerated = oldEntry ? (!oldEntry.userModified && sha1Short(disk) === oldEntry.generatedHash) : disk.startsWith('<!-- atlas:page=topics/');
      if (isGenerated) {
        try { fs.unlinkSync(abs); } catch { /* ignore */ }
      }
    }
  }

  const pagesMetaList = Object.values(nextPagesMeta).map((p) => ({ id: Object.entries(nextPagesMeta).find(([, v]) => v === p)?.[0], file: p.file, title: p.title, group: p.group, moduleId: p.moduleId, aiEnhanced: p.aiEnhanced, userModified: p.userModified }));
  // rebuild cleanly with explicit ids
  const cleanPagesList = Object.entries(nextPagesMeta).map(([id, p]) => ({ id, file: p.file, title: p.title, group: p.group, moduleId: p.moduleId, aiEnhanced: p.aiEnhanced, userModified: p.userModified }));
  const orderedPages = cleanPagesList.slice().sort((a, b) => {
    const order = ['README', '01-overview', '02-architecture', '03-module-map'];
    const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    if (a.group !== b.group) return (a.group === 'modules' ? 1 : 0) - (b.group === 'modules' ? 1 : 0);
    return a.file.localeCompare(b.file);
  });
  const nav = buildNavigation(orderedPages, state.planDocuments || [], analysis, zh);

  // Write full dossiers (code deep-dive data used by agent tools & UI)
  if (state.dossiers) {
    try {
      const dossierObj = {
        generatedAt: new Date().toISOString(),
        modules: Object.fromEntries(state.dossiers.dossierByModule || []),
        workflows: state.dossiers.workflows || [],
        allChains: state.dossiers.allChains || [],
      };
      fs.writeFileSync(paths.dossiersFile, JSON.stringify(dossierObj), 'utf8');
    } catch { /* ignore dossier write failure */ }
    // AI-oriented compact knowledge pack (human Wiki stays narrative in wiki/).
    try {
      const aiZh = (options.language || 'zh') !== 'en';
      fs.mkdirSync(paths.aiModulesDir, { recursive: true });
      const writeIfChanged = (file, text) => {
        try { if (fs.readFileSync(file, 'utf8') === text) return; } catch { /* new file */ }
        fs.writeFileSync(file, text, 'utf8');
      };
      writeIfChanged(paths.aiContextFile, buildGlobalAiContext(scan, analysis, state.dossiers, cards, aiZh));
      writeIfChanged(paths.aiIndexFile, JSON.stringify(buildAiIndexJson(scan, analysis, state.dossiers, cards)));
      writeIfChanged(paths.aiConceptsFile, JSON.stringify(concepts));
      const liveIds = new Set();
      for (const m of analysis.modules) {
        liveIds.add(`${m.id}.md`);
        const dd = state.dossiers?.dossierByModule?.get(m.id);
        writeIfChanged(path.join(paths.aiModulesDir, `${m.id}.md`), `<!-- atlas:ai-brief=${m.id} -->\n${buildModuleBrief(m, dd, aiZh, 3000)}\n`);
      }
      for (const fname of fs.readdirSync(paths.aiModulesDir)) {
        if (fname.endsWith('.md') && !liveIds.has(fname)) {
          const abs = path.join(paths.aiModulesDir, fname);
          if (fs.readFileSync(abs, 'utf8').startsWith('<!-- atlas:ai-brief=')) { try { fs.unlinkSync(abs); } catch { /* ignore */ } }
        }
      }
    } catch { /* ignore AI pack write failure */ }
  }

  const atlas = buildAtlasIndex(scan, analysis, cards, {
    mode, language: options.language || 'zh',
    dossiers: state.dossiers || null,
    workflows: (state.dossiers?.workflows?.length ? state.dossiers.workflows : analysis.workflows),
    planDocuments: state.planDocuments || [],
    pagesMeta: orderedPages,
    nav,
    concepts,
  });
  void pagesMetaList;

  fs.writeFileSync(paths.atlasFile, JSON.stringify(atlas, null, 2), 'utf8');

  // fileMeta for fast incremental checks
  const fileMeta = {};
  for (const f of scan.files) {
    let st;
    try { st = fs.statSync(path.join(root, f.path)); } catch { continue; }
    fileMeta[f.path] = { s: st.size, m: st.mtimeMs, h: f.hash, mod: analysis.fileToModule.get(f.path) || null };
  }

  const manifest = {
    version: ATLAS_VERSION,
    generatedAt: new Date().toISOString(),
    git: { head: scan.git?.head || null, branch: scan.git?.branch || null },
    language: options.language || 'zh',
    mode,
    outputDir,
    fileMeta,
    modules: analysis.modules.map((m) => ({ id: m.id, key: m.key, title: m.title })),
    pages: nextPagesMeta,
    nav,
  };
  fs.writeFileSync(paths.manifestFile, JSON.stringify(manifest, null, 2), 'utf8');
  void cardsToMarkdown;

  return { writtenPages, skippedUnchanged, preservedUserEdited, userEditedNeedsReview, atlas, manifest };
}

// Inject AI-generated markdown into an already-written wiki page between AI markers, preserving user edits if requested
export function applyAiSectionToPage(root, outputDir, pageId, aiMarkdown, pageTitle = null, aiSummaryForAtlas = null, moduleId = null, aiSignature = null) {
  const paths = outputPaths(root, outputDir);
  const manifest = readManifest(root, outputDir) || { pages: {} };
  const entry = manifest.pages[pageId];
  if (!entry) return false;
  const abs = path.join(paths.wikiDir, entry.file);
  if (!fs.existsSync(abs)) return false;
  const disk = fs.readFileSync(abs, 'utf8');
  const sIdx = disk.indexOf(AI_START), eIdx = disk.indexOf(AI_END);
  if (sIdx === -1 || eIdx === -1 || eIdx < sIdx) return false;
  const cleanMd = stripAiWrappers(aiMarkdown);
  const next = disk.slice(0, sIdx + AI_START.length) + '\n' + cleanMd + '\n' + disk.slice(eIdx);
  fs.writeFileSync(abs, next, 'utf8');
  const h = sha1Short(next);
  manifest.pages[pageId] = {
    ...entry, hash: h, generatedHash: h, userModified: false, aiEnhanced: true,
    aiText: cleanMd, aiSignature: aiSignature || null,
    updatedAt: new Date().toISOString(), title: pageTitle || entry.title,
  };
  manifest.mode = 'ai';
  fs.writeFileSync(manifest.manifestFile || paths.manifestFile, JSON.stringify(manifest, null, 2), 'utf8');

  // update atlas.json flags & aiSummary
  const atlas = readJson(paths.atlasFile, null);
  if (atlas) {
    atlas.mode = 'ai';
    const pm = (atlas.pages || []).find((p) => p.id === pageId);
    if (pm) pm.aiEnhanced = true;
    if (moduleId) {
      const mod = (atlas.modules || []).find((m) => m.id === moduleId);
      if (mod && aiSummaryForAtlas) mod.aiSummary = aiSummaryForAtlas;
    }
    fs.writeFileSync(paths.atlasFile, JSON.stringify(atlas, null, 2), 'utf8');
  }
  return true;
}

export function stripAiWrappers(text) {
  let s = String(text || '').trim();
  if (s.startsWith('```markdown')) s = s.replace(/^```markdown\s*/i, '').replace(/```\s*$/, '').trim();
  return s;
}
