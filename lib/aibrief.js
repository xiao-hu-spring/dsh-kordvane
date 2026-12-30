// AI-oriented compact knowledge artifacts.
// Human Wiki lives in .kordvane/wiki (narrative, diagrams, long tables).
// AI knowledge is distilled: high-signal facts, signatures, fields and file#line cites,
// budget-bounded context so agents never need to ingest whole human pages.

function cite(file, line = 1) { return file ? `${file}#L${line || 1}` : ''; }

export function buildModuleBrief(m, dd, zh = true, maxChars = 3200) {
  const lines = [];
  lines.push(`# ${m.title}（${m.roleLabel || m.role || '模块'}）`);
  if (m.summary) lines.push(String(m.summary).slice(0, 260));
  if (dd) {
    const eps = [];
    for (const c of dd.controllers || []) for (const e of c.endpoints || []) eps.push({ ...e, controller: c.name, file: c.file });
    if (eps.length) {
      lines.push('', `## 接口（${eps.length}）`);
      for (const e of eps.slice(0, 10)) lines.push(`- ${e.method} ${e.path} → ${e.controller}.${e.handler} (${cite(e.file, e.line)})${e.summary ? ` — ${String(e.summary).slice(0, 50)}` : ''}`);
    }
    if (dd.services?.length) {
      lines.push('', '## 核心服务方法');
      for (const s of dd.services.slice(0, 5)) {
        for (const mm of (s.methods || []).slice(0, 6)) {
          lines.push(`- ${s.name}.${mm.name}(${(mm.params || []).map((p) => p.name).join(', ')}) → ${mm.returns || 'void'} (${cite(s.file, mm.line)})${mm.summary ? ` — ${String(mm.summary).slice(0, 48)}` : ''}`);
        }
      }
    }
    if (dd.entities?.length) {
      lines.push('', '## 实体与字段');
      for (const e of dd.entities.slice(0, 6)) {
        const flds = (e.fields || []).slice(0, 14).map((f) => `${f.name}${f.column && f.column !== f.name ? `(${f.column})` : ''}:${f.type}${f.id ? ' PK' : ''}${f.relation ? `→${f.relation}` : ''}`).join(', ');
        lines.push(`- ${e.name}${e.table ? ` → 表 ${e.table}` : ''} (${cite(e.file, e.line)}): ${flds}`);
      }
    }
    if (dd.repositories?.length) lines.push('', `仓储: ${dd.repositories.slice(0, 8).map((r) => `${r.name}(${(r.methods || []).slice(0, 5).map((x) => x.name).join(',')})`).join('; ')}`);
    if (dd.enums?.length) {
      lines.push('', '## 枚举/状态');
      for (const e of dd.enums.slice(0, 6)) lines.push(`- ${e.name} (${cite(e.file, e.line)}): ${(e.values || []).slice(0, 16).map((v) => v.name + (v.value !== '' ? `=${v.value}` : '')).join(', ')}`);
    }
    if (dd.callChains?.length) {
      lines.push('', '## 关键调用链');
      for (const ch of dd.callChains.slice(0, 3)) lines.push(`- ${ch.endpoint} → ${ch.steps.slice(1, 6).map((s) => s.label).join(' → ')}`);
    }
    if (dd.frontendPages?.length) {
      lines.push('', '## 前端页面');
      for (const pg of dd.frontendPages.slice(0, 6)) lines.push(`- ${pg.title || pg.name} (${pg.file}${pg.route ? `, 路由 ${pg.route}` : ''})${pg.apiCalls?.length ? ` → ${pg.apiCalls.slice(0, 4).map((c) => `${c.method} ${c.path}`).join(', ')}` : ''}`);
    }
    if (dd.frontendApiCalls?.length) {
      lines.push('', '## 前端 API 映射');
      for (const c of dd.frontendApiCalls.slice(0, 8)) lines.push(`- ${c.method} ${c.path} ← ${c.handler} (${cite(c.file, c.line)})${c.matched ? ` → ${c.matched.controller}.${c.matched.handler} (${cite(c.matched.file, c.matched.line)})` : ''}`);
    }
  }
  if (m.keyFiles?.length) lines.push('', `核心文件: ${m.keyFiles.slice(0, 6).join(', ')}`);
  if (m.dependencies?.length || m.dependents?.length) lines.push('', `上下游: 依赖 ${m.dependencies.slice(0, 5).join(', ') || '无'}；被依赖 ${m.dependents.slice(0, 5).join(', ') || '无'}`);
  let out = lines.join('\n');
  if (out.length > maxChars) out = out.slice(0, maxChars) + '\n…（已按 AI 预算截断；完整档案见 .kordvane/ai/modules/' + m.id + '.md 或 kordvane action=module detail=full）';
  return out;
}

