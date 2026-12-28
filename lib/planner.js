// Kordvane knowledge planning: wiki_plan.yaml parsing, deterministic topic planning,
// module matching by intent, inventory summary for LLM planning, plan persistence.

import fs from 'node:fs';
import path from 'node:path';
import { outputPaths, stripAiWrappers } from './writer.js';
import { dossierToText } from './dossier.js';

const DOMAIN_HINTS = [
  ['entrust', '委托 委托单'], ['contract', '合同 合同模板 验收 '], ['settlement', '结算 结算单'], ['acceptance', '验收 验收单'],
  ['pricing', '定价 报价 计价'], ['external', '外协 外协单位 询价 外部供应商 供应商'], ['internal', '内部 本部 内部加工'],
  ['workflow', '工作流 流程 审批 流程引擎 流程定义 节点 待办'], ['workflowops', '流程运维 流程治理 转办 交接 事故'],
  ['organization', '组织 用户 角色 权限 部门 人员'], ['security', '安全 认证 登录 权限 鉴权 SSO 企业微信 jwt'],
  ['attachment', '附件 文件 上传 存储'], ['notification', '通知 消息 提醒'], ['audit', '审计 日志 操作日志'],
  ['backup', '备份 恢复 数据库'], ['common', '公共 通用 导入 导出 Excel 分页 查询'], ['unitprice', '单价 一式单价'],
  ['api', '前端接口 API 请求封装'], ['router', '路由 路由守卫 导航'], ['store', '状态管理 全局状态 Pinia'],
  ['views/entrust', '委托单 页面 委托管理 委托收取'], ['views/settlement', '结算 页面'], ['views/busdoc', '单据查询 业务单据 台账'],
  ['views/workflow', '工作流 流程 页面'], ['views/people', '人员 组织 角色 管理页面'], ['views/system', '系统管理 日志 备份'],
  ['views/outsource', '外协 外包 管理'], ['details', '详情 详情页 抽屉 移动端详情'], ['components', '公共组件 组件'],
  ['order', '订单 订单系统 下单'], ['payment', '支付 支付系统 收款 付款'], ['product', '商品 产品 商品管理'],
  ['inventory', '库存 存货 仓储'], ['cart', '购物车'], ['user', '用户 用户管理 会员'], ['auth', '认证 登录 鉴权 授权'],
  ['message', '消息 通知 站内信'], ['file', '文件 附件'], ['report', '报表 统计 分析'], ['task', '任务 定时任务'],
  ['gateway', '网关 路由转发'], ['bill', '账单 费用'], ['customer', '客户 顾客'], ['shop', '商城 店铺'],
];

