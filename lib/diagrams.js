// Semantic, page-specific Mermaid diagrams with source citations.
// Replaces generic repeated diagrams: layered architecture, clean sequence with
// deduped participants, module layer/call graphs, ER diagrams, frontend-backend flows.

import path from 'node:path';

const HELPER_CLASSES = /^(ApiResponse|PageResponse|PageSorts|CurrentUserService|StringUtils|Objects|Arrays|Collections|ResponseStatusException|Char16Id|StringBuilder|BigDecimal|LocalDate|LocalDateTime|DateTimeFormatter|Optional|List|Map|Set)$/;

export function sanitizeId(s) {
  return ('n_' + String(s || 'x').replace(/[^A-Za-z0-9]/g, '_')).slice(0, 48);
}

export function safeMermaid(s) {
  return String(s || '').replace(/"/g, "'").replace(/[\[\]{}]/g, ' ').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function shortClass(file) {
  return path.posix.basename(String(file || '')).replace(/\.(java|kt|ts|tsx|js|mjs|cjs|vue|py|go|rs)$/, '');
}

export function moduleDisplayName(m) {
  if (!m) return '';
  const t = String(m.title || m.shortName || m.id);
  const shortPkg = (s) => {
    const clean = String(s || '').trim();
    if (!clean.includes('/')) return clean;
    const seg = clean.split('/').filter(Boolean);
    return seg.slice(Math.max(0, seg.length - 2)).join('/');
  };
  if (t.includes('（')) return shortPkg(t.split('（')[0].replace(/^后端\s*·\s*/, '').trim());
  if (t.includes(' · ')) return shortPkg(t.split(' · ').slice(1).join(' · '));
  return shortPkg(t.replace(/^后端\s*|^前端\s+/, '').trim()) || m.shortName || m.id;
}

function cleanChainSteps(steps, maxSteps = 7) {
  const out = [];
  for (const s of steps || []) {
    if (!s || !s.file || !s.label) continue;
    const cls = shortClass(s.file);
    if (HELPER_CLASSES.test(cls)) continue;
    const last = out[out.length - 1];
    if (last && last.cls === cls) continue; // skip consecutive internal calls of same class
    if (last && last.label === s.label && last.file === s.file) continue;
    out.push({ ...s, cls });
    if (out.length >= maxSteps) break;
  }
  return out;
}

function callLabel(step) {
  const d = String(step.detail || '');
  const m = d.match(/([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/);
  let name = m ? m[1] : String(step.label || '').split('.').pop();
  let params = m ? m[2] : '';
  params = params.replace(/\s+/g, ' ').trim();
  if (params.length > 38) params = params.slice(0, 35) + '...';
  return `${name}(${params})`;
}

function renderSequence(participants, transitions, zh = true) {
  if (!participants.length || !transitions.length) return null;
  const lines = ['sequenceDiagram', '  autonumber'];
  for (const p of participants) lines.push(`  participant ${p.id} as ${safeMermaid(p.label)}`);
  for (const t of transitions) lines.push(`  ${t.from}->>+${t.to}: ${safeLabel(t.label)}`);
  // returns (only for distinct transitions, reverse order)
  for (let i = transitions.length - 1; i >= 1; i--) {
    const t = transitions[i], prev = transitions[i - 1];
    if (t.to !== prev.to) lines.push(`  ${t.to}-->>-${prev.to}: ${zh ? '返回' : 'return'}`);
  }
  return lines.join('\n');
}

function safeLabel(s) {
  return String(s || '').replace(/[\r\n]+/g, ' ').replace(/:/g, '：').slice(0, 120).trim() || 'call';
}

// Clean sequence for a real call chain (controller -> service -> repository/entity)
export function buildCleanSequence(steps, zh = true) {
  const cleaned = cleanChainSteps(steps, 7);
  if (cleaned.length < 2) return null;
  const participants = [];
  const idByKey = new Map();
  for (const s of cleaned) {
    if (!idByKey.has(s.cls)) {
      const id = `P${participants.length}`;
      idByKey.set(s.cls, id);
      participants.push({ id, label: s.cls });
    }
  }
  const transitions = [];
  for (let i = 1; i < cleaned.length; i++) {
    const from = idByKey.get(cleaned[i - 1].cls), to = idByKey.get(cleaned[i].cls);
    if (from === to) continue;
    transitions.push({ from, to, label: i === 1 ? callLabel(cleaned[1]) : callLabel(cleaned[i]) });
  }
  if (!transitions.length) return null;
  return renderSequence(participants, transitions, zh);
}

// Business workflow flowchart: endpoint -> controller.method -> service.method -> repository...
export function buildWorkflowFlowchart(steps, zh = true) {
  const cleaned = cleanChainSteps(steps, 7);
  if (!cleaned.length) return null;
  const lines = ['flowchart LR'];
  cleaned.forEach((s, i) => {
    const raw = s.kind === 'endpoint' ? s.label : `${s.cls}.${String(s.label || '').split('.').pop()}`;
    const label = String(raw).replace(/"/g, "'").replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 54);
    lines.push(`  S${i}["${label}"]`);
  });
  for (let i = 0; i < cleaned.length - 1; i++) lines.push(`  S${i} -->|${zh ? '调用' : 'call'}| S${i + 1}`);
  return lines.join('\n');
}

// End-to-end frontend API function -> Spring controller -> service -> repository
export function buildFrontendBackendSequence(mods, dossiers, zh = true) {
  const calls = [];
  for (const m of mods || []) {
    const dd = dossiers?.dossierByModule?.get(m.id);
    for (const c of dd?.frontendApiCalls || []) if (c.matched) calls.push(c);
  }
  if (!calls.length) return null;
  const allChains = dossiers?.allChains || [];
  for (const c of calls.slice(0, 30)) {
    const ch = allChains.find((x) => x.handler === `${c.matched.controller}.${c.matched.handler}` || (x.file === c.matched.file && x.handler.endsWith('.' + c.matched.handler)));
    if (!ch) continue;
    const backend = cleanChainSteps(ch.steps, 6);
    if (backend.length < 2) continue;
    const participants = [];
    const idByKey = new Map();
    const ensure = (key, label) => {
      if (!idByKey.has(key)) { const id = `P${participants.length}`; idByKey.set(key, id); participants.push({ id, label }); }
      return idByKey.get(key);
    };
    const feId = ensure('FE', `前端 ${c.handler}`);
    const firstId = ensure(backend[0].cls, backend[0].cls);
    const transitions = [{ from: feId, to: firstId, label: `${c.method} ${c.path}` }];
    for (let i = 1; i < backend.length; i++) {
      const from = ensure(backend[i - 1].cls, backend[i - 1].cls);
      const to = ensure(backend[i].cls, backend[i].cls);
      if (from !== to) transitions.push({ from, to, label: callLabel(backend[i]) });
    }
    const code = renderSequence(participants, transitions, zh);
    if (code) return { code, sources: [c.file, ...backend.map((s) => s.file)], call: c };
  }
  return null;
}

// Layered class/call diagram inside a module (Controller -> Service -> Repository/Entity)
export function buildModuleLayeredDiagram(d, m, zh = true, opts = {}) {
  if (!d) return null;
  const dir = opts.dir || 'TB';
  const nodes = new Map();
  const addNode = (name, layer, file, line) => { if (!name || !file || nodes.has(name)) return; nodes.set(name, { name, layer, file, line: line || 1 }); };
  for (const c of d.controllers || []) addNode(c.name, 'api', c.file, c.line);
  for (const s of d.services || []) addNode(s.name, 'service', s.file, s.line);
  for (const r of d.repositories || []) addNode(r.name, 'data', r.file, r.line);
  for (const e of d.entities || []) addNode(e.name, 'data', e.file, e.line);
  if (nodes.size < 2) return null;
  const edgeMap = new Map();
  const addEdge = (a, b, kind) => {
    if (!nodes.has(a) || !nodes.has(b) || a === b) return;
    const k = a + '>' + b;
    const cur = edgeMap.get(k) || { a, b, weight: 0, kinds: new Set() };
    cur.weight++; cur.kinds.add(kind); edgeMap.set(k, cur);
  };
  for (const ch of d.callChains || []) {
    const seq = cleanChainSteps(ch.steps, 9).map((s) => ({ cls: s.cls, isEndpoint: s.kind === 'endpoint' }));
    let prev = null;
    for (const s of seq) {
      if (!nodes.has(s.cls)) { continue; }
      if (prev && prev !== s.cls) addEdge(prev, s.cls, 'call');
      prev = s.cls;
    }
  }
  for (const s of d.services || []) for (const inj of s.injected || []) addEdge(s.name, inj.type, 'dep');
  for (const e of d.entities || []) for (const f of e.fields || []) { const rel = String(f.relation || '').split('.').pop(); addEdge(e.name, rel, 'rel'); }
  if (!edgeMap.size) return null;
  // keep nodes involved in edges (plus controllers), cap 18 (or 12 for topic LR variant)
  const cap = opts.maxNodes || 18;
  const involved = new Set();
  for (const e of edgeMap.values()) { involved.add(e.a); involved.add(e.b); }
  const layerWeight = { api: 0, service: 1, data: 2 };
  let kept = [...nodes.values()].filter((n) => involved.has(n.name) || n.layer === 'api')
    .sort((a, b) => (layerWeight[a.layer] - layerWeight[b.layer]) || a.name.localeCompare(b.name));
  if (kept.length > cap) kept = kept.slice(0, cap);
  const keepSet = new Set(kept.map((n) => n.name));
  kept = kept.filter((n) => [...edgeMap.values()].some((e) => (e.a === n.name || e.b === n.name) && keepSet.has(e.a) && keepSet.has(e.b)) || n.layer === 'api');
  const idByName = new Map(kept.map((n, i) => [n.name, `C${i}`]));
  const lines = [`flowchart ${dir}`];
  const layers = [
    ['api', zh ? '接口层 · Controller' : 'API · Controllers'],
    ['service', zh ? '业务服务层 · Service' : 'Services'],
    ['data', zh ? '数据层 · Repository / Entity' : 'Repositories / Entities'],
  ];
  for (const [layer, label] of layers) {
    const arr = kept.filter((n) => n.layer === layer);
    if (!arr.length) continue;
    lines.push(`  subgraph ${sanitizeId('layer_' + layer)}["${label}"]`);
    for (const n of arr) lines.push(`    ${idByName.get(n.name)}["${safeMermaid(n.name)}"]`);
    lines.push('  end');
  }
  const emitted = new Set();
  for (const e of edgeMap.values()) {
    if (!keepSet.has(e.a) || !keepSet.has(e.b) || !idByName.has(e.a) || !idByName.has(e.b)) continue;
    const kind = e.kinds.has('call') ? (zh ? '调用' : 'call') : e.kinds.has('rel') ? (zh ? '关联' : 'rel') : (zh ? '依赖' : 'dep');
    const k = `${e.a}>${e.b}`;
    if (emitted.has(k)) continue; emitted.add(k);
    lines.push(`  ${idByName.get(e.a)} -->|${kind}${e.weight > 1 ? ' ×' + e.weight : ''}| ${idByName.get(e.b)}`);
  }
  if (emitted.size === 0) return null;
  return { code: lines.join('\n'), sources: kept.map((n) => n.file), type: 'module-layered' };
}

// Architecture overview: domain modules + frontend modules grouped by semantic layer
export function buildArchitectureFlowchart(analysis, opts = {}) {
  const zh = opts.zh !== false;
  const dir = opts.dir || 'TB';
  const maxDomains = opts.maxDomains || 12;
  const focusIds = opts.focusIds || null;
  const byId = analysis.moduleById;
  const isFront = (m) => !/:java:/.test(m.key || '') && /frontend|apps[\/-]|web\/|views\/|store|:api\b/i.test((m.key || '') + ' ' + (m.id || ''));
  let nodes = [];
  if (focusIds && focusIds.length) {
    for (const id of focusIds) { const m = byId.get(id); if (m && !['root', 'config'].includes(m.role)) { if (!nodes.some((x) => x.id === m.id)) nodes.push(m); } if (nodes.length >= maxDomains) break; }
  } else {
    const domains = analysis.modules.filter((m) => m.role === 'domain').sort((a, b) => b.importance - a.importance).slice(0, maxDomains);
    const front = analysis.modules.filter((m) => isFront(m) && ['api', 'ui', 'state', 'service'].includes(m.role)).sort((a, b) => b.importance - a.importance).slice(0, 4);
    nodes = [...domains, ...front];
  }
  if (nodes.length < 2) return null;
  // For architecture overview, keep only nodes with at least one edge among the chosen set
  const idSet = new Set(nodes.map((m) => m.id));
  const edges = (analysis.edges || []).filter((e) => idSet.has(e.from) && idSet.has(e.to));
  if (focusIds && !edges.length) return null;
  const mid = (id) => sanitizeId(id);
  const lines = [`flowchart ${dir}`];
  const groups = new Map();
  for (const m of nodes) {
    const g = isFront(m) ? (zh ? '前端应用' : 'Frontend') : m.role === 'domain' ? (zh ? '后端业务领域' : 'Backend Domains') : (zh ? '支撑模块' : 'Supporting Modules');
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(m);
  }
  let gi = 0;
  for (const [label, arr] of groups) {
    lines.push(`  subgraph A${gi++}["${label}"]`);
    for (const m of arr) lines.push(`    ${mid(m.id)}["${safeMermaid(moduleDisplayName(m))}"]`);
    lines.push('  end');
  }
  let n = 0;
  for (const e of edges) {
    const fromM = byId.get(e.from);
    const cross = e.crossStack || (isFront(fromM) && !isFront(byId.get(e.to)));
    lines.push(`  ${mid(e.from)} -->${cross ? `|${zh ? 'API 调用' : 'API'}|` : ''} ${mid(e.to)}`);
    if (++n >= 34) break;
  }
  return { code: lines.join('\n'), sources: nodes.flatMap((m) => (m.keyFiles || []).slice(0, 1)), type: 'architecture' };
}

// ER diagram builder (entities with columns + relation edges derived from @ManyToOne/@JoinColumn etc.)
export function buildEntityErMermaid(allEntities, opts = {}) {
  if (!Array.isArray(allEntities) || allEntities.length < 2) return null;
  const maxEntities = opts.maxEntities || 16;
  const list = [...allEntities].slice(0, maxEntities);
  const names = new Set(list.map((e) => e.name));
  const lines = ['erDiagram'];
  for (const e of list) {
    lines.push(`  ${e.name} {`);
    for (const f of (e.fields || []).slice(0, 12)) {
      const t = String(f.type || 'string').replace(/<.*>|\s+/g, '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 22) || 'field';
      const fn = String(f.column || f.name).replace(/[^A-Za-z0-9_]/g, '_');
      lines.push(`    ${t} ${fn}${f.id ? ' PK' : ''}`);
    }
    lines.push('  }');
  }
  const seen = new Set();
  for (const e of list) {
    for (const f of (e.fields || []).filter((x) => x.relation)) {
      const rel = String(f.relation).split('.').pop();
      if (!names.has(rel) || rel === e.name) continue;
      const k = `${e.name}->${rel}`;
      if (seen.has(k)) continue; seen.add(k);
      lines.push(`  ${e.name} }o--|| ${rel} : "关联"`);
    }
  }
  const relations = lines.filter((l) => l.includes('}o--||')).length;
  if (!relations && list.length < 2) return null;
  return lines.join('\n');
}

// Topic diagram: pick the diagram type & data that fit this topic's semantic role (and avoid duplicates)
export function buildTopicDiagram(doc, analysis, dossiers, usedCodes, zh = true) {
  const used = usedCodes || new Set();
  const title = String(doc.title || '');
  const byId = analysis.moduleById;
  const mods = (doc.moduleIds || []).map((id) => byId.get(id)).filter(Boolean);
  if (!mods.length) return null;
  const unique = (code, sources, type) => {
    if (!code || used.has(code.trim())) return null;
    used.add(code.trim());
    return { code: code.trim(), sources: [...new Set(sources)].filter(Boolean), type };
  };
  // 1) Data model / ER topic
  if (/数据模型|实体关系|ER\b|entity relationship/i.test(title)) {
    const ents = [];
    for (const m of mods) for (const e of dossiers?.dossierByModule?.get(m.id)?.entities || []) if (!ents.some((x) => x.name === e.name)) ents.push(e);
    if (ents.length >= 2) { const code = buildEntityErMermaid(ents, { maxEntities: 12 }); const r = unique(code, ents.map((e) => e.file), 'er'); if (r) return r; }
  }
  // 2) Frontend-backend integration / API client topic
  if (/前后端|API\s*客户端|跨端|接口封装|集成/i.test(title)) {
    const fb = buildFrontendBackendSequence(mods, dossiers, zh);
    if (fb) { const r = unique(fb.code, fb.sources, 'sequence'); if (r) return r; }
  }
  // 3) Architecture overview topic (focused smaller graph, LR to differ from main architecture page TB graph)
  if (/架构|系统设计|模块协作|系统组成/i.test(title)) {
    const arch = buildArchitectureFlowchart(analysis, { zh, maxDomains: 8, dir: 'LR', focusIds: doc.moduleIds || [] });
    if (arch) { const r = unique(arch.code, arch.sources, 'architecture'); if (r) return r; }
  }
  // 3.5) Business domain topics: prefer a domain-layered class/call diagram (Controller -> Service -> Repository/Entity)
  // when the domain has multiple controllers or entities, so sibling domain pages don't all look like sequence diagrams.
  const isMechanism = /工作流|流程|审批|安全|认证|权限|调度|任务|状态机|计算|算法/.test(title);
  const primaryModule = mods[0];
  const primaryDd = dossiers?.dossierByModule?.get(primaryModule.id);
  if (!isMechanism && primaryDd && (((primaryDd.controllers || []).length >= 2) || ((primaryDd.entities || []).length >= 2))) {
    const layered = buildModuleLayeredDiagram(primaryDd, primaryModule, zh, { dir: 'LR', maxNodes: 12 });
    if (layered) {
      const r = unique(layered.code, layered.sources, 'module-layered');
      if (r) return r;
    }
  }
  // 4) Workflow / security / business topics: clean sequence from the PRIMARY module's own chains,
  // trying multiple chains so sibling pages (e.g. architecture security vs security module) never repeat.
  const chains = [];
  // Only the primary (first) module's own chains: dependency modules may have unrelated longer chains
  {
    const dd = dossiers?.dossierByModule?.get(primaryModule.id);
    for (const ch of (dd?.callChains || []).slice(0, 14)) chains.push({ ...ch, moduleId: primaryModule.id });
  }
  const scored = chains.map((ch) => ({ ch, score: cleanChainSteps(ch.steps, 9).length })).filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score || String(a.ch.endpoint).localeCompare(String(b.ch.endpoint)));
  for (const { ch } of scored) {
    const code = buildCleanSequence(ch.steps, zh);
    const r = unique(code, ch.steps.map((s) => s.file), 'sequence');
    if (r) return r;
  }
  // 5) No suitable chain: module collaboration subgraph among involved modules (uses real import edges)
  const ids = new Set(mods.map((m) => m.id));
  const subEdges = (analysis.edges || []).filter((e) => ids.has(e.from) && ids.has(e.to)).slice(0, 20);
  if (subEdges.length) {
    const idx = new Map(mods.map((m, i) => [m.id, i]));
    const lines = ['flowchart LR', ...mods.slice(0, 10).map((m, i) => `  T${i}["${safeMermaid(moduleDisplayName(m))}"]`)];
    for (const e of subEdges) { if (idx.has(e.from) && idx.has(e.to) && idx.get(e.from) < 10 && idx.get(e.to) < 10) lines.push(`  T${idx.get(e.from)} --> T${idx.get(e.to)}`); }
    const r = unique(lines.join('\n'), mods.flatMap((m) => (m.keyFiles || []).slice(0, 1)), 'module-graph');
    if (r) return r;
  }
  // 6) Layered diagram of primary module (LR variant to reduce collision with module page TB diagram)
  const primary = mods[0];
  const pdd = dossiers?.dossierByModule?.get(primary.id);
  if (pdd) {
    const layered = buildModuleLayeredDiagram(pdd, primary, zh, { dir: 'LR', maxNodes: 12 });
    if (layered) { const r = unique(layered.code, layered.sources, 'module-layered'); if (r) return r; }
  }
  return null;
}