export function buildGlobalAiContext(scan, analysis, dossiers, cards, zh = true) {
  const L = [];
  const st = scan.stats || {};
  L.push(`# AI 精简知识上下文 · ${scan.pkg?.name || scan.root.split(/[\\/]/).pop()}`);
  L.push(`> 面向编码智能体：仅保留高信息密度事实与源码位置引用（文件#L行号）。完整人类文档在 .kordvane/wiki/；模块精简档案在 ai/modules/<id>.md；结构化索引在 ai/index.json。`);
  const stackTop = (scan.techStack || []).filter((t) => t.category !== '其他依赖' && !t.category.includes('依赖')).slice(0, 22).map((t) => `${t.name}${t.version ? '@' + t.version : ''}`).join(', ');
  L.push('', '## 项目规模与技术栈', `文件 ${scan.totalFiles} · 代码行 ${scan.totalLoc} · 模块 ${analysis.modules.length} · 服务端接口 ${(scan.files || []).reduce((s, f) => s + (f.endpoints?.length || 0), 0)} · 前端 API 调用 ${(scan.frontendApiCalls || []).length}`, stackTop || '（见 manifest）');
  const scripts = Object.entries(scan.scripts || {}).slice(0, 8).map(([k, v]) => `${k}: ${String(v).slice(0, 70)}`).join(' | ');
  if (scripts) L.push(`脚本: ${scripts}`);

  L.push('', '## 核心模块地图（按重要度）');
  const doms = analysis.modules.filter((m) => m.role !== 'root' && m.role !== 'config').slice(0, 22);
  for (const m of doms) {
    const dd = dossiers?.dossierByModule?.get(m.id);
    const epN = dd ? dd.controllers.reduce((s, c) => s + c.endpoints.length, 0) : m.endpoints.length;
    L.push(`- [${m.roleLabel}] ${m.title} (id=${m.id}, ${m.fileCount}f, 接口${epN}, 实体${dd?.entities?.length || 0}) :: ${String(m.summary || '').slice(0, 100)}`);
  }

  if (analysis.entryPoints?.length) {
    L.push('', '## 入口文件', ...analysis.entryPoints.slice(0, 10).map((e) => `- ${cite(e.file, 1)} — ${e.reason}`));
  }
  const ents = [];
  for (const m of analysis.modules) { const dd = dossiers?.dossierByModule?.get(m.id); for (const e of dd?.entities || []) ents.push(`${e.name}${e.table ? '→' + e.table : ''}`); }
  if (ents.length) L.push('', '## 核心实体（名称→表）', ents.slice(0, 30).join(', '));
  const specCards = (cards || []).filter((c) => c.type === 'spec');
  if (specCards.length) L.push('', '## 工程规约要点', ...specCards.flatMap((c) => c.points.map((p) => `- ${p}`)).slice(0, 9));
  const wfs = dossiers?.workflows || [];
  if (wfs.length) {
    L.push('', '## 业务流程入口（代表链路）');
    for (const w of wfs.slice(0, 8)) L.push(`- ${w.name}: ${(w.steps || []).slice(1, 6).map((s) => s.label).join(' → ') || w.summary}`);
  }
  L.push('', '## AI 使用方式', '- 先查 kordvane({action:"context", query:"任务/模块/符号/字段关键词", budget:6000}) 获取按预算精简的上下文；', '- 需要更多细节再查 action: symbol / impact / module (默认 brief；detail:"full" 取完整档案) / page (默认截断，detail:"full" 取全文)；', '- 人类可读完整 Wiki 在 .kordvane/wiki/；记录/回答时请引用 文件#L行号。');
  let out = L.join('\n');
  if (out.length > 9000) out = out.slice(0, 9000) + '\n…（精简上下文已截断；完整模块清单见 ai/index.json）';
  return out;
}

