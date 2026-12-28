// Knowledge Cards generator: high-density knowledge units (architecture, code spec, tech stack)
// Kordvane knowledge cards: shareable as Markdown and consumable by AI agents.

import path from 'node:path';

function cardSlug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'card';
}

export function buildKnowledgeCards(scan, analysis, language = 'zh') {
  const zh = language !== 'en';
  const cards = [];
  const push = (c) => {
    const id = c.id || `${c.type}-${cardSlug(c.title)}`;
    cards.push({ tags: [], files: [], points: [], ...c, id });
  };

  // ---------------- 1. Tech Stack Cards ----------------
  const stackGroups = new Map();
  for (const t of scan.techStack || []) {
    if (!stackGroups.has(t.category)) stackGroups.set(t.category, []);
    stackGroups.get(t.category).push(t);
  }
  const langTop = Object.entries(scan.languageStats || {}).sort((a, b) => b[1] - a[1]).slice(0, 6);
  push({
    id: 'stack-overview',
    type: 'stack',
    title: zh ? '技术栈全景' : 'Technology Stack Overview',
    summary: zh
      ? `${scan.pkg.name || '项目'} 使用的主要语言为 ${langTop.map(([k, v]) => `${k}(${v} 文件)`).join('、')}，包管理器为 ${scan.packageManager || 'npm'}，共识别 ${scan.techStack.length} 个框架/库依赖。`
      : `${scan.pkg.name || 'Project'} primarily uses ${langTop.map(([k, v]) => `${k}(${v} files)`).join(', ')} with ${scan.packageManager} (${scan.techStack.length} dependencies identified).`,
    points: [
      ...(zh ? [`包管理器：${scan.packageManager || 'npm'}`] : [`Package manager: ${scan.packageManager || 'npm'}`]),
      ...[...stackGroups.entries()].map(([cat, items]) => `${cat}：${items.slice(0, 12).map((t) => `${t.name}${t.version ? `@${t.version}` : ''}`).join('、')}${items.length > 12 ? ` 等 ${items.length} 项` : ''}`),
    ],
    files: ['package.json', 'pyproject.toml', 'go.mod', 'Cargo.toml', 'pom.xml', 'build.gradle'].filter((p) => (scan.files || []).some((f) => f.path === p)),
    tags: ['tech-stack', '技术栈'],
  });

  // ---------------- 2. Spec / Conventions Cards ----------------
  const codeFiles = (scan.files || []).filter((f) => !/\.(json|yaml|yml|md|mdx|css|scss|svg|html)$/i.test(f.path));
  const caseCount = { camelCase: 0, PascalCase: 0, 'kebab-case': 0, snake_case: 0 };
  for (const f of codeFiles) {
    const base = path.posix.basename(f.path).replace(/\.[^.]+$/, '').replace(/\.(test|spec|d)$/, '');
    if (!base || /^(index|main)$/.test(base)) continue;
    if (base.includes('-')) caseCount['kebab-case']++;
    else if (base.includes('_')) caseCount.snake_case++;
    else if (/^[A-Z]/.test(base)) caseCount.PascalCase++;
    else caseCount.camelCase++;
  }
  const caseSorted = Object.entries(caseCount).sort((a, b) => b[1] - a[1]).filter(([, v]) => v > 0);
  const dominantCase = caseSorted[0] ? caseSorted[0][0] : 'camelCase';
  const caseExamples = codeFiles.map((f) => path.posix.basename(f.path)).filter((b) => {
    const stem = b.replace(/\.[^.]+$/, '');
    if (dominantCase === 'kebab-case') return stem.includes('-');
    if (dominantCase === 'PascalCase') return /^[A-Z]/.test(stem) && !stem.includes('_') && !stem.includes('-');
    if (dominantCase === 'snake_case') return stem.includes('_');
    return /^[a-z][a-zA-Z0-9]*$/.test(stem);
  }).slice(0, 6);

  // alias vs relative import ratio
  let aliasImports = 0, relativeImports = 0, namedExports = 0, defaultExports = 0, asyncFns = 0, totalFns = 0, docSymbols = 0;
  for (const f of codeFiles) {
    for (const imp of f.imports || []) {
      if (imp.source.startsWith('.')) relativeImports++;
      else if (imp.resolved) aliasImports++;
    }
    for (const s of f.symbols) {
      if (s.kind === 'function' || s.kind === 'method') {
        totalFns++;
        if (/async\s+/.test(s.signature || '')) asyncFns++;
      }
      if (s.doc) docSymbols++;
    }
    namedExports += f.exports.length;
  }
  const msrc = scan.files || [];

  push({
    id: 'spec-naming',
    type: 'spec',
    title: zh ? '命名与文件组织规约' : 'Naming & File Organization Spec',
    summary: zh
      ? `文件命名以 ${dominantCase} 为主（占比 ${Math.round((caseSorted[0]?.[1] || 0) / Math.max(1, caseSorted.reduce((s, [, v]) => s + v, 0)) * 100)}%）。`
      : `File naming primarily follows ${dominantCase}.`,
    points: [
      zh ? `文件命名首选风格：${dominantCase}` : `Preferred file naming: ${dominantCase}`,
      caseExamples.length ? (zh ? `典型文件名示例：${caseExamples.join('、')}` : `Examples: ${caseExamples.join(', ')}`) : '',
      aliasImports > relativeImports
        ? (zh ? `模块导入优先使用路径别名（别名解析导入 ${aliasImports} 处 > 相对路径导入 ${relativeImports} 处），新代码应遵循同一别名约定。` : `Prefer path alias imports (${aliasImports} alias imports vs ${relativeImports} relative).`)
        : (zh ? `模块导入以相对路径为主（相对路径 ${relativeImports} 处，别名解析 ${aliasImports} 处）。` : `Relative imports are predominant (${relativeImports} vs ${aliasImports} alias).`),
      `模块导出总数约 ${namedExports} 个命名符号，跨文件复用逻辑优先使用显式命名导出。`,
    ].filter(Boolean),
    files: (scan.files || []).filter((f) => caseExamples.includes(path.posix.basename(f.path))).slice(0, 5).map((f) => f.path),
    tags: ['naming', 'conventions', '代码规约'],
  });

  const testFiles = codeFiles.filter((f) => /\.(test|spec)\.[^.]+$|test_[^/]+\.py$|_test\.go$/i.test(f.path));
  const testSuffixCount = {};
  for (const f of testFiles) {
    const m = f.path.match(/\.(test|spec)\.[^.]+$/);
    const key = m ? `.${m[1]}.*` : /_test\.go$/.test(f.path) ? '*_test.go' : 'test_*.py';
    testSuffixCount[key] = (testSuffixCount[key] || 0) + 1;
  }
  const topTestSuffix = Object.entries(testSuffixCount).sort((a, b) => b[1] - a[1])[0];
  const runner = (scan.techStack || []).find((t) => t.category === '测试')?.name || (codeFiles.some((f) => f.lang === 'py') ? 'pytest / unittest' : '');

  push({
    id: 'spec-testing-style',
    type: 'spec',
    title: zh ? '测试、异步与注释规约' : 'Testing, Async & Documentation Spec',
    summary: zh
      ? `项目共识别 ${testFiles.length} 个测试文件（源码与测试文件比约 ${(codeFiles.length / Math.max(1, testFiles.length)).toFixed(1)}:1）${runner ? `，测试体系为 ${runner}` : ''}。`
      : `${testFiles.length} test files detected${runner ? ` using ${runner}` : ''}.`,
    points: [
      topTestSuffix ? (zh ? `测试文件命名后缀：${topTestSuffix[0]}（共 ${topTestSuffix[1]} 个），新增测试应与现有命名保持一致。` : `Test naming suffix: ${topTestSuffix[0]}.`) : '',
      zh ? `异步函数使用比例：约 ${Math.round((asyncFns / Math.max(1, totalFns)) * 100)}% 的函数签名为 async，调用异步服务时保持 async/await 链路一致。` : `Async function ratio: ${Math.round((asyncFns / Math.max(1, totalFns)) * 100)}%.`,
      zh ? `符号级文档注释（JSDoc / docstring）覆盖率约 ${Math.round((docSymbols / Math.max(1, codeFiles.reduce((s, f) => s + f.symbols.length, 0))) * 100)}%，修改核心导出符号时建议同步维护注释。` : `Symbol doc coverage: ${Math.round((docSymbols / Math.max(1, codeFiles.reduce((s, f) => s + f.symbols.length, 0))) * 100)}%.`,
      scan.git?.recentCommits?.length ? `近期 Git 提交示例：${scan.git.recentCommits.slice(0, 3).map((s) => `「${s.slice(0, 50)}」`).join('、')}。` : '',
    ].filter(Boolean),
    files: testFiles.slice(0, 5).map((f) => f.path),
    tags: ['testing', 'async', 'conventions'],
  });

  // Layering / API conventions card
  if (analysis.endpoints?.length || (scan.files || []).some((f) => f.endpoints.length)) {
    const allEp = (scan.files || []).flatMap((f) => f.endpoints.map((e) => ({ ...e, file: f.path })));
    const apiPrefix = Math.round(allEp.filter((e) => e.path.startsWith('/api')).length / Math.max(1, allEp.length) * 100);
    const verbs = {};
    for (const e of allEp) verbs[e.method] = (verbs[e.method] || 0) + 1;
    push({
      id: 'spec-api-conventions',
      type: 'spec',
      title: zh ? 'API 接口设计约定' : 'API Design Conventions',
      summary: zh ? `共识别 ${allEp.length} 个路由接口，主要框架为 ${[...new Set(allEp.map((e) => e.framework))].slice(0, 4).join(' / ')}。` : `${allEp.length} endpoints detected.`,
      points: [
        `${apiPrefix}% 的接口路径以 /api 开头。`,
        `HTTP 方法分布：${Object.entries(verbs).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}(${v})`).join('、')}。`,
        `参数占位符形式以 ${allEp.some((e) => e.path.includes('{')) ? 'OpenAPI 风格 {param}' : allEp.some((e) => e.path.includes(':')) ? 'Express 风格 :param' : '静态路径'} 为主。`,
        zh ? `新增接口建议参考现有同模块路由实现（如 ${allEp[0] ? `${allEp[0].method} ${allEp[0].path} → ${allEp[0].file}#L${allEp[0].line}` : ''}）。` : '',
      ].filter(Boolean),
      files: [...new Set(allEp.slice(0, 5).map((e) => e.file))],
      tags: ['api', 'rest', 'conventions'],
    });
  }

  // ---------------- 3. Architecture Cards ----------------
  push({
    id: 'arch-overview',
    type: 'architecture',
    title: zh ? '整体架构与模块分层' : 'Overall Architecture & Layering',
    summary: zh
      ? `系统被划分为 ${analysis.modules.length} 个主要模块，包含 ${analysis.edges.length} 条模块间依赖关系${analysis.cycles.length ? `，检测到 ${analysis.cycles.length} 组模块循环依赖需注意` : '，模块依赖整体呈有向分层结构'}。`
      : `System is partitioned into ${analysis.modules.length} modules with ${analysis.edges.length} inter-module dependency edges.`,
    points: [
      ...analysis.modules.filter((m) => m.role !== 'root' && m.fileCount >= 3).slice(0, 12).map((m) => `${m.title}（${m.roleLabel}）：${m.summary}`),
      analysis.cycles.length
        ? (zh ? `架构风险：循环依赖组 ${analysis.cycles.map((c) => c.map((x) => x.shortName).join(' ↔ ')).join('；')}。修改循环内模块时需特别关注初始化顺序与耦合影响。` : `Circular dependencies: ${analysis.cycles.map((c) => c.map((x) => x.shortName).join(' <-> ')).join('; ')}.`)
        : (zh ? '未检测到规模大于 1 的模块级强连通循环依赖，分层边界清晰。' : 'No multi-module circular dependencies detected.'),
    ],
    files: analysis.entryPoints.slice(0, 8).map((e) => e.file),
    tags: ['architecture', 'layers'],
  });

  // Top modules get their own architecture cards (up to 40)
  for (const m of analysis.modules.filter((m) => m.role !== 'root').slice(0, 40)) {
    const modById = new Map(analysis.modules.map((x) => [x.id, x]));
    push({
      id: `arch-${m.id}`,
      type: 'architecture',
      moduleId: m.id,
      title: zh ? `模块架构：${m.title}` : `Module: ${m.title}`,
      summary: m.summary,
      points: [
        `角色定位：${m.roleLabel}；内聚度 ${(m.cohesion * 100).toFixed(0)}%，代码规模 ${m.loc.toLocaleString()} 行。`,
        m.keyFiles.length ? `核心文件（优先精读）：${m.keyFiles.slice(0, 5).join('、')}` : '',
        m.exports.length ? `关键抽象与导出：${m.exports.slice(0, 8).map((e) => `${e.name}（${e.file}#L${e.line}）`).join('、')}` : '',
        m.dependencies.length ? `下游依赖模块：${m.dependencies.map((d) => modById.get(d)?.shortName || d).join('、')}` : '无内部下游模块依赖',
        m.dependents.length ? `上游调用方模块（改动影响面）：${m.dependents.map((d) => modById.get(d)?.shortName || d).join('、')}` : '无内部上游模块依赖',
        m.cyclesWith.length ? `⚠️ 与模块存在循环依赖：${m.cyclesWith.map((c) => modById.get(c)?.shortName || c).join('、')}` : '',
        m.endpoints.length ? `关联 API：${m.endpoints.slice(0, 6).map((e) => `${e.method} ${e.path}`).join('、')}` : '',
        m.externalDeps.length ? `主要外部库：${m.externalDeps.slice(0, 8).map((d) => d.name).join('、')}` : '',
      ].filter(Boolean),
      files: m.keyFiles.slice(0, 6),
      tags: [m.roleLabel, ...m.externalDeps.slice(0, 3).map((d) => d.name)],
    });
  }

  return cards;
}

export function cardsToMarkdown(cards, zh = true) {
  return cards.map((c) => [
    `# ${c.title}`,
    '',
    `> 类型: ${c.type === 'architecture' ? '架构设计' : c.type === 'spec' ? '代码规约' : '技术栈'} · ID: \`${c.id}\`${c.moduleId ? ` · 关联模块: \`${c.moduleId}\`` : ''}`,
    '',
    c.summary,
    '',
    zh ? '## 关键要点' : '## Key Points',
    '',
    ...c.points.map((p) => `- ${p}`),
    '',
    ...(c.files.length ? [zh ? '## 关联代码文件' : '## Related Files', '', ...c.files.map((f) => `- \`${f}\``), ''] : []),
  ].join('\n')).join('\n');
}
