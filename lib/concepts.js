// Business-term to identifier mapping. The deterministic index is written to
// atlas.json and ai/concepts.json and powers query expansion in searchAll/context.

const CRUD_PREFIXES = [
  '创建', '新增', '添加', '查询', '获取', '查看', '更新', '修改', '删除', '移除',
  '保存', '提交', '导出', '导入', '处理', '启用', '禁用', '执行', '生成', '读取',
  '写入', '加载', '重置', '同步', '搜索', '检索', '编辑', '审批', '审核', '取消',
];
const GENERIC_SUFFIXES = [
  '列表', '详情', '信息', '数据', '记录', '接口', '服务', '管理', '系统', '模块',
  '功能', '业务', '页面', '请求', '响应', '结果', '配置', '参数', '方法', '字段',
  '属性', '对象', '实体', '操作', '流程', '状态', '领域', '模型',
];
const STOP_TERMS = new Set([
  '创建', '新增', '添加', '查询', '获取', '查看', '更新', '修改', '删除', '移除',
  '列表', '详情', '信息', '数据', '记录', '接口', '服务', '管理', '系统', '模块',
  '功能', '业务', '页面', '请求', '响应', '结果', '配置', '参数', '方法', '字段',
  '属性', '对象', '实体', '操作', '返回', '请求参数', '核心', '整体', '系统', '架构',
  '模型', '领域', '流程', '状态',
]);

function stripTerm(term) {
  let s = term;
  for (let i = 0; i < 5; i++) {
    const before = s;
    for (const w of CRUD_PREFIXES) {
      if (s.startsWith(w) && s.length - w.length >= 2) { s = s.slice(w.length); break; }
    }
    for (const w of GENERIC_SUFFIXES) {
      if (s.endsWith(w) && s.length - w.length >= 2) { s = s.slice(0, -w.length); break; }
    }
    if (s === before) break;
  }
  return s;
}

export function extractBusinessTerms(text, options = {}) {
  const out = new Set();
  const s = String(text || '');
  for (const m of s.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    const run = m[0];
    const variants = new Set([run]);
    let cur = run;
    for (let i = 0; i < 5; i++) {
      const next = stripTerm(cur);
      if (next === cur) break;
      variants.add(next);
      cur = next;
    }
    for (const v of variants) {
      if (v.length < 2 || v.length > 30 || STOP_TERMS.has(v)) continue;
      out.add(v);
    }
  }
  // English phrases are only useful as business terms in user-facing titles /
  // planned topics; raw code comments contain too many incidental phrases.
  if (options.english === true) {
    for (const m of s.matchAll(/\b[A-Za-z][A-Za-z0-9]*(?:[ -][A-Za-z][A-Za-z0-9]*)+\b/g)) {
      const phrase = m[0].trim();
      if (phrase.length >= 4 && phrase.length <= 48) out.add(phrase);
    }
  }
  return [...out];
}

