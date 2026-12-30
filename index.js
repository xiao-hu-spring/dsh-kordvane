// Kordvane — DSH Kordvane Host entry.
// Registers model tools, system-prompt guidance and authenticated RPC for the Web panel.

import { KordvaneService } from './lib/service.js';
import { detectChanges } from './lib/writer.js';
import { dossierToText } from './lib/dossier.js';
import path from 'node:path';
import { formatQualityReport } from './lib/quality.js';

export const name = 'kordvane';
export const inject = ['tools'];

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: { text: { type: 'string' } },
  required: ['text'],
};

function textOutput(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return { schema: OUTPUT_SCHEMA, render: () => [{ type: 'text', text }] };
}

function toolDef(def) {
  return {
    name: def.name,
    description: def.description,
    parameters: def.parameters,
    timeoutMs: def.timeoutMs,
    isConcurrencySafe: def.isConcurrencySafe,
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: value?.text ?? JSON.stringify(value) }],
    },
    execute: async (args, exec) => {
      try {
        const text = await def.run(args || {}, exec);
        return { text: typeof text === 'string' ? text : JSON.stringify(text, null, 2) };
      } catch (err) {
        return { text: `操作失败: ${err instanceof Error ? err.message : String(err)}` };
      }
    },
    presentCall: def.presentCall,
  };
}

function formatOverview(atlas, root, wikiPageIds) {
  const p = atlas.project || {};
  const s = atlas.stats || {};
  const core = (atlas.modules || []).filter((m) => m.role !== 'root').slice(0, 20);
  const lines = [
    `# ${p.name || root} — 项目知识库速览（项目知识指北）`,
    `项目描述：${p.description || '无'}`,
    `路径：${atlas.project?.root || root} | 主要语言：${Object.entries(s.languages || {}).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}(${v})`).join(', ')}`,
    `规模：${s.files} 文件，约 ${Number(s.loc || 0).toLocaleString()} 行代码，${s.modules} 个领域/分层模块，${s.endpoints} 个服务端接口，${s.models} 个数据模型，${s.symbols} 个已索引符号${s.frontendApiCalls ? `，${s.frontendApiCalls} 处前端 API 调用（${s.matchedApiCalls} 处匹配后端）` : ''}。`,
    p.scripts && Object.keys(p.scripts).length ? `常用脚本：${Object.entries(p.scripts).slice(0, 6).map(([k, v]) => `${k}="${String(v).slice(0, 50)}"`).join('; ')}` : '',
    '',
    '## 技术栈（主要）',
    (atlas.techStack || []).filter((t) => t.category !== '其他依赖' && !t.category.includes('依赖')).slice(0, 18).map((t) => `${t.name}${t.version ? '@' + t.version : ''}`).join(', ') || '(见 package.json / manifests)',
    '',
    '## 模块地图（前 20 个；完整清单见 action=context 无 query 或 ai/index.json）',
    '| 模块(id) | 角色 | 文件 | 接口/实体 | 摘要 |',
    '|---|---|---|---|---|',
    ...core.map((m) => {
      const dd = m.dossier;
      const epN = dd ? dd.controllers.reduce((s, c) => s + c.endpointCount, 0) : 0;
      const entN = dd ? dd.entities.length : 0;
      return `| ${m.title}\u0001${m.id} | ${m.roleLabel} | ${m.fileCount} | ${epN}/${entN} | ${String(m.summary || '').replace(/\|/g, '/').slice(0, 55)} |`;
    }),
    '',
    '## 入口文件（前 8）',
    ...(atlas.entryPoints || []).slice(0, 8).map((e) => `- \`${e.file}#L1\` — ${String(e.reason || '').slice(0, 70)}`),
    '',
    `Wiki 共 ${(wikiPageIds || atlas.pages || []).length} 页（人类阅读：.kordvane/wiki/）；AI 请先 \`kordvane({action:"context", query:"任务关键词", budget:6000})\` 取精简上下文，再用 module/page/symbol/impact 按需深入。`,
    ...((atlas.planDocuments || []).length ? ['', '专题计划：' + atlas.planDocuments.slice(0, 12).map((d) => `${d.title}(${d.id})`).join('；')] : []),
  ];
  return lines.filter((l) => l !== undefined).join('\n').replace(/\u0001/g, ' · ');
}