export function parseWikiPlanYaml(text) {
  const out = { version: 1, template: '', notes: [], documents: [], cardNotes: [], include: [], exclude: [], instructions: '', language: undefined };
  // Accept the new `kordvane:` section; legacy configs using `repowiki:` still parse.
  const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/^(\s*)repowiki(\s*:)/, '$1kordvane$2'));
  let section = '';
  let listKey = '';
  let curItem = null;
  let i = 0;
  const flushItem = () => {
    if (!curItem) return;
    if (section === 'knowledgecard') out.cardNotes.push(curItem);
    else if (section === 'kordvane' && listKey === 'documents') out.documents.push(curItem);
    else out.notes.push(curItem);
    curItem = null;
  };
  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.replace(/\r$/, '');
    if (!line.trim() || line.trim().startsWith('#')) { i++; continue; }
    const indent = line.length - line.trimStart().length;
    const t = line.trim();
    if (indent === 0) {
      flushItem();
      const kv = t.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
      if (kv) {
        section = kv[1];
        const val = kv[2].trim();
        if (section === 'version') out.version = Number(val) || 1;
        else if (section === 'language') out.language = val.replace(/['"]/g, '');
        else if (section === 'instructions') {
          const block = [];
          let j = i + 1;
          while (j < lines.length && (/^\s/.test(lines[j]) || !lines[j].trim())) { block.push(lines[j].replace(/^\s{2}/, '')); j++; }
          out.instructions = block.join('\n').trim();
          i = j; listKey = ''; continue;
        } else if (section === 'ignore') {
          const block = [];
          let j = i + 1;
          while (j < lines.length && /^\s+-\s+/.test(lines[j])) { block.push(lines[j].replace(/^\s+-\s+/, '').trim().replace(/^['"]|['"]$/g, '')); j++; }
          out.ignore = block; i = j; listKey = ''; continue;
        } else listKey = section === 'kordvane' || section === 'knowledgecard' || section === 'scope' ? '' : '';
      }
      i++; continue;
    }
    // inside sections
    const kv2 = t.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (kv2 && !t.startsWith('- ')) {
      const key = kv2[1]; let val = kv2[2].trim();
      if (section === 'kordvane') {
        if (key === 'template') out.template = val.replace(/['"]/g, '');
        else if (key === 'notes' || key === 'documents') { flushItem(); listKey = key; }
        else if (curItem && ['title', 'goal', 'parent', 'hints', 'text', 'author'].includes(key)) curItem[key] = val.replace(/^['"`]|['"`]$/g, '');
      } else if (section === 'knowledgecard') {
        if (key === 'notes') {
          const block = []; let j = i + 1;
          while (j < lines.length && (!lines[j].trim() || /^\s+/.test(lines[j])) && !/^\S/.test(lines[j])) {
            const tt = lines[j].trim();
            if (tt.startsWith('- ')) {
              const rest = tt.slice(2).trim();
              const mm = rest.match(/^([A-Za-z_]+)\s*:\s*(.*)$/);
              if (mm) {
                const item = { text: '', author: '' };
                item[mm[1]] = mm[2].trim().replace(/^['"`]|['"`]$/g, '');
                out.cardNotes.push(item);
              } else {
                const txt = rest.replace(/^['"]|['"]$/g, '');
                if (txt) out.cardNotes.push({ text: txt, author: '' });
              }
            } else if (tt && !tt.startsWith('-')) {
              const m2 = tt.match(/^(text|author)\s*:\s*(.*)$/);
              if (m2 && out.cardNotes.length) out.cardNotes[out.cardNotes.length - 1][m2[1]] = m2[2].replace(/^['"]|['"]$/g, '');
            }
            j++;
          }
          i = j; continue;
        }
      } else if (section === 'scope') {
        if (key === 'include') {
          let j = i + 1;
          while (j < lines.length && /^\s+-\s+/.test(lines[j])) { out.include.push(lines[j].replace(/^\s+-\s+/, '').trim().replace(/^['"]|['"]$/g, '')); j++; }
          i = j; continue;
        }
        if (key === 'exclude') {
          let j = i + 1;
          while (j < lines.length && /^\s+-\s+/.test(lines[j])) { out.exclude.push(lines[j].replace(/^\s+-\s+/, '').trim().replace(/^['"]|['"]$/g, '')); j++; }
          i = j; continue;
        }
      }
      i++; continue;
    }
    if (t.startsWith('- ')) {
      // list item start
      const rest = t.slice(2).trim();
      if (section === 'kordvane' && listKey === 'documents') {
        flushItem();
        if (rest.includes(':')) {
          const m2 = rest.match(/^([A-Za-z_]+)\s*:\s*(.*)$/);
          curItem = { title: '', goal: '', parent: '', hints: '' };
          if (m2) curItem[m2[1]] = m2[2].trim().replace(/^['"`]|['"`]$/g, '');
        } else curItem = { title: rest.replace(/^['"`]|['"`]$/g, ''), goal: '', parent: '', hints: '' };
      } else if (section === 'kordvane' && listKey === 'notes') {
        flushItem();
        if (rest.includes(':')) {
          const m2 = rest.match(/^([A-Za-z_]+)\s*:\s*(.*)$/);
          curItem = { text: '', author: '' };
          if (m2) curItem[m2[1]] = m2[2].trim().replace(/^['"`]|['"`]$/g, '');
        } else if (rest) curItem = { text: rest.replace(/^['"`]|['"`]$/g, ''), author: '' };
      }
      i++; continue;
    }
    if (curItem && section === 'kordvane') {
      const m3 = t.match(/^([A-Za-z_]+)\s*:\s*(.*)$/);
      if (m3 && ['title', 'goal', 'parent', 'hints', 'text', 'author'].includes(m3[1])) {
        curItem[m3[1]] = m3[2].trim().replace(/^['"`]|['"`]$/g, '');
      }
    }
    i++;
  }
  flushItem();
  out.documents = out.documents.filter((d) => d && d.title);
  return out;
}

export function loadPlanConfig(root, outputDir = '.kordvane') {
  const candidates = [
    path.join(root, outputDir, 'wiki_plan.yaml'),
    path.join(root, outputDir, 'kordvane.yaml'),
    path.join(root, 'kordvane.yaml'),
    path.join(root, outputDir, 'repowiki.yaml'),
    path.join(root, 'repowiki.yaml'),
  ];
  let merged = { version: 1, template: '', notes: [], documents: [], cardNotes: [], include: [], exclude: [], instructions: '', language: undefined, ignore: [], source: null };
  for (const p of candidates) {
    let text = '';
    try { text = fs.readFileSync(p, 'utf8'); } catch { continue; }
    if (!text.trim()) continue;
    const parsed = parseWikiPlanYaml(text);
    if (parsed.template) merged.template = parsed.template;
    if (parsed.notes.length) merged.notes.push(...parsed.notes);
    if (parsed.cardNotes.length) merged.cardNotes.push(...parsed.cardNotes);
    if (parsed.documents.length) merged.documents = parsed.documents;
    if (parsed.include.length) merged.include.push(...parsed.include);
    if (parsed.exclude.length) merged.exclude.push(...parsed.exclude);
    if (parsed.ignore?.length) merged.ignore.push(...parsed.ignore);
    if (parsed.instructions) merged.instructions = [merged.instructions, parsed.instructions].filter(Boolean).join('\n').trim();
    if (parsed.language) merged.language = parsed.language;
    if (!merged.source) merged.source = path.relative(root, p).replace(/\\/g, '/');
  }
  return merged;
}

export const PLAN_VERSION = 2;

export function planConfigSignature(cfg) {
  if (!cfg) return '';
  return JSON.stringify({
    v: PLAN_VERSION,
    t: cfg.template || '',
    n: (cfg.notes || []).map((n) => n.text),
    d: (cfg.documents || []).map((d) => [d.title, d.goal || '', d.parent || '', d.hints || '']),
    inc: cfg.include || [], exc: cfg.exclude || [], i: cfg.instructions || '', l: cfg.language || '',
  });
}

function normText(s) { return String(s || '').toLowerCase(); }

export function matchModulesForText(text, analysis, limit = 8) {
  const q = normText(text);
  if (!q.trim()) return analysis.modules.slice(0, limit).map((m) => m.id);
  const scored = [];
  for (const m of analysis.modules) {
    if (m.role === 'root') continue;
    let score = 0;
    const hay = normText([m.id, m.key, m.title, m.shortName, m.summary, (m.exports || []).slice(0, 20).map((e) => e.name).join(' ')].join(' '));
    const words = q.match(/[a-z][a-z0-9-]{2,}|[\u4e00-\u9fa5]{2,}/g) || [];
    for (const w of new Set(words)) {
      if (w.length < 2) continue;
      if (hay.includes(w)) score += w.length >= 3 ? 3 : 1;
    }
    for (const [key, terms] of DOMAIN_HINTS) {
      const moduleKeyMatches = m.id.includes(key) || m.key.includes(key) || m.id.includes(key.replace('/', '-'));
      if (!moduleKeyMatches) continue;
      for (const term of terms.split(/\s+/).filter(Boolean)) {
        if (q.includes(term)) score += term.length >= 3 ? 6 : 3;
      }
    }
    if (m.role === 'domain') score += 1.5;
    if (score > 0) scored.push({ id: m.id, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, limit).map((x) => x.id);
  // fallback to top importance when nothing matched
  if (!top.length) return analysis.modules.filter((m) => m.role !== 'root').slice(0, limit).map((m) => m.id);
  return top;
}

export function docIdFromTitle(title, index = 0) {
  const slug = String(title || '').replace(/[^A-Za-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `topics/${slug || 'topic'}-${index + 1}`;
}

function semanticLabel(m) {
  const t = String(m.title || m.shortName || m.id);
  const mm = t.match(/[·-]\s*([^（(]+?)\s*[（(]/);
  if (mm) return mm[1].trim();
  return t.replace(/^后端\s+|^前端\s+/, '').trim();
}

function isFrontendModule(m) {
  const k = `${m.key || ''} ${m.id || ''}`;
  if (/:java:/.test(k) || /backend\//.test(k)) return false;
  return /frontend|apps[\/-]|packages[\/-]|views\/|details|components|ui-kit|shadcn|common-ui|effects[\/-]|(^|[\/-])api([\/-]|$)|store|router|layouts/.test(k);
}

export function finalizePlanDocuments(docs, analysis) {
  const list = (docs || []).filter((d) => d && d.title);
  const used = new Set();
  list.forEach((d, idx) => {
    let id = d.id || docIdFromTitle(d.title, idx);
    let base = id, n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    d.id = id;
    d.order = idx;
  });
  const byId = new Map(list.map((d) => [d.id, d]));
  const byTitle = new Map(list.map((d) => [d.title, d]));
  for (const d of list) {
    let pid = d.parentId && byId.has(d.parentId) ? d.parentId : null;
    if (!pid && d.parent) {
      const pt = String(d.parent);
      if (byId.has(pt)) pid = pt;
      else if (byTitle.has(pt)) pid = byTitle.get(pt).id;
    }
    if (pid === d.id) pid = null;
    d.parentId = pid || null;
    d.parent = pid ? byId.get(pid).title : '';
  }
  for (const d of list) {
    let depth = 0, cur = d, guard = 0;
    while (cur.parentId && byId.has(cur.parentId) && guard++ < 10) { depth++; cur = byId.get(cur.parentId); }
    d.depth = depth;
  }
  void analysis;
  return list;
}

export function autoPlanDocuments(analysis, dossiers, planConfig, zh = true) {
  const docs = [];
  // white list from wiki_plan.yaml (supports parent hierarchy)
  if (planConfig?.documents?.length) {
    planConfig.documents.forEach((d) => {
      const title = d.title;
      const goal = d.goal || (zh ? `深入说明「${title}」相关的实现机制、关键代码与注意事项。` : `Deep dive: ${title}`);
      const textForMatch = [d.title, d.goal, d.hints].filter(Boolean).join(' ');
      const moduleIds = matchModulesForText(textForMatch, analysis, 7);
      docs.push({ title, goal, parent: d.parent || '', hints: d.hints || '', moduleIds, origin: 'wiki_plan' });
    });
    return finalizePlanDocuments(docs, analysis);
  }
  const zhT = (a, b) => (zh ? a : b);
  const byId = analysis.moduleById;
  const domainModules = analysis.modules.filter((m) => m.role === 'domain').sort((a, b) => b.importance - a.importance);
  // Small apps / monorepos often have no Java-style domain modules. Fall back to
  // the most important non-root modules so planned topics still carry evidence.
  const domains = domainModules.length
    ? domainModules
    : analysis.modules.filter((m) => m.role !== 'root' && m.role !== 'config').sort((a, b) => b.importance - a.importance).slice(0, 6);
  const frontMods = analysis.modules.filter(isFrontendModule);
  const frontViews = frontMods.filter((m) => m.role === 'ui' || /:views\/|:details|:components|:layouts/.test(m.id)).sort((a, b) => b.importance - a.importance).slice(0, 6);
  const frontApi = frontMods.filter((m) => m.role === 'api' || (m.frontendCalls || []).length > 0).slice(0, 4);
  const frontState = frontMods.filter((m) => m.role === 'state' || /:store|:router|:config/.test(m.id)).slice(0, 5);
  const frontLibs = frontMods.filter((m) => /packages|ui-kit|shadcn|common-ui|effects-|form-ui|popup-ui|menu-ui/.test(m.id)).sort((a, b) => b.importance - a.importance).slice(0, 8);
  const allFront = [...new Set([...frontViews, ...frontApi, ...frontState, ...frontLibs])];

  // ===== Section 1: 架构总览 =====
  const archSection = zhT('架构总览', 'Architecture Overview');
  const archChildren = [];
  archChildren.push({
    title: zhT('系统架构与模块协作机制', 'System Architecture & Module Collaboration'),
    goal: zhT('从全局讲清系统由哪些子系统/领域组成、前后端如何交互、关键依赖流向、分层与设计模式、技术选型动机。', 'Explain overall architecture and module collaboration.'),
    hints: zhT('用 Mermaid 架构/流程图展示分层与领域边界；引用真实模块、类与行号；解释为什么这样依赖；在每张图下列出图表来源。', ''),
    moduleIds: [...new Set([...domains.slice(0, 8).map((m) => m.id), ...frontApi.map((m) => m.id)])].slice(0, 10),
    origin: 'auto-plan',
  });
  if (frontApi.length && (dossiers?.allChains?.length || frontApi.some((m) => (m.frontendCalls || []).length))) {
    archChildren.push({
      title: zhT('前后端交互与 API 客户端架构', 'Frontend–Backend Integration & API Clients'),
      goal: zhT('梳理前端页面/路由如何通过 API 封装调用后端 Spring 接口，展示端到端链路与字段契约。', 'End-to-end frontend-backend API flow.'),
      hints: zhT('列出页面 → 前端 API 函数 → HTTP 方法/路径 → 后端 Controller → Service 的真实映射，并挑 2~3 条关键链路画时序图。', ''),
      moduleIds: [...new Set([...frontApi, ...frontViews.slice(0, 3)].map((m) => m.id))],
      origin: 'auto-plan',
    });
  }
  const secMod = domains.find((m) => /security/.test(m.key || m.id));
  if (secMod) archChildren.push({
    title: zhT('认证、授权与安全架构', 'Authentication, Authorization & Security'),
    goal: zhT('说明登录认证（含第三方 SSO/企业微信等）、权限模型、接口鉴权与安全约束。', 'AuthN/AuthZ architecture and guardrails.'),
    hints: zhT('结合 Controller 上的权限注解/过滤器/拦截器与用户-角色-组织模型说明，给出认证流程 Mermaid 图。', ''),
    moduleIds: [secMod.id, ...secMod.dependencies.filter((id) => byId.has(id)).slice(0, 3)],
    origin: 'auto-plan',
  });
  const wfMod = domains.find((m) => /workflow\b|java:workflow$/.test(m.key || m.id));
  if (wfMod) {
    const wfConfig = domains.find((m) => /workflow\/config/.test(m.key || m.id));
    archChildren.push({
      title: zhT('工作流引擎与审批状态流转', 'Workflow Engine & Approval State Machine'),
      goal: zhT('解析工作流定义、运行时、节点动作、待办与状态机/流程变量的实现。', 'Workflow engine and approval state machine.'),
      hints: zhT('说明流程定义如何存储、任务如何分配、业务动作如何回调，给出状态/动作枚举、状态图与典型审批链路。', ''),
      moduleIds: [wfMod.id, ...(wfConfig ? [wfConfig.id] : []), ...wfMod.dependencies.filter((id) => byId.has(id)).slice(0, 3)],
      origin: 'auto-plan',
    });
  }
  const dataMods = domains.filter((m) => (dossiers?.dossierByModule?.get(m.id)?.entities?.length || 0) >= 2)
    .sort((a, b) => (dossiers.dossierByModule.get(b.id)?.entities?.length || 0) - (dossiers.dossierByModule.get(a.id)?.entities?.length || 0)).slice(0, 4);
  if (dataMods.length) archChildren.push({
    title: zhT('核心数据模型与实体关系', 'Core Data Model & Entity Relationships'),
    goal: zhT('汇总核心业务实体、表结构、关键字段约束与实体间关联，解释数据如何支撑业务流程。', 'Core entities, tables and relationships.'),
    hints: zhT('使用 Mermaid erDiagram 呈现核心实体关系，并解释状态字段、业务主键、乐观锁与数据一致性设计。', ''),
    moduleIds: dataMods.map((m) => m.id),
    origin: 'auto-plan',
  });
  docs.push({
    title: archSection,
    goal: zhT('系统整体架构、分层职责、领域边界与关键技术决策。', 'Overall architecture, layers, boundaries and key decisions.'),
    hints: zhT('本章节为架构总览，子页面分别深入各架构专题。', ''),
    moduleIds: [...new Set(archChildren.flatMap((c) => c.moduleIds))].slice(0, 12),
    origin: 'auto-plan',
  });
  for (const c of archChildren) docs.push({ ...c, parent: archSection });

  // ===== Section 2: 核心业务功能 =====
  const bizDomains = domains.slice(0, 18);
  if (bizDomains.length) {
    const bizSection = zhT('核心业务功能', 'Core Business Functions');
    docs.push({
      title: bizSection,
      goal: zhT('按业务能力组织的功能模块地图：每个领域负责什么业务、对应哪些接口与数据。', 'Business capability map.'),
      hints: zhT('本章节汇总各业务领域；子页面逐领域深入接口、业务规则、数据模型与调用链。', ''),
      moduleIds: bizDomains.slice(0, 12).map((m) => m.id),
      origin: 'auto-plan',
    });
    for (const m of bizDomains) {
      const d = dossiers?.dossierByModule?.get(m.id);
      const epN = d ? d.controllers.reduce((s, c) => s + c.endpoints.length, 0) : 0;
      const entityN = d?.entities?.length || 0;
      const label = semanticLabel(m);
      docs.push({
        title: zhT(`${label}模块`, `${m.title}`),
        parent: bizSection,
        goal: zhT(`深入剖析「${label}」业务领域：领域模型、核心接口、业务规则、状态流转与数据实体${entityN ? `（${entityN} 个实体）` : ''}${epN ? `，覆盖 ${epN} 个接口` : ''}。`, `Deep dive into ${label}.`),
        hints: zhT('必须包含：核心实体与字段约束、典型业务流程逐步说明（带方法级代码引用）、状态/枚举取值含义、事务与权限边界、扩展/修改指南；配 Mermaid 时序图或状态图，并在图下列出图表来源。', ''),
        moduleIds: [m.id, ...m.dependencies.filter((id) => byId.has(id)).slice(0, 3)],
        origin: 'auto-plan',
      });
    }
  }

  // ===== Section 3: 前端应用架构 =====
  if (allFront.length) {
    const frontSection = zhT('前端应用架构', 'Frontend Application Architecture');
    docs.push({
      title: frontSection,
      goal: zhT('前端应用的分层结构：页面与组件、API 客户端、状态管理、路由与基础 UI 库。', 'Frontend application layering.'),
      hints: zhT('本章节汇总前端架构；子页面分别深入。', ''),
      moduleIds: allFront.slice(0, 10).map((m) => m.id),
      origin: 'auto-plan',
    });
    if (frontViews.length) docs.push({ title: zhT('页面、视图与交互组件', 'Pages, Views & Interactive Components'), parent: frontSection, goal: zhT('说明业务页面如何组织、详情/编辑交互如何实现、组件如何复用与通信。', 'Pages and interactive components.'), hints: zhT('结合真实 .vue 文件、路由、props/emits 与调用的 API 说明。', ''), moduleIds: frontViews.map((m) => m.id), origin: 'auto-plan' });
    if (frontApi.length) docs.push({ title: zhT('API 客户端层与接口封装', 'API Client Layer'), parent: frontSection, goal: zhT('说明前端 HTTP 封装、请求拦截、错误处理与 API 函数到后端接口的映射。', 'API client layer and mapping.'), hints: zhT('列出 API 函数 → 方法/路径 → 后端 Controller 的映射表。', ''), moduleIds: frontApi.map((m) => m.id), origin: 'auto-plan' });
    if (frontState.length) docs.push({ title: zhT('状态管理与路由守卫', 'State Management & Routing'), parent: frontSection, goal: zhT('说明全局状态（Pinia store）与路由/权限守卫的实现。', 'State management and routing guards.'), hints: zhT('结合 store 模块、路由配置与权限逻辑说明。', ''), moduleIds: frontState.map((m) => m.id), origin: 'auto-plan' });
    if (frontLibs.length) docs.push({ title: zhT('UI 组件库与基础能力', 'UI Component Library & Foundations'), parent: frontSection, goal: zhT('说明前端基础 UI 组件库、布局、请求/工具库的结构与使用模式。', 'UI component library and foundations.'), hints: zhT('按类别介绍核心组件/工具包及其 API。', ''), moduleIds: frontLibs.map((m) => m.id), origin: 'auto-plan' });
  }
  return finalizePlanDocuments(docs, analysis);
}

export function attachEvidence(docs, analysis, dossiers, zh = true, maxCharsPerDoc = 14000) {
  for (const doc of docs) {
    const byId = analysis.moduleById;
    const lines = [];
    const srcFiles = [];
    for (const mid of doc.moduleIds || []) {
      const m = byId.get(mid);
      if (!m) continue;
      const dd = dossiers?.dossierByModule?.get(mid);
      srcFiles.push(...(m.keyFiles || []).slice(0, 8));
      lines.push(`### ${m.title}（${m.roleLabel}，目录/键：${m.key}，${m.fileCount} 文件）`, '', m.summary, '');
      if (dd) {
        const compact = { ...dd, callChains: (dd.callChains || []).slice(0, 6), services: (dd.services || []).map((s) => ({ ...s, methods: s.methods.slice(0, 18) })), frontendPages: dd.frontendPages.slice(0, 12), frontendApiCalls: dd.frontendApiCalls.slice(0, 20), routes: dd.routes.slice(0, 12) };
        lines.push(dossierToText(compact, zh), '');
      }
    }
    let text = lines.join('\n').trim();
    if (text.length > maxCharsPerDoc) text = text.slice(0, maxCharsPerDoc) + '\n\n…（证据摘要已截断，完整内容见 .kordvane/dossiers.json 或使用 kordvane 工具查询）';
    doc.evidence = text || '（未匹配到相关模块）';
    doc.sourceFiles = [...new Set(srcFiles)];
  }
  return docs;
}

export function buildInventory(scan, analysis, dossiers, planConfig, zh = true) {
  const byId = analysis.moduleById;
  const lines = [];
  lines.push(zh ? `# 项目：${scan.pkg?.name || scan.root.split(/[\\/]/).pop()}` : `# Project: ${scan.pkg?.name || ''}`);
  lines.push((scan.techStack || []).map((t) => `${t.name}${t.version ? '@' + t.version : ''}`).join(', ').slice(0, 900));
  lines.push(`子项目: ${(scan.subProjects || []).map((s) => `${s.name}(${s.type}:${s.dir})`).join('; ')}`);
  lines.push(zh ? '\n## 模块清单（领域/分层）' : '\n## Modules');
  for (const m of analysis.modules.filter((x) => x.role !== 'root' && x.role !== 'config').slice(0, 60)) {
    const d = dossiers?.dossierByModule?.get(m.id);
    const epN = d ? d.controllers.reduce((s, c) => s + c.endpoints.length, 0) : m.endpoints.length;
    const ctrlNames = d ? d.controllers.map((c) => `${c.name}:${c.endpoints.slice(0, 3).map((e) => `${e.method} ${e.path}`).join('|')}`).slice(0, 3).join(',') : '';
    const entNames = d ? d.entities.map((e) => e.name + (e.table ? `:${e.table}` : '')).slice(0, 4).join(',') : '';
    const pgNames = d ? d.frontendPages.map((p) => `${p.title || p.name}(${p.route || p.file.split('/').pop()})`).slice(0, 5).join(',') : '';
    lines.push(`- [${m.role}] ${m.title} (id=${m.id}, ${m.fileCount}f, ${m.loc}行, 接口${epN}, 实体${d?.entities?.length || 0}) 依赖:${m.dependencies.slice(0, 4).join(',')} :: ${m.summary.slice(0, 120)}${ctrlNames ? ` | 控制器:${ctrlNames}` : ''}${entNames ? ` | 实体:${entNames}` : ''}${pgNames ? ` | 页面:${pgNames}` : ''}`);
  }
  if (planConfig?.notes?.length) lines.push('\n## 规划引导 notes', ...planConfig.notes.map((n) => `- ${n.text}${n.author ? ` (${n.author})` : ''}`));
  if (planConfig?.template) lines.push(`template: ${planConfig.template}`);
  return lines.join('\n');
}

export function readSavedPlan(root, outputDir) {
  try { return JSON.parse(fs.readFileSync(path.join(outputPaths(root, outputDir).base, 'plan.json'), 'utf8')); } catch { return null; }
}

export function savePlan(root, outputDir, plan) {
  try {
    const p = path.join(outputPaths(root, outputDir).base, 'plan.json');
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(plan, null, 2), 'utf8');
  } catch { /* ignore */ }
}

export function normalizeLlmPlan(raw, analysis) {
  const out = [];
  const walk = (node, parentTitle, depth) => {
    if (!node || typeof node !== 'object' || !node.title || out.length >= 45 || depth > 3) return;
    const title = String(node.title).slice(0, 80);
    let moduleIds = Array.isArray(node.modules) ? node.modules.filter((x) => analysis.moduleById.has(x)) : [];
    if (!moduleIds.length && Array.isArray(node.moduleIds)) moduleIds = node.moduleIds.filter((x) => analysis.moduleById.has(x));
    if (!moduleIds.length) moduleIds = matchModulesForText([title, node.goal, node.hints].filter(Boolean).join(' '), analysis, 7);
    const parent = parentTitle || (node.parent ? String(node.parent).slice(0, 80) : '');
    out.push({
      title,
      goal: String(node.goal || '').slice(0, 300) || `深入解析：${title}`,
      parent,
      hints: String(node.hints || '').slice(0, 400),
      moduleIds: [...new Set(moduleIds)].slice(0, 8),
      origin: 'llm-plan',
    });
    for (const ch of Array.isArray(node.children) ? node.children : []) walk(ch, title, depth + 1);
  };
  const roots = Array.isArray(raw?.sections) ? raw.sections
    : Array.isArray(raw) ? raw
      : Array.isArray(raw?.documents) ? raw.documents
        : Array.isArray(raw?.kordvane?.documents) ? raw.kordvane.documents : Array.isArray(raw?.repowiki?.documents) ? raw.repowiki.documents : [];
  for (const r of roots) walk(r, '', 0);
  return finalizePlanDocuments(out, analysis);
}
