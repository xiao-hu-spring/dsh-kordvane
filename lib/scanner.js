// Project scanner: filesystem walk, manifests, tech stack, tsconfig aliases,
// internal import resolution, fan-in/fan-out, PageRank hub score and git metadata.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createIgnoreFilter, parseGitignore, applyGitignoreRules, globToRegex } from './ignore.js';
import { parseFile, langOf } from './parser.js';

const CODE_EXTS = new Set([
  '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro',
  '.py', '.pyi', '.go', '.rs', '.java', '.kt', '.kts', '.cs', '.c', '.h', '.cpp', '.cc', '.cxx', '.hpp',
  '.php', '.rb', '.swift', '.dart', '.scala', '.lua', '.sh', '.bash', '.zsh', '.ps1', '.sql', '.prisma', '.proto',
]);

const MANIFEST_NAMES = new Set([
  'package.json', 'tsconfig.json', 'jsconfig.json', 'pyproject.toml', 'requirements.txt',
  'setup.py', 'Pipfile', 'go.mod', 'Cargo.toml', 'composer.json', 'Gemfile', 'pom.xml',
  'build.gradle', 'build.gradle.kts', 'settings.gradle', 'Makefile', 'CMakeLists.txt',
  'Dockerfile', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml',
  'package.json5',
]);

const EXTENSIONS_TRY = [
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte',
  '.py', '.go', '.rs', '.java', '.cs', '.json', '.css', '.scss', '.less', '.h', '.cpp',
];