export function buildAiIndexJson(scan, analysis, dossiers, cards) {
  const modules = analysis.modules.map((m) => {
    const dd = dossiers?.dossierByModule?.get(m.id);
    return {
      id: m.id, title: m.title, role: m.role, roleLabel: m.roleLabel, fileCount: m.fileCount, loc: m.loc,
      summary: m.summary, keyFiles: (m.keyFiles || []).slice(0, 6), dependencies: m.dependencies, dependents: m.dependents,
      endpoints: dd ? dd.controllers.flatMap((c) => c.endpoints.map((e) => ({ method: e.method, path: e.path, handler: `${c.name}.${e.handler}`, file: c.file, line: e.line, summary: e.summary || '' }))) : [],
      services: dd ? dd.services.slice(0, 12).map((s) => ({ name: s.name, file: s.file, line: s.line, methods: s.methods.slice(0, 20).map((mm) => ({ name: mm.name, params: mm.params.map((p) => p.name), returns: mm.returns, line: mm.line })) })) : [],
      entities: dd ? dd.entities.slice(0, 12).map((e) => ({ name: e.name, table: e.table, file: e.file, line: e.line, fields: e.fields.slice(0, 24).map((f) => ({ name: f.name, column: f.column, type: f.type, id: f.id, relation: f.relation })) })) : [],
      enums: dd ? dd.enums.slice(0, 8).map((e) => ({ name: e.name, file: e.file, values: e.values })) : [],
      callChains: dd ? dd.callChains.slice(0, 6).map((ch) => ({ endpoint: ch.endpoint, handler: ch.handler, steps: ch.steps.map((s) => ({ label: s.label, file: s.file, line: s.line })) })) : [],
      frontendPages: dd ? dd.frontendPages.slice(0, 10).map((p) => ({ name: p.name, title: p.title, route: p.route, file: p.file })) : [],
      frontendApiCalls: dd ? dd.frontendApiCalls.slice(0, 12).map((c) => ({ method: c.method, path: c.path, handler: c.handler, file: c.file, line: c.line, matched: c.matched || null })) : [],
    };
  });
  return {
    schemaVersion: 1, generatedAt: new Date().toISOString(), purpose: 'AI-compact knowledge index (human Wiki is in .kordvane/wiki)',
    project: { name: scan.pkg?.name || '', root: scan.root, description: scan.pkg?.description || '', stack: (scan.techStack || []).slice(0, 40), scripts: scan.scripts || {} },
    modules,
    entryPoints: analysis.entryPoints,
    workflows: (dossiers?.workflows || []).map((w) => ({ name: w.name, summary: w.summary, endpointCount: w.endpointCount, chains: (w.chains || []).slice(0, 2).map((c) => ({ endpoint: c.endpoint, handler: c.handler, steps: c.steps.map((s) => `${s.label} (${cite(s.file, s.line)})`) })) })),
    cards: (cards || []).map((c) => ({ id: c.id, type: c.type, title: c.title, summary: c.summary, points: c.points })),
    queryTips: ['Prefer kordvane({action:"context", query, budget:6000}) first.', 'Then symbol/impact/module(module default brief, detail full)/page(page default trimmed, detail full).', 'Human full Wiki pages live in .kordvane/wiki/.'],
  };
}

