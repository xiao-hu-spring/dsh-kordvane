// Code dossier builder: turns deep-parsed facts into per-module structured dossiers,
// resolves real controller -> service -> repository call chains, and builds workflows.

import path from 'node:path';
import { buildCleanSequence, buildWorkflowFlowchart } from './diagrams.js';

const SCALAR_TYPES = new Set(['String', 'int', 'long', 'boolean', 'double', 'float', 'short', 'byte', 'char', 'Integer', 'Long', 'Boolean', 'Double', 'Float', 'BigDecimal', 'LocalDate', 'LocalDateTime', 'Date', 'Instant', 'UUID', 'Object', 'void', 'List', 'Set', 'Map', 'Collection', 'Optional', 'Page', 'Pageable', 'ResponseEntity', 'ApiResponse', 'PageResponse', 'byte[]']);
const KNOWN_EXTERNAL = new Set(['org', 'com', 'io', 'java', 'jakarta', 'javax', 'lombok', 'net']);

function baseType(type) {
  return String(type || '').replace(/<.*>/, '').replace(/\[\]$/, '').replace(/^.*\./, '').trim();
}

function firstGeneric(type) {
  const m = String(type || '').match(/<\s*([A-Za-z_$][\w$.]*)/);
  return m ? m[1].split('.').pop() : '';
}

function apiGroupPath(p) {
  const parts = String(p || '').split('/').filter(Boolean);
  if (!parts.length) return '/';
  if (parts[0] === 'api' && parts.length > 1) return '/' + parts.slice(1, parts[2] ? 3 : 2).join('/');
  return '/' + parts[0];
}