export function stripJsonComments(text) {
  let out = '', i = 0;
  const n = text.length;
  while (i < n) {
    if (text[i] === '"') {
      out += '"';
      i++;
      while (i < n) {
        out += text[i];
        if (text[i] === '\\') { out += text[i + 1] || ''; i += 2; continue; }
        if (text[i] === '"') { i++; break; }
        i++;
      }
      continue;
    }
    if (text[i] === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    if (text[i] === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += text[i++];
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

function readJsonSafe(file) {
  try {
    return JSON.parse(stripJsonComments(fs.readFileSync(file, 'utf8')));
  } catch { return null; }
}

export function parseSimpleYaml(text) {
  const result = {};
  const lines = String(text || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim();
    if (val === '|' || val === '>') {
      const block = [];
      let j = i + 1;
      while (j < lines.length && (/^\s{2,}/.test(lines[j]) || !lines[j].trim())) { block.push(lines[j].replace(/^\s{2}/, '')); j++; }
      result[key] = block.join(val === '|' ? '\n' : ' ').trim();
      i = j - 1;
    } else if (val === '' || val === '[]') {
      const list = [];
      let j = i + 1;
      while (j < lines.length) {
        const lm = lines[j].match(/^\s+-\s+(.*)$/);
        if (!lm) break;
        list.push(unquote(lm[1].trim()));
        j++;
      }
      if (list.length) { result[key] = list; i = j - 1; }
      else result[key] = '';
    } else {
      result[key] = unquote(val);
    }
  }
  return result;
}

function unquote(s) {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1);
  return s;
}

function runGit(root, args) {
  try {
    return execFileSync('git', args, { cwd: root, timeout: 3500, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }).trim();
  } catch { return ''; }
}

function readManifestText(root, rel) {
  try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; }
}

function toPosix(p) { return p.split(path.sep).join('/'); }

function globPrefixMatch(pattern, target) {
  // supports one '*' segment (monorepo workspaces like packages/*)
  if (pattern.endsWith('/*')) {
    const base = pattern.slice(0, -2);
    if (!target.startsWith(base + '/')) return false;
    const rest = target.slice(base.length + 1);
    return rest.length > 0 && !rest.includes('/');
  }
  return pattern === target;
}

export async function listProjectFiles(rootInput, options = {}) {
  const root = path.resolve(rootInput);
  const outputDir = (options.outputDir || '.kordvane').replace(/\\/g, '/');
  const extraIgnores = Array.isArray(options.extraIgnores) ? [...options.extraIgnores] : [];
  let wikiConfig = {};
  for (const cfgPath of ['kordvane.yaml', 'kordvane.yml', `${outputDir}/kordvane.yaml`, `${outputDir}/kordvane.yml`, `${outputDir}/repowiki.yaml`, `${outputDir}/repowiki.yml`]) {
    const raw = readManifestText(root, cfgPath);
    if (raw) { wikiConfig = parseSimpleYaml(raw); break; }
  }
  if (Array.isArray(wikiConfig.ignore)) extraIgnores.push(...wikiConfig.ignore);

  let gitignoreRules = [];
  const giText = readManifestText(root, '.gitignore');
  if (giText) gitignoreRules = parseGitignore(giText);
  const baseIgnore = createIgnoreFilter(root, extraIgnores, outputDir);
  const shouldIgnore = (rel, isDir) => baseIgnore(rel, isDir) || applyGitignoreRules(gitignoreRules, rel, isDir);

  const maxFiles = Number(options.maxFiles) || 10000;
  const foundPaths = [];
  let truncated = false;
  async function walk(absDir, relDir) {
    if (truncated) return;
    let entries;
    try { entries = await fs.promises.readdir(absDir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => {
      const ad = a.isDirectory() ? 0 : 1, bd = b.isDirectory() ? 0 : 1;
      return ad !== bd ? ad - bd : a.name.localeCompare(b.name);
    });
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const rel = relDir ? `${relDir}/${e.name}` : e.name;
      if (shouldIgnore(rel, e.isDirectory())) continue;
      if (e.isDirectory()) await walk(path.join(absDir, e.name), rel);
      else if (e.isFile()) {
        if (foundPaths.length >= maxFiles) { truncated = true; return; }
        foundPaths.push(rel);
      }
    }
  }
  await walk(root, '');
  // optional scope.include whitelist (gitignore-style globs); always keep root manifests & README for tech detection
  if (Array.isArray(options.includeGlobs) && options.includeGlobs.length) {
    const rules = options.includeGlobs.map(globToRegex).filter(Boolean);
    if (rules.length) {
      const keepAlways = (rel) => /(^|\/)(package\.json|pnpm-workspace\.yaml|tsconfig\.json|jsconfig\.json|build\.gradle(?:\.kts)?|pom\.xml|pyproject\.toml|go\.mod|Cargo\.toml|README[^/]*\.md)$/i.test(rel) && rel.split('/').length <= 4;
      const filtered = foundPaths.filter((rel) => keepAlways(rel) || rules.some((re) => re.test(rel)));
      return { root, foundPaths: filtered, truncated, wikiConfig, shouldIgnore };
    }
  }
  return { root, foundPaths, truncated, wikiConfig, shouldIgnore };
}

export async function scanProject(rootInput, options = {}, onProgress = null) {
  const root = path.resolve(rootInput);
  const stat = fs.statSync(root, { throwIfNoEntry: false });
  if (!stat || !stat.isDirectory()) throw new Error(`目录不存在或不是文件夹: ${root}`);
  const maxFileBytes = Number(options.maxFileBytes) || 512 * 1024;
  const { foundPaths, truncated, wikiConfig } = await listProjectFiles(root, options);

  // ---- manifests & tech stack ----
  const manifests = [];
  const scripts = {};
  const packageManager = fs.existsSync(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm'
    : fs.existsSync(path.join(root, 'yarn.lock')) ? 'yarn'
      : fs.existsSync(path.join(root, 'bun.lockb')) || fs.existsSync(path.join(root, 'bun.lock')) ? 'bun' : 'npm';
  const techMap = new Map(); // name -> { name, version?, category }
  const addTech = (name, version, category) => {
    if (!name) return;
    const cleanV = version ? String(version).replace(/^[\^~>=<\s]+/, '').trim().slice(0, 30) : undefined;
    const prev = techMap.get(name);
    if (!prev || (!prev.version && cleanV)) techMap.set(name, { name, version: cleanV, category: prev?.category || category });
  };

  const catRules = [
    [/^(react|react-dom|vue|@angular\/core|svelte|solid-js|preact|next|nuxt|@remix-run\/react|astro)$/, '前端框架'],
    [/^(react-router|react-router-dom|vue-router|@tanstack\/react-router)$/, '路由'],
    [/^(redux|@reduxjs\/toolkit|zustand|jotai|mobx|valtio|pinia|recoil|pinia-plugin-persistedstate)$/, '状态管理'],
    [/^(tailwindcss|@tailwindcss\/vite|@tailwindcss\/typography|styled-components|@emotion\/react|antd|ant-design-vue|@mui\/material|@arco-design\/web-react|element-plus|@element-plus\/icons-vue|naive-ui|tdesign-vue-next|bootstrap|sass|less|unocss|vxe-table|vxe-pc-ui)$/, 'UI 与样式'],
    [/^(express|koa|@koa\/router|fastify|hono|@nestjs\/core|@nestjs\/common|@trpc\/server|elysia)$/, '后端框架'],
    [/^(prisma|@prisma\/client|drizzle-orm|typeorm|mongoose|sequelize|knex|better-sqlite3|pg|mysql2|@supabase\/supabase-js|ioredis|redis)$/, '数据库与 ORM'],
    [/^(vitest|jest|@jest\/core|mocha|ava|playwright|@playwright\/test|cypress|testing-library|@vue\/test-utils|happy-dom)$/, '测试'],
    [/^(typescript|vite|webpack|rollup|esbuild|tsup|turbo|nx|babel|@babel\/core|unbuild|ts-node|tsx|vue-tsc|oxlint|eslint|prettier|stylelint)$/, '构建与代码检查工具'],
    [/^(zod|yup|joi|valibot)$/, '数据校验'],
    [/^(jsonwebtoken|passport|@auth\/core|next-auth|bcrypt|argon2|oauth2|secure-ls)$/, '认证与安全'],
    [/^(axios|got|undici|node-fetch|openai|@anthropic-ai\/sdk|@modelcontextprotocol\/sdk|langchain|@tanstack\/vue-query)$/, '网络与 AI SDK'],
    [/^(winston|pino|bunyan|pino-pretty)$/, '日志'],
    [/^(commander|yargs|meow|cac|inquirer|czg|@clack\/prompts)$/, 'CLI'],
    [/^(socket\.io|ws|graphql|@apollo\/server|bullmq|bull|rabbitmq|kafkajs|@vue-flow\/core|@logicflow\/core|echarts)$/, '通信、队列与可视化'],
  ];
  const addDeps = (obj, where = '') => {
    if (!obj) return;
    for (const [name, ver] of Object.entries(obj)) {
      let matched = false;
      for (const [re, cat] of catRules) if (re.test(name)) { addTech(name, ver, cat); matched = true; break; }
      if (!matched) addTech(name, ver, '其他依赖');
    }
  };

  const pkg = readJsonSafe(path.join(root, 'package.json'));
  if (pkg) {
    manifests.push({ type: 'package.json', name: pkg.name || '', version: pkg.version || '' });
    if (pkg.scripts) Object.assign(scripts, pkg.scripts);
    addDeps(pkg.dependencies);
    addDeps(pkg.devDependencies);
  }

  // nested package.json / pnpm-workspace / Gradle / Maven in sub-projects & monorepo packages
  const subProjects = [];
  const nestedPkgs = [];
  const workspaceConfigs = []; // { baseDir, globs }
  if (pkg) {
    const g0 = Array.isArray(pkg.workspaces) ? pkg.workspaces : (pkg.workspaces?.packages || []);
    if (g0.length) workspaceConfigs.push({ baseDir: '', globs: g0 });
  }
  for (const rel of foundPaths) {
    const base = rel.split('/').pop();
    const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    const depth = rel.split('/').length - 1;
    if (base === 'package.json' && rel !== 'package.json' && depth <= 5) {
      const sub = readJsonSafe(path.join(root, rel));
      if (sub) {
        nestedPkgs.push({ dir, pkg: sub });
        addDeps(sub.dependencies);
        addDeps(sub.devDependencies);
        if (sub.scripts) for (const [k, v] of Object.entries(sub.scripts)) scripts[k === 'dev' || k === 'build' || k === 'test' ? `${dir.split('/').slice(-1)[0] || dir}:${k}` : `${dir.split('/').slice(-1)[0]}:${k}`] = v;
        const ws = Array.isArray(sub.workspaces) ? sub.workspaces : (sub.workspaces?.packages || []);
        if (ws.length) workspaceConfigs.push({ baseDir: dir, globs: ws });
        subProjects.push({ type: 'node', name: sub.name || dir || path.basename(root), dir, version: sub.version || '', description: sub.description || '' });
      }
    }
    if (base === 'pnpm-workspace.yaml' && depth <= 4) {
      const txt = readManifestText(root, rel);
      const pkgSec = txt.match(/^packages:\s*\r?\n([\s\S]*?)(?=^\S|$)/m);
      if (pkgSec) {
        const globs = [...pkgSec[1].matchAll(/^\s*-\s*['"]?([^'"\n#]+?)['"]?\s*$/gm)].map((m) => m[1].trim());
        if (globs.length) workspaceConfigs.push({ baseDir: dir, globs });
      }
    }
    if (base === 'build.gradle' || base === 'build.gradle.kts' || base === 'pom.xml') {
      if (depth <= 4) {
        const txt = readManifestText(root, rel);
        addTech('Java/JVM', '', '语言与运行时');
        if (/spring-boot/i.test(txt)) addTech('Spring Boot', (txt.match(/spring-boot[^'"\n]*?['"]([\d.]+)/) || [])[1] || '', '后端框架');
        if (/spring-boot-starter-web/i.test(txt)) addTech('Spring MVC (REST)', '', '后端框架');
        if (/spring-boot-starter-data-jpa|spring-data-jpa/.test(txt)) addTech('Spring Data JPA', '', '数据库与 ORM');
        if (/flyway/i.test(txt)) addTech('Flyway', (txt.match(/flyway(?:-mysql|-core)?[^'"\n]*?['"]([\d.]+)/) || [])[1] || '', '数据库迁移');
        if (/flowable/i.test(txt)) addTech('Flowable', (txt.match(/flowable[^'"\n]*?['"]([\d.]+)/) || [])[1] || '', '工作流引擎 (BPMN)');
        if (/spring-boot-starter-security|spring-security/.test(txt)) addTech('Spring Security', '', '认证与安全');
        if (/spring-boot-starter-websocket/.test(txt)) addTech('WebSocket', '', '实时通信');
        if (/springdoc|swagger/.test(txt)) addTech('SpringDoc OpenAPI', '', 'API 文档');
        if (/io\.minio|minio/.test(txt)) addTech('MinIO', '', '对象存储');
        if (/pdfbox|openhtmltopdf|xdocreport|poi|itext|jasper/i.test(txt)) addTech('PDF / Office 文档处理', '', '文档导出');
        if (/mysql-connector|com\.mysql/.test(txt)) addTech('MySQL', '', '数据库');
        if (/lombok/.test(txt)) addTech('Lombok', '', '编译期工具');
        if (/thymeleaf|freemarker/.test(txt)) addTech('模板引擎', '', '模板');
        if (/hibernate|jakarta\.persistence/.test(txt)) addTech('Hibernate', '', '数据库与 ORM');
        if (/junit|mockito|testcontainers|spring-boot-starter-test/.test(txt)) addTech('JUnit / Mockito / Testcontainers', '', '测试');
        // generic dependency coordinates (implementation 'g:a:v')
        for (const dm of txt.matchAll(/(?:implementation|api|compileOnly|runtimeOnly|testImplementation|annotationProcessor|developmentOnly)\s*\(?\s*['"]([^'":]+):([^'":]+)(?::([^'"]+))?['"]/g)) {
          addTech(dm[2], dm[3] || '', 'Java 依赖');
        }
        for (const dm of txt.matchAll(/<artifactId>([^<]+)<\/artifactId>\s*(?:<version>([^<]+)<\/version>)?/g)) addTech(dm[1], dm[2] || '', 'Java 依赖');
        manifests.push({ type: base, path: rel });
        subProjects.push({ type: 'jvm', name: (rel.match(/^(.+?)\/(?:build\.gradle|pom\.xml)/) || [])[1]?.split('/').pop() || path.basename(root), dir });
      }
    }
  }
  void nestedPkgs;
  const tsconfigRaw = readManifestText(root, 'tsconfig.json') || readManifestText(root, 'jsconfig.json');
  let tsconfig = null;
  if (tsconfigRaw) {
    tsconfig = readJsonSafe(path.join(root, 'tsconfig.json')) || readJsonSafe(path.join(root, 'jsconfig.json'));
    if (tsconfig?.compilerOptions?.paths || tsconfig?.compilerOptions?.baseUrl) addTech('TypeScript', pkg?.devDependencies?.typescript || pkg?.dependencies?.typescript, '语言与编译');
  }
  // per-project tsconfig / jsconfig path alias configs (e.g. Vite apps using "#/*" or "@/*")
  const aliasConfigs = [];
  for (const rel of foundPaths) {
    const base = rel.split('/').pop();
    if ((base === 'tsconfig.json' || base === 'jsconfig.json') && rel.split('/').length <= 6) {
      const cfg = readJsonSafe(path.join(root, rel));
      const co = cfg?.compilerOptions || {};
      if (co.paths || co.baseUrl) {
        aliasConfigs.push({ dir: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '', baseUrl: co.baseUrl || '.', paths: co.paths || {} });
      }
    }
  }
  // Python
  const pyproject = readManifestText(root, 'pyproject.toml');
  const reqTxt = readManifestText(root, 'requirements.txt');
  const pyDeps = [];
  if (pyproject) {
    manifests.push({ type: 'pyproject.toml' });
    addTech('Python', (pyproject.match(/requires-python\s*=\s*"([^"]+)"/) || [])[1], '语言与运行时');
    for (const dm of pyproject.matchAll(/^\s*"([A-Za-z0-9_.-]+)(?:\[.*?\])?([^"]*)"/gm)) {
      pyDeps.push(dm[1]); addTech(dm[1], dm[2], 'Python 依赖');
    }
  }
  for (const line of reqTxt.split(/\r?\n/)) {
    const l = line.trim();
    if (!l || l.startsWith('#') || l.startsWith('-')) continue;
    const m = l.match(/^([A-Za-z0-9_.-]+)\s*(.*)$/);
    if (m) { pyDeps.push(m[1]); addTech(m[1], m[2], 'Python 依赖'); }
  }
  if (pyDeps.length) manifests.push({ type: 'requirements/pyproject', dependencies: pyDeps.slice(0, 60) });
  // Go
  let goModule = '';
  const gomod = readManifestText(root, 'go.mod');
  if (gomod) {
    goModule = (gomod.match(/^\s*module\s+(\S+)/m) || [])[1] || '';
    const gv = (gomod.match(/^\s*go\s+([\d.]+)/m) || [])[1] || '';
    manifests.push({ type: 'go.mod', module: goModule, version: gv });
    addTech('Go', gv, '语言与运行时');
    for (const rm of gomod.matchAll(/^\s*([a-zA-Z0-9._/-]+\.[a-zA-Z]{2,}\/[a-zA-Z0-9._/-]+)\s+(v\S+)/gm)) addTech(rm[1].split('/').slice(0, 3).join('/'), rm[2], 'Go 依赖');
  }
  // Rust
  const cargo = readManifestText(root, 'Cargo.toml');
  if (cargo) {
    const cn = (cargo.match(/^\s*name\s*=\s*"([^"]+)"/m) || [])[1] || '';
    manifests.push({ type: 'Cargo.toml', name: cn });
    addTech('Rust', '', '语言与运行时');
    const depSec = cargo.match(/\[dependencies\]([\s\S]*?)(?=\n\[|$)/)?.[1] || '';
    for (const dm of depSec.matchAll(/^\s*([a-zA-Z0-9_-]+)\s*=\s*"([^"]+)"/gm)) addTech(dm[1], dm[2], 'Rust crate');
  }
  if (readManifestText(root, 'pom.xml') || readManifestText(root, 'build.gradle')) {
    addTech('Java/JVM', '', '语言与运行时');
    if (/spring-boot/i.test(readManifestText(root, 'pom.xml') + readManifestText(root, 'build.gradle'))) addTech('Spring Boot', '', '后端框架');
    manifests.push({ type: readManifestText(root, 'pom.xml') ? 'pom.xml' : 'build.gradle' });
  }
  if (readManifestText(root, 'composer.json')) { addTech('PHP', '', '语言与运行时'); manifests.push({ type: 'composer.json' }); }
  if (readManifestText(root, 'Gemfile')) { addTech('Ruby', '', '语言与运行时'); manifests.push({ type: 'Gemfile' }); }

  // Docker / Compose / CI / Makefile
  const dockerInfo = { files: [], composeServices: [] };
  for (const rel of foundPaths) {
    const base = rel.split('/').pop();
    if (base === 'Dockerfile' || base.startsWith('Dockerfile.')) {
      const txt = readManifestText(root, rel);
      const from = (txt.match(/^\s*FROM\s+([^\s]+)/im) || [])[1] || '';
      dockerInfo.files.push({ path: rel, baseImage: from });
      if (from) addTech('Docker', '', '部署与容器');
    }
  }
  const composeFile = ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'].find((f) => readManifestText(root, f));
  if (composeFile) {
    const txt = readManifestText(root, composeFile);
    for (const sm of txt.matchAll(/^\s{2}([a-zA-Z0-9_-]+)\s*:\s*(?:\n|#)/gm)) {
      const block = txt.slice(sm.index, sm.index + 1200);
      const img = (block.match(/image:\s*([^\s#]+)/) || [])[1] || '';
      dockerInfo.composeServices.push({ name: sm[1], image: img });
    }
    addTech('Docker Compose', '', '部署与容器');
  }
  const ciWorkflows = foundPaths
    .filter((p) => /^\.github\/workflows\/[^/]+\.(yml|yaml)$/.test(p) || /^\.gitlab-ci\.yml$/.test(p))
    .map((p) => {
      const txt = readManifestText(root, p);
      return { path: p, name: (txt.match(/^name:\s*(.+)$/m) || [])[1] || p.split('/').pop() };
    });
  if (ciWorkflows.length) addTech('GitHub Actions / CI', '', '持续集成');

  const makefile = readManifestText(root, 'Makefile');
  const makeTargets = makefile
    ? [...makefile.matchAll(/^([a-zA-Z][\w-]*)\s*:(?!=)/gm)].map((m) => m[1]).filter((t) => !t.includes('.')).slice(0, 30)
    : [];

  // monorepo / nested workspace packages
  const workspacePackages = [];
  function globMatchPkg(pattern, rel) {
    let p = String(pattern).replace(/^\.\//, '').replace(/\/+$/, '');
    if (!p) return false;
    return new RegExp('^' + p.split('/').map((seg) => seg === '*' ? '[^/]+' : seg === '**' ? '.*' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/') + '(?:/.*)?$').test(rel);
  }
  for (const np of nestedPkgs) {
    const sub = np.pkg;
    const isWs = workspaceConfigs.some((cfg) => {
      const inBase = cfg.baseDir ? (np.dir === cfg.baseDir || np.dir.startsWith(cfg.baseDir + '/')) : true;
      if (!inBase || np.dir === cfg.baseDir) return false;
      const relToCfg = cfg.baseDir ? np.dir.slice(cfg.baseDir.length + 1) : np.dir;
      return cfg.globs.some((g) => !String(g).startsWith('!') && globMatchPkg(g, relToCfg));
    });
    const inPackagesOrApps = /(^|\/)(packages|apps)\/[^/]+/.test(np.dir) && np.dir.split('/').length <= 6;
    if (!isWs && !inPackagesOrApps) continue;
    if (!sub?.name) continue;
    if (workspacePackages.some((w) => w.dir === np.dir)) continue;
    workspacePackages.push({ name: sub.name, dir: np.dir, version: sub.version || '', description: sub.description || '', scripts: sub.scripts || {} });
    manifests.push({ type: 'workspace-package', name: sub.name, path: np.dir });
  }

  // README excerpt
  const readmeRel = foundPaths.find((p) => /^readme(?:\.zh[-_]?cn|_zh|\.zh)?\.md$/i.test(p) || /^readme\.(md|markdown)$/i.test(p) && !p.includes('/'))
    || foundPaths.find((p) => /^[^/]*readme[^/]*\.md$/i.test(p));
  let readmeExcerpt = '';
  if (readmeRel) {
    readmeExcerpt = readManifestText(root, readmeRel).replace(/```[\s\S]*?```/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').slice(0, 5000);
  }

  // tsconfig paths & baseUrl (root config kept for backwards compatibility; per-project configs used during resolution)
  const compiler = tsconfig?.compilerOptions || {};
  const rootTsCfg = { dir: '', baseUrl: compiler.baseUrl || '.', paths: compiler.paths || {} };

  // git metadata
  const gitHead = runGit(root, ['rev-parse', 'HEAD']);
  const gitBranch = runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const recentCommits = gitHead ? runGit(root, ['log', '-12', '--format=%s']).split('\n').filter(Boolean).slice(0, 12) : [];

  // ---- pass 2: parse source files ----
  const files = [];
  const fileMap = new Map();
  const languageStats = {};
  let totalLoc = 0;
  let sinceYield = 0;

  for (const rel of foundPaths) {
    const lang = langOf(rel);
    const isCode = CODE_EXTS.has(path.posix.extname(rel).toLowerCase()) || MANIFEST_NAMES.has(path.posix.basename(rel)) || ['docker', 'sh', 'yaml', 'toml', 'json', 'sql', 'prisma', 'markdown'].includes(lang);
    let content = '';
    let skipped = false;
    try {
      const abs = path.join(root, rel);
      const st = await fs.promises.stat(abs);
      if (st.size > maxFileBytes) skipped = true;
      else {
        const buf = await fs.promises.readFile(abs);
        if (buf.subarray(0, 2048).includes(0)) skipped = true;
        else content = buf.toString('utf8');
      }
    } catch { skipped = true; }

    if (skipped) continue;
    const hash = crypto.createHash('sha1').update(content).digest('hex').slice(0, 16);
    const parsed = isCode || lang === 'markdown' || lang === 'yaml' ? parseFile(rel, content) : {
      path: rel, lang, lines: content ? content.split(/\r?\n/).length : 0, bytes: Buffer.byteLength(content),
      imports: [], exports: [], symbols: [], endpoints: [], models: [], envRefs: [], todos: [],
    };
    parsed.hash = hash;
    fileMap.set(rel, parsed);
    files.push(parsed);
    languageStats[lang] = (languageStats[lang] || 0) + 1;
    totalLoc += parsed.lines;
    if (++sinceYield >= 150) {
      sinceYield = 0;
      if (onProgress) onProgress(Math.round((files.length / Math.max(1, foundPaths.length)) * 100), rel);
      await new Promise((r) => setImmediate(r));
    }
  }

  // ---- import resolution ----
  const fileSet = new Set(fileMap.keys());
  const indexByDir = new Map();
  for (const rel of fileSet) {
    const base = path.posix.basename(rel);
    if (/^index\.(ts|tsx|js|jsx|mjs|cjs|vue)$/.test(base) || base === '__init__.py' || base === 'mod.rs') {
      const d = path.posix.dirname(rel);
      if (!indexByDir.has(d)) indexByDir.set(d, rel);
    }
  }
  // Java class map: com.foo.Bar -> rel (supports nested classes via outer-class fallback)
  const javaClassMap = new Map();
  const javaByPackage = new Map();
  for (const rel of fileSet) {
    if (rel.endsWith('.java') || rel.endsWith('.kt')) {
      const marker = rel.includes('/src/main/java/') ? '/src/main/java/' : rel.includes('/src/test/java/') ? '/src/test/java/' : rel.includes('/src/main/kotlin/') ? '/src/main/kotlin/' : null;
      if (marker) {
        const p = rel.indexOf(marker);
        const ext = rel.endsWith('.kt') ? 3 : 5;
        const cls = rel.slice(p + marker.length, rel.length - ext).replace(/\//g, '.');
        javaClassMap.set(cls, rel);
        const pkg = cls.slice(0, cls.lastIndexOf('.'));
        if (!javaByPackage.has(pkg)) javaByPackage.set(pkg, []);
        javaByPackage.get(pkg).push(rel);
      }
    }
  }
  function javaExternalName(src) {
    if (src.startsWith('java.') || src.startsWith('javax.')) return 'JDK';
    if (src.startsWith('jakarta.')) return 'Jakarta EE';
    if (src.startsWith('org.springframework')) return 'Spring Framework';
    if (src.startsWith('io.flowable') || src.startsWith('org.flowable')) return 'Flowable';
    if (src.startsWith('org.hibernate')) return 'Hibernate';
    if (src.startsWith('com.fasterxml')) return 'Jackson';
    if (src.startsWith('org.apache')) return 'Apache 组件 (POI/PDFBox/Commons)';
    if (src.startsWith('io.minio')) return 'MinIO';
    if (src.startsWith('org.springdoc')) return 'SpringDoc OpenAPI';
    if (src.startsWith('lombok')) return 'Lombok';
    if (/^(org\.junit|org\.mockito|org\.testcontainers|org\.assertj|org\.springframework\.boot\.test)/.test(src)) return 'JUnit/Mockito/Testcontainers';
    if (src.startsWith('org.slf4j') || src.startsWith('ch.qos')) return 'Logging';
    if (/swagger|io\.swagger/.test(src)) return 'Swagger/OpenAPI';
    return src.split('.').slice(0, 2).join('.');
  }
  const wsByName = new Map(workspacePackages.map((w) => [w.name, w]));
  const goMod = goModule;

  function tryResolveCandidate(basePath) {
    const clean = basePath.replace(/\\/g, '/').replace(/^\.\//, '');
    if (fileSet.has(clean)) return clean;
    for (const ext of EXTENSIONS_TRY) {
      if (fileSet.has(clean + ext)) return clean + ext;
    }
    if (indexByDir.has(clean)) return indexByDir.get(clean);
    for (const ext of EXTENSIONS_TRY) {
      const cand = `${clean}/index${ext}`;
      if (fileSet.has(cand)) return cand;
    }
    const pyInit = `${clean}/__init__.py`;
    if (fileSet.has(pyInit)) return pyInit;
    return null;
  }

  function resolveImport(fromRel, imp) {
    const src = imp.source;
    const fromDir = path.posix.dirname(fromRel);
    const lang = fileMap.get(fromRel)?.lang;

    // TS/JS style relative or alias
    if (src.startsWith('./') || src.startsWith('../')) {
      const joined = path.posix.normalize(path.posix.join(fromDir, src));
      return { resolved: tryResolveCandidate(joined), external: null };
    }
    // Python dotted module
    if (lang === 'py' && !src.includes('/') && !src.endsWith('.py')) {
      const leadDots = (src.match(/^\.+/) || [''])[0].length;
      if (leadDots > 0) {
        let baseDir = fromDir;
        for (let i = 1; i < leadDots; i++) baseDir = path.posix.dirname(baseDir);
        const rest = src.slice(leadDots).replace(/\./g, '/');
        let resolved = rest ? tryResolveCandidate(path.posix.join(baseDir, rest)) : tryResolveCandidate(baseDir);
        if (!resolved && (imp.names || []).length) {
          for (const nm of imp.names) {
            const sub = tryResolveCandidate(path.posix.join(baseDir, nm));
            if (sub) { resolved = sub; break; }
          }
        }
        return { resolved, external: resolved ? null : src.slice(leadDots).split('.')[0] || null };
      }
      // could be local absolute package path (same top-level dir as current file) or stdlib/3rd party
      const parts = src.split('.');
      const candPath = parts.join('/');
      const localRes = tryResolveCandidate(candPath) || (() => {
        const top = path.relative(root, path.join(root, fromDir.split('/')[0])).split(path.sep).join('/');
        if (top && top !== '.') return tryResolveCandidate(path.posix.join(top, candPath));
        return null;
      })();
      if (localRes) return { resolved: localRes, external: null };
      return { resolved: null, external: parts[0] };
    }
    // Go module imports
    if (lang === 'go' && goMod && (src === goMod || src.startsWith(goMod + '/'))) {
      const relDir = src === goMod ? '' : src.slice(goMod.length + 1);
      const dirFiles = [...fileSet].filter((f) => f.endsWith('.go') && path.posix.dirname(f) === relDir && !f.endsWith('_test.go')).slice(0, 4);
      return { resolved: dirFiles[0] || null, resolvedGroup: dirFiles, external: null };
    }
    // Rust paths
    if (lang === 'rs') {
      if (src.includes('::')) {
        const parts = src.split('::');
        const base = parts[0];
        if (base === 'crate' || base === 'self' || base === 'super') {
          let dir = base === 'crate' ? 'src' : base === 'self' ? fromDir : path.posix.dirname(fromDir);
          const rest = parts.slice(1).join('/');
          const cand = tryResolveCandidate(path.posix.join(dir, rest));
          return { resolved: cand, external: cand ? null : base };
        }
        const local = tryResolveCandidate(path.posix.join(fromDir, parts.slice(0, 2).join('/')));
        if (local) return { resolved: local, external: null };
        return { resolved: null, external: base };
      }
      if (!src.includes('/') && !src.includes('.')) {
        const sib = tryResolveCandidate(path.posix.join(fromDir, src));
        if (sib) return { resolved: sib, external: null };
      }
    }
    // Java / C#
    if ((lang === 'java' || lang === 'cs') && src.includes('.')) {
      if (lang === 'cs') {
        const parts = src.split('.');
        const suffix = parts.join('/');
        for (const rel of fileSet) if (rel.endsWith('.cs') && rel.toLowerCase().endsWith('/' + suffix.toLowerCase() + '.cs')) return { resolved: rel, external: null };
        return { resolved: null, external: parts.slice(0, 2).join('.') };
      }
      let cand = src;
      // exact class, nested class (EntrustDtos.FormRequest -> EntrustDtos), static member (Bar.method -> Bar)
      while (cand.includes('.')) {
        if (javaClassMap.has(cand)) return { resolved: javaClassMap.get(cand), external: null };
        cand = cand.slice(0, cand.lastIndexOf('.'));
      }
      if (cand && javaClassMap.has(cand)) return { resolved: javaClassMap.get(cand), external: null };
      if (src.endsWith('.*')) {
        const pkg = src.slice(0, -2);
        const list = javaByPackage.get(pkg);
        if (list && list.length) return { resolved: list[0], external: null, resolvedGroup: list.slice(0, 6) };
        return { resolved: null, external: javaExternalName(pkg) };
      }
      return { resolved: null, external: javaExternalName(src) };
    }
    // C/C++ relative include
    if (src.endsWith('.h') || src.endsWith('.hpp')) {
      const rel = tryResolveCandidate(path.posix.join(fromDir, src)) || tryResolveCandidate(src);
      return { resolved: rel, external: rel ? null : src.split('/')[0] };
    }

    // per-project tsconfig paths aliases (nearest project first; includes root config)
    const sortedAliases = [...aliasConfigs, rootTsCfg].sort((a, b) => (b.dir ? b.dir.length : 0) - (a.dir ? a.dir.length : 0));
    for (const cfg of sortedAliases) {
      if (cfg.dir && !(fromRel === cfg.dir || fromRel.startsWith(cfg.dir + '/'))) continue;
      for (const [alias, targets] of Object.entries(cfg.paths || {})) {
        const starIdx = alias.indexOf('*');
        let mid = null;
        if (starIdx === -1) {
          if (src === alias) mid = '';
        } else {
          const prefix = alias.slice(0, starIdx);
          const suffix = alias.slice(starIdx + 1);
          if (src.startsWith(prefix) && src.endsWith(suffix) && src.length >= prefix.length + suffix.length) {
            mid = src.slice(prefix.length, src.length - suffix.length);
          }
        }
        if (mid === null) continue;
        for (const t of (targets || [])) {
          const target = starIdx === -1 ? t : t.replace('*', mid);
          const base = path.posix.normalize(path.posix.join(cfg.dir || '.', cfg.baseUrl || '.', target));
          const r = tryResolveCandidate(base);
          if (r) return { resolved: r, external: null };
        }
      }
    }
    // Vben / Vite convention aliases inside an app: "#/", "@/" -> <app>/src/
    if (src.startsWith('#/') || src.startsWith('~/') || src.startsWith('@/')) {
      const srcIdx = fromRel.lastIndexOf('/src/');
      if (srcIdx >= 0) {
        const appRoot = fromRel.slice(0, srcIdx);
        const r = tryResolveCandidate(path.posix.join(appRoot, 'src', src.slice(2)));
        if (r) return { resolved: r, external: null };
      }
      if (src.startsWith('@/')) {
        const r = tryResolveCandidate(path.posix.join(fromDir, src.slice(2)));
        if (r) return { resolved: r, external: null };
      }
    }
    // workspace packages: @scope/pkg or @scope/pkg/sub
    for (const [wsName, ws] of wsByName) {
      if (src === wsName || src.startsWith(wsName + '/')) {
        const sub = src === wsName ? '' : src.slice(wsName.length + 1);
        const wsDir = ws.dir;
        const subR = sub ? tryResolveCandidate(path.posix.join(wsDir, sub)) : null;
        const mainR = subR || (ws.pkgMain ? tryResolveCandidate(path.posix.join(wsDir, ws.pkgMain)) : null)
          || tryResolveCandidate(path.posix.join(wsDir, 'src/index'))
          || tryResolveCandidate(path.posix.join(wsDir, 'index'));
        if (mainR) return { resolved: mainR, external: null };
      }
    }
    // baseUrl root / src absolute-like imports
    for (const cfg of sortedAliases) {
      if (cfg.dir && !(fromRel === cfg.dir || fromRel.startsWith(cfg.dir + '/'))) continue;
      if (!(cfg.baseUrl && cfg.baseUrl !== '.')) continue;
      const r = tryResolveCandidate(path.posix.normalize(path.posix.join(cfg.dir || '.', cfg.baseUrl, src)));
      if (r) return { resolved: r, external: null };
    }
    const srcR = tryResolveCandidate(path.posix.join('src', src));
    if (srcR && !src.startsWith('@') && src.startsWith('src/')) return { resolved: srcR, external: null };

    // External npm package root (handle @scope/name)
    const extName = src.startsWith('@') ? src.split('/').slice(0, 2).join('/') : src.split('/')[0];
    return { resolved: null, external: extName || src };
  }

  // attach pkg main for workspace resolution
  for (const w of workspacePackages) {
    const sub = readJsonSafe(path.join(root, w.dir, 'package.json'));
    w.pkgMain = sub?.main || sub?.module || sub?.source || '';
  }

  // reverse adjacency
  const importedByMap = new Map(); // target rel -> Set of source rel
  const dependsOnMap = new Map(); // source rel -> Set of target rel
  const externalCounts = new Map();

  for (const f of files) {
    for (const imp of f.imports) {
      const r = resolveImport(f.path, imp);
      imp.resolved = r.resolved || undefined;
      imp.external = r.external || undefined;
      if (r.resolved) {
        if (!dependsOnMap.has(f.path)) dependsOnMap.set(f.path, new Set());
        dependsOnMap.get(f.path).add(r.resolved);
        if (!importedByMap.has(r.resolved)) importedByMap.set(r.resolved, new Set());
        importedByMap.get(r.resolved).add(f.path);
      } else if (imp.external) {
        externalCounts.set(imp.external, (externalCounts.get(imp.external) || 0) + 1);
      }
    }
  }
  // Second pass after all edges collected so reverse adjacency is complete
  for (const f of files) {
    f.dependsOn = [...(dependsOnMap.get(f.path) || new Set())];
    f.importedBy = [...(importedByMap.get(f.path) || new Set())];
    f.fanOut = f.dependsOn.length;
    f.fanIn = f.importedBy.length;
  }

  // ---- frontend API calls, routes & cross-stack endpoint linking ----
  const frontendApiCalls = [];
  const frontendRoutes = [];
  const allEndpoints = [];
  for (const f of files) {
    for (const c of f.ts?.apiCalls || []) frontendApiCalls.push({ ...c, file: f.path });
    for (const r of f.ts?.routes || []) frontendRoutes.push({ ...r, file: f.path });
    for (const e of f.endpoints) allEndpoints.push(e);
  }
  const normEpPath = (p) => '/' + String(p || '').replace(/^\/api(?=\/|$)/, '').replace(/^\/+/, '').split('?')[0]
    .split('/').map((seg) => (/^(\$\{.*\}|\{.*\}|:.*)$/.test(seg) ? '*' : seg.toLowerCase())).join('/');
  for (const c of frontendApiCalls) {
    c.normalizedPath = normEpPath(c.path);
    const match = allEndpoints.find((e) => normEpPath(e.path) === c.normalizedPath && (e.method === c.method || e.method === 'ANY'));
    if (match) {
      c.matchedEndpoint = { file: match.file, line: match.line, handler: match.handler, controller: match.controller, method: match.method, path: match.path };
      if (!match.frontendCallers) match.frontendCallers = [];
      match.frontendCallers.push({ file: c.file, line: c.line, handler: c.handler, method: c.method, path: c.path });
    }
  }

  // PageRank-style hub score (imported-by weight propagation)
  const rank = new Map(files.map((f) => [f.path, 1 / Math.max(1, files.length)]));
  for (let iter = 0; iter < 12; iter++) {
    const next = new Map(files.map((f) => [f.path, 0.15 / Math.max(1, files.length)]));
    for (const f of files) {
      const deps = f.dependsOn;
      if (!deps.length) {
        for (const other of files) next.set(other.path, (next.get(other.path) || 0) + 0.85 * (rank.get(f.path) || 0) / files.length);
      } else {
        const share = 0.85 * (rank.get(f.path) || 0) / deps.length;
        for (const d of deps) next.set(d, (next.get(d) || 0) + share);
      }
    }
    for (const [k, v] of next) rank.set(k, v);
  }
  for (const f of files) {
    f.hubScore = Number(((rank.get(f.path) || 0) * files.length * 100 + f.fanIn * 2).toFixed(2));
  }

  // env example keys
  const envExampleKeys = [];
  for (const rel of foundPaths) {
    if (/^\.env\.(example|sample|template|dist)$/.test(rel)) {
      for (const m of readManifestText(root, rel).matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]{1,64})\s*=/gm)) {
        if (!envExampleKeys.some((e) => e.name === m[1])) envExampleKeys.push({ name: m[1], source: rel });
      }
    }
  }

  return {
    root,
    scannedAt: new Date().toISOString(),
    git: { isRepo: Boolean(gitHead), head: gitHead || null, branch: gitBranch || null, recentCommits },
    packageManager,
    pkg: pkg ? { name: pkg.name || path.basename(root), version: pkg.version || '', description: pkg.description || '', keywords: pkg.keywords || [], main: pkg.main || '', module: pkg.module || '', bin: pkg.bin || null, scripts, engines: pkg.engines || {} } : { name: path.basename(root), description: (nestedPkgs.find((p) => p.pkg?.description)?.pkg?.description) || '', scripts },
    scripts,
    makeTargets,
    manifests,
    techStack: [...techMap.values()].sort((a, b) => (a.category === b.category ? a.name.localeCompare(b.name) : a.category.localeCompare(b.category))),
    workspacePackages,
    subProjects,
    frontendApiCalls,
    frontendRoutes,
    docker: dockerInfo,
    ciWorkflows,
    envExampleKeys,
    readmePath: readmeRel || null,
    readmeExcerpt,
    wikiConfig,
    languageStats,
    totalLoc,
    totalFiles: files.length,
    truncated,
    files,
    fileMap, // in-memory lookup (non-serializable map, stripped on JSON dump)
  };
}