// High-signal project context injected into every DSH model request.
// It is intentionally compact and structured so the coding model starts with
// project orientation before choosing targeted kordvane tool calls.
export function buildPromptContext({ atlas, manifest, freshness = null, zh = true, maxChars = 3200 } = {}) {
  if (!atlas) return '';
  const one = (value, n) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const p = atlas.project || {};
  const s = atlas.stats || {};
  const git = atlas.git || manifest?.git || {};
  const shortHead = String(git.head || manifest?.git?.head || '').slice(0, 10);
  const branch = String(git.branch || manifest?.git?.branch || '');
  const generatedAt = String(manifest?.generatedAt || atlas.generatedAt || '').slice(0, 16).replace('T', ' ');
  let statusText = '未知';
  if (freshness) {
    if (freshness.stale) {
      const bits = [`修改 ${freshness.modifiedCount ?? 0}`];
      if (freshness.addedCount != null) bits.push(`新增 ${freshness.addedCount}`);
      if (freshness.removedCount != null) bits.push(`删除 ${freshness.removedCount}`);
      const mods = (freshness.affectedModuleIds || []).slice(0, 5).join('、');
      statusText = `⚠️ 可能滞后（${bits.join(' / ')}${mods ? `；受影响模块：${mods}` : ''}）`;
    } else {
      statusText = freshness.scope === 'full-scan' ? '已与当前代码同步（全量检查）' : '索引内文件未见改动';
    }
  }
  const header = [
    '# 项目知识指北 · 已自动加载的项目上下文',
    `> 项目：${p.name || '未命名项目'} · ${s.modules ?? (atlas.modules || []).length} 模块 · ${s.files ?? 0} 文件 · ${s.endpoints ?? 0} 接口 · ${s.models ?? 0} 数据模型`,
    `> 索引生成：${generatedAt || '未知'} · Git：${branch ? branch + '@' : ''}${shortHead || '未知'} · 状态：${statusText}`,
    '> 完整 AI 知识包位于 `.kordvane/ai/context.md`；针对具体编码任务先调用 `kordvane({action:"context", task:"<任务>", files:[...], budget:6000})`，改代码前用 `action:"impact"`。',
  ].join('\n');
  const footer = '\n\n> 以上为默认加载的精简项目上下文；需要精确源码片段、任务范围过滤、影响面或实时引用校验时调用 `action:"context"`。';
  if (maxChars <= header.length + footer.length) return (header + footer).slice(0, maxChars);
  const limitBeforeFooter = maxChars - footer.length;
  let out = header;
  const addBlock = (title, lines, maxLines = 16) => {
    if (!lines || !lines.length) return;
    const head = `\n\n## ${title}`;
    if (out.length + head.length > limitBeforeFooter) return;
    let block = head;
    for (const line of lines.slice(0, maxLines)) {
      if (out.length + block.length + line.length + 1 > limitBeforeFooter) break;
      block += '\n' + line;
    }
    if (block.length > head.length) out += block;
  };
  const stack = (atlas.techStack || []).filter((t) => t.category !== '其他依赖' && !String(t.category || '').includes('依赖')).slice(0, 12)
    .map((t) => `${t.name}${t.version ? '@' + t.version : ''}`).join(', ');
  const scripts = Object.entries(p.scripts || {}).slice(0, 7).map(([k, v]) => `- \`${k}\`: ${one(v, 90)}`);
  addBlock('技术栈与常用命令', [...(stack ? [`- 技术栈：${stack}`] : []), ...scripts], 8);

  const mods = [...(atlas.modules || [])].filter((m) => m.role !== 'root' && m.role !== 'config')
    .sort((a, b) => (((b.endpoints?.length || 0) * 4 + (b.models?.length || 0) * 3 + (b.dependents?.length || 0) * 2 + (b.fileCount || 0)))
      - (((a.endpoints?.length || 0) * 4 + (a.models?.length || 0) * 3 + (a.dependents?.length || 0) * 2 + (a.fileCount || 0))));
  const entries = (atlas.entryPoints || []).slice(0, 6).map((e) => `- \`${e.file}#L1\` — ${one(e.reason, 80)}`);
  addBlock('关键入口', entries, 6);

  const specPoints = (atlas.cards || []).filter((c) => c.type === 'spec').flatMap((c) => (c.points || []).map((pt) => `- ${one(pt, 160)}`));
  addBlock('工程规约要点', specPoints, 5);

  addBlock('核心模块（按重要度）', mods.slice(0, 12).map((m) => {
    const counts = `${m.fileCount ?? 0} 文件${(m.endpoints?.length ? ` · ${m.endpoints.length} 接口` : '')}${(m.models?.length ? ` · ${m.models.length} 模型` : '')}`;
    const summary = zh ? (m.summary || m.summaryEn) : (m.summaryEn || m.summary);
    return `- [${m.roleLabel || m.role || '模块'}] ${m.title || m.shortName || m.id} (id=\`${m.id}\`, ${counts})${summary ? ` — ${one(summary, 90)}` : ''}`;
  }), 12);

  return (out + footer).slice(0, maxChars);
}
