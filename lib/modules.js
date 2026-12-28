// Domain-oriented module partitioning & dependency graph.
// Java packages become per-domain modules; Vue/TS apps split by views/api/store/router/... layers.

import path from 'node:path';

export const ROLE_DEFS = {
  domain: { label: '业务领域模块', en: 'Business Domain' },
  api: { label: '接口与路由', en: 'API & Routes' },
  service: { label: '业务逻辑与服务', en: 'Domain & Services' },
  data: { label: '数据模型与存储', en: 'Data & Persistence' },
  ui: { label: 'UI 组件与页面', en: 'UI Components & Pages' },
  state: { label: '状态管理', en: 'State Management' },
  hook: { label: 'Hooks 与组合逻辑', en: 'Hooks & Composables' },
  middleware: { label: '中间件与认证授权', en: 'Middleware & Auth' },
  util: { label: '工具函数与通用库', en: 'Utilities & Shared Lib' },
  type: { label: '类型与接口契约', en: 'Types & Contracts' },
  config: { label: '配置与常量', en: 'Config & Constants' },
  test: { label: '测试与质量保障', en: 'Tests & Quality' },
  script: { label: '脚本、CLI 与任务', en: 'Scripts, CLI & Jobs' },
  infra: { label: '基础设施与部署', en: 'Infrastructure & Deploy' },
  docs: { label: '文档与示例', en: 'Docs & Examples' },
  root: { label: '项目入口与根配置', en: 'Root & Entry Points' },
  mixed: { label: '综合模块', en: 'Module' },
};

const CODE_MODULE_LANGS = new Set(['ts', 'tsx', 'js', 'jsx', 'vue', 'svelte', 'astro', 'py', 'go', 'rs', 'java', 'cs', 'cpp', 'php', 'rb', 'swift', 'dart', 'scala', 'lua', 'prisma', 'proto']);
const LAYER_DIRS = new Set(['api', 'apis', 'router', 'routes', 'store', 'stores', 'layouts', 'layout', 'utils', 'helper', 'helpers', 'adapter', 'adapters', 'locales', 'locale', 'config', 'configs', 'types', 'composables', 'hooks']);
const VIEW_DIRS = new Set(['views', 'pages', 'components', 'details', 'screens', 'layouts', 'modules', 'features']);

