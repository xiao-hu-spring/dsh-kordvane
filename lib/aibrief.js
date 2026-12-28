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