export function buildDossiers(scan, analysis) {
  const fileByPath = scan.fileMap || new Map(scan.files.map((f) => [f.path, f]));
  const fileToModule = analysis.fileToModule;
  const moduleById = analysis.moduleById;

  // global Java type index
  const classBySimple = new Map();
  const typeEntries = [];
  for (const f of scan.files) {
    if (!f.java) continue;
    const modId = fileToModule.get(f.path);
    for (const t of f.java.types) {
      const entry = { type: t, file: f.path, moduleId: modId, package: f.java.package, fqn: [f.java.package, t.parent, t.name].filter(Boolean).join('.') };
      typeEntries.push(entry);
      if (!classBySimple.has(t.name)) classBySimple.set(t.name, []);
      classBySimple.get(t.name).push(entry);
    }
  }

  // matched frontend calls indexed by file
  const frontendCallsByFile = new Map();
  for (const c of scan.frontendApiCalls || []) {
    if (!frontendCallsByFile.has(c.file)) frontendCallsByFile.set(c.file, []);
    frontendCallsByFile.get(c.file).push(c);
  }
  const routesByFile = new Map();
  for (const r of scan.frontendRoutes || []) {
    if (!routesByFile.has(r.file)) routesByFile.set(r.file, []);
    routesByFile.get(r.file).push(r);
  }

  // ---------- helpers to resolve calls ----------
  function findTypeEntry(simpleName, preferModuleId, fromFile) {
    const list = classBySimple.get(simpleName);
    if (!list || !list.length) return null;
    if (list.length === 1) return list[0];
    if (preferModuleId) { const hit = list.find((e) => e.moduleId === preferModuleId); if (hit) return hit; }
    // imported type in same file
    const f = fromFile ? fileByPath.get(fromFile) : null;
    if (f?.['imports']) {
      for (const imp of f.imports) {
        if (imp.source.split('.').pop() === simpleName && imp.resolved) {
          const hit = list.find((e) => e.file === imp.resolved);
          if (hit) return hit;
        }
      }
    }
    return list[0];
  }

  function fieldTypeMap(entry) {
    const map = new Map();
    for (const fld of entry.type.fields || []) {
      if (fld.static) continue;
      const bt = baseType(fld.type);
      if (!bt || SCALAR_TYPES.has(bt)) continue;
      // prefer collection generic type? keep collection's generic element if useful
      map.set(fld.name, bt);
    }
    return map;
  }

  function resolveCall(call, callerEntry, callerMethod) {
    // returns { targetEntry, targetMethod, label, kind } or null
    let receiver = '', fn = '';
    if (call.includes('.')) {
      const parts = call.split('.');
      receiver = parts[0]; fn = parts[parts.length - 1];
    } else { fn = call; }
    if (['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'super', 'this', 'println', 'size', 'get', 'equals', 'toString', 'hasText', 'isBlank', 'isEmpty', 'of', 'valueOf', 'format', 'stream', 'map', 'filter', 'collect', 'forEach', 'add', 'put', 'contains', 'build'].includes(fn)) return null;

    if (!receiver || receiver === 'this') {
      // same-class call
      const target = (callerEntry.type.methods || []).find((m) => m.name === fn && m !== callerMethod);
      if (target && target.name !== callerMethod.name) return { targetEntry: callerEntry, targetMethod: target, kind: 'self' };
      return null;
    }
    const fields = fieldTypeMap(callerEntry);
    let targetType = fields.get(receiver);
    if (!targetType && classBySimple.has(receiver)) targetType = receiver; // static call ClassName.method
    if (!targetType) {
      // local variable typed? (e.g. order.setX) — skip common entity/DTO local method calls
      return null;
    }
    const targetEntry = findTypeEntry(targetType, callerEntry.moduleId, callerEntry.file);
    if (!targetEntry) return null;
    const targetMethod = (targetEntry.type.methods || []).find((m) => m.name === fn);
    if (targetMethod) return { targetEntry, targetMethod, kind: 'call' };
    // inherited / derived repository methods
    if (/Repository$/.test(targetEntry.type.name) || targetEntry.type.kind === 'interface') {
      return { targetEntry, targetMethod: null, derivedName: fn, kind: 'derived' };
    }
    return null;
  }

  function buildChainForEndpoint(ep, controllerEntry) {
    const steps = [{ kind: 'endpoint', role: 'API 入口', label: `${ep.method} ${ep.path}`, sub: `${controllerEntry.type.name}.${ep.handler}`, file: ep.file, line: ep.line || 1 }];
    const ctrlMethod = (controllerEntry.type.methods || []).find((m) => m.name === ep.handler);
    if (!ctrlMethod) return steps;
    const visited = new Set([`${controllerEntry.file}:${ctrlMethod.name}`]);
    const queue = [{ entry: controllerEntry, method: ctrlMethod, depth: 0 }];
    const MAX_STEPS = 10;
    while (queue.length && steps.length < MAX_STEPS) {
      const { entry, method, depth } = queue.shift();
      if (depth >= 4) continue;
      const calls = method.calls || [];
      let added = 0;
      for (const call of calls) {
        if (steps.length >= MAX_STEPS || added >= 3) break;
        const r = resolveCall(call, entry, method);
        if (!r) continue;
        const te = r.targetEntry; const tm = r.targetMethod;
        const key = `${te.file}:${tm ? tm.name : call}`;
        if (visited.has(key)) continue;
        visited.add(key);
        const tRole = te.type.annotations?.includes('RestController') || te.type.annotations?.includes('Controller') ? 'API 控制器'
          : /Repository$/.test(te.type.name) ? '数据仓储' : te.type.annotations?.includes('Entity') || te.type.table ? '实体模型'
          : te.type.annotations?.includes('Service') || /Service$/.test(te.type.name) ? '业务服务' : te.type.kind === 'interface' ? '接口/组件' : '协作类';
        const label = tm ? `${te.type.name}.${tm.name}` : `${te.type.name}.${r.derivedName || call.split('.').pop()}`;
        steps.push({
          kind: r.kind === 'derived' ? 'repository' : (tRole.includes('业务') ? 'service' : tRole.includes('仓储') || tRole.includes('实体') ? 'data' : 'call'),
          role: r.kind === 'derived' ? '数据仓储(派生查询)' : tRole, label, sub: `${path.posix.basename(te.file)}${tm ? `#L${tm.line}` : ''}`,
          file: te.file, line: tm ? tm.line : te.type.line, call,
          detail: tm ? (tm.summary || tm.doc || tm.signature || '') : 'Spring Data 派生查询方法',
        });
        added++;
        if (r.kind !== 'derived' && tm && tm.calls?.length && depth + 1 < 4) queue.push({ entry: te, method: tm, depth: depth + 1 });
      }
    }
    return steps;
  }

  // ---------- per-module dossiers ----------
  const dossierByModule = new Map();
  const allChains = [];

  for (const m of analysis.modules) {
    const modFiles = m.files.map((p) => fileByPath.get(p)).filter(Boolean);
    const d = {
      moduleId: m.id, controllers: [], services: [], repositories: [], entities: [], enums: [], dtos: [], triggers: [],
      frontendPages: [], frontendApiCalls: [], routes: [], callChains: [], tables: [], packages: [...new Set(modFiles.filter((f) => f.java?.package).map((f) => f.java.package))],
    };
    for (const f of modFiles) {
      if (f.java) {
        const localTypes = f.java.types;
        for (const t of localTypes) {
          if (t.parent) continue;
          const anns = new Set(t.annotations || []);
          if (anns.has('RestController') || anns.has('Controller')) {
            const eps = (f.endpoints || []).filter((e) => e.controller === t.name || (!e.controller && e.file === f.path && e.handler));
            d.controllers.push({
              name: t.name, file: f.path, line: t.nameLine, basePath: (t.requestMappingPaths || [''])[0] || '',
              tag: t.description || t.summary || t.doc || '', endpoints: eps.map((e) => ({
                method: e.method, path: e.path, handler: e.handler, line: e.line, summary: e.summary || '', description: e.description || '',
                params: e.params || [], returns: e.returns || '', permission: e.permission || null, transactional: Boolean(e.transactional),
              })),
            });
            // chains
            for (const ep of eps) {
              const ctrlEntry = findTypeEntry(t.name, m.id, f.path);
              if (!ctrlEntry) continue;
              const steps = buildChainForEndpoint({ ...ep, file: f.path }, ctrlEntry);
              const chain = { endpoint: `${ep.method} ${ep.path}`, handler: `${t.name}.${ep.handler}`, file: f.path, line: ep.line, summary: ep.summary || '', steps, group: apiGroupPath(ep.path), moduleId: m.id };
              d.callChains.push(chain);
              allChains.push(chain);
            }
          } else if (anns.has('Service') || /Service$/.test(t.name)) {
            const fields = (t.fields || []).filter((fld) => !fld.static && !SCALAR_TYPES.has(baseType(fld.type)));
            d.services.push({
              name: t.name, file: f.path, line: t.nameLine, doc: t.doc || '', transactional: anns.has('Service') && (t.methods || []).some((mm) => mm.transactional),
              injected: fields.filter((fld) => classBySimple.has(baseType(fld.type))).map((fld) => ({ field: fld.name, type: baseType(fld.type) })).slice(0, 25),
              methods: (t.methods || []).filter((mm) => !mm.isConstructor && !mm.name.startsWith('lambda$')).slice(0, 70).map((mm) => ({
                name: mm.name, params: (mm.params || []).map((p) => ({ name: p.name, type: p.type })).slice(0, 12), returns: mm.returns || 'void',
                line: mm.line, endLine: mm.endLine, summary: mm.summary || '', doc: mm.doc || '', signature: mm.signature || '',
                transactional: Boolean(mm.transactional), triggers: (mm.triggers || []).map((tr) => tr.type),
                calls: (mm.calls || []).slice(0, 30),
              })),
            });
          } else if (anns.has('Repository') || (/Repository$/.test(t.name) && t.kind === 'interface')) {
            const entity = firstGeneric(t.extends) || '';
            d.repositories.push({
              name: t.name, file: f.path, line: t.nameLine, extends: t.extends || '', entity,
              methods: (t.methods || []).slice(0, 60).map((mm) => ({ name: mm.name, params: (mm.params || []).map((p) => `${p.type} ${p.name}`).slice(0, 6), returns: mm.returns || '', line: mm.line })),
            });
          } else if (anns.has('Entity') || t.table) {
            const isEntity = true;
            d.entities.push({
              name: t.name, file: f.path, line: t.nameLine, table: t.table || '',
              fields: (t.fields || []).filter((fld) => !fld.static && !fld.transient).map((fld) => ({ name: fld.name, column: fld.column || '', type: fld.type, id: Boolean(fld.id), relation: fld.relation || '', line: fld.line })).slice(0, 80),
            });
            d.tables.push({ name: t.table || t.name, entity: t.name, fields: (t.fields || []).filter((fld) => !fld.static && !fld.transient).slice(0, 40).map((fld) => `${fld.column || fld.name}:${fld.type}${fld.relation ? ` -> ${fld.relation}` : ''}`) });
            void isEntity;
          } else if (t.kind === 'enum' && t.enumValues?.length) {
            d.enums.push({ name: t.name, file: f.path, line: t.nameLine, framework: 'Java', values: t.enumValues });
          } else if (t.kind === 'record' || /Dtos?$|Dto$|Request$|Response$|VO$|BO$|Payload$/.test(t.name) || f.path.includes('Dtos.java')) {
            d.dtos.push({ name: t.name, file: f.path, line: t.nameLine, kind: t.kind, fields: (t.fields || []).filter((fld) => !fld.static && (fld.component || !fld.relation)).slice(0, 14).map((fld) => ({ name: fld.name, type: fld.type })) });
          }
          // triggers on any methods
          for (const mm of t.methods || []) {
            for (const tr of mm.triggers || []) d.triggers.push({ kind: tr.type, args: tr.args || '', className: t.name, method: mm.name, file: f.path, line: mm.line });
          }
        }
      }
      if (f.ts) {
        const fp = f.path;
        const isPage = /\/(views|pages|details)\//.test(fp) && /\.(vue|tsx|jsx)$/.test(fp);
        if (isPage) {
          const rts = routesByFile.get(fp) || [];
          const route = rts.find((r) => r.component && fp.endsWith(r.component.replace(/^.*?\//, '').replace(/\.vue$/, '') + '.vue')) || null;
          d.frontendPages.push({
            name: route?.name || path.posix.basename(fp).replace(/\.(vue|tsx|jsx)$/, ''), file: fp, line: 1,
            title: route?.title || '', route: route?.path || '', hooks: f.ts.hooks || [], componentsUsed: (f.ts.componentsUsed || []).slice(0, 20),
            props: f.ts.props || [], emits: f.ts.emits || [],
            apiCalls: (frontendCallsByFile.get(fp) || []).map((c) => ({ method: c.method, path: c.path, handler: c.handler, line: c.line, matched: c.matchedEndpoint ? `${c.matchedEndpoint.controller}.${c.matchedEndpoint.handler}` : '' })).slice(0, 25),
          });
        }
        for (const c of frontendCallsByFile.get(fp) || []) {
          d.frontendApiCalls.push({ method: c.method, path: c.path, handler: c.handler, line: c.line, file: fp, matched: c.matchedEndpoint || null });
        }
        for (const r of routesByFile.get(fp) || []) d.routes.push({ ...r, file: fp });
        for (const en of f.ts.enums || []) {
          if (d.enums.some((e) => e.name === en.name)) continue;
          d.enums.push({ name: en.name, file: fp, line: en.line, framework: 'TypeScript', values: en.values });
        }
      }
    }
    // dedupe enums by name+file
    d.enums = d.enums.filter((e, i, a) => a.findIndex((x) => x.name === e.name && x.file === e.file) === i);
    dossierByModule.set(m.id, d);
  }

  // ---------- workflows: group real call chains by API path group ----------
  const groups = new Map();
  for (const ch of allChains) {
    if (!groups.has(ch.group)) groups.set(ch.group, []);
    groups.get(ch.group).push(ch);
  }
  const workflows = [];
  for (const [grp, chains] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 12)) {
    // choose up to 3 representative chains (prefer longest, distinct endpoints)
    const rich = [...chains].sort((a, b) => b.steps.length - a.steps.length || (b.summary ? 1 : 0) - (a.summary ? 1 : 0));
    const picked = [];
    const seenSig = new Set();
    for (const c of rich) {
      const sig = c.steps.slice(1, 4).map((s) => s.label).join('|');
      if (seenSig.has(sig) && picked.length) continue;
      seenSig.add(sig);
      picked.push(c);
      if (picked.length >= 3) break;
    }
    const rep = picked[0];
    const seqDiagram = rep ? buildCleanSequence(rep.steps, true) : null;
    const flowDiagram = rep ? buildWorkflowFlowchart(rep.steps, true) : null;
    workflows.push({
      name: grp, summary: `与 ${grp} 相关的业务链路（共 ${chains.length} 个接口，以下为代表性实现路径）`,
      steps: rep ? rep.steps.map((s) => ({ ...s, label: s.label, sub: s.sub })) : [],
      chains: picked.map((c) => ({ endpoint: c.endpoint, handler: c.handler, summary: c.summary, file: c.file, line: c.line, steps: c.steps })),
      flowchart: flowDiagram || '', sequenceDiagram: seqDiagram || '',
      endpointCount: chains.length, relatedEndpoints: chains.length,
    });
  }

  return { dossierByModule, workflows, allChains, classBySimple: classBySimple.size };
}

export function dossierToText(d, zh = true) {
  const lines = [];
  if (d.controllers.length) {
    lines.push(zh ? '## REST 接口（控制器）' : '## REST Controllers');
    for (const c of d.controllers) {
      lines.push(`### ${c.name} (${c.file}#L${c.line})${c.tag ? ` — ${c.tag}` : ''}`);
      for (const e of c.endpoints) {
        const params = (e.params || []).map((p) => `${p.name}:${p.in}`).join(', ');
        lines.push(`- ${e.method} ${e.path} → ${c.name}.${e.handler} (${c.file}#L${e.line})${params ? ` params[${params}]` : ''}${e.permission ? ` perm:${e.permission.join(',')}` : ''}${e.summary ? ` — ${e.summary}` : ''}`);
        if (e.description && e.description !== e.summary) lines.push(`  说明: ${e.description.slice(0, 260)}`);
      }
    }
  }
  if (d.services.length) {
    lines.push(zh ? '## 服务类（业务逻辑与关键方法）' : '## Services');
    for (const s of d.services) {
      lines.push(`### ${s.name} (${s.file}#L${s.line})${s.doc ? ` — ${s.doc}` : ''}`);
      if (s.injected.length) lines.push(`注入依赖: ${s.injected.map((x) => `${x.field}:${x.type}`).join(', ')}`);
      for (const mm of s.methods) {
        lines.push(`- ${mm.signature || `${mm.name}(${mm.params.map((p) => p.name).join(',')})`} (L${mm.line}-L${mm.endLine})${mm.transactional ? ' @Transactional' : ''}${mm.summary ? ` — ${mm.summary}` : (mm.doc ? ` — ${mm.doc}` : '')}`);
        if (mm.calls?.length) lines.push(`  关键调用: ${mm.calls.slice(0, 10).join(', ')}`);
      }
    }
  }
  if (d.entities.length) {
    lines.push(zh ? '## 实体与数据表' : '## Entities');
    for (const e of d.entities) {
      lines.push(`### ${e.name}${e.table ? ` → 表 ${e.table}` : ''} (${e.file}#L${e.line})`);
      lines.push('字段: ' + e.fields.map((f) => `${f.column || f.name}:${f.type}${f.id ? '[PK]' : ''}${f.relation ? `→${f.relation}` : ''}`).join(', '));
    }
  }
  if (d.repositories.length) {
    lines.push(zh ? '## 数据仓储' : '## Repositories');
    for (const r of d.repositories) lines.push(`- ${r.name} (${r.file}#L${r.line}) extends ${r.extends || '-'} : ${r.methods.slice(0, 12).map((mm) => mm.name).join(', ')}`);
  }
  if (d.enums.length) {
    lines.push(zh ? '## 枚举与状态值' : '## Enums');
    for (const e of d.enums.slice(0, 12)) lines.push(`- ${e.name} (${e.file}#L${e.line}): ${e.values.slice(0, 20).map((v) => `${v.name}${v.value !== '' ? '=' + v.value : ''}`).join(', ')}`);
  }
  if (d.callChains.length) {
    lines.push(zh ? '## 真实调用链（从 Controller 方法体解析）' : '## Call Chains');
    for (const ch of d.callChains.slice(0, 10)) {
      lines.push(`- ${ch.endpoint} (${ch.handler}) → ${ch.steps.slice(1).map((s) => `${s.label}[${path.posix.basename(s.file)}#L${s.line}]`).join(' → ') || '（无内部调用）'}`);
    }
  }
  if (d.triggers.length) {
    lines.push(zh ? '## 定时任务与事件监听' : '## Triggers');
    for (const tr of d.triggers.slice(0, 12)) lines.push(`- @${tr.kind} ${tr.className}.${tr.method} (${tr.file}#L${tr.line}) ${tr.args}`);
  }
  if (d.frontendPages.length) {
    lines.push(zh ? '## 前端页面与组件' : '## Frontend Pages');
    for (const pg of d.frontendPages.slice(0, 20)) lines.push(`- ${pg.name} (${pg.file}${pg.route ? ` 路由 ${pg.route}` : ''})${pg.title ? ` 标题「${pg.title}」` : ''}${pg.hooks.length ? ` hooks: ${pg.hooks.join(',')}` : ''}${pg.apiCalls.length ? ` 调用接口: ${pg.apiCalls.map((c) => `${c.method} ${c.path}`).join(', ')}` : ''}`);
  }
  if (d.frontendApiCalls.length) {
    lines.push(zh ? '## 前端 API 调用（对应后端）' : '## Frontend API Calls');
    for (const c of d.frontendApiCalls.slice(0, 25)) lines.push(`- ${c.method} ${c.path} ← ${c.handler} (${c.file}#L${c.line})${c.matched ? ` → ${c.matched.controller}.${c.matched.handler} (${c.matched.file}#L${c.matched.line})` : ''}`);
  }
  if (d.routes.length) {
    lines.push(zh ? '## 前端路由' : '## Routes');
    for (const r of d.routes.slice(0, 20)) lines.push(`- ${r.path} name=${r.name || '-'}${r.component ? ` → ${r.component}` : ''}${r.title ? ` 「${r.title}」` : ''}`);
  }
  return lines.join('\n');
}
