// AI deep-writing pipeline over DSH's configured model via ctx.llm.stream().
// Phases: plan (optional LLM) -> gather dossier + source excerpts -> write per topic/module -> validate citations.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dossierToText } from './dossier.js';
import { normalizeLlmPlan, matchModulesForText } from './planner.js';

export async function callLlmText(llm, route, system, userPrompt, options = {}) {
  const { maxTokens = 4000, signal, temperature = 0.2, reasoningEffort, onPartial, onUsage } = options;
  const chunks = [];
  let finish = null;
  let lastEmit = 0;
  for await (const chunk of llm.stream({
    provider: route.provider,
    model: route.model,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: userPrompt }] }],
    maxTokens,
    temperature,
    ...(reasoningEffort ? { reasoningEffort } : {}),
    purpose: 'kordvane',
    ...(signal ? { signal } : {}),
  })) {
    if (chunk.type === 'text-delta') {
      chunks.push(chunk.text || '');
      if (onPartial && Date.now() - lastEmit > 600) { lastEmit = Date.now(); onPartial(chunks.join('')); }
    } else if (chunk.type === 'usage') {
      if (chunk.usage) onUsage?.(chunk.usage);
    } else if (chunk.type === 'finish') finish = chunk;
  }
  if (finish) {
    const kind = finish.reason?.kind || finish.kind;
    if (kind === 'error' || kind === 'aborted') {
      const f = finish.reason?.failure || finish.failure;
      throw new Error(kind === 'aborted' ? '生成已被取消' : `模型调用失败: ${f?.message || f?.code || JSON.stringify(f || 'unknown error')}`);
    }
  }
  const text = chunks.join('').trim();
  if (!text) throw new Error('模型返回了空内容');
  return text;
}

function buildAiSignature(systemPrompt, prompt, route, maxTokens) {
  return crypto.createHash('sha1')
    .update(String(systemPrompt || '')).update('\0')
    .update(String(prompt || '')).update('\0')
    .update(`${route?.provider || ''}/${route?.model || ''}/${Number(maxTokens) || 0}`)
    .digest('hex').slice(0, 20);
}

function mergeUsage(target, usage) {
  if (!usage || typeof usage !== 'object') return;
  for (const [key, value] of Object.entries(usage)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      target[key] = (Number(target[key]) || 0) + value;
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (!target[key] || typeof target[key] !== 'object' || Array.isArray(target[key])) target[key] = {};
      mergeUsage(target[key], value);
    }
  }
}

function readExcerpt(root, fileRel, maxChars = 3200) {
  try {
    const abs = path.resolve(root, fileRel);
    const full = fs.readFileSync(abs, 'utf8');
    if (full.length <= maxChars) return full;
    const head = full.slice(0, Math.floor(maxChars * 0.55));
    const midStart = Math.floor(full.length * 0.42);
    const mid = full.slice(midStart, midStart + Math.floor(maxChars * 0.3));
    const tail = full.slice(-Math.floor(maxChars * 0.15));
    return `${head}\n\n// ... [中段省略] ...\n\n${mid}\n\n// ... [尾部摘录] ...\n\n${tail}`;
  } catch { return ''; }
}

export function resolveLlmRoute(ctx, execAgent, options = {}) {
  if (options.provider && options.model) return { provider: options.provider, model: options.model, reasoningEffort: options.reasoningEffort };
  const cfgRoute = options.llmProvider && options.llmModel ? { provider: options.llmProvider, model: options.llmModel } : null;
  if (cfgRoute) return cfgRoute;
  try {
    const cur = execAgent?.model?.current?.();
    if (cur?.provider && cur?.model) return { provider: cur.provider, model: cur.model, reasoningEffort: cur.reasoningEffort };
  } catch { /* ignore */ }
  try {
    const sel = ctx.get('agentDefaultModel')?.currentSelection?.();
    if (sel?.provider && sel?.model) return { provider: sel.provider, model: sel.model, reasoningEffort: sel.reasoningEffort };
  } catch { /* ignore */ }
  return null;
}

function extractJsonFromText(text) {
  let s = String(text || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  for (const [open, close] of [['[', ']'], ['{', '}']]) {
    const a = s.indexOf(open), b = s.lastIndexOf(close);
    if (a >= 0 && b > a) {
      const cand = s.slice(a, b + 1).replace(/,\s*([\]}])/g, '$1');
      try { return JSON.parse(cand); } catch { /* try next */ }
    }
  }
  try { return JSON.parse(s.replace(/,\s*([\]}])/g, '$1')); } catch { return null; }
}