function moduleIdentifiers(m, dossiers) {
  const ids = [];
  const seen = new Set();
  const add = (x) => {
    if (!x || !x.name) return;
    const key = `${x.name.toLowerCase()}|${x.file || ''}|${x.line || 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    ids.push({ name: x.name, kind: x.kind || 'symbol', file: x.file || '', line: x.line || 1, moduleId: m.id });
  };
  for (const e of (m.exports || []).slice(0, 8)) add({ name: e.name, kind: e.kind, file: e.file, line: e.line });
  for (const e of (m.endpoints || []).slice(0, 8)) {
    add({ name: `${e.controller ? e.controller + '.' : ''}${e.handler || e.path || 'endpoint'}`, kind: 'endpoint', file: e.file, line: e.line });
  }
  const dd = dossiers?.dossierByModule?.get(m.id);
  if (dd) {
    for (const s of (dd.services || []).slice(0, 3)) {
      add({ name: s.name, kind: 'service', file: s.file, line: s.line });
      for (const mm of (s.methods || []).slice(0, 3)) add({ name: `${s.name}.${mm.name}`, kind: 'method', file: s.file, line: mm.line });
    }
    for (const e of (dd.entities || []).slice(0, 3)) add({ name: e.name, kind: 'entity', file: e.file, line: e.line });
  }
  return ids.slice(0, 14);
}

export function buildConcepts(scan, analysis, dossiers, planDocuments = [], cards = [], language = 'zh') {
  const concepts = [];
  const byTerm = new Map();

  const addIdentifier = (concept, identifier) => {
    if (!identifier || !identifier.name) return;
    const key = `${identifier.name.toLowerCase()}|${identifier.file || ''}|${identifier.line || 0}`;
    if (concept.identifiers.some((x) => `${x.name.toLowerCase()}|${x.file || ''}|${x.line || 0}` === key)) return;
    if (concept.identifiers.length >= 10) return;
    concept.identifiers.push({
      name: identifier.name, kind: identifier.kind || 'symbol',
      file: identifier.file || '', line: identifier.line || 1,
      ...(identifier.method ? { method: identifier.method } : {}),
      ...(identifier.path ? { path: identifier.path } : {}),
      ...(identifier.moduleId ? { moduleId: identifier.moduleId } : {}),
    });
  };

  const add = (rawTerm, identifier, meta = {}) => {
    const term = String(rawTerm || '').trim();
    if (term.length < 2) return;
    const key = term.toLowerCase();
    let c = byTerm.get(key);
    if (!c) {
      c = {
        term, aliases: [term], identifiers: [], moduleIds: [], pageIds: [],
        sources: [], weight: 0,
      };
      byTerm.set(key, c);
      concepts.push(c);
    }
    if (meta.source && !c.sources.includes(meta.source)) c.sources.push(meta.source);
    if (meta.moduleId && !c.moduleIds.includes(meta.moduleId)) c.moduleIds.push(meta.moduleId);
    if (meta.pageId && !c.pageIds.includes(meta.pageId)) c.pageIds.push(meta.pageId);
    c.weight += Number(meta.weight) || 0.5;
    addIdentifier(c, identifier);
  };

  const addText = (text, identifier, meta, options = {}) => {
    for (const term of extractBusinessTerms(text, options)) add(term, identifier, meta);
  };

  for (const f of scan.files || []) {
    const moduleId = analysis.fileToModule?.get?.(f.path) || null;
    if (f.java && Array.isArray(f.java.types)) {
      for (const t of f.java.types) {
        const typeId = { name: t.name, kind: t.kind || 'java-type', file: f.path, line: t.line || 1, moduleId };
        addText([t.summary, t.description, t.doc].filter(Boolean).join('\n'), typeId, { moduleId, source: 'java-doc' });
        for (const meth of t.methods || []) {
          addText([meth.summary, meth.description, meth.doc].filter(Boolean).join('\n'), {
            name: `${t.name}.${meth.name}`, kind: 'method', file: f.path, line: meth.line || t.line || 1, moduleId,
          }, { moduleId, source: 'java-doc' });
        }
      }
    }
    for (const s of f.symbols || []) {
      if (!s.doc) continue;
      addText(s.doc, {
        name: s.parent ? `${s.parent}.${s.name}` : s.name, kind: s.kind, file: f.path, line: s.line || 1, moduleId,
      }, { moduleId, source: 'symbol-doc' });
    }
    for (const e of f.endpoints || []) {
      if (!e.summary && !e.description) continue;
      addText([e.summary, e.description].filter(Boolean).join('\n'), {
        name: `${e.controller ? e.controller + '.' : ''}${e.handler || e.path || 'endpoint'}`,
        kind: 'endpoint', method: e.method, path: e.path, file: f.path, line: e.line || 1, moduleId,
      }, { moduleId, source: 'api-doc' });
    }
  }

  // Planned topic titles are high-signal business terms. Link them to top
  // identifiers of the modules assigned by the planner.
  const byModuleId = new Map((analysis.modules || []).map((m) => [m.id, m]));
  for (const doc of planDocuments || []) {
    if (!doc || !doc.title) continue;
    const mids = (doc.moduleIds || []).filter((id) => byModuleId.has(id));
    const ids = mids.flatMap((mid) => moduleIdentifiers(byModuleId.get(mid), dossiers)).slice(0, 10);
    const titleTerms = new Set([String(doc.title).trim(), ...extractBusinessTerms(doc.title, { english: true })]);
    for (const term of titleTerms) {
      if (!term || term.length < 2 || term.length > 48) continue;
      if (!ids.length) add(term, null, { pageId: doc.id, moduleId: mids[0] || null, source: 'plan-title', weight: 1.2 });
      for (const id of ids) add(term, id, { pageId: doc.id, moduleId: mids[0] || null, source: 'plan-title', weight: 1.2 });
    }
  }

  const sorted = concepts
    .filter((c) => c.identifiers.length > 0 || c.moduleIds.length > 0 || c.pageIds.length > 0)
    .sort((a, b) => (b.weight + b.identifiers.length * 0.4) - (a.weight + a.identifiers.length * 0.4) || a.term.localeCompare(b.term));
  return sorted.slice(0, 500);
}

function longestCommonSubstring(a, b) {
  if (!a || !b) return 0;
  let best = 0;
  let previous = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const current = new Array(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        current[j] = previous[j - 1] + 1;
        if (current[j] > best) best = current[j];
      }
    }
    previous = current;
  }
  return best;
}

export function expandQueryConcepts(concepts, query, limit = 8) {
  const q = String(query || '').trim().toLowerCase();
  const out = { concepts: [], identifiers: [], moduleIds: [], pageIds: [] };
  if (!q || !Array.isArray(concepts) || !concepts.length) return out;
  const cjk = /[\u4e00-\u9fff]/.test(q);
  const scored = [];
  for (const c of concepts) {
    let best = 0;
    let matched = '';
    const terms = [c.term, ...(c.aliases || [])].map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
    for (const t of terms) {
      if (t.length < 2 || t === q) { if (t === q) best = Math.max(best, 120); continue; }
      let score = 0;
      if (q.includes(t)) score = 70 + Math.min(25, t.length);
      else if (t.includes(q)) score = 50 + Math.min(25, q.length);
      else {
        const overlap = longestCommonSubstring(q, t);
        if (overlap >= (cjk ? 2 : 3)) score = 18 + overlap * 5;
      }
      if (score > best) { best = score; matched = t; }
    }
    if (best > 0) scored.push({ c, score: best, matched });
  }
  scored.sort((a, b) => b.score - a.score || (b.c.weight || 0) - (a.c.weight || 0));
  const seenIds = new Set();
  for (const row of scored.slice(0, limit)) {
    out.concepts.push({ term: row.c.term, matched: row.matched, score: row.score });
    for (const id of row.c.identifiers || []) {
      const key = `${id.name.toLowerCase()}|${id.file || ''}|${id.line || 0}`;
      if (seenIds.has(key)) continue;
      seenIds.add(key);
      out.identifiers.push(id);
    }
    for (const mid of row.c.moduleIds || []) if (!out.moduleIds.includes(mid)) out.moduleIds.push(mid);
    for (const pid of row.c.pageIds || []) if (!out.pageIds.includes(pid)) out.pageIds.push(pid);
  }
  return out;
}

export function conceptIdentifierBoost(expansion) {
  const boost = new Map();
  for (const id of expansion?.identifiers || []) {
    const full = String(id.name || '').toLowerCase();
    if (full) boost.set(full, Math.max(boost.get(full) || 0, 55));
    const short = full.includes('.') ? full.split('.').pop() : full;
    if (short && short !== full) boost.set(short, Math.max(boost.get(short) || 0, 30));
  }
  return boost;
}