export function apply(ctx, rawConfig = {}) {
  const service = new KordvaneService(ctx, rawConfig);

  // ---------------- System prompt guidance (optional) ----------------
  ctx.inject(['systemPrompt'], (sctx) => {
    sctx.effect(() => sctx.systemPrompt.section({
      name: 'kordvane:wiki',
      order: 4200,
      interpolate: false,
      text: (assembleCtx) => {
        try { return service.buildAiPromptSection(assembleCtx || {}); } catch { return ''; }
      },
    }), 'kordvane: system prompt section');
    // Dynamic runtime context is refreshed on every model request (only emitted
    // into the conversation when its content changes), so project knowledge is
    // loaded by default and stays fresh as code/Wiki updates.
    if (typeof sctx.systemPrompt.context === 'function') {
      sctx.effect(() => sctx.systemPrompt.context({
        name: 'kordvane-knowledge',
        order: 230,
        interpolate: false,
        required: false,
        text: (assembleCtx) => {
          try { return service.buildAutoContext(assembleCtx || {}); } catch { return ''; }
        },
      }), 'kordvane: auto-loaded project knowledge context');
    }
  });

  // ---------------- AI Tools ----------------
  const wikiTool = toolDef({
    name: 'kordvane',
    description: 'Query the 项目知识指北 knowledge base for coding work. action="context" is the default when omitted: pass a natural-language task (and optional files/modules/symbols) to get a budgeted, citation-rich brief with exact symbols/endpoints/fields, live source snippets, related tests/impact and verified file#line references. Use format:"json" for structured evidence. Other actions: search (full-text across class/field/endpoint/wiki prose/source), module (brief by default; detail="full" for complete dossier), page (trimmed by default; detail="full" for full Markdown), symbol, impact, api, models, cards, changes, quality, overview. Prefer this before broad grep or many file reads.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string', enum: ['context', 'overview', 'search', 'module', 'page', 'symbol', 'impact', 'api', 'models', 'cards', 'changes', 'quality'],
          description: 'Optional; defaults to context. context: budget-bounded, task-scoped coding context with freshness/citation checks, exact evidence, live source snippets, tests and impact (no query returns the compact global brief) | overview: compact project & domain map | search: full-text across symbols/fields/endpoints/models/modules/wiki prose/source code | module: module dossier; brief by default, detail="full" for controllers/services/entities/call chains (needs query) | page: read a wiki page Markdown including topics/* (query = page id or title keyword); trimmed to ~12k chars unless detail="full" | symbol: find definitions by name (query) | impact: change blast radius of a file or symbol (query) | api: search endpoints | models: search data models | cards: knowledge cards | changes: code changes since wiki generation | quality: validate AI coverage, citation integrity, thin pages, diagrams and stale content.',
        },
        query: { type: 'string', description: 'Keyword, module name, symbol name, page id or file path. Required for module, symbol, impact, search; optional for context (prefer task) and filters for api, models, cards, page.' },
        task: { type: 'string', description: 'Natural-language coding task/question for action=context; alias of query for other actions. Combine with files/modules/symbols to scope retrieval.' },
        modules: { type: 'array', items: { type: 'string' }, description: 'For action=context: restrict module ranking/summaries to these module ids, short names, keys or titles.' },
        files: { type: 'array', items: { type: 'string' }, description: 'For action=context: restrict evidence and live snippets to these project files (relative paths; absolute paths accepted).' },
        symbols: { type: 'array', items: { type: 'string' }, description: 'For action=context: focus on these symbol names.' },
        includeTests: { type: 'boolean', description: 'For action=context: include related test files found by path heuristics (default true).' },
        includeImpact: { type: 'boolean', description: 'For action=context: include direct/transitive impact summary for the top matched files (default true).' },
        depth: { type: 'integer', description: 'For action=context: impact traversal depth 1-6 (default 2).' },
        format: { type: 'string', enum: ['markdown', 'json'], description: 'For action=context: markdown (default) or json structured evidence with freshness/citations.' },
        limit: { type: 'integer', description: 'Maximum results to return (default 15, max 50).' },
        budget: { type: 'integer', description: 'For action=context: max characters returned (default 6000, range 1200-20000); exact evidence and live snippets are prioritized over module summaries.' },
        detail: { type: 'string', enum: ['brief', 'full'], description: 'For module/page: brief (default for module; page default is trimmed 12k chars) or full (complete dossier/page, capped at 45000 chars).' },
        path: { type: 'string', description: 'Project root directory override; defaults to the current session working directory.' },
      },
      required: [],
    },
    isConcurrencySafe: () => true,
    presentCall: (args) => ({ card: 'generic', title: `项目知识指北 · ${args?.action || '查询'}`, kind: 'read', rawInput: args }),
    run: async (args, exec) => {
      const root = service.rootForExec(args.path, exec);
      if (!args.action) args = { ...args, action: 'context' };
      const action = args.action;
      if (!args.query && args.task) args = { ...args, query: args.task };
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 15));

      if (action === 'changes') {
        const ch = await detectChanges(root, service.scanOptions());
        if (!ch.hasWiki) return `该项目尚未生成 Wiki（${root}）。可调用 kordvane_build({action:"build"}) 生成。`;
        return ch.stale
          ? `代码自上次 Wiki 生成后发生了变化：新增 ${ch.addedCount} 个、修改 ${ch.modifiedCount} 个、删除 ${ch.removedCount} 个文件。\n受影响模块：${ch.affectedModuleIds.slice(0, 30).join(', ')}\n建议受影响部分使用 kordvane_build({action:"update", mode:"ai"}) 增量更新。`
          : `Wiki 与当前代码保持同步（上次生成：${ch.lastGeneratedAt}）。`;
      }

      if (action === 'quality') {
        const report = await service.checkQuality(root);
        return formatQualityReport(report, (report.language || 'zh') !== 'en');
      }

      let { atlas } = service.getState(root);
      if (!atlas) {
        if (action === 'overview' || action === 'context') {
          // Auto-build static structured wiki on first overview request so AI gets value immediately
          await service.startBuild(root, { mode: 'static', language: service.config.defaultLanguage }, exec?.agent || null, true);
          atlas = service.getState(root).atlas;
          if (!atlas) return `已为 ${root} 尝试自动构建 Wiki 但未完成，请稍后重试或使用 kordvane_build。`;
        } else {
          return `该项目尚未生成项目知识指北（目录：${root}）。建议先调用 kordvane_build({action:"build"}) 生成完整索引。`;
        }
      }

      if (action === 'overview') return formatOverview(atlas, root, service.pagesList(service.getState(root).manifest).map((p) => p.id));

      if (action === 'context') {
        let ch = null;
        try { ch = await detectChanges(root, service.scanOptions()); } catch { ch = null; }
        return service.aiContext(root, {
          query: args.task || args.query || '',
          budget: args.budget,
          modules: args.modules, files: args.files, symbols: args.symbols,
          includeTests: args.includeTests, includeImpact: args.includeImpact,
          depth: args.depth, format: args.format, changes: ch,
        }) || '尚未生成项目知识指北索引。';
      }

      if (action === 'module') {
        if (!args.query) return '请提供 query 参数（模块名称、目录或 id 关键字）。';
        const m = service.findModule(atlas, args.query);
        if (!m) {
          const names = (atlas.modules || []).map((x) => `${x.shortName}(${x.id})`).slice(0, 40).join('、');
          return `未找到匹配「${args.query}」的模块。现有模块：${names}`;
        }
        const modFiles = (m.files || []).map((f) => `- \`${f.path}\` (${f.lines} 行, 角色 ${f.roleTag}, 被引 ${f.fanIn}) 主要定义: ${(f.symbols || []).join(', ')}`).join('\n');
        const modExp = (m.exports || []).slice(0, 30).map((s) => `- \`${s.name}\` [${s.kind}] 位于 \`${s.file}#L${s.line}-${s.endLine}\` — ${s.doc || s.signature || ''}`).join('\n');
        const byId = new Map((atlas.modules || []).map((x) => [x.id, x]));
        const dossiers = service.readDossiers(root);
        const dd = dossiers?.modules?.[m.id];
        if (args.detail !== 'full') {
          return [
            service.moduleContext(root, m.id),
            '',
            `对应 Wiki 页面 id：\`modules/${m.id}\`（人类阅读完整 Markdown 用 action="page"）；需要完整接口/文件/调用链表格请传 detail:"full"。`,
          ].join('\n');
        }
        const deepText = dd ? dossierToText({ ...dd, callChains: (dd.callChains || []).slice(0, 8), services: (dd.services || []).map((s) => ({ ...s, methods: s.methods.slice(0, 24) })), frontendPages: (dd.frontendPages || []).slice(0, 12), frontendApiCalls: (dd.frontendApiCalls || []).slice(0, 25) }, true) : '';
        return [
          `# 模块详情：${m.title}（id: ${m.id}）`, '',
          `角色：${m.roleLabel} | 目录键：${m.key} | 文件数：${m.fileCount} | 代码行数：${m.loc} | 内聚度：${m.cohesion}`, '',
          `## 职责分析\n${m.summary}`, '',
          m.endpoints?.length ? `## 模块内 API\n${m.endpoints.map((e) => `- ${e.method} ${e.path} → \`${e.handler}\` (\`${e.file}#L${e.line}\`)`).join('\n')}\n` : '',
          m.models?.length ? `## 模块内数据模型\n${m.models.slice(0, 20).map((mo) => `- ${mo.name} (${mo.framework || mo.kind}, \`${mo.file}#L${mo.line}\`) 字段: ${(mo.fields || []).slice(0, 12).join(', ')}`).join('\n')}\n` : '',
          `## 公开导出符号\n${modExp || '无命名导出'}`, '',
          `## 模块内文件清单（前 ${Math.min(50, (m.files || []).length)} 个）\n${(m.files || []).slice(0, 50).map((f) => typeof f === 'string' ? `- \`${f}\`` : `- \`${f.path}\` (${f.lines} 行)`).join('\n')}`, '',
          `## 依赖关系\n下游依赖模块：${m.dependencies.map((d) => byId.get(d)?.shortName || d).join('、') || '无'}\n上游使用模块（改动影响它们）：${m.dependents.map((d) => byId.get(d)?.shortName || d).join('、') || '无'}`,
          deepText ? `\n## 深度代码档案（真实解析：接口 / 方法 / 实体 / 调用链）\n${deepText.slice(0, 18000)}` : '',
          m.aiSummary ? `\n## AI 深度摘要\n${m.aiSummary}` : '',
          `\n对应 Wiki 页面 id：\`modules/${m.id}\`（可用 action="page" 阅读完整 Markdown 深挖文档）`,
        ].filter(Boolean).join('\n');
      }

      if (action === 'page') {
        const q = String(args.query || 'README').trim();
        const pages = service.pagesList(service.getState(root).manifest);
        let hit = pages.find((p) => p.id === q || p.file === q || p.file === q + '.md')
          || pages.find((p) => p.id.toLowerCase().includes(q.toLowerCase()) || p.title.includes(q));
        if (!hit) return `未找到页面「${q}」。可用页面 id：${pages.map((p) => p.id).join(', ')}`;
        const p = await service.readPage(root, hit.id);
        const full = args.detail === 'full';
        const maxChars = full ? 45000 : Math.max(2000, Math.min(45000, Number(args.budget) || 12000));
        const cut = p.markdown.length > maxChars;
        return `<!-- Wiki 页面: ${p.title} (${p.file}) -->\n${p.markdown.slice(0, maxChars)}${cut ? `\n\n…（页面共 ${p.markdown.length} 字符，${full ? '已达 45000 字符上限；可用 action="context" 或 action="search" 按关键词获取相关片段' : '已截断；完整内容请传 detail:"full"；AI 更推荐 action="context" query="关键词"'}）` : ''}`;
      }

      if (action === 'symbol') {
        if (!args.query) return '请提供 query 参数（类名、函数名、接口或常量名）。';
        const items = service.symbolLookup(root, args.query, limit) || [];
        if (!items.length) return `未找到名称匹配「${args.query}」的符号。可尝试 kordvane({action:"search", query:"${args.query}"}) 进行全文关键词检索。`;
        return items.map((it, i) => `${i + 1}. \`${it.name}\` [${it.kind}${it.exported ? ', 导出' : ''}] → \`${it.cite}\`${it.endLine > it.line ? ` (至 L${it.endLine})` : ''}\n   签名: ${it.signature || '-'}\n   所属模块: ${it.module || '-'} | 被 ${it.dependentsCount} 个文件引用${it.importedBySample.length ? `（如 ${it.importedBySample.slice(0, 3).join(', ')}）` : ''}${it.doc ? `\n   说明: ${it.doc}` : ''}`).join('\n');
      }

      if (action === 'impact') {
        if (!args.query) return '请提供 query 参数（文件路径或符号名）。';
        const imp = service.impactOf(root, args.query);
        if (!imp || imp.error) return imp?.error || `无法定位「${args.query}」`;
        return [
          `# 修改影响面分析：\`${imp.target}\`${imp.viaSymbol ? `（符号 ${imp.viaSymbol} 所在文件）` : ''}`, '',
          `- 直接依赖（上游，它依赖谁）：${imp.directUpstreamCount} 个文件`,
          `- 直接引用方（下游，谁依赖它）：**${imp.directDownstreamCount}** 个文件`,
          `- 间接传递引用方（下游影响半径合计）：**${imp.transitiveDownstreamCount}** 个文件`, '',
          `## 直接依赖它（改此文件最可能波及的代码）\n${imp.importedByDirect.slice(0, limit).map((p) => `- \`${p}#L1\``).join('\n') || '无'}`, '',
          `## 它直接依赖的模块内文件\n${imp.dependsOnDirect.slice(0, limit).map((p) => `- \`${p}#L1\``).join('\n') || '无'}`,
        ].join('\n');
      }

      if (action === 'search') {
        if (!args.query) return '请提供 query 关键词。';
        const r = service.searchAll(root, args.query, limit);
        const parts = [`# 关键词检索结果：「${args.query}」`];
        if (r.modules.length) parts.push(`## 相关模块\n${r.modules.map((m) => `- **${m.shortName}** (${m.id}, ${m.roleLabel})：${String(m.summary || '').slice(0, 140)}`).join('\n')}`);
        if (r.symbols.length) parts.push(`## 相关符号\n${r.symbols.slice(0, limit).map((s) => `- \`${s.name}\` (${s.kind}) → \`${s.file}#L${s.line}\` ${String(s.doc || '').slice(0, 100)}`).join('\n')}`);
        if (r.fields?.length) parts.push(`## 相关字段\n${r.fields.slice(0, limit).map((f) => `- \`${f.owner}.${f.name}\` : ${f.type}${f.column ? ` (列 ${f.column})` : ''} → \`${f.file}#L${f.line}\``).join('\n')}`);
        if (r.endpoints.length) parts.push(`## 相关接口\n${r.endpoints.slice(0, limit).map((e) => `- ${e.method} \`${e.path}\` (${e.handler}) → \`${e.file}#L${e.line}\``).join('\n')}`);
        if (r.models.length) parts.push(`## 相关数据模型\n${r.models.slice(0, limit).map((m) => `- \`${m.name}\` (${m.framework}) → \`${m.file}#L${m.line}\``).join('\n')}`);
        if (r.pages?.length) parts.push(`## Wiki 正文全文命中（${r.pagesTotal ?? r.pages.length} 页，展示前 ${Math.min(limit, r.pages.length)}）\n${r.pages.slice(0, limit).map((pg) => `- 「${pg.title}」(\`${pg.pageId}\`, L${pg.line})：…${String(pg.snippet || '').replace(/\s+/g, ' ').slice(0, 200)}…${(pg.snippets || []).length > 1 ? `（另有 ${pg.snippets.length - 1} 处命中）` : ''}`).join('\n')}`);
        if (r.code?.length) parts.push(`## 源码全文命中（${r.codeTotal ?? r.code.length} 处，展示前 ${Math.min(limit, r.code.length)}）\n${r.code.slice(0, limit).map((c) => `- \`${c.file}:${c.line}\`: ${String(c.snippet || '').slice(0, 180)}`).join('\n')}`);
        if (r.files?.length) parts.push(`## 相关文件\n${r.files.slice(0, Math.min(limit, 10)).map((f) => `- \`${f}\``).join('\n')}`);
        return parts.length > 1 ? parts.join('\n\n') : `没有找到与「${args.query}」匹配的结果。`;
      }

      if (action === 'api') {
        const eps = atlas.endpoints || [];
        const q = (args.query || '').toLowerCase();
        const filtered = eps.filter((e) => !q || e.path.toLowerCase().includes(q) || (e.handler || '').toLowerCase().includes(q) || e.file.toLowerCase().includes(q));
        return `# API 接口清单（匹配 ${filtered.length} / 总 ${eps.length}）\n` + filtered.slice(0, limit === 15 && !q ? 40 : limit).map((e) => `- **${e.method} \`${e.path}\`** → 处理函数 \`${e.handler}\` (${e.framework}) 位置 \`${e.file}#L${e.line}\``).join('\n');
      }

      if (action === 'models') {
        const ms = atlas.models || [];
        const q = (args.query || '').toLowerCase();
        const filtered = ms.filter((m) => !q || m.name.toLowerCase().includes(q) || (m.fields || []).join(' ').toLowerCase().includes(q) || m.file.toLowerCase().includes(q));
        return `# 数据模型清单（匹配 ${filtered.length} / 总 ${ms.length}）\n` + filtered.slice(0, limit === 15 && !q ? 30 : limit).map((m) => `- **\`${m.name}\`** (${m.framework || m.kind}, \`${m.file}#L${m.line}\`) 字段：${(m.fields || []).slice(0, 16).join(', ') || '见源码'}`).join('\n');
      }

      if (action === 'cards') {
        let cards = atlas.cards || [];
        const q = (args.query || '').toLowerCase();
        if (q) cards = cards.filter((c) => c.id.includes(q) || c.type === q || c.title.toLowerCase().includes(q) || (c.tags || []).some((t) => t.toLowerCase().includes(q)));
        return cards.slice(0, Math.max(limit, 10)).map((c) => `## ${c.title} [${c.type}]\n${c.summary}\n${c.points.map((p) => `- ${p}`).join('\n')}`).join('\n\n');
      }

      return `未知 action: ${action}`;
    },
  });

  const buildTool = toolDef({
    name: 'kordvane_build',
    description: 'Build, incrementally update, or inspect the Kordvane knowledge base for a project, or write deep Markdown knowledge back into wiki pages; supports wiki_plan.yaml steering. Static mode extracts deep code dossiers (annotations, Spring endpoints, service calls, entities, call chains) locally with zero token cost. AI mode plans deep-dive topic pages and writes them plus module deep dives in the background using the configured model with real code excerpts.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string', enum: ['build', 'update', 'status', 'write_page', 'cancel'],
          description: 'build: full generation (or rebuild) | update: incremental update (only changed modules/topics refreshed, manual page edits preserved) | status: check progress / generation status | write_page: write deep Markdown into a wiki page or topic (query = page id e.g. "modules/backend-java-entrust" or "topics/system-architecture" or a custom id, content = Markdown) | cancel: cancel a running background build.',
        },
        mode: { type: 'string', enum: ['static', 'ai'], description: 'static: fast deterministic deep code analysis, zero token cost. ai: first generates/writes the static deep skeleton, then uses the configured LLM to plan deep-dive topics and write topic/module pages in background (with code dossier + source excerpts).' },
        language: { type: 'string', enum: ['zh', 'en'], description: 'Wiki output language (default: configured default, usually zh).' },
        query: { type: 'string', description: 'For action=write_page: target page id, e.g. "modules/<id>" for an existing module, "topics/system-architecture" for a planned topic, or a new custom id to create a custom wiki page.' },
        content: { type: 'string', description: 'For action=write_page: Markdown body to write into the wiki page.' },
        instructions: { type: 'string', description: 'Optional steering instructions for AI writing style or focus.' },
        force: { type: 'boolean', description: 'Set true to overwrite manually edited wiki pages during rebuild.' },
        path: { type: 'string', description: 'Project root directory override; defaults to current session working directory.' },
      },
      required: ['action'],
    },
    isConcurrencySafe: (args) => args?.action === 'status',
    timeoutMs: 180000,
    presentCall: (args) => ({ card: 'generic', title: `项目知识指北 · 生成/维护知识库 · ${args?.action || ''}`, kind: 'other', rawInput: args }),
    run: async (args, exec) => {
      const root = service.rootForExec(args.path, exec);
      const action = args.action;
      if (action === 'status') {
        const st = service.statusSummary(root);
        return st.hasWiki
          ? `Wiki 已存在：模式 ${st.meta.mode}，语言 ${st.meta.language}，生成于 ${st.meta.generatedAt}，共 ${st.meta.pages.length} 页。\n当前任务：${st.job ? `${st.job.status} (${st.job.progress}%) — ${st.job.phase} ${st.job.currentItem || ''}` : '空闲'}`
          : `该项目尚未生成 Wiki（${root}）。当前任务状态：${st.job ? `${st.job.status} ${st.job.progress}% ${st.job.error || ''}` : '空闲'}`;
      }
      if (action === 'cancel') {
        const ok = service.cancelBuild(root);
        return ok ? '已请求取消当前生成任务。' : '当前没有正在运行的生成任务。';
      }
      if (action === 'write_page') {
        if (!args.query || !args.content) return 'write_page 需要 query（目标页面 id）和 content（Markdown 正文）。';
        const r = await service.writeAgentPage(root, args.query, args.content, null);
        return `已写入 Wiki 页面：${r.pageId}（方式：${r.mode}），用户可在侧边栏「项目知识指北」中直接阅读。`;
      }

      const mode = args.mode || service.config.defaultMode || 'static';
      const incremental = action === 'update';
      const res = await service.startBuild(root, {
        mode,
        language: args.language || service.config.defaultLanguage,
        languageExplicit: Boolean(args.language),
        incremental,
        force: Boolean(args.force),
        instructions: args.instructions || '',
      }, exec?.agent || null, true);

      const j = service.publicJob(service.jobs.get(path.resolve(root).toLowerCase()));
      const st = j?.summary?.static;
      const statusLine = j?.status === 'done' ? '已完成' : j?.status === 'error' ? `出错：${j.error}` : j?.status === 'cancelled' ? '已取消' : `进行中（当前 ${j?.progress || 0}%）`;
      const lines = [
        `项目知识指北 ${incremental ? '增量更新' : '生成'}（${mode} 模式）${statusLine}：`,
        st ? `- 索引文件 ${st.files} 个（${Number(st.loc).toLocaleString()} 行），划分领域/分层模块 ${st.modules} 个，生成 Wiki 页面 ${st.pages} 个（专题 ${st.topics || 0} 个）、服务端接口 ${st.endpoints} 条、数据模型 ${st.models} 个。\n- 本次写入/更新文件 ${st.written} 个${st.preservedUserEdited ? `，保留手动修改页面 ${st.preservedUserEdited} 个` : ''}${st.incrementalChanges ? `，检测到变更（+${st.incrementalChanges.added} / ~${st.incrementalChanges.modified} / -${st.incrementalChanges.removed}）` : ''}。` : '- 正在扫描…',
        (j?.summary?.ai?.invalidCitations?.length) ? `- 引用校验提示：${j.summary.ai.invalidCitations.length} 处引用可能无效（详见 status.json / job.summary.ai.invalidCitations），建议复核。` : '',
        mode === 'ai' && j?.status === 'running' ? '- AI 正在后台规划专题并深度撰写（专题 + 模块 + 概览），每篇均基于代码档案与源码摘录；可稍后通过 kordvane_build({action:"status"}) 查看进度。' : '',
        `Wiki 文件目录：${root}/${service.config.outputDir}/wiki/（可直接提交 Git 与团队共享；机器索引在 atlas.json）。`,
        `现在即可调用 kordvane({action:"overview"}) 获取项目速览。`,
      ].filter(Boolean).join('\n');
      return lines;
    },
  });

  ctx.effect(() => {
    const d1 = ctx.tools.register(wikiTool);
    const d2 = ctx.tools.register(buildTool);
    return () => { try { d1(); } catch {} try { d2(); } catch {} };
  }, 'kordvane: agent tools');

  // Git hook triggers are written by project hooks and consumed in the background.
  ctx.effect(() => {
    const tick = () => { service.pollGitHooks().catch(() => { /* ignore transient git/scan errors */ }); };
    const timer = setInterval(tick, 2500);
    timer.unref?.();
    tick();
    return () => clearInterval(timer);
  }, 'kordvane: git hook watcher');

  // ---------------- Authenticated RPC for Client panel ----------------
  // Wait for both services: during boot `connection` can activate before the HTTP
  // listener (`webServer`). rpc.handle() needs webServer to register the route,
  // and a failed early attempt would otherwise never be retried.
  ctx.inject(['connection', 'webServer'], (cctx) => {
    cctx.effect(() => {
      const channel = '/kordvane';
      const disposePromise = cctx.connection.rpc.handle(channel, async (method, payload = {}, signal) => {
        try {
          signal?.throwIfAborted?.();
          const p = payload && typeof payload === 'object' ? payload : {};
          let value;
          switch (method) {
            case 'status': {
              value = service.statusSummary(service.rootOf(p), false);
              if (p.checkChanges && value.hasWiki) value.changes = await detectChanges(service.rootOf(p), service.scanOptions());
              break;
            }
            case 'open':
              value = await service.openPanelData(service.rootOf(p), Boolean(p.withChanges));
              break;
            case 'importKnowledge':
              value = service.importKnowledge(p.source, p.target, Boolean(p.overwrite));
              break;
            case 'build':
              value = await service.startBuild(service.rootOf(p), {
                mode: p.mode || service.config.defaultMode,
                language: p.language || service.config.defaultLanguage,
                languageExplicit: Boolean(p.language),
                incremental: Boolean(p.incremental),
                force: Boolean(p.force),
                forceAi: Boolean(p.forceAi),
                instructions: p.instructions || '',
                aiMaxModules: p.aiMaxModules !== undefined && p.aiMaxModules !== '' ? Number(p.aiMaxModules) : undefined,
              }, null, false);
              break;
            case 'cancel':
              value = { cancelled: service.cancelBuild(service.rootOf(p)) };
              break;
            case 'changes':
              value = await detectChanges(service.rootOf(p), service.scanOptions());
              break;
            case 'quality':
              value = await service.checkQuality(service.rootOf(p));
              break;
            case 'page':
              value = await service.readPage(service.rootOf(p), p.pageId, Boolean(p.withStale));
              break;
            case 'savePage':
              value = await service.savePage(service.rootOf(p), p.pageId, String(p.markdown ?? ''));
              break;
            case 'search':
              value = service.searchAll(service.rootOf(p), p.query || '', p.limit || 20) || {};
              break;
            case 'source':
              value = service.readSource(service.rootOf(p), p.file, p.line, p.endLine);
              break;
            case 'cards': {
              const st = service.getState(service.rootOf(p));
              let cards = st.atlas?.cards || [];
              if (p.type && p.type !== 'all') cards = cards.filter((c) => c.type === p.type);
              if (p.query) {
                const q = String(p.query).toLowerCase();
                cards = cards.filter((c) => c.title.toLowerCase().includes(q) || c.summary.toLowerCase().includes(q) || (c.points || []).some((pt) => pt.toLowerCase().includes(q)));
              }
              value = cards.slice(0, Number(p.limit) || 120);
              break;
            }
            case 'context':
              value = { text: service.contextPack(service.rootOf(p)) || '' };
              break;
            case 'moduleContext':
              value = { text: service.moduleContext(service.rootOf(p), p.moduleId) || '' };
              break;
            default:
              return { ok: false, error: { code: 'kordvane/unknown-method', message: `未知 RPC 方法: ${method}`, details: {} } };
          }
          return { ok: true, value: value === undefined ? null : value };
        } catch (err) {
          return { ok: false, error: { code: 'kordvane/rpc-error', message: err instanceof Error ? err.message : String(err), details: {} } };
        }
      });
      return async () => {
        try { (await disposePromise)(); } catch { /* ignore */ }
      };
    }, 'kordvane: connection rpc channel');
  });

  ctx.provide?.('kordvane', service);
}