export async function planTopicsWithLlm(ctx, route, inventory, planConfig, analysis, zh = true, signal = null) {
  const llm = ctx.get('llm');
  if (!llm || !route) return [];
  const notes = (planConfig?.notes || []).map((n) => `- ${n.text}${n.author ? `（${n.author}）` : ''}`).join('\n');
  const system = zh
    ? '你是知识架构师。你根据仓库的模块/接口/实体/页面清单，规划一棵人类易读的语义化项目知识库目录树（章节 → 功能子页 → 可选更深入的子机制），绝不按代码目录机械拆分。只输出合法 JSON。'
    : 'You are a knowledge architect. Design a human-readable semantic wiki hierarchy (not a directory tree). Output only valid JSON.';
  const prompt = [
    zh ? '请基于下面的仓库代码事实清单，设计语义化层级知识树。' : 'Design a hierarchical semantic knowledge tree.',
    zh ? [
      '要求：',
      '1) 顶层为 4~7 个主题板块（例如：架构总览、核心业务功能、前端应用架构、数据与存储、认证与安全、工程与交付等，按项目实际情况选择），不要出现代码目录名 / 包名 / 文件名风格。',
      '2) 每个板块下按「业务能力 / 功能领域 / 架构专题」拆分 2~6 个子页面；对较复杂的功能领域可再深入一层（子机制、状态流转、数据模型、页面交互等），最多 3 层。',
      '3) 同级标题按人气/重要度排序；每个节点写 goal（该页要回答的问题/写作意图）与 hints（必须覆盖的要点、图表建议）；叶子页面才需要深入阐述，父节点页面是章节总览。',
      '4) 每个节点分配相关模块 id（必须来自清单中的 id，可多个；按相关度排序；父节点可选其代表性子模块）。',
      '5) 总节点数 12~30（含父节点），确保核心业务领域与跨领域机制都有覆盖；避免过细碎片化。',
      '6) 用户提供的 notes / template / 页面白名单，严格遵守（白名单存在时以它为基础组织）。',
    ].join('\n') : 'Rules: 4-7 top-level sections; 2-6 semantic children per section; optional third level; 12-30 nodes; assign real module ids; provide goal/hints.',
    notes ? `${zh ? '规划引导 notes' : 'Planning notes'}:\n${notes}` : '',
    planConfig?.template ? `template: ${planConfig.template}` : '',
    planConfig?.documents?.length ? `${zh ? '已有用户指定页面（必须作为基础）' : 'User documents'}: ${JSON.stringify(planConfig.documents)}` : '',
    zh ? '输出格式（严格 JSON 对象）：{"sections":[{"title":"章节名","goal":"...","hints":"...","modules":["模块id"],"children":[{"title":"子页面","goal":"...","hints":"...","modules":["模块id"],"children":[]}]}]}，不要任何额外说明文字。' : 'Output strictly: {"sections":[{"title","goal","hints","modules","children":[...]}]}',
    zh ? '=== 仓库清单 ===\n' : '=== Inventory ===\n',
    inventory.slice(0, 24000),
  ].filter(Boolean).join('\n\n');
  const text = await callLlmText(llm, route, system, prompt, { maxTokens: 3200, signal, temperature: 0.25 });
  const parsed = extractJsonFromText(text);
  const docs = normalizeLlmPlan(parsed, analysis);
  return docs;
}

function buildModuleExcerptContext(root, m, d, zh) {
  const zhMode = zh;
  const lines = [];
  const files = m.keyFiles || [];
  // Prefer controllers/services/entities for excerpt
  const roleOrder = (f) => {
    const dd = d?.controllers?.some((c) => c.file === f) ? 0 : d?.services?.some((s) => s.file === f) ? 1 : d?.entities?.some((e) => e.file === f) ? 2 : d?.repositories?.some((r) => r.file === f) ? 3 : 4;
    return dd;
  };
  const picked = [...files].sort((a, b) => roleOrder(a) - roleOrder(b)).slice(0, 4);
  let budget = 16000;
  for (const f of picked) {
    if (budget <= 0) break;
    const ex = readExcerpt(root, f, Math.min(4200, Math.max(1800, Math.floor(budget / Math.max(1, picked.length)))));
    if (!ex) continue;
    lines.push(`--- ${zhMode ? '源码摘录' : 'Source excerpt'}: ${f} ---\n${ex}`);
    budget -= ex.length;
  }
  return lines.join('\n\n');
}