function isTestFile(rel) {
  return /(^|\/)(__tests__|tests?|specs?|e2e)(\/|$)|\.(test|spec)\.[^.]+$|(^|\/)test_[^/]+\.py$|_test\.go$/i.test(rel);
}
function isStyle(rel) { return /\.(css|scss|less|sass|styl)$/i.test(rel); }
function slugify(text) {
  return (String(text || '').replace(/[^A-Za-z0-9\u4e00-\u9fa5._-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()) || 'module';
}
function fileStem(rel) { return path.posix.basename(rel).replace(/\.[^.]+$/, ''); }
function fileBase(rel) { return path.posix.basename(rel); }

function isModuleWorthy(f) {
  if (isStyle(f.path) || isTestFile(f.path)) return false;
  if (f.java) {
    if (!/\/src\/main\/(?:java|kotlin)\//.test(f.path)) return false;
    return true;
  }
  if (f.lang === 'java' && !/\.(java|kt)$/.test(f.path)) return false;
  if (CODE_MODULE_LANGS.has(f.lang)) return true;
  return false;
}

export function analyzeModules(scan) {
  const files = scan.files || [];
  const dirCounts = new Map();
  for (const f of files) {
    const segs = f.path.split('/');
    for (let i = 1; i < segs.length; i++) {
      const d = segs.slice(0, i).join('/');
      dirCounts.set(d, (dirCounts.get(d) || 0) + 1);
    }
  }

  // Java base package per project dir: dominant 3-segment package prefix by file count
  // (robust against outlier packages such as Flyway db.migration)
  const javaPkgSets = new Map();
  for (const f of files) {
    if (!f.java?.package) continue;
    const m = f.path.match(/^(.*?)\/src\/main\/(?:java|kotlin)\//);
    if (!m) continue;
    if (!javaPkgSets.has(m[1])) javaPkgSets.set(m[1], new Map());
    const pkgMap = javaPkgSets.get(m[1]);
    pkgMap.set(f.java.package, (pkgMap.get(f.java.package) || 0) + 1);
  }
  const javaBase = new Map();
  for (const [prefix, pkgMap] of javaPkgSets) {
    const candCounts = new Map();
    for (const [pkg, cnt] of pkgMap) {
      const segs = pkg.split('.');
      const keep = segs.length > 3 ? 3 : Math.max(1, segs.length - 1);
      const cand = segs.slice(0, keep).join('.');
      candCounts.set(cand, (candCounts.get(cand) || 0) + cnt);
    }
    const best = [...candCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best) javaBase.set(prefix, best[0].replace(/\./g, '/'));
  }
  // workspace dirs & app dirs
  const wsDirs = [...new Set((scan.workspacePackages || []).map((w) => w.dir))].sort((a, b) => b.length - a.length);
  const wsDirSet = new Set(wsDirs);
  const appDirs = new Set();
  for (const d of wsDirs) {
    if (/(^|\/)(apps|admin|web|portal)\//.test(d + '/') || /(^|\/)(apps)\//.test(d + '/')) appDirs.add(d);
    if (dirCounts.get(d + '/src/views') || dirCounts.get(d + '/src/main.ts') || dirCounts.get(d + '/src/router')) appDirs.add(d);
  }
  for (const [d] of dirCounts) {
    if (/(^|\/)src[\/]?$/.test(d) && (dirCounts.get((d ? d + '/' : '') + 'views') || dirCounts.get((d ? d + '/' : '') + 'router') || dirCounts.get((d ? d + '/' : '') + 'api'))) {
      const prefix = d === 'src' ? '' : d.slice(0, -4).replace(/\/$/, '');
      if (!wsDirSet.has(prefix) || prefix === '') appDirs.add(prefix);
    }
  }
  const ctx = { javaBase, dirCounts, wsDirs, wsDirSet, appDirs };

  function wsDirForRel(rel) {
    for (const d of wsDirs) if (rel === d || rel.startsWith(d + '/')) return d;
    return null;
  }

  function computeKey(rel) {
    // 1) Java main sources -> per domain package (domain + optional subdomain when substantial)
    const jm = rel.match(/^(.*?)\/src\/main\/(?:java|kotlin)\/(.+)$/);
    if (jm) {
      const prefix = jm[1];
      const parts = jm[2].split('/').slice(0, -1);
      const dir = parts.join('/');
      const base = javaBase.get(prefix);
      let sub = base && (dir === base || dir.startsWith(base + '/')) ? dir.slice(base.length).replace(/^\//, '') : dir;
      if (!sub) return `${prefix}:java:root`;
      const segs = sub.split('/');
      if (segs[1]) {
        const subDir = `${prefix}/src/main/java/${base || dir}/${segs[0]}/${segs[1]}`;
        const subCount = dirCounts.get(subDir) || 0;
        if (subCount >= 4 && subCount >= (dirCounts.get(`${prefix}/src/main/java/${base || dir}/${segs[0]}`) || 1) * 0.25) return `${prefix}:java:${segs[0]}/${segs[1]}`;
      }
      return `${prefix}:java:${segs[0]}`;
    }
    // 2) application / library sources under /src/
    const si = rel.lastIndexOf('/src/');
    if (si >= 0) {
      const prefix = rel.slice(0, si);
      const rest = rel.slice(si + 5).split('/');
      const wsDir = wsDirForRel(prefix);
      if (appDirs.has(prefix)) {
        const s0 = rest[0] || 'root';
        const s1 = rest[1];
        let subKey;
        if (VIEW_DIRS.has(s0) && s1 && rest.length >= 3) subKey = `${s0}/${s1}`;
        else if (LAYER_DIRS.has(s0)) subKey = s0;
        else if (['views', 'pages', 'components', 'details', 'layouts'].includes(s0)) subKey = s0;
        else subKey = s0;
        return `${prefix || 'app'}:${subKey}`;
      }
      if (wsDir) {
        return wsDir;
      }
      // generic app without workspace package (root src), e.g. src/views/... -> key "views/entrust"
      if (prefix === '') {
        const s0 = rest[0] || 'root';
        const s1 = rest[1];
        if (VIEW_DIRS.has(s0) && s1 && rest.length >= 3) return `${s0}/${s1}`;
        return s0;
      }
      // other project source: prefix + first src segments
      return `${prefix}:${rest.slice(0, Math.min(2, rest.length - 1)).join('/') || 'root'}`;
    }
    // 3) root-level app folders (Next.js app/, pages/, components/)
    if (/^(app|pages|components|views|features|modules|routes|api)\//.test(rel)) {
      const segs = rel.split('/');
      return segs.length >= 3 ? `${segs[0]}/${segs[1]}` : segs[0];
    }
    // 4) workspace package (non-src files included only if code; handled)
    const ws = wsDirForRel(rel);
    if (ws) return ws;
    // 5) fallback
    const dir = path.posix.dirname(rel);
    if (dir === '.') return '__root__';
    const segs = dir.split('/');
    return segs.length >= 2 ? segs.slice(0, 2).join('/') : dir;
  }

  // Bucket module-worthy files
  const buckets = new Map();
  let codeFiles = files.filter(isModuleWorthy);
  // exclude dev/scripts folders from module graph when real product code exists
  const hasProductCode = codeFiles.some((f) => !/(^|\/)(scripts?|tools)\//.test(f.path));
  if (hasProductCode) codeFiles = codeFiles.filter((f) => !/(^|\/)(scripts?|tools)\//.test(f.path));
  if (!codeFiles.length) codeFiles = files.filter((f) => !isStyle(f.path) && !isTestFile(f.path));
  for (const f of codeFiles) {
    const key = computeKey(f.path);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(f);
  }
  // split oversized domain module (e.g. src/main/java/.../common with many files) by subfolder when possible
  const finalBuckets = new Map();
  for (const [key, list] of buckets) {
    if (key.includes(':java:') && list.length > 90) {
      // handled by computeKey for subpackages mostly; leave as is if still too large
    }
    finalBuckets.set(key, list);
  }
  // drop empty; order later
  const moduleFiles = [...finalBuckets.entries()].filter(([, l]) => l.length > 0);

  const modules = [];
  const fileToModule = new Map();
  const moduleById = new Map();
  const usedIds = new Set();
  const fileByPath = new Map(files.map((f) => [f.path, f]));

  // helpers for role & title
  function roleForFile(f) {
    if (f.java) {
      const types = f.java.types || [];
      const anns = new Set(types.flatMap((t) => t.annotations || []));
      if (anns.has('RestController') || anns.has('Controller')) return 'api';
      if (anns.has('Repository') || types.some((t) => t.kind === 'interface' && (/Repository$/.test(t.name) || (t.extends || '').match(/Repository|JpaRepository|CrudRepository/)))) return 'data';
      if (types.some((t) => (t.annotations || []).includes('Entity') || t.table)) return 'data';
      if (anns.has('Service') || /Service$/.test(fileStem(f.path))) return 'service';
      if (anns.has('Configuration') || anns.has('ConfigurationProperties')) return 'config';
      if (anns.has('RestControllerAdvice') || anns.has('ControllerAdvice') || anns.has('Aspect') || /\/security\//.test(f.path)) return 'middleware';
      if (types.some((t) => t.kind === 'enum' || t.kind === 'record')) return 'type';
      if (/Task|Scheduler|Listener|Handler/.test(fileStem(f.path))) return 'service';
      return 'service';
    }
    if (f.ts?.apiCalls?.length && /\/api\//.test(f.path)) return 'api';
    if (/\/api\/|\/apis\//.test(f.path)) return 'api';
    if (/\/router\/|\/routes?\//.test(f.path)) return 'config';
    if (/\/stores?\/|\/pinia\//.test(f.path)) return 'state';
    if (/\/(views|components|layouts|details)\//.test(f.path)) return 'ui';
    if (/\/(utils|helpers)\//.test(f.path)) return 'util';
    if (/\/(composables|hooks)\//.test(f.path)) return 'hook';
    if (/\/adapter\//.test(f.path)) return 'util';
    if (/\.vue$/.test(f.path)) return 'ui';
    if (/management|config|settings|preferences|constant/i.test(f.path)) return 'config';
    return null;
  }

  function inferModuleRole(key, list) {
    if (key === '__root__' || key.endsWith(':java:root')) return 'root';
    const votes = {};
    for (const f of list) {
      const r = roleForFile(f);
      if (r) votes[r] = (votes[r] || 0) + 1 + Math.min(2, (f.symbols?.length || 0) * 0.05);
    }
    const sym = (r) => votes[r] || 0;
    // Java domain package with controller + service/data = domain facet
    if (key.includes(':java:')) {
      if (sym('api') > 0 && (sym('service') > 0 || sym('data') > 0)) return 'domain';
      if (sym('api') > 0 && list.some((f) => f.java?.types?.some((t) => t.annotations?.includes('RestController')))) return 'api';
      if (/(java:common|java:config$|java:web$)/.test(key)) return /java:config$/.test(key) ? 'config' : 'util';
      if (/java:security/.test(key)) return 'middleware';
    }
    const keyLower = key.toLowerCase();
    if (/:api\b|\/api$|\bapi\//.test(keyLower) && !keyLower.includes('java:')) return 'api';
    if (keyLower.includes('views/') || keyLower.includes('components/') || keyLower.includes('details/') || keyLower.includes('ui-kit') || keyLower.includes('layouts') || keyLower.includes('web-ele') && keyLower.includes(':root')) return 'ui';
    if (keyLower.includes('stores') || keyLower.includes(':store')) return 'state';
    if (keyLower.includes(':/router') || keyLower.includes(':router') || keyLower.includes(':config') || keyLower.includes('configs')) return 'config';
    if (keyLower.includes('utils') || keyLower.includes('shared') || keyLower.includes('composables') || keyLower.includes('hooks')) return 'util';
    if (keyLower.includes('locales')) return 'config';
    if (keyLower.includes('types') || keyLower.includes('typings')) return 'type';
    const ranked = Object.entries(votes).sort((a, b) => b[1] - a[1]);
    if (ranked.length) return ranked[0][0];
    return 'mixed';
  }

  function moduleTitle(key) {
    const m = key.match(/^(.*?):java:(.+)$/);
    if (m) {
      const DOMAIN_NAMES = {
        entrust: '委托单', contract: '合同', acceptance: '验收', settlement: '结算', pricing: '定价', external: '外协与询价',
        internal: '内部加工', workflow: '工作流', workflowops: '流程运维', organization: '组织与用户', security: '安全与认证',
        attachment: '附件与文件', notification: '通知', audit: '审计日志', backup: '备份恢复', common: '公共基础',
        'common/imports': '数据导入', 'common/query': '单据查询', 'common/excel': 'Excel 导出', 'common/print': '单据打印',
        unitprice: '单价业务', web: '系统状态', config: '配置', 'security/sso': '单点登录', 'security/wecom': '企业微信集成',
        'workflow/config': '工作流配置与运行时',
      };
      const sub = m[2];
      const label = DOMAIN_NAMES[sub] || sub.split('/').pop();
      const proj = m[1] ? m[1].split('/').slice(-2).join('/') : '';
      return `后端 · ${label}（${sub}${proj ? ` @ ${proj}` : ''}）`;
    }
    const c = key.match(/^(.*?):(.+)$/);
    if (c) {
      const prefix = c[1];
      const sub = c[2];
      const shortPrefix = prefix ? prefix.split('/').slice(-2).join('/') : 'app';
      return `${shortPrefix} · ${sub}`;
    }
    if (key === 'frontend' || key === 'backend') return `${key} 根配置`;
    return key;
  }

  for (const [key, list] of moduleFiles) {
    list.sort((a, b) => a.path.localeCompare(b.path));
    const idBase = key === '__root__' ? 'root' : slugify(key);
    let id = idBase, n = 2;
    while (usedIds.has(id)) id = `${idBase}-${n++}`;
    usedIds.add(id);
    for (const f of list) fileToModule.set(f.path, id);
    const role = inferModuleRole(key, list);
    const roleDef = ROLE_DEFS[role] || ROLE_DEFS.mixed;
    const loc = list.reduce((s, f) => s + f.lines, 0);
    const title = moduleTitle(key);
    const mod = {
      id, key, title, shortName: key.includes(':') ? key.split(':').slice(1).join(':') : key,
      role, roleLabel: roleDef.label, roleLabelEn: roleDef.en,
      fileCount: list.length, loc,
      languageStats: countBy(list, (f) => f.lang),
      files: list.map((f) => f.path),
      fileDetails: list.map((f) => ({
        path: f.path, lang: f.lang, lines: f.lines, roleTag: fileRoleOf(f), exportedCount: f.exports?.length || 0,
        endpoints: f.endpoints?.length || 0, models: f.models?.length || 0, fanIn: f.fanIn || 0, fanOut: f.fanOut || 0,
        hubScore: f.hubScore || 0, symbols: (f.symbols || []).slice(0, 6).map((s) => s.name),
        javaTypes: f.java ? f.java.types.filter((t) => !t.parent && t.kind !== 'record' || t.kind === 'record' && f.java.types.indexOf(t) < 6).slice(0, 6).map((t) => `${t.kind} ${t.name}`) : undefined,
      })),
      exports: collectModuleExports(list),
      endpoints: list.flatMap((f) => (f.endpoints || []).filter((e) => !e.side || e.side !== 'frontend').map((e) => ({ ...e, file: f.path }))).slice(0, 300),
      models: list.flatMap((f) => (f.models || []).map((mm) => ({ ...mm, file: f.path }))).slice(0, 120),
      enums: list.flatMap((f) => [
        ...((f.java?.types || []).filter((t) => t.kind === 'enum').map((t) => ({ name: t.name, values: t.enumValues || [], file: f.path, line: t.line, framework: 'Java' }))),
        ...((f.ts?.enums || []).map((e) => ({ name: e.name, values: e.values, file: f.path, line: e.line, framework: 'TypeScript' }))),
      ]),
      frontendCalls: list.flatMap((f) => (f.ts?.apiCalls || []).map((c) => ({ ...c, file: f.path }))),
      routes: list.flatMap((f) => (f.ts?.routes || []).map((r) => ({ ...r, file: f.path }))),
      envVars: [...new Set(list.flatMap((f) => (f.envRefs || []).map((e) => e.name)))].slice(0, 60),
      todos: list.flatMap((f) => (f.todos || []).map((t) => ({ ...t, file: f.path }))).slice(0, 40),
      dependencies: [], dependents: [], dependencyEdges: [], dependentEdges: [],
      externalDeps: [], cyclesWith: [], layer: 0, cohesion: 1, summary: '', summaryEn: '',
    };
    modules.push(mod);
    moduleById.set(id, mod);
  }

  // module dependency edges from resolved imports
  const edgeMap = new Map();
  for (const f of files) {
    const fromId = fileToModule.get(f.path);
    if (!fromId) continue;
    for (const imp of f.imports || []) {
      if (!imp.resolved) continue;
      const toId = fileToModule.get(imp.resolved);
      if (!toId || toId === fromId) continue;
      const ek = `${fromId}->${toId}`;
      if (!edgeMap.has(ek)) edgeMap.set(ek, { from: fromId, to: toId, weight: 0, samples: [], crossStack: false });
      const ed = edgeMap.get(ek);
      ed.weight += 1 + (imp.names?.length ? Math.min(3, imp.names.length) * 0.3 : 0);
      if (ed.samples.length < 4 && !ed.samples.some((s) => s.fromFile === f.path)) ed.samples.push({ fromFile: f.path, toFile: imp.resolved, names: (imp.names || []).slice(0, 6) });
    }
  }
  // cross-stack edges via frontend API calls matched to backend endpoints
  for (const c of scan.frontendApiCalls || []) {
    if (!c.matchedEndpoint) continue;
    const fromId = fileToModule.get(c.file);
    const toId = fileToModule.get(c.matchedEndpoint.file);
    if (!fromId || !toId || fromId === toId) continue;
    const ek = `${fromId}->${toId}`;
    if (!edgeMap.has(ek)) edgeMap.set(ek, { from: fromId, to: toId, weight: 0, samples: [], crossStack: true });
    const ed = edgeMap.get(ek);
    ed.weight += 2;
    ed.crossStack = true;
    if (ed.samples.length < 4 && !ed.samples.some((s) => s.fromFile === c.file)) ed.samples.push({ fromFile: c.file, toFile: c.matchedEndpoint.file, names: [`${c.method} ${c.path}`], api: true });
  }

  // external deps per module
  for (const m of modules) {
    const extMap = new Map();
    for (const rel of m.files) {
      const f = fileByPath.get(rel);
      if (!f) continue;
      for (const imp of f.imports || []) {
        if (imp.external) extMap.set(imp.external, (extMap.get(imp.external) || 0) + 1);
      }
    }
    m.externalDeps = [...extMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([name, count]) => ({ name, count }));
  }

  const edges = [...edgeMap.values()].sort((a, b) => b.weight - a.weight);
  for (const e of edges) {
    e.weight = Math.round(e.weight * 10) / 10;
    const from = moduleById.get(e.from), to = moduleById.get(e.to);
    if (!from || !to) continue;
    from.dependencyEdges.push({ to: e.to, weight: e.weight, samples: e.samples, crossStack: e.crossStack });
    to.dependentEdges.push({ from: e.from, weight: e.weight, samples: e.samples, crossStack: e.crossStack });
  }
  for (const m of modules) {
    m.dependencyEdges.sort((a, b) => b.weight - a.weight);
    m.dependentEdges.sort((a, b) => b.weight - a.weight);
    m.dependencies = m.dependencyEdges.map((x) => x.to);
    m.dependents = m.dependentEdges.map((x) => x.from);

    let internalImports = 0, crossImports = 0;
    for (const rel of m.files) {
      const f = fileByPath.get(rel);
      for (const dep of f?.dependsOn || []) {
        if (fileToModule.get(dep) === m.id) internalImports++; else crossImports++;
      }
    }
    m.cohesion = Number((internalImports / Math.max(1, internalImports + crossImports)).toFixed(2));

    const sortedFiles = [...m.fileDetails].sort((a, b) => {
      const wa = (a.roleTag === 'entry' ? 30 : a.roleTag === m.role ? 15 : 0) + a.hubScore + a.exportedCount * 0.5;
      const wb = (b.roleTag === 'entry' ? 30 : b.roleTag === m.role ? 15 : 0) + b.hubScore + b.exportedCount * 0.5;
      return wb - wa;
    });
    m.keyFiles = sortedFiles.slice(0, 12).map((f) => f.path);

    // summaries
    const apiCount = m.endpoints.length;
    const m6 = m.id;
    const depNames = m.dependencies.slice(0, 6).map((id) => moduleById.get(id)?.title || id);
    const depByNames = m.dependents.slice(0, 6).map((id) => moduleById.get(id)?.title || id);
    const topExp = m.exports.slice(0, 6).map((e) => e.name);
    const parts = [];
    parts.push(`${m.title}：${m.roleLabel}，包含 ${m.fileCount} 个源文件（约 ${m.loc.toLocaleString()} 行代码）。`);
    if (topExp.length) parts.push(`核心类/符号：${topExp.map((s) => `\`${s}\``).join('、')}。`);
    if (apiCount) parts.push(`对外暴露 ${apiCount} 个 REST 接口（如 ${m.endpoints.slice(0, 4).map((e) => `\`${e.method} ${e.path}\``).join('、')}）。`);
    if (m.models.length) parts.push(`包含 ${m.models.length} 个数据模型/实体（如 ${m.models.slice(0, 5).map((x) => `\`${x.name}\``).join('、')}）。`);
    if (depNames.length) parts.push(`依赖 ${m.dependencies.length} 个模块（${depNames.join('、')}），被 ${m.dependents.length} 个模块引用${depByNames.length ? `（如 ${depByNames.join('、')}）` : ''}。`);
    else if (m.dependents.length) parts.push(`作为基础模块被 ${m.dependents.length} 个上层模块依赖（如 ${depByNames.join('、')}）。`);
    else parts.push('相对独立，与其他模块耦合较少。');
    m.summary = parts.join('');
    m.summaryEn = `${m.title}: ${m.fileCount} files (~${m.loc} LOC). ${apiCount} endpoints, ${m.models.length} models, depends on ${m.dependencies.length} modules, used by ${m.dependents.length} modules.`;
    void m6;
  }

  // Tarjan SCC for module-level cycles
  const cycles = findSccs(modules, (m) => m.dependencies);
  for (const comp of cycles) for (const id of comp) moduleById.get(id).cyclesWith = comp.filter((x) => x !== id);
  const cycleList = cycles.filter((c) => c.length > 1).map((c) => c.map((id) => moduleById.get(id)));
  const fileNodes = files.filter((f) => (f.dependsOn || []).length > 0).map((f) => ({ id: f.path, dependencies: f.dependsOn }));
  const fileCycles = findSccs(fileNodes, (n) => n.dependencies || []).slice(0, 25).map((grp) => grp.slice(0, 12));

  // topological layering
  const layerMemo = new Map();
  const inStack = new Set();
  const computeLayer = (id) => {
    if (layerMemo.has(id)) return layerMemo.get(id);
    if (inStack.has(id)) return 0;
    inStack.add(id);
    const m = moduleById.get(id);
    const deps = m.dependencies.filter((depId) => moduleById.has(depId));
    const l = deps.length ? 1 + Math.max(...deps.map(computeLayer)) : 0;
    inStack.delete(id);
    layerMemo.set(id, l);
    return l;
  };
  for (const m of modules) m.layer = computeLayer(m.id);

  // importance & sort
  for (const m of modules) {
    m.importance = Number(((m.dependents.length * 5 + m.dependencies.length * 2 + m.fileCount * 0.5 + m.endpoints.length * 4 + m.models.length * 1.5 + (m.role === 'domain' ? 10 : 0))) .toFixed(1));
  }
  modules.sort((a, b) => b.importance - a.importance || a.id.localeCompare(b.id));

  // entry points
  const entrySet = new Map();
  const addEntry = (rel, reason) => {
    if (!rel) return;
    const clean = String(rel).replace(/^\.\//, '');
    const candidates = [clean, clean.replace(/\.(mjs|cjs)$/, '.js'), clean.replace(/\.js$/, '.ts'), clean.replace(/\.js$/, '.tsx'), clean + '.ts', clean + '.js', clean + '.py'];
    for (const c of candidates) if (fileByPath.has(c) && !entrySet.has(c)) { entrySet.set(c, reason); return; }
  };
  if (scan.pkg?.main) addEntry(scan.pkg.main, 'package.json main');
  if (scan.pkg?.module) addEntry(scan.pkg.module, 'package.json module');
  if (scan.pkg?.bin) {
    const bins = typeof scan.pkg.bin === 'string' ? [scan.pkg.bin] : Object.values(scan.pkg.bin || {});
    for (const b of bins) addEntry(b, 'package.json bin');
  }
  for (const f of files) {
    if (f.java) {
      for (const t of f.java.types) {
        if (t.annotations?.includes('RestController')) { if (!entrySet.has(f.path)) entrySet.set(f.path, `Spring REST 控制器 ${t.name}`); break; }
        if (t.annotations?.includes('SpringBootApplication')) { if (!entrySet.has(f.path)) entrySet.set(f.path, 'Spring Boot 启动类'); break; }
      }
    }
    if (/\/src\/(main|index)\.(ts|tsx|js)$/.test(f.path) && f.path.includes('/apps/')) addEntry(f.path, '前端应用入口');
    if (/\/src\/main\.(ts|tsx|js)$/.test(f.path) || /^src\/main\.(ts|tsx|js)$/.test(f.path)) addEntry(f.path, '应用入口 main');
    if (/\/src\/App\.(tsx|vue|jsx)$/.test(f.path)) addEntry(f.path, '根组件 App');
    if (/(^|\/)main\.(go)$/.test(f.path) || /^cmd\/[^/]+\/main\.go$/.test(f.path)) addEntry(f.path, 'Go 入口');
    if (/(^|\/)main\.rs$/.test(f.path)) addEntry(f.path, 'Rust 入口');
    if (/(^|\/)manage\.py$/.test(f.path)) addEntry(f.path, 'Django 入口');
    if (/(^|\/)app\/(layout|page)\.(tsx|jsx|vue)$/.test(f.path)) addEntry(f.path, 'Next.js/App 根入口');
  }
  for (const ws of scan.workspacePackages || []) {
    for (const base of ['src/index.ts', 'src/index.tsx', 'src/main.ts', 'index.ts', 'src/index.js']) if (fileByPath.has(`${ws.dir}/${base}`)) { if (!entrySet.has(`${ws.dir}/${base}`)) entrySet.set(`${ws.dir}/${base}`, `${ws.name} 包入口`); break; }
  }
  for (const sp of scan.subProjects || []) {
    if (sp.type === 'jvm') {
      for (const f of files) if (f.path.startsWith(sp.dir + '/') && f.java?.types?.some((t) => t.annotations?.includes('SpringBootApplication'))) { if (!entrySet.has(f.path)) entrySet.set(f.path, `${sp.name} 启动类`); }
    }
  }
  const entryPoints = [...entrySet.entries()].map(([file, reason]) => ({ file, reason, moduleId: fileToModule.get(file) || null }));

  // top hub files (code only)
  const topHubFiles = [...files]
    .filter((f) => CODE_MODULE_LANGS.has(f.lang) && !isTestFile(f.path) && !isStyle(f.path))
    .sort((a, b) => (b.hubScore || 0) - (a.hubScore || 0) || (b.fanIn || 0) - (a.fanIn || 0))
    .slice(0, 50)
    .map((f) => ({
      path: f.path, fanIn: f.fanIn || 0, fanOut: f.fanOut || 0, hubScore: f.hubScore || 0, lines: f.lines,
      moduleId: fileToModule.get(f.path), summary: topSummaryOfFile(f),
      role: roleForFile(f) || 'mixed',
    }));

  const workflows = inferWorkflows(scan, modules, fileToModule, entryPoints);
  const tree = buildDirectoryTree(scan, modules, fileToModule, entrySet);
  const orphanModules = modules.filter((m) => !m.dependencies.length && !m.dependents.length && !['root', 'config'].includes(m.role) && !m.id.endsWith('root')).map((m) => m.id);

  return {
    modules, moduleById, fileToModule, edges: edges.map((e) => ({ from: e.from, to: e.to, weight: Math.round(e.weight * 10) / 10, crossStack: Boolean(e.crossStack) })),
    cycles: cycleList.map((group) => group.map((m) => ({ id: m.id, title: m.title, shortName: m.shortName }))),
    fileCycles, entryPoints, topHubFiles, orphanModules, workflows, tree, roleDefs: ROLE_DEFS,
  };
}

function fileRoleOf(f) {
  if (isTestFile(f.path)) return 'test';
  if (f.java) {
    const types = f.java.types || [];
    const anns = new Set(types.flatMap((t) => t.annotations || []));
    if (anns.has('RestController') || anns.has('Controller')) return 'api';
    if (anns.has('Service')) return 'service';
    if (anns.has('Repository') || types.some((t) => t.annotations?.includes('Entity') || t.table)) return 'data';
    if (anns.has('Configuration')) return 'config';
    if (anns.has('RestControllerAdvice') || anns.has('ControllerAdvice')) return 'middleware';
    if (types.some((t) => t.kind === 'enum')) return 'enum';
    if (types.some((t) => t.kind === 'record')) return 'type';
    return 'class';
  }
  if (/\/views\//.test(f.path)) return 'page';
  if (/\/components\//.test(f.path)) return 'component';
  if (/\/api\//.test(f.path)) return 'api-client';
  if (/\/router\//.test(f.path)) return 'router';
  if (/\/store\//.test(f.path)) return 'store';
  if (/\/utils\//.test(f.path)) return 'util';
  return 'file';
}

function countBy(list, fn) { const out = {}; for (const x of list) { const k = fn(x); out[k] = (out[k] || 0) + 1; } return out; }

function collectModuleExports(files) {
  const out = [];
  const seen = new Set();
  const sorted = [...files].sort((a, b) => (b.hubScore || 0) - (a.hubScore || 0));
  for (const f of sorted) {
    for (const s of f.symbols || []) {
      if (!s.exported || s.kind === 'method') continue;
      if (seen.has(s.name)) continue;
      seen.add(s.name);
      out.push({ name: s.name, kind: s.kind, file: f.path, line: s.line, endLine: s.endLine, doc: s.doc || '', signature: s.signature || '' });
      if (out.length >= 90) return out;
    }
  }
  return out;
}

function findSccs(nodes, getDeps) {
  let index = 0;
  const stack = [];
  const onStack = new Set();
  const idxMap = new Map();
  const low = new Map();
  const out = [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const visit = (id) => {
    idxMap.set(id, index); low.set(id, index); index++;
    stack.push(id); onStack.add(id);
    const node = nodeMap.get(id);
    for (const dep of getDeps(node) || []) {
      if (!nodeMap.has(dep)) continue;
      if (!idxMap.has(dep)) { visit(dep); low.set(id, Math.min(low.get(id), low.get(dep))); }
      else if (onStack.has(dep)) low.set(id, Math.min(low.get(id), idxMap.get(dep)));
    }
    if (low.get(id) === idxMap.get(id)) {
      const comp = [];
      let w;
      do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== id);
      if (comp.length > 1) out.push(comp);
    }
  };
  for (const n of nodes) if (!idxMap.has(n.id)) visit(n.id);
  return out;
}

function topSummaryOfFile(f) {
  const main = (f.symbols || []).filter((s) => s.kind !== 'method').slice(0, 3).map((s) => s.name);
  return main.length ? `定义/导出: ${main.join(', ')}` : `${f.lang} 文件`;
}

function inferWorkflows(scan, modules, fileToModule, entryPoints) {
  // lightweight fallback (deep call chains are built in dossier.js)
  void scan; void modules; void fileToModule; void entryPoints;
  return [];
}

function buildDirectoryTree(scan, modules, fileToModule, entrySet) {
  const rootNode = { name: scan.pkg?.name || 'root', path: '', type: 'dir', childrenMap: new Map(), files: [] };
  const getDir = (parts) => {
    let cur = rootNode; let p = '';
    for (const part of parts) {
      p = p ? `${p}/${part}` : part;
      if (!cur.childrenMap.has(part)) cur.childrenMap.set(part, { name: part, path: p, type: 'dir', childrenMap: new Map(), files: [], fileCount: 0, loc: 0 });
      cur = cur.childrenMap.get(part);
    }
    return cur;
  };
  for (const f of scan.files) {
    if (!CODE_MODULE_LANGS.has(f.lang)) continue;
    const parts = f.path.split('/');
    const dirNode = getDir(parts.slice(0, -1));
    dirNode.files.push({ name: parts[parts.length - 1], path: f.path, type: 'file', lines: f.lines, moduleId: fileToModule.get(f.path), isEntry: entrySet.has(f.path), hubScore: f.hubScore || 0 });
  }
  const finalize = (node) => {
    const dirs = [...node.childrenMap.values()];
    for (const d of dirs) finalize(d);
    let children = [...dirs.sort((a, b) => b.fileCount - a.fileCount || a.name.localeCompare(b.name)), ...node.files.sort((a, b) => (b.isEntry - a.isEntry) || (b.hubScore - a.hubScore))];
    for (let i = 0; i < children.length; i++) {
      let c = children[i];
      while (c.type === 'dir' && c.children && c.children.length === 1 && c.children[0].type === 'dir') {
        const child = c.children[0];
        c = { ...child, name: `${c.name}/${child.name}`, path: child.path };
      }
      children[i] = c;
    }
    node.children = children.slice(0, 80).map(({ childrenMap, files, ...rest }) => rest);
    node.fileCount = children.reduce((s, c) => s + (c.type === 'dir' ? c.fileCount : 1), 0);
    delete node.childrenMap; delete node.files;
    return node;
  };
  const sumCounts = (node) => { let fc = node.files.length; for (const c of node.childrenMap.values()) fc += sumCounts(c); node.fileCount = fc; return fc; };
  sumCounts(rootNode);
  const out = finalize(rootNode);
  void modules;
  return out;
}