function validateCitations(text, scan) {
  const invalid = [];
  const re = /`([A-Za-z0-9_@./\-\u4e00-\u9fa5]+\.[A-Za-z0-9]{1,8})(?:#L(\d+)(?:-L?(\d+))?)?`|\((?:`)?([A-Za-z0-9_@./\-\u4e00-\u9fa5]+\.[A-Za-z0-9]{1,8})(?:#L(\d+))?/g;
  void re;
  const refs = [];
  for (const mm of String(text || '').matchAll(/([A-Za-z0-9_@./\-\u4e00-\u9fa5]+\.[A-Za-z0-9]{1,8})#L(\d+)(?:-L?(\d+))?/g)) refs.push({ file: mm[1], line: Number(mm[2]), end: mm[3] ? Number(mm[3]) : null });
  for (const r of refs) {
    let f = r.file.replace(/^\.\//, '');
    let node = scan.fileMap?.get(f);
    if (!node) {
      // try suffix match
      const all = [...(scan.fileMap?.keys() || [])];
      const suffix = all.find((p) => p.endsWith('/' + f) || p === f);
      if (suffix) { f = suffix; node = scan.fileMap.get(f); }
    }
    if (!node) { if (invalid.length < 40) invalid.push(`未找到文件 ${r.file}`); continue; }
    if (r.line < 1 || r.line > node.lines + 1) invalid.push(`${f}#L${r.line} 超出文件行数（${node.lines}）`);
    if (r.end && r.end > node.lines + 1) invalid.push(`${f}#L${r.line}-L${r.end} 超出文件行数`);
  }
  return [...new Set(invalid)];
}

export async function enrichWithLlm(ctx, root, scan, analysis, options, hooks) {
  const { applyPage, onProgress, signal, isCancelled, dossiers, planDocuments = [] } = hooks;
  const llm = ctx.get('llm');
  if (!llm) throw new Error('当前环境未启用 LLM 服务，请使用「静态结构化」模式，或让会话内 Agent 通过 kordvane 工具撰写 Wiki。');
  const route = hooks.route || resolveLlmRoute(ctx, hooks.execAgent, options);
  if (!route) throw new Error('未找到可用的模型路由：请在 DSH 中先配置默认模型，或在生成面板中指定 provider 和 model。');

  const zh = (options.language || 'zh') !== 'en';
  const langName = zh ? '简体中文' : 'English';
  const instructions = [
    scan.wikiConfig?.instructions, options.planConfig?.instructions, options.instructions,
    (options.planConfig?.notes || []).map((n) => n.text).join('\n'),
  ].filter(Boolean).join('\n').trim();
  const maxTokens = Number(options.aiMaxTokens) || 6000;
  const concurrency = Math.max(1, Math.min(6, Number(options.aiConcurrency) || 2));
  const reuseAiCache = options.reuseAiCache !== false;

  const systemPrompt = [
    `你是一位顶级软件架构师与技术文档专家，正在为复杂代码仓库撰写 **Kordvane 级别** 的深度工程知识库（不是浅层的目录/文件清单式说明）。`,
    `写作语言：${langName}。`,
    `【深度要求（必须遵守）】`,
    `1. 读者是准备上手修改代码的工程师或 AI 编码 Agent。每篇文档必须做到"可据此定位与修改代码"：讲清核心类/方法/接口的真实职责、关键实现逻辑、字段与约束、调用关系与数据流、业务规则、事务/权限/失败路径、扩展点与易错点。`,
    `2. 严格禁止空泛模板句（例如"属于某层、包含N个文件、可独立阅读与测试"）。禁止脱离给定事实的猜测。`,
    `3. 每个关键论断附真实源码引用，格式为行内代码 \`相对路径#L行号\`（如 \`src/.../OrderService.java#L128\`）。文件、类、方法、接口路径、字段、枚举值必须来自给定的【代码事实与档案】或【源码摘录】，严禁编造。`,
    `4. 至少包含 1 个 Mermaid 图以表达结构/流程：可用 flowchart LR/TB、sequenceDiagram、stateDiagram-v2、erDiagram；节点 ID 只用英文字母数字下划线，中文标签放双引号内，不要用 click/style 复杂语法。图必须反映真实类/方法/状态。`,
    `5. 每个 Mermaid 图下方必须输出「**图表来源**」小节，以无序列表列出该图引用的真实源码位置，格式如 \`- 相对路径#L10-L58\` 或 \`- 相对路径:10-58\`。`,
    `6. 输出：直接输出 Markdown 正文，不要顶层的 \`# \` 标题（页面已有）；按功能/业务概念用 \`##\`、\`###\` 组织（语义化章节，不要按目录罗列文件）；善用表格列出接口、实体字段、方法职责。`,
    `7. 如用户提供了写作意图/引导/模板/页面白名单，优先依此组织内容。`,
    instructions ? `【用户引导与额外要求】\n${instructions}` : '',
  ].filter(Boolean).join('\n');

  // ------------------- task builders -------------------
  const tasks = [];
  const model = options.aiModel || route.model;
  const needOnly = options._aiOnly;

  const buildOverviewPrompt = () => {
    const modulesTop = analysis.modules.filter((m) => m.role !== 'root').slice(0, 24).map((m) => `- [${m.roleLabel}] ${m.title} (${m.fileCount}f, ${m.loc}行, 接口${m.endpoints.length}) 依赖:[${m.dependencies.slice(0, 5).join(', ')}] :: ${m.summary}`).join('\n');
    const domainDossiers = analysis.modules.filter((m) => m.role === 'domain').slice(0, 4).map((m) => {
      const dd = dossiers?.dossierByModule?.get(m.id);
      return dd ? dossierToText({ ...dd, services: dd.services.map((s) => ({ ...s, methods: s.methods.slice(0, 12) })), callChains: dd.callChains.slice(0, 3), frontendPages: [], frontendApiCalls: [], routes: [] }, zh).slice(0, 4500) : '';
    }).join('\n\n');
    const whitelist = [...new Set([...analysis.entryPoints.slice(0, 12).map((e) => e.file), ...analysis.topHubFiles.slice(0, 20).map((f) => f.path)])];
    return [
      `请撰写 Kordvane 首页之下的「项目深度概览」正文：让读者 5 分钟内建立全局心智模型。`,
      `建议结构：## 项目解决什么问题（结合 README 与业务实体/接口推断）、## 系统组成与技术架构要点（后端/前端/数据库/中间件，附 1 个 Mermaid 架构图）、## 核心业务领域与关键能力（每个领域：职责 + 入口接口 + 核心实体，附引用）、## 关键机制与技术特点（认证、工作流、事务、导出等真实存在的能力）、## 如何运行与上手（真实脚本/子项目命令）、## 新成员推荐阅读路线（先读哪些文件/模块，附路径）。`,
      `项目：${scan.pkg?.name}；描述：${scan.pkg?.description || '无'}；子项目：${JSON.stringify(scan.subProjects || [])}`,
      `技术栈：${(scan.techStack || []).slice(0, 50).map((t) => `${t.category}:${t.name}${t.version ? '@' + t.version : ''}`).join(', ')}`,
      `README 摘录（可能为空）：\n${(scan.readmeExcerpt || '').slice(0, 2400)}`,
      `脚本：${JSON.stringify(scan.scripts || {}).slice(0, 1200)}`,
      `入口文件：${analysis.entryPoints.slice(0, 18).map((e) => `${e.file} (${e.reason})`).join('; ')}`,
      `模块清单：\n${modulesTop}`,
      `代表性领域档案：\n${domainDossiers}`,
      `真实文件白名单（引用必须来自这里或档案中文件）：\n${whitelist.join(', ')}`,
    ].join('\n\n');
  };
  tasks.push({ kind: 'overview', pageId: '01-overview', label: zh ? '项目深度概览' : 'Project Overview', build: buildOverviewPrompt });

  // Architecture topic is handled by planned documents when available; only add standalone if no arch topic planned
  const hasArchTopic = planDocuments.some((d) => /架构|architecture|系统组成|模块协作/i.test(d.title) || /architecture/i.test(d.id || ''));
  if (!hasArchTopic) {
    tasks.push({
      kind: 'architecture', pageId: '02-architecture', label: zh ? '深度架构分析' : 'Deep Architecture',
      build: () => {
        const edges = analysis.edges.slice(0, 40).map((e) => `${analysis.moduleById.get(e.from)?.title || e.from} -> ${analysis.moduleById.get(e.to)?.title || e.to} (weight ${e.weight}${e.crossStack ? ', API' : ''})`).join('\n');
        return [
          `请撰写「架构深度解析」正文：重点解释架构风格、领域边界、模块协作与关键设计决策（页面下方已有静态依赖列表与 Mermaid 分层图）。`,
          `必须包含：## 架构风格与分层职责、## 核心子系统划分与边界、## 关键依赖流向与跨端交互（如前后端存在）、## 核心设计模式与抽象（结合真实类/注解/接口）、## 架构风险与演进建议（结合下方循环依赖/高扇入事实）。`,
          `循环依赖：${analysis.cycles.map((c) => c.map((x) => x.shortName).join(' <-> ')).join('; ') || '无'}`,
          `模块关系：\n${edges}`,
          `高被引核心文件：\n${analysis.topHubFiles.slice(0, 20).map((f) => `- ${f.path}（被引 ${f.fanIn}，${f.summary}）`).join('\n')}`,
          `可引用文件：\n${analysis.topHubFiles.slice(0, 26).map((f) => f.path).join(', ')}`,
        ].join('\n\n');
      },
    });
  }

  // Planned topics (leaf pages only written by AI; parent pages become automatic section hubs with child links)
  const parentDocIds = new Set(planDocuments.map((d) => d.parentId).filter(Boolean));
  const parentDocTitles = new Set(planDocuments.filter((d) => d.parentId).map((d) => d.parent).filter(Boolean));
  const isParentDoc = (d) => parentDocIds.has(d.id) || parentDocTitles.has(d.title);
  for (const doc of planDocuments) {
    if (isParentDoc(doc)) continue;
    tasks.push({
      kind: 'topic', pageId: doc.id, label: doc.title, doc,
      build: () => buildTopicPrompt(doc),
    });
  }

  // Deepen selected modules (skip modules whose primary topic is already planned)
  const primaryTopicModules = new Set(planDocuments.flatMap((d) => (d.moduleIds || []).slice(0, 1)));
  const maxModulesCfg = options.aiMaxModules !== undefined && options.aiMaxModules !== '' ? Number(options.aiMaxModules) : NaN;
  const maxModules = Number.isFinite(maxModulesCfg) && maxModulesCfg > 0 ? maxModulesCfg : 20;
  const modulePool = analysis.modules.filter((m) => m.role !== 'root' && m.role !== 'config' && !primaryTopicModules.has(m.id))
    .map((m) => ({ m, score: (m.importance || 0) + (m.role === 'domain' ? 50 : m.role === 'api' ? 25 : m.role === 'ui' ? 12 : 0) - (/packages|internal/.test(m.id) && m.role !== 'ui' ? 15 : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, maxModules).map((x) => x.m);
  const moduleTargets = modulePool;
  for (const m of moduleTargets) {
    tasks.push({
      kind: 'module', pageId: `modules/${m.id}`, moduleId: m.id, label: `${zh ? '模块深挖' : 'Module'}: ${m.title}`, m,
      build: () => buildModulePrompt(m),
    });
  }

  function buildTopicPrompt(doc) {
    const byId = analysis.moduleById;
    const mods = (doc.moduleIds || []).map((id) => byId.get(id)).filter(Boolean);
    const evidenceParts = [];
    const whitelist = [];
    for (const m of mods) {
      const dd = dossiers?.dossierByModule?.get(m.id);
      evidenceParts.push(`### 模块：${m.title}（${m.roleLabel}）`, m.summary, '');
      if (dd) {
        const compact = { ...dd, services: dd.services.map((s) => ({ ...s, methods: s.methods.slice(0, 24) })), callChains: dd.callChains.slice(0, 8), frontendPages: dd.frontendPages.slice(0, 16), frontendApiCalls: dd.frontendApiCalls.slice(0, 30), routes: dd.routes.slice(0, 16) };
        evidenceParts.push(dossierToText(compact, zh));
      }
      whitelist.push(...(m.keyFiles || []).slice(0, 10));
    }
    let facts = evidenceParts.join('\n').slice(0, 22000);
    // Code excerpts: pick representative files (controller/service/entity) across modules
    const excerptFiles = [];
    for (const m of mods) {
      const dd = dossiers?.dossierByModule?.get(m.id);
      const cand = [];
      if (dd?.controllers?.length) cand.push(dd.controllers[0].file);
      if (dd?.services?.length) cand.push(dd.services.sort((a, b) => b.methods.length - a.methods.length)[0].file);
      if (dd?.entities?.length) cand.push(dd.entities[0].file);
      const extra = m.keyFiles || [];
      excerptFiles.push(...[...new Set([...cand, ...extra.slice(0, 2)])].slice(0, 3));
    }
    const pickedFiles = [...new Set(excerptFiles)].filter((f) => scan.fileMap?.has(f)).slice(0, 5);
    let exBudget = 15000;
    const excerpts = [];
    for (const f of pickedFiles) {
      if (exBudget <= 0) break;
      const ex = readExcerpt(root, f, Math.min(3600, Math.max(1600, Math.floor(exBudget / pickedFiles.length))));
      if (!ex) continue;
      excerpts.push(`--- 源码摘录: ${f} ---\n${ex}`);
      exBudget -= ex.length;
    }
    return [
      `【写作任务】请撰写专题文档《${doc.title}》的深度正文。`,
      `【写作意图 goal】${doc.goal || ''}`,
      doc.hints ? `【必须覆盖的要点 hints】${doc.hints}` : '',
      doc.parent ? `（本篇属于上级页面《${doc.parent}》的子主题）` : '',
      `【内容深度标准】请写成工程师可直接据此理解与修改代码的文档：`,
      `- 从"背景/要解决的问题"切入，讲清真实业务规则与不变量；`,
      `- 逐层拆解关键实现：Controller/入口 → Service 核心方法 → Repository/实体/表 → 外部集成（只在事实存在时写）；方法要写出真实名称、参数/返回值含义与源码行号；`,
      `- 说明数据模型（表/字段/关系/枚举状态值）与状态流转/事务/权限边界；`,
      `- 至少 1 个 Mermaid 图，按本页主题选择最合适的图类型：业务领域页优先「真实调用链时序/领域内类协作图」，数据模型页用 erDiagram，前后端页用端到端时序图，架构页用分层/依赖流程图，工作流页可用状态流转或审批时序；图中每个节点/参与者必须来自本页档案中的真实类、方法、端点或实体，不能画通用占位图，不能与其他页面雷同，并在图下列出图表来源；配 1 个清单/对照表格；`,
      `- 最后给出"容易踩的坑/约束"与"如果要扩展功能应改哪些文件"。`,
      `- 不要照抄档案为表格流水账；要进行解释、串联和抽象，提炼设计意图与调用链。`,
      facts ? `【代码事实与档案（真实解析结果，引用请使用其中文件与行号）】\n${facts}` : '',
      excerpts.length ? `【真实源码摘录（仅供理解实现逻辑；引用时使用对应文件路径与行号）】\n${excerpts.join('\n\n')}` : '',
      whitelist.length ? `【可引用文件白名单】\n${[...new Set(whitelist)].slice(0, 60).join(', ')}` : '',
    ].filter(Boolean).join('\n\n');
  }

  function buildModulePrompt(m) {
    const dd = dossiers?.dossierByModule?.get(m.id);
    const byId = analysis.moduleById;
    const facts = dd ? dossierToText({ ...dd, services: dd.services.map((s) => ({ ...s, methods: s.methods.slice(0, 24) })), callChains: dd.callChains.slice(0, 6), frontendPages: dd.frontendPages.slice(0, 14), frontendApiCalls: dd.frontendApiCalls.slice(0, 22), routes: dd.routes.slice(0, 12) }, zh).slice(0, 16000) : '';
    const excerpts = buildModuleExcerptContext(root, m, dd, zh);
    return [
      `【写作任务】请为模块「${m.title}」（${m.roleLabel}，目录/包键：${m.key}，${m.fileCount} 个源文件，约 ${m.loc} 行）撰写深度 Wiki 正文。`,
      `【结构建议（可调整）】`,
      `## 模块定位与业务职责（解决什么问题、边界、与相邻模块的分工；如果该模块是工具/UI库，则说明其 API 与使用模式）`,
      `## 核心实现与关键类/方法（挑 5~10 个最重要的真实类/函数/组件，说明职责、关键逻辑、参数/返回值与源码行号；避免只列名字）`,
      `## 关键流程与调用链（选 1~3 条真实链路，逐步说明；附 Mermaid 时序图/流程图，引用每一步的真实方法）`,
      `## 数据模型与约束（实体/表/字段/枚举状态值/事务与权限，如有）`,
      `## 扩展指南与注意事项（要新增功能改哪些文件、遵循什么模式、潜在循环依赖/性能/事务风险）`,
      `【模块事实摘要】${m.summary}`,
      `下属依赖模块：${m.dependencies.slice(0, 10).map((d) => byId.get(d)?.title || d).join(', ') || '无'}`,
      `上游调用方模块（改动影响面）：${m.dependents.slice(0, 10).map((d) => byId.get(d)?.title || d).join(', ') || '无'}`,
      `外部依赖库：${m.externalDeps.slice(0, 12).map((d) => d.name).join(', ') || '无'}`,
      `模块内全部文件（前 80 个）：\n${m.files.slice(0, 80).join('\n')}`,
      facts ? `【结构化代码档案（由解析器从真实源码提取）】\n${facts}` : '',
      excerpts ? `【核心源码摘录】\n${excerpts}` : '',
      `【引用白名单（\`路径#L行号\` 必须来自以下文件）：\n${m.files.slice(0, 90).join(', ')}`,
    ].filter(Boolean).join('\n\n');
  }

  // ------------------- run with concurrency -------------------
  const activeTasks = needOnly ? tasks.filter((t) => needOnly.has(t.pageId)) : tasks;
  const total = activeTasks.length;
  let completed = 0, failedCount = 0;
  let cachedTasks = 0;
  const errors = [];
  const invalidCitations = [];
  const usage = {};
  let cursor = 0;
  onProgress?.({ phase: 'ai', completed: 0, total, currentItem: activeTasks[0]?.label, route });

  async function worker() {
    while (cursor < activeTasks.length) {
      if (signal?.aborted || isCancelled?.()) throw new Error('生成已被取消');
      const task = activeTasks[cursor++];
      onProgress?.({ phase: 'ai', completed, total, currentItem: task.label, route });
      try {
        const prompt = task.build();
        const signature = buildAiSignature(systemPrompt, prompt, route, maxTokens);
        if (reuseAiCache && hooks.isAiFresh?.(task.pageId, signature)) {
          cachedTasks++;
          completed++;
          onProgress?.({ phase: 'ai', completed, total, currentItem: `${task.label}${zh ? '（缓存复用）' : ' (cached)'}` });
          continue;
        }
        const text = await callLlmText(llm, route, systemPrompt, prompt, {
          maxTokens, signal, temperature: 0.25,
          onPartial: (partial) => onProgress?.({ phase: 'ai-streaming', completed, total, currentItem: task.label, preview: partial.slice(-300) }),
          onUsage: (u) => mergeUsage(usage, u),
        });
        if (signal?.aborted || isCancelled?.()) throw new Error('生成已被取消');
        const bad = validateCitations(text, scan);
        if (bad.length) { invalidCitations.push(...bad.slice(0, 5).map((b) => `${task.label}: ${b}`)); }
        const summary = task.kind === 'module' ? mSummaryLine(text) : null;
        applyPage(task.pageId, text, summary, task.moduleId || null, signature);
        completed++;
        onProgress?.({ phase: 'ai', completed, total, currentItem: task.label });
      } catch (err) {
        if (signal?.aborted || isCancelled?.()) throw err;
        failedCount++; completed++;
        errors.push(`${task.label}: ${err instanceof Error ? err.message : String(err)}`);
        onProgress?.({ phase: 'ai', completed, total, currentItem: `${task.label}（${zh ? '失败已跳过' : 'failed, skipped'}）` });
      }
    }
  }

  const pool = Array.from({ length: Math.min(concurrency, Math.max(1, activeTasks.length)) }, () => worker());
  await Promise.all(pool);
  return {
    totalTasks: total, failedCount, errors, completedModules: moduleTargets.length,
    invalidCitations: [...new Set(invalidCitations)].slice(0, 30), topics: planDocuments.length, model,
    cachedTasks, usage,
  };
}

function mSummaryLine(md) {
  const clean = String(md || '').replace(/```[\s\S]*?```/g, '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).slice(0, 2).join(' ');
  return clean.slice(0, 220);
}
