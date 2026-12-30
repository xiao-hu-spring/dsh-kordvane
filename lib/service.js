// KordvaneService: orchestrates builds, incremental updates, AI enrichment,
// cross-session atlas cache, wiki read/edit, graph impact analysis and search.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { scanProject } from './scanner.js';
import { analyzeModules } from './modules.js';
import { buildKnowledgeCards } from './cards.js';
import { buildDossiers } from './dossier.js';
import { loadPlanConfig, planConfigSignature, autoPlanDocuments, attachEvidence, buildInventory, readSavedPlan, savePlan, finalizePlanDocuments } from './planner.js';
import {
  readManifest, detectChanges, writeWikiArtifacts,
  applyAiSectionToPage, outputPaths, sha1Short, ensureSteeringConfig,
} from './writer.js';
import { enrichWithLlm, resolveLlmRoute, planTopicsWithLlm } from './llm.js';
import { buildModuleBrief, buildPromptContext } from './aibrief.js';
import { expandQueryConcepts, conceptIdentifierBoost } from './concepts.js';
import { analyzeQuality, writeQualityReport } from './quality.js';
import {
  installGitHooks, gitHookStatus, isGitRepository, gitHead, gitChangedFiles,
  readGitQueue, clearGitQueue,
} from './git-hooks.js';

function normRoot(p) {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

function ensureExistingDirectory(dir, label = '目录') {
  const abs = path.resolve(String(dir || '').trim());
  let st;
  try { st = fs.statSync(abs); } catch { throw new Error(`${label}不存在：${abs}`); }
  if (!st.isDirectory()) throw new Error(`${label}不是文件夹：${abs}`);
  return abs;
}

function copyDirectorySafe(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) copyDirectorySafe(src, dest);
    else if (entry.isFile()) fs.copyFileSync(src, dest);
  }
}

function pos(p) { return String(p || '').replace(/\\/g, '/'); }

function cleanRel(p) {
  return pos(p).replace(/#L\d+(-L?\d+)?$/i, '').replace(/:\d+(-\d+)?$/, '').replace(/^\.\//, '');
}

export class KordvaneService {
  constructor(ctx, config = {}) {
    this.ctx = ctx;
    this.config = {
      outputDir: config.outputDir || '.kordvane',
      defaultLanguage: config.defaultLanguage || 'zh',
      defaultMode: config.defaultMode || 'static',
      autoInject: config.autoInject !== false,
      promptContextChars: Math.max(800, Math.min(8000, Number(config.promptContextChars) || 3200)),
      maxFiles: Number(config.maxFiles) || 10000,
      maxFileBytes: Number(config.maxFileBytes) || 512 * 1024,
      aiConcurrency: Number(config.aiConcurrency) || 2,
      aiMaxTokens: Number(config.aiMaxTokens) || 6000,
      aiMaxModules: config.aiMaxModules !== undefined ? Number(config.aiMaxModules) : 20,
      autoBuildOnQuery: config.autoBuildOnQuery !== false,
      gitHooks: config.gitHooks !== false,
    };
    this.jobs = new Map(); // normRoot -> job record
    this.cache = new Map(); // normRoot -> { atlas, manifest, manifestMtime }
    this.pageCache = new Map(); // absPath -> { mtimeMs, text }
    this.sourceCache = new Map(); // abs source path -> { mtimeMs, text }
    this.knownRoots = new Map(); // normRoot -> resolved project root (for git hook polling)
    this.gitHooksEnsured = new Set();
    this.gitPolling = false;
  }

  defaultRoot() {
    try {
      const wd = this.ctx.get('workingDirectory');
      const list = this.ctx.get('agents')?.list?.() || [];
      const defDir = wd?.defaultDirectory ? path.resolve(wd.defaultDirectory).toLowerCase() : null;
      const candidates = [];
      for (const a of list) {
        const dir = wd?.get(a.session);
        if (dir && fs.existsSync(dir)) candidates.push(path.resolve(dir));
      }
      const nonDefault = candidates.find((d) => d.toLowerCase() !== defDir);
      if (nonDefault) return nonDefault;
      if (candidates.length) return candidates[0];
    } catch { /* ignore */ }
    try {
      const wd = this.ctx.get('workingDirectory')?.defaultDirectory;
      if (wd && fs.existsSync(wd)) return wd;
    } catch { /* ignore */ }
    return process.cwd();
  }

  suggestedRoots() {
    const out = new Set([this.defaultRoot()]);
    try {
      const wd = this.ctx.get('workingDirectory');
      for (const a of this.ctx.get('agents')?.list?.() || []) {
        const d = wd?.get(a.session);
        if (d && fs.existsSync(d)) out.add(d);
      }
    } catch { /* ignore */ }
    try {
      const wr = this.ctx.get('workspaceRegistry');
      for (const w of wr?.list?.() || []) {
        const d = w.mainDirectory || w.path || w.directory;
        if (d && typeof d === 'string' && fs.existsSync(d)) out.add(d);
      }
    } catch { /* ignore */ }
    return [...out];
  }

  rootForExec(argsPath, exec) {
    let base = this.defaultRoot();
    if (exec?.agent?.session) {
      try { base = this.ctx.get('workingDirectory')?.get(exec.agent.session) || base; } catch { /* ignore */ }
    }
    if (!argsPath) return path.resolve(base);
    return path.isAbsolute(argsPath) ? path.resolve(argsPath) : path.resolve(base, argsPath);
  }

  rootOf(payload) {
    const p = payload?.root || payload?.path;
    return path.resolve(p || this.defaultRoot());
  }

  scanOptions(overrides = {}) {
    return {
      outputDir: this.config.outputDir,
      maxFiles: this.config.maxFiles,
      maxFileBytes: this.config.maxFileBytes,
      ...overrides,
    };
  }

  // ---------------- Cache & disk state ----------------

  getState(root) {
    const absRoot = path.resolve(root);
    const key = normRoot(absRoot);
    this.knownRoots.set(key, absRoot);
    const paths = outputPaths(absRoot, this.config.outputDir);
    let mtime = 0;
    try { mtime = fs.statSync(paths.manifestFile).mtimeMs; } catch { return { atlas: null, manifest: null, paths }; }
    const cached = this.cache.get(key);
    if (cached && cached.manifestMtime === mtime) return { ...cached, paths };
    try {
      const manifest = JSON.parse(fs.readFileSync(paths.manifestFile, 'utf8'));
      let atlas = null;
      try { atlas = JSON.parse(fs.readFileSync(paths.atlasFile, 'utf8')); } catch { atlas = null; }
      const entry = { atlas, manifest, manifestMtime: mtime };
      this.cache.set(key, entry);
      return { ...entry, paths };
    } catch {
      return { atlas: null, manifest: null, paths };
    }
  }

  invalidate(root) {
    this.cache.delete(normRoot(root));
    this.cache.delete(normRoot(root) + ':freshness');
    const prefix = path.resolve(root);
    for (const k of [...this.pageCache.keys()]) if (k.startsWith(prefix)) this.pageCache.delete(k);
    for (const k of [...this.sourceCache.keys()]) if (k.startsWith(prefix)) this.sourceCache.delete(k);
  }

  readPageText(absFile) {
    try {
      const st = fs.statSync(absFile);
      const hit = this.pageCache.get(absFile);
      if (hit && hit.mtimeMs === st.mtimeMs) return hit.text;
      const text = fs.readFileSync(absFile, 'utf8');
      this.pageCache.set(absFile, { mtimeMs: st.mtimeMs, text });
      return text;
    } catch { return null; }
  }

  hasWiki(root) {
    const { atlas, manifest } = this.getState(root);
    return Boolean(manifest && atlas);
  }

  getRouteInfo(execAgent = null) {
    try {
      const r = resolveLlmRoute(this.ctx, execAgent, {});
      return r ? { provider: r.provider, model: r.model } : null;
    } catch { return null; }
  }

  publicJob(job) {
    if (!job) return null;
    return {
      id: job.id, root: job.root, mode: job.mode, language: job.language,
      incremental: job.incremental, status: job.status, phase: job.phase,
      progress: job.progress, completed: job.completed, total: job.total,
      currentItem: job.currentItem, preview: job.preview || '',
      startedAt: job.startedAt, finishedAt: job.finishedAt || null,
      error: job.error || null, errorStack: job.errorStack || null, summary: job.summary || null, logs: (job.logs || []).slice(-8),
      trigger: job.trigger || 'manual', gitEvents: job.gitEvents || '', gitBase: job.gitBase || null, gitHead: job.gitHead || null,
    };
  }

  // ---------------- Build orchestration ----------------

  async startBuild(rootInput, options = {}, execAgent = null, waitForStatic = false) {
    const root = ensureExistingDirectory(rootInput, '项目目录');
    const key = normRoot(root);
    const existing = this.jobs.get(key);
    if (existing && existing.status === 'running' && !options.forceRestart) {
      if (waitForStatic) {
        while (existing.status === 'running' && !existing.staticDoneAt) {
          await new Promise((r) => setTimeout(r, 200));
        }
      }
      return { started: false, alreadyRunning: true, job: this.publicJob(existing) };
    }

    const language = options.language || this.config.defaultLanguage;
    const mode = options.mode || this.config.defaultMode || 'static';
    const incremental = Boolean(options.incremental);

    const job = {
      id: `pa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      root, mode, language, incremental,
      status: 'running', phase: incremental ? 'diff-check' : 'scan',
      progress: 2, completed: 0, total: 0, currentItem: '',
      startedAt: new Date().toISOString(), finishedAt: null, error: null, summary: null, logs: [],
      abort: new AbortController(),
      staticDoneAt: null,
      trigger: options.trigger || 'manual', gitEvents: options.gitEvents || '',
      gitBase: options.gitBase || null, gitHead: options.gitHead || null,
    };
    this.jobs.set(key, job);

    const log = (msg) => { job.logs.push(`[${new Date().toLocaleTimeString()}] ${msg}`); };
    const isCancelled = () => job.abort.signal.aborted || job.status === 'cancelled';
    if (job.trigger === 'git') log(`Git 钩子触发增量更新（${job.gitEvents || 'git'}）`);

    const runPromise = (async () => {
      try {
        ensureSteeringConfig(root, this.config.outputDir);
        const planConfig = loadPlanConfig(root, this.config.outputDir);
        const planSig = planConfigSignature(planConfig);
        // Incremental pre-check before scan
        let changes = null;
        const runQuality = async () => {
          try {
            const q = await this.checkQuality(root);
            if (job.summary) job.summary.quality = { score: q.score, grade: q.grade, summary: q.summary };
            return q;
          } catch (err) {
            log(`质量检测失败: ${err instanceof Error ? err.message : String(err)}`);
            return null;
          }
        };
        if (incremental) {
          job.phase = 'diff-check'; job.progress = 1; job.currentItem = '检测代码文件变更…';
          changes = await detectChanges(root, { ...this.scanOptions(), changedPaths: options.changedPaths });
          if (!changes.hasWiki) changes = null;
          else {
            log(`变更检测: +${changes.addedCount} ~${changes.modifiedCount} -${changes.removedCount}`);
            if (!changes.stale && !options.force) {
              // Zero code changes: check if AI enrichment is still requested for non-AI pages
              const m0 = readManifest(root, this.config.outputDir);
              const pagesNeedAi = mode === 'ai' ? this.pagesList(m0).filter((p) => !p.aiEnhanced && (p.group === 'modules' || p.group === 'topics' || p.id === '01-overview' || p.id === '02-architecture')).slice(0, 10).map((p) => p.id) : [];
              const savedCheck = readSavedPlan(root, this.config.outputDir);
              const planChanged = mode === 'ai' && (planConfig.documents?.length > 0 || !savedCheck?.docs?.length || savedCheck.sig !== planSig || !savedCheck.llmPlanned);
              if (!pagesNeedAi.length && !planChanged) {
                job.summary = { static: { unchanged: true, written: 0, files: Object.keys(changes ? (readManifest(root, this.config.outputDir)?.fileMeta || {}) : {}).length, modules: 0, pages: 0, endpoints: 0, models: 0, cycles: 0, preservedUserEdited: 0, userEditedNeedsReview: 0, incrementalChanges: { added: 0, modified: 0, removed: 0 } }, ai: null };
                await runQuality();
                job.staticDoneAt = Date.now();
                job.status = 'done'; job.phase = 'done'; job.progress = 100; job.finishedAt = new Date().toISOString();
                log('代码无变更，跳过重新生成（0 文件写入）');
                return;
              }
              // AI deepen-only path continues below with full scan but _aiOnly filtered to missing pages
            }
          }
        }

        // Steering plan config (wiki_plan.yaml / kordvane.yaml)
        const scanOpts = {
          ...this.scanOptions(),
          extraIgnores: [...new Set([...(planConfig.exclude || []), ...(planConfig.ignore || [])])],
          includeGlobs: planConfig.include || [],
        };
        // Phase 1: full structural scan (rebuilds exact graph fast; writer skips unchanged pages)
        job.phase = 'scan'; job.progress = 3; job.currentItem = '扫描文件与代码符号…';
        const scan = await scanProject(root, scanOpts, (pct, rel) => {
          job.progress = 3 + Math.round(pct * 0.24);
          job.currentItem = rel || job.currentItem;
        });
        if (isCancelled()) throw new Error('生成已被取消');

        const prevManifest = readManifest(root, this.config.outputDir);
        // Respect kordvane.yaml language if caller did not explicitly choose
        const wikiLang = options.languageExplicit ? language : (planConfig.language || scan.wikiConfig?.language || language);
        job.language = wikiLang;

        job.phase = 'analyze'; job.progress = 30; job.currentItem = '智能模块划分与依赖图谱分析…';
        await new Promise((r) => setImmediate(r));
        const analysis = analyzeModules(scan);
        const dossiers = buildDossiers(scan, analysis);
        const cards = buildKnowledgeCards(scan, analysis, wikiLang);

        // ---- Topic plan (wiki_plan.yaml white list / LLM plan / auto plan) ----
        const zhLang = wikiLang !== 'en';
        let planDocuments = null;
        const wantTopics = true; // semantic hierarchy is generated in both static and AI modes
        if (wantTopics) {
          job.phase = 'plan'; job.progress = 36; job.currentItem = '规划 Wiki 专题文档结构…';
          await new Promise((r) => setImmediate(r));
          const savedRaw = !options.force ? readSavedPlan(root, this.config.outputDir) : null;
          const saved = savedRaw && savedRaw.sig === planSig && savedRaw.docs?.length && !options.force && !options.replanPlan ? savedRaw : null;
          if (planConfig.documents?.length) {
            planDocuments = autoPlanDocuments(analysis, dossiers, planConfig, zhLang);
          } else if (saved?.docs?.length) {
            planDocuments = saved.docs.filter((d) => d && d.title).flatMap((d) => {
              const original = Array.isArray(d.moduleIds) ? d.moduleIds : [];
              const kept = original.filter((mid) => analysis.moduleById.has(mid));
              if (original.length && !kept.length) return [];
              return [{ ...d, moduleIds: kept }];
            });
            if (!planDocuments.length) planDocuments = null;
            else log(`复用已保存的专题规划（${planDocuments.length} 篇）`);
          }
          if (!planDocuments) {
            let llmDocs = [];
            const routeForPlan = resolveLlmRoute(this.ctx, execAgent);
            if (mode === 'ai' && this.ctx.get('llm') && routeForPlan) {
              try {
                job.currentItem = 'AI 正在规划专题文档大纲…';
                llmDocs = await planTopicsWithLlm(this.ctx, routeForPlan, buildInventory(scan, analysis, dossiers, planConfig, zhLang), planConfig, analysis, zhLang, job.abort.signal);
                if (llmDocs.length) log(`AI 规划专题文档 ${llmDocs.length} 篇`);
              } catch (e) {
                if (isCancelled()) throw e;
                log(`AI 规划失败，回退自动规划: ${e instanceof Error ? e.message : String(e)}`);
              }
            }
            planDocuments = llmDocs.length ? llmDocs : autoPlanDocuments(analysis, dossiers, planConfig, zhLang);
          }
          planDocuments = finalizePlanDocuments(planDocuments || [], analysis);
          attachEvidence(planDocuments, analysis, dossiers, zhLang, 14000);
          savePlan(root, this.config.outputDir, {
            generatedAt: new Date().toISOString(), source: planConfig.source || null, sig: planSig,
            llmPlanned: planDocuments.some((d) => d.origin === 'llm-plan'),
            docs: planDocuments.map((d) => ({ id: d.id, title: d.title, goal: d.goal, parent: d.parent || '', parentId: d.parentId || null, depth: d.depth || 0, order: d.order, hints: d.hints || '', moduleIds: d.moduleIds || [], origin: d.origin || 'auto-plan' })),
          });
        }

        job.phase = 'write-static'; job.progress = 42; job.currentItem = '生成结构化 Wiki（含深度代码档案）与知识卡片…';
        await new Promise((r) => setImmediate(r));

        const prevMode = prevManifest?.mode || 'static';
        const writeMode = mode === 'ai' || (incremental && prevMode === 'ai' && mode !== 'force-static') ? 'ai' : 'static';
        const changedModuleIds = changes ? changes.affectedModuleIds : null;

        const wr = writeWikiArtifacts(scan, analysis, cards, { language: wikiLang, mode: writeMode, outputDir: this.config.outputDir }, {
          manifest: prevManifest || undefined,
          changedModuleIds,
          force: Boolean(options.force),
          preserveAi: mode !== 'static',
          dossiers,
          planDocuments: planDocuments || [],
        });
        this.invalidate(root);
        const aiCache = wr.manifest.pages || {};
        if (this.config.gitHooks !== false) this.ensureGitHooks(root);

        const staticSummary = {
          files: scan.totalFiles, loc: scan.totalLoc,
          modules: analysis.modules.length, pages: wr.atlas.pages.length,
          endpoints: analysis.modules.reduce((s, m) => s + m.endpoints.length, 0),
          models: analysis.modules.reduce((s, m) => s + m.models.length, 0),
          cycles: analysis.cycles.length,
          topics: planDocuments ? planDocuments.length : 0,
          written: wr.writtenPages.length,
          preservedUserEdited: wr.preservedUserEdited.length,
          userEditedNeedsReview: wr.userEditedNeedsReview.length,
          incrementalChanges: changes ? { added: changes.addedCount, modified: changes.modifiedCount, removed: changes.removedCount } : null,
        };
        job.summary = { static: staticSummary, ai: null };
        job.staticDoneAt = Date.now();

        if (mode !== 'ai') {
          await runQuality();
          job.status = 'done'; job.phase = 'done'; job.progress = 100; job.finishedAt = new Date().toISOString();
          log(`完成: ${staticSummary.pages} 个 Wiki 页面, ${staticSummary.modules} 个模块`);
          return;
        }

        // Phase 2: AI deep-writing enrichment
        const aiOnly = new Set();
        const incrementalFilter = incremental && !options.force;
        if (incrementalFilter) {
          if (changes?.stale) {
            aiOnly.add('01-overview');
            if (!(planDocuments || []).some((d) => /架构|architecture|系统组成|模块协作/i.test(d.title) || /architecture/i.test(d.id || ''))) aiOnly.add('02-architecture');
            const affected = new Set(changes.affectedModuleIds || []);
            for (const mid of affected) aiOnly.add(`modules/${mid}`);
            for (const doc of planDocuments || []) {
              if ((doc.moduleIds || []).some((mid) => affected.has(mid))) aiOnly.add(doc.id);
            }
          }
          // Also deepen any pages that do not have AI narrative yet (e.g. filling in a previously static wiki)
          for (const pm of wr.atlas.pages) {
            if (!pm.aiEnhanced && (pm.group === 'modules' || pm.group === 'topics' || pm.id === '01-overview' || pm.id === '02-architecture')) aiOnly.add(pm.id);
          }
        }

        job.phase = 'ai'; job.progress = 48; job.currentItem = '启动 AI 深度撰写…';
        try {
          const route = resolveLlmRoute(this.ctx, execAgent);
          const res = await enrichWithLlm(this.ctx, root, scan, analysis, {
            ...options, language: wikiLang, mode: 'ai', planConfig,
            aiConcurrency: options.aiConcurrency || this.config.aiConcurrency,
            aiMaxTokens: options.aiMaxTokens || this.config.aiMaxTokens,
            aiMaxModules: options.aiMaxModules !== undefined ? options.aiMaxModules : this.config.aiMaxModules,
            _aiOnly: incrementalFilter ? aiOnly : null,
            reuseAiCache: options.forceAi !== true,
          }, {
            execAgent: execAgent || job.execAgent || null,
            route,
            dossiers,
            planDocuments: planDocuments || [],
            signal: job.abort.signal,
            isCancelled,
            onProgress: (p) => {
              if (isCancelled()) return;
              job.currentItem = p.currentItem || job.currentItem;
              job.completed = p.completed ?? job.completed;
              job.total = p.total ?? job.total;
              if (p.preview) job.preview = p.preview;
              if (job.total > 0) {
                job.progress = Math.min(99, 45 + Math.round((job.completed / job.total) * 54));
              }
            },
            isAiFresh: (pageId, signature) => Boolean(aiCache[pageId]?.aiEnhanced && aiCache[pageId]?.aiSignature === signature),
            applyPage: (pageId, md, summary, moduleId, signature) => {
              applyAiSectionToPage(root, this.config.outputDir, pageId, md, null, summary, moduleId, signature);
              if (aiCache[pageId]) aiCache[pageId].aiSignature = signature || null;
              this.invalidate(root);
            },
          });
          job.summary.ai = {
            tasks: res.totalTasks, cached: res.cachedTasks || 0, failed: res.failedCount,
            errors: res.errors.slice(0, 8), invalidCitations: res.invalidCitations || [],
            topics: res.topics || 0, model: res.model || route?.model || null, usage: res.usage || {},
          };
          this.recordAiStats(root, job.summary.ai, job);
          await runQuality();
          job.status = 'done'; job.phase = 'done'; job.progress = 100; job.finishedAt = new Date().toISOString();
          log(`AI 深度撰写完成（共 ${res.totalTasks} 项，缓存复用 ${res.cachedTasks || 0} 项，失败 ${res.failedCount}）`);
        } catch (aiErr) {
          const msg = aiErr instanceof Error ? aiErr.message : String(aiErr);
          job.summary.ai = { error: msg };
          if (isCancelled() || job.abort.signal.aborted) {
            job.status = 'cancelled'; job.phase = 'cancelled'; job.finishedAt = new Date().toISOString();
            log('用户取消了生成');
            return;
          }
          job.error = `静态 Wiki 已生成，但 AI 深度撰写未完成：${msg}`;
          await runQuality();
          job.status = 'done'; job.phase = 'done'; job.progress = 100; job.finishedAt = new Date().toISOString();
          log(`AI 深度撰写警告: ${msg}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (job.abort.signal.aborted || job.status === 'cancelled') {
          job.status = 'cancelled'; job.phase = 'cancelled'; job.finishedAt = new Date().toISOString();
        } else {
          job.status = 'error'; job.error = msg; job.errorStack = err?.stack || null; job.finishedAt = new Date().toISOString();
          log(`生成失败: ${msg}`);
        }
      } finally {
        job.execAgent = null;
      }
    })();

    if (execAgent) job.execAgent = execAgent;

    if (waitForStatic) {
      const start = Date.now();
      while (job.status === 'running' && !job.staticDoneAt && Date.now() - start < 120000) {
        await new Promise((r) => setTimeout(r, 150));
      }
      if (mode === 'static' && job.status === 'running') {
        await runPromise.catch(() => {});
      }
    }
    return { started: true, job: this.publicJob(job) };
  }

  cancelBuild(root) {
    const job = this.jobs.get(normRoot(path.resolve(root)));
    if (job && job.status === 'running') {
      job.abort.abort();
      job.status = 'cancelled'; job.phase = 'cancelled'; job.finishedAt = new Date().toISOString();
      return true;
    }
    return false;
  }

  // ---------------- Atlas helpers ----------------

  requireAtlas(root, autoBuild = false) {
    let { atlas, manifest } = this.getState(root);
    if ((!atlas || !manifest) && autoBuild && this.config.autoBuildOnQuery) {
      return null; // caller handles async build
    }
    return { atlas, manifest };
  }

  allKnownFiles(manifest, atlas) {
    if (manifest?.fileMeta) return Object.keys(manifest.fileMeta);
    const set = new Set();
    for (const m of atlas?.modules || []) for (const f of m.files || []) set.add(typeof f === 'string' ? f : f.path);
    return [...set];
  }

  matchFile(root, queryFile) {
    const { manifest, atlas } = this.getState(root);
    const clean = cleanRel(queryFile || '');
    if (!clean) return null;
    let rel = clean;
    if (path.isAbsolute(rel)) {
      const r = path.relative(path.resolve(root), rel);
      if (!r.startsWith('..')) rel = pos(r);
    }
    const all = this.allKnownFiles(manifest, atlas);
    if (all.includes(rel)) return rel;
    const lower = rel.toLowerCase();
    const suffixMatches = all.filter((p) => p.toLowerCase().endsWith('/' + lower) || p.toLowerCase() === lower);
    if (suffixMatches.length) return suffixMatches.sort((a, b) => a.length - b.length)[0];
    const base = lower.split('/').pop();
    const baseMatches = all.filter((p) => p.toLowerCase().endsWith('/' + base));
    return baseMatches.length === 1 ? baseMatches[0] : null;
  }

  findModule(atlas, q) {
    if (!q) return null;
    const mods = atlas?.modules || [];
    const s = String(q).toLowerCase();
    return mods.find((m) => m.id.toLowerCase() === s)
      || mods.find((m) => m.shortName.toLowerCase() === s || m.key.toLowerCase() === s)
      || mods.find((m) => m.id.toLowerCase().includes(s) || m.shortName.toLowerCase().includes(s) || m.key.toLowerCase().includes(s))
      || null;
  }

  pagesList(manifest) {
    if (!manifest?.pages) return [];
    return Object.entries(manifest.pages).map(([id, p]) => ({
      id, file: p.file, title: p.title, group: p.group || 'core',
      moduleId: p.moduleId || null, aiEnhanced: Boolean(p.aiEnhanced),
      userModified: p.generatedHash && p.hash ? p.hash !== p.generatedHash : Boolean(p.userModified),
    })).sort((a, b) => {
      const order = ['README', '01-overview', '02-architecture', '03-module-map'];
      const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      if (a.group !== b.group) return a.group === 'modules' ? 1 : -1;
      if (a.group === 'modules') {
        const na = (manifest.pages[a.id]?.title || a.id), nb = (manifest.pages[b.id]?.title || b.id);
        return na.localeCompare(nb);
      }
      return a.file.localeCompare(b.file);
    });
  }

  // ---------------- UI & Agent queries ----------------

  ensureGitHooks(rootInput) {
    if (this.config.gitHooks === false) return this.gitHooksInfo(rootInput);
    const root = path.resolve(rootInput);
    const key = normRoot(root);
    if (this.gitHooksEnsured.has(key)) return gitHookStatus(root);
    try {
      const res = installGitHooks(root);
      if (res.supported) this.gitHooksEnsured.add(key);
      return res;
    } catch (err) {
      return {
        supported: false, installed: false, hooksDir: null, hooks: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  gitHooksInfo(rootInput) {
    if (this.config.gitHooks === false) {
      return { supported: false, installed: false, disabled: true, hooksDir: null, hooks: [] };
    }
    return gitHookStatus(rootInput);
  }

  async pollGitHooks() {
    if (this.config.gitHooks === false || this.gitPolling) return { checked: 0, started: 0 };
    this.gitPolling = true;
    try {
      for (const r of this.suggestedRoots()) {
        if (r && fs.existsSync(r)) this.knownRoots.set(normRoot(r), path.resolve(r));
      }
      let checked = 0;
      let started = 0;
      for (const [key, root] of [...this.knownRoots.entries()]) {
        if (!fs.existsSync(root) || !isGitRepository(root)) continue;
        checked++;
        const queue = readGitQueue(root);
        if (!queue.events.length) continue;
        const manifest = readManifest(root, this.config.outputDir);
        if (!manifest || !manifest.fileMeta) continue;
        const running = this.jobs.get(key);
        if (running && running.status === 'running') continue;
        const base = manifest.git?.head || '';
        const head = gitHead(root) || queue.events[queue.events.length - 1].head;
        if (!head) { clearGitQueue(root, queue.files); continue; }
        const changedPaths = base ? gitChangedFiles(root, base, head) : undefined;
        if (Array.isArray(changedPaths) && changedPaths.length === 0) { clearGitQueue(root, queue.files); continue; }
        const events = [...new Set(queue.events.map((e) => e.event).filter(Boolean))].join(',');
        try {
          const res = await this.startBuild(root, {
            mode: 'ai',
            language: manifest.language || this.config.defaultLanguage,
            languageExplicit: true,
            incremental: true,
            changedPaths,
            trigger: 'git',
            gitEvents: events,
            gitBase: base || undefined,
            gitHead: head,
          }, null, false);
          if (res.started) {
            clearGitQueue(root, queue.files);
            started++;
          }
        } catch {
          // Leave the triggers for the next poll if a build cannot start yet.
        }
      }
      return { checked, started };
    } finally {
      this.gitPolling = false;
    }
  }

  async checkQuality(rootInput, options = {}) {
    const root = ensureExistingDirectory(rootInput, '项目目录');
    const { atlas, manifest } = this.getState(root);
    let changes = options.changes;
    if (!changes && manifest && !options.skipChanges) {
      try { changes = await detectChanges(root, this.scanOptions()); } catch { changes = null; }
    }
    const report = analyzeQuality(root, {
      outputDir: this.config.outputDir, manifest, atlas, changes,
      language: manifest?.language || this.config.defaultLanguage,
    });
    writeQualityReport(root, this.config.outputDir, report);
    return report;
  }

  recordAiStats(rootInput, aiSummary, job = null) {
    try {
      const root = path.resolve(rootInput);
      const manifest = readManifest(root, this.config.outputDir);
      if (!manifest || !aiSummary) return;
      manifest.aiStats = {
        finishedAt: new Date().toISOString(),
        tasks: aiSummary.tasks || 0,
        cached: aiSummary.cached || 0,
        failed: aiSummary.failed || 0,
        model: aiSummary.model || null,
        usage: aiSummary.usage || {},
        elapsedMs: job?.startedAt ? Math.max(0, Date.now() - Date.parse(job.startedAt)) : null,
      };
      fs.writeFileSync(outputPaths(root, this.config.outputDir).manifestFile, JSON.stringify(manifest, null, 2), 'utf8');
      this.invalidate(root);
    } catch { /* stats are best-effort */ }
  }

  statusSummary(rootInput, checkChanges = false) {
    const root = ensureExistingDirectory(rootInput, '项目目录');
    const { atlas, manifest } = this.getState(root);
    const job = this.publicJob(this.jobs.get(normRoot(root)));
    const route = this.getRouteInfo();
    const llmService = Boolean(this.ctx.get('llm'));
    const base = {
      root, hasWiki: Boolean(manifest && atlas), job,
      outputDir: this.config.outputDir,
      defaultLanguage: this.config.defaultLanguage,
      defaultMode: this.config.defaultMode,
      suggestedRoots: this.suggestedRoots(),
      aiAvailable: llmService, llmRoute: route,
      llmProvider: route?.provider || null, llmModel: route?.model || null,
    };
    if (manifest && atlas) {
      base.meta = {
        generatedAt: manifest.generatedAt,
        mode: manifest.mode || 'static', language: manifest.language || 'zh',
        git: manifest.git || null,
        stats: atlas.stats || null,
        projectName: atlas.project?.name || path.basename(root),
        pages: this.pagesList(manifest),
      };
    }
    if (checkChanges) base.changesPromise = detectChanges(root, this.scanOptions());
    return base;
  }

  async openPanelData(rootInput, withChanges = false) {
    const root = path.resolve(rootInput);
    const prewarm = this.getState(root);
    if (prewarm.atlas && prewarm.manifest && this.config.gitHooks !== false) this.ensureGitHooks(root);
    const st = this.statusSummary(root, false);
    const { atlas, manifest } = this.getState(root);
    if (atlas && manifest) {
      st.atlas = {
        generatedAt: atlas.generatedAt, mode: atlas.mode, language: atlas.language,
        stats: atlas.stats, techStack: (atlas.techStack || []).slice(0, 60),
        entryPoints: (atlas.entryPoints || []).slice(0, 40),
        topHubFiles: (atlas.topHubFiles || []).slice(0, 30),
        cycles: atlas.cycles || [],
        workflows: (atlas.workflows || []).slice(0, 12),
        cards: atlas.cards || [],
        modules: (atlas.modules || []).map((m) => ({
          id: m.id, title: m.title, shortName: m.shortName, role: m.role, roleLabel: m.roleLabel,
          fileCount: m.fileCount, loc: m.loc, layer: m.layer, cohesion: m.cohesion,
          summary: m.summary, dependencies: m.dependencies, dependents: m.dependents,
          keyFiles: m.keyFiles.slice(0, 6),
        })),
        edges: (atlas.edges || []).slice(0, 300),
        pages: this.pagesList(manifest),
        sourceFiles: this.allKnownFiles(manifest, atlas),
        nav: manifest.nav || atlas.nav || [],
        planDocuments: (atlas.planDocuments || []).map((d) => ({ id: d.id, title: d.title, parentId: d.parentId || null, parent: d.parent || '', depth: d.depth || 0, order: d.order || 0, goal: d.goal || '' })),
      };
    }
    if (withChanges) st.changes = await detectChanges(root, this.scanOptions());
    st.gitHooks = this.gitHooksInfo(root);
    try {
      const q = JSON.parse(fs.readFileSync(path.join(path.resolve(root, this.config.outputDir), 'quality.json'), 'utf8'));
      st.quality = {
        score: q.score, grade: q.grade, generatedAt: q.generatedAt,
        summary: q.summary, issues: (q.issues || []).slice(0, 10),
      };
    } catch { /* quality report is optional */ }
    if (manifest?.aiStats) st.aiStats = manifest.aiStats;
    return st;
  }

  // Import a structured knowledge base from another local project/directory.
  // Accepts a project root (with .kordvane / .project-atlas), a .kordvane directory,
  // or any directory that directly contains manifest.json + atlas.json.
  importKnowledge(sourceInput, targetInput, overwrite = false) {
    const sourceRaw = String(sourceInput || '').trim().replace(/^["']|["']$/g, '');
    const targetRaw = String(targetInput || '').trim().replace(/^["']|["']$/g, '');
    if (!sourceRaw) throw new Error('请填写来源路径');
    if (!targetRaw) throw new Error('请填写目标项目目录');
    const sourcePath = path.resolve(sourceRaw);
    let sst;
    try { sst = fs.statSync(sourcePath); } catch { throw new Error(`来源路径不存在：${sourcePath}`); }
    if (!sst.isDirectory()) throw new Error(`来源路径不是文件夹：${sourcePath}`);
    const targetRoot = ensureExistingDirectory(targetRaw, '目标项目目录');
    const hasKb = (dir) => fs.existsSync(path.join(dir, 'manifest.json')) && fs.existsSync(path.join(dir, 'atlas.json'));
    let sourceKb = null;
    if (hasKb(sourcePath)) sourceKb = sourcePath;
    else {
      const candidates = [...new Set([this.config.outputDir || '.kordvane', '.kordvane', '.project-atlas'])];
      for (const sub of candidates) {
        const p = path.join(sourcePath, sub);
        if (hasKb(p)) { sourceKb = p; break; }
      }
    }
    if (!sourceKb) throw new Error('来源目录不是有效的项目知识指北知识库：未找到 manifest.json 与 atlas.json（请选择项目根目录、其中的 .kordvane 目录，或旧 .project-atlas 目录）');

    let manifest, atlas;
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(sourceKb, 'manifest.json'), 'utf8'));
      atlas = JSON.parse(fs.readFileSync(path.join(sourceKb, 'atlas.json'), 'utf8'));
    } catch (e) {
      throw new Error(`来源知识库文件损坏：${e instanceof Error ? e.message : String(e)}`);
    }
    const pageCount = manifest && manifest.pages && typeof manifest.pages === 'object' ? Object.keys(manifest.pages).length : 0;
    if (!pageCount) throw new Error('来源知识库无效：manifest.json 缺少页面索引');
    if (!atlas || !Array.isArray(atlas.modules)) throw new Error('来源知识库无效：atlas.json 缺少模块索引');

    const targetPaths = outputPaths(targetRoot, this.config.outputDir);
    const targetKb = path.resolve(targetPaths.base);
    const srcAbs = path.resolve(sourceKb);
    if (srcAbs === targetKb) throw new Error('来源与目标是同一个知识库，无需导入');
    if (targetKb.startsWith(srcAbs + path.sep)) throw new Error('目标知识库目录不能位于来源知识库目录内部');
    if (srcAbs.startsWith(targetKb + path.sep)) throw new Error('来源知识库位于目标项目当前知识库内，请先移到其他位置再导入');
    if (fs.existsSync(targetKb) && !overwrite) {
      return { ok: false, needsOverwrite: true, root: targetRoot, targetDir: targetKb, message: `目标项目已存在知识库：${targetKb}` };
    }

    let backup = null;
    if (fs.existsSync(targetKb)) {
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      backup = `${targetKb}.import-backup-${stamp}`;
      let n = 1;
      while (fs.existsSync(backup)) backup = `${targetKb}.import-backup-${stamp}-${n++}`;
      fs.renameSync(targetKb, backup);
    }
    try {
      copyDirectorySafe(srcAbs, targetKb);
      const nextManifest = JSON.parse(fs.readFileSync(path.join(targetKb, 'manifest.json'), 'utf8'));
      nextManifest.outputDir = this.config.outputDir;
      nextManifest.importedFrom = sourcePath;
      nextManifest.importedAt = new Date().toISOString();
      fs.writeFileSync(path.join(targetKb, 'manifest.json'), JSON.stringify(nextManifest), 'utf8');
    } catch (e) {
      try {
        if (fs.existsSync(targetKb)) fs.rmSync(targetKb, { recursive: true, force: true });
        if (backup && fs.existsSync(backup)) fs.renameSync(backup, targetKb);
      } catch { /* best-effort rollback */ }
      throw new Error(`导入失败：${e instanceof Error ? e.message : String(e)}`);
    }
    this.invalidate(targetRoot);
    return {
      ok: true, root: targetRoot, sourceDir: srcAbs, targetDir: targetKb,
      pages: pageCount, backup,
      message: `已导入知识库（${pageCount} 页）${backup ? '，旧知识库已备份' : ''}`,
    };
  }

  async readPage(rootInput, pageId, withStale = false) {
    const root = path.resolve(rootInput);
    const { manifest, paths } = this.getState(root);
    if (!manifest?.pages) throw new Error('该项目尚未生成 Wiki，请先点击「生成 Wiki」。');
    let id = pageId || 'README';
    if (!manifest.pages[id]) {
      // match by file path or title substring
      const hit = Object.entries(manifest.pages).find(([, p]) => p.file === id || p.file === id + '.md' || p.title === id)
        || Object.entries(manifest.pages).find(([, p]) => p.file.endsWith('/' + id + '.md'));
      if (hit) id = hit[0];
    }
    const entry = manifest.pages[id];
    if (!entry) throw new Error(`未找到 Wiki 页面: ${pageId}`);
    const abs = path.resolve(paths.wikiDir, entry.file);
    if (!abs.startsWith(path.resolve(paths.wikiDir) + path.sep)) throw new Error('非法页面路径');
    const diskRaw = fs.readFileSync(abs, 'utf8');
    const markdown = this.readPageText(abs) ?? diskRaw;
    const isUserModified = Boolean(entry.generatedHash && sha1Short(diskRaw) !== entry.generatedHash);
    let stale = false;
    if (withStale) {
      const ch = await detectChanges(root, this.scanOptions());
      stale = ch.affectedPages.includes(id);
    }
    return {
      id, file: entry.file, title: entry.title, group: entry.group,
      markdown, userModified: isUserModified,
      aiEnhanced: Boolean(entry.aiEnhanced), updatedAt: entry.updatedAt || null, stale,
    };
  }

  readSource(rootInput, fileRel, startLine = null, endLine = null) {
    const root = path.resolve(rootInput);
    const matched = this.matchFile(root, fileRel) || cleanRel(fileRel);
    const abs = path.resolve(root, matched);
    const rootResolved = path.resolve(root);
    if (!abs.startsWith(rootResolved + path.sep) && abs !== rootResolved) throw new Error('文件路径超出项目根目录');
    const raw = fs.readFileSync(abs, 'utf8');
    if (raw.includes('\u0000')) throw new Error('二进制文件不支持预览');
    const all = raw.split(/\r?\n/);
    const total = all.length;
    let s = startLine ? Math.max(1, Number(startLine) || 1) : 1;
    let e = endLine ? Math.min(total, Number(endLine) || total) : (startLine ? Math.min(total, s + 120) : Math.min(total, 320));
    if (e - s > 500) e = s + 500;
    if (startLine) {
      const pad = 18;
      s = Math.max(1, s - Math.min(pad, Math.floor((s - 1) / 2)));
    }
    return {
      file: pos(path.relative(root, abs)), totalLines: total, startLine: s, endLine: e,
      focusLine: startLine || null, focusEnd: endLine || null,
      lines: all.slice(s - 1, e).map((text, i) => ({ n: s + i, text })),
    };
  }

  readDossiers(rootInput) {
    const root = path.resolve(rootInput);
    const p = outputPaths(root, this.config.outputDir).dossiersFile;
    try {
      const st = fs.statSync(p);
      const key = normRoot(root) + ':dossiers';
      const hit = this.cache.get(key);
      if (hit && hit.mtime === st.mtimeMs) return hit.data;
      const data = JSON.parse(fs.readFileSync(p, 'utf8'));
      this.cache.set(key, { mtime: st.mtimeMs, data });
      return data;
    } catch { return null; }
  }

  async savePage(rootInput, pageId, markdown) {
    const root = path.resolve(rootInput);
    const { manifest, paths } = this.getState(root);
    if (!manifest?.pages?.[pageId]) throw new Error('页面不存在，请使用自定义页面接口创建');
    const entry = manifest.pages[pageId];
    const abs = path.resolve(paths.wikiDir, entry.file);
    if (!abs.startsWith(path.resolve(paths.wikiDir) + path.sep)) throw new Error('非法路径');
    const text = String(markdown ?? '');
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text, 'utf8');
    const h = sha1Short(text);
    entry.hash = h;
    entry.userModified = entry.generatedHash ? h !== entry.generatedHash : true;
    manifest.pages[pageId] = entry;
    fs.writeFileSync(paths.manifestFile, JSON.stringify(manifest, null, 2), 'utf8');
    this.invalidate(root);
    return { saved: true, userModified: entry.userModified, id: pageId };
  }

  async writeAgentPage(rootInput, pageId, content, title = null) {
    const root = path.resolve(rootInput);
    const paths = outputPaths(root, this.config.outputDir);
    const { manifest } = this.getState(root);
    if (!manifest) throw new Error('请先调用 kordvane_build 生成 Wiki 骨架后再写入页面。');
    const clean = String(pageId || '').trim().replace(/^wiki\//, '').replace(/\.md$/, '');
    if (!clean || clean.includes('..')) throw new Error('非法页面标识');

    // If page already exists in manifest:
    if (manifest.pages[clean]) {
      if (clean.startsWith('modules/')) {
        // For module pages, inject into AI section so exact code tables stay intact
        const ok = applyAiSectionToPage(root, this.config.outputDir, clean, content);
        if (ok) {
          // mark as curated by agent: set generatedHash to new hash so future builds treat it as generated (protected from userModified flag)
          const m2 = readManifest(root, this.config.outputDir);
          const abs2 = path.join(paths.wikiDir, m2.pages[clean].file);
          const h2 = sha1Short(fs.readFileSync(abs2, 'utf8'));
          m2.pages[clean].generatedHash = h2; m2.pages[clean].hash = h2; m2.pages[clean].userModified = false;
          fs.writeFileSync(paths.manifestFile, JSON.stringify(m2, null, 2), 'utf8');
          this.invalidate(root);
          return { pageId: clean, mode: 'injected-ai-section' };
        }
      }
      return await this.savePage(root, clean, content).then((r) => ({ ...r, mode: 'overwrote-page' }));
    }

    // Create a custom page (must be top-level safe slug)
    const slug = clean.replace(/[^A-Za-z0-9_-]/g, '-');
    const fileRel = `${slug}.md`;
    const abs = path.resolve(paths.wikiDir, fileRel);
    if (!abs.startsWith(path.resolve(paths.wikiDir) + path.sep)) throw new Error('非法路径');
    const full = content.startsWith('# ') ? content : `# ${title || clean}\n\n${content}`;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, full, 'utf8');
    const h = sha1Short(full);
    const entry = { file: fileRel, title: title || clean, group: 'custom', hash: h, generatedHash: h, userModified: false, aiEnhanced: true, updatedAt: new Date().toISOString() };
    manifest.pages[slug] = entry;
    fs.writeFileSync(paths.manifestFile, JSON.stringify(manifest, null, 2), 'utf8');
    // also update atlas pages list
    try {
      const atlas = JSON.parse(fs.readFileSync(paths.atlasFile, 'utf8'));
      atlas.pages = [...(atlas.pages || []), { id: slug, ...entry }].filter((v, i, a) => a.findIndex((x) => x.id === v.id) === i);
      fs.writeFileSync(paths.atlasFile, JSON.stringify(atlas, null, 2), 'utf8');
    } catch { /* ignore */ }
    this.invalidate(root);
    return { pageId: slug, file: fileRel, mode: 'created-custom-page' };
  }

  // ---------------- Search, Symbols, Impact, Cards ----------------

  searchAll(rootInput, query, limit = 20) {
    const root = path.resolve(rootInput);
    const { atlas, manifest, paths } = this.getState(root);
    if (!atlas) return null;
    const rawQ = String(query || '').trim();
    const q = rawQ.toLowerCase();
    const lim = Math.max(1, Math.min(80, Number(limit) || 20));
    if (!q) {
      return {
        modules: (atlas.modules || []).slice(0, lim).map((m) => ({ id: m.id, title: m.title, roleLabel: m.roleLabel, summary: m.summary })),
        endpoints: (atlas.endpoints || []).slice(0, lim),
        symbols: (atlas.symbols || []).filter((s) => s.exported).slice(0, lim).map((s) => ({ ...s, moduleId: s.moduleId })),
      };
    }
    const terms = q.split(/\s+/).filter(Boolean);
    // For long Chinese phrases without spaces, fall back to overlapping 2-char chunks and rank by coverage.
    const cjkOnly = /^[\u4e00-\u9fff]{4,}$/.test(q);
    const searchTerms = terms.length > 1 ? terms : (cjkOnly ? Array.from({ length: q.length - 1 }, (_, i) => q.slice(i, i + 2)) : [q]);
    const minHits = cjkOnly ? 2 : 1;
    const expansion = expandQueryConcepts(atlas.concepts || [], rawQ, 8);
    const boostNames = conceptIdentifierBoost(expansion);
    const boostModules = new Set(expansion.moduleIds || []);
    const boostPages = new Set(expansion.pageIds || []);
    const boostFor = (name, parent = '') => {
      const n = String(name || '').toLowerCase();
      const full = parent ? `${String(parent).toLowerCase()}.${n}` : n;
      return Math.max(boostNames.get(full) || 0, boostNames.get(n) || 0);
    };
    const extraTerms = [...new Set((expansion.identifiers || [])
      .map((x) => String(x.name || '').toLowerCase())
      .filter((n) => n.length >= 5 && !n.includes('.')))].slice(0, 18);
    const countHits = (lower) => { let n = 0; for (const t of searchTerms) if (lower.includes(t)) n++; return n; };
    const scoreStr = (str, weight = 1) => {
      if (!str) return 0;
      const s = String(str).toLowerCase();
      let best = 0;
      if (s === q) best = 100;
      else if (s.startsWith(q)) best = 60;
      else if (s.includes(q)) best = 35;
      if (searchTerms.length > 1) {
        let hit = 0;
        for (const t of searchTerms) if (s.includes(t)) hit++;
        if (hit > 0) best = Math.max(best, hit === searchTerms.length ? 28 : 6 + hit * 4);
      }
      return best * weight;
    };
    // Knowledge-page routing: every search hit should resolve to its owning module page.
    const moduleByFile = new Map();
    for (const m of atlas.modules || []) for (const f of m.files || []) { const fp = typeof f === 'string' ? f : f.path; if (fp) moduleByFile.set(fp, m.id); }
    const withModule = (obj) => (obj && typeof obj === 'object' ? { ...obj, moduleId: obj.moduleId || moduleByFile.get(obj.file) || null } : obj);

    const syms = [];
    for (const s of atlas.symbols || []) {
      const base = scoreStr(s.name, 2) + scoreStr(s.doc, 0.5) + scoreStr(s.file, 0.6) + boostFor(s.name, s.parent);
      const sc = base > 0 ? base + (s.exported ? 5 : 0) : 0;
      if (sc > 0) syms.push({ s, sc });
    }
    syms.sort((a, b) => b.sc - a.sc);
    const symbols = syms.slice(0, lim).map(({ s }) => withModule(s));

    const fields = (atlas.fields || []).map((fld) => ({
      fld,
      sc: scoreStr(fld.name, 1.7) + scoreStr(fld.owner, 0.5) + scoreStr(fld.type, 0.35) + scoreStr(fld.file, 0.35) + scoreStr(fld.column, 1.2) + boostFor(fld.name, fld.owner) + boostFor(fld.owner),
    })).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, lim).map((x) => withModule(x.fld));

    const endpoints = (atlas.endpoints || []).map((e) => {
      const paramsText = (e.params || []).map((p) => `${p.name} ${p.type || ''}`).join(' ');
      return { e, sc: scoreStr(e.path, 2) + scoreStr(e.handler, 1) + scoreStr(paramsText, 1) + scoreStr(e.summary, 0.6) + scoreStr(e.file, 0.5) + boostFor(e.handler, e.controller || '') };
    }).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, lim).map((x) => withModule(x.e));

    const models = (atlas.models || []).map((m) => {
      const fldText = [...(m.fields || []), ...((m.columns || []).map((c) => `${c.name} ${c.column || ''} ${c.type || ''}`))].join(' ');
      return { m, sc: scoreStr(m.name, 2) + scoreStr(fldText, 0.7) + scoreStr(m.file, 0.4) + scoreStr(m.table, 0.8) + boostFor(m.name) };
    }).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, lim).map((x) => withModule(x.m));

    const filesSet = new Set();
    for (const m of atlas.modules || []) for (const f of m.files || []) if (typeof f === 'object' && f.path) filesSet.add(f.path);
    for (const k of Object.keys(manifest?.fileMeta || {})) filesSet.add(k);
    const files = [...filesSet].map((p) => ({ path: p, sc: scoreStr(p, 1.5) }))
      .filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, lim).map((x) => x.path);

    const modules = (atlas.modules || []).map((m) => {
      const modText = [m.shortName, m.key, m.title, m.summary, m.roleLabel, (m.exports || []).slice(0, 30).map((e) => e.name).join(' '), (m.files || []).map((f) => (typeof f === 'string' ? f : f.path)).join(' ')].join(' ');
      return { m, sc: scoreStr(m.shortName, 2) + scoreStr(m.title, 1.5) + scoreStr(modText, 0.7) + (boostModules.has(m.id) ? 25 : 0) };
    }).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, Math.min(lim, 15)).map((x) => ({ id: x.m.id, title: x.m.title, roleLabel: x.m.roleLabel, summary: x.m.summary, fileCount: x.m.fileCount }));

    // ---- Full-text over Wiki pages (Markdown content), with snippets & line numbers ----
    const pages = [];
    if (manifest?.pages && paths?.wikiDir) {
      for (const [pid, pm] of Object.entries(manifest.pages)) {
        let text = '';
        try {
          const abs = path.join(paths.wikiDir, pm.file);
          text = this.readPageText(abs) || '';
        } catch { continue; }
        if (!text) continue;
        const lower = text.toLowerCase();
        const direct = lower.indexOf(q);
        const hitN = direct >= 0 ? searchTerms.length : countHits(lower);
        const extraHits = extraTerms.filter((t) => lower.includes(t));
        const pageBoost = boostPages.has(pid) ? 30 : 0;
        const moduleBoost = pm.moduleId && boostModules.has(pm.moduleId) ? 20 : 0;
        if (direct < 0 && hitN < minHits && !extraHits.length && !pageBoost && !moduleBoost) continue;
        const titleScore = scoreStr(pm.title, 1.5);
        const needle = direct >= 0 ? q : (searchTerms.find((t) => lower.includes(t)) || extraHits[0] || q);
        let at = direct >= 0 ? direct : lower.indexOf(needle);
        const score = titleScore + (direct >= 0 ? 65 : 28 + Math.min(hitN, 6) * 12)
          + Math.min(24, extraHits.length * 8) + pageBoost + moduleBoost;
        if (at < 0) at = 0;
        const snippets = [];
        let pos = Math.max(0, at - 80), found = 0;
        while (found < 2) {
          const hit = lower.indexOf(needle, pos);
          if (hit < 0) break;
          const line = text.slice(0, hit).split('\n').length;
          const start = Math.max(0, hit - 80);
          const end = Math.min(text.length, hit + needle.length + 120);
          const snip = text.slice(start, end).replace(/\r/g, '').replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
          snippets.push({ snippet: snip, line, matched: text.slice(hit, hit + needle.length) || rawQ });
          found++;
          pos = hit + Math.max(1, needle.length);
        }
        if (!snippets.length) {
          const line = text.slice(0, at).split('\n').length;
          const snip = text.slice(Math.max(0, at - 80), Math.min(text.length, at + 160)).replace(/\s+/g, ' ').trim();
          snippets.push({ snippet: snip, line, matched: rawQ });
        }
        pages.push({ pageId: pid, title: pm.title, file: pm.file, moduleId: pm.moduleId || null, line: snippets[0].line, snippet: snippets[0].snippet, matched: snippets[0].matched, snippets, score });
      }
      pages.sort((a, b) => b.score - a.score || a.title.length - b.title.length);
    }

    // ---- Full-text over source files (line-level matches with file:line & snippet) ----
    const code = [];
    const meta = manifest?.fileMeta || {};
    const fileKeys = Object.keys(meta);
    const maxCode = Math.max(lim, 20);
    if (fileKeys.length) {
      for (const rel of fileKeys) {
        if (code.length >= maxCode * 2) break;
        const info = meta[rel] || {};
        if (info.s && info.s > 700000) continue;
        const abs = path.resolve(root, rel);
        let text = '';
        try {
          const st = fs.statSync(abs);
          const hit = this.sourceCache.get(abs);
          if (hit && hit.mtimeMs === st.mtimeMs) text = hit.text;
          else {
            text = fs.readFileSync(abs, 'utf8');
            if (text.includes('\u0000')) continue;
            this.sourceCache.set(abs, { mtimeMs: st.mtimeMs, text });
          }
        } catch { continue; }
        if (!text) continue;
        const lower = text.toLowerCase();
        const direct = lower.indexOf(q);
        const hitN = direct >= 0 ? searchTerms.length : countHits(lower);
        const extraHit = direct < 0 && hitN < minHits ? extraTerms.find((t) => lower.includes(t)) : '';
        if (direct < 0 && hitN < minHits && !extraHit) continue;
        const needle = direct >= 0 ? q : (searchTerms.find((t) => lower.includes(t)) || extraHit || q);
        const at = direct >= 0 ? direct : lower.indexOf(needle);
        if (at < 0) continue;
        const before = text.slice(0, at);
        const line = before.split('\n').length;
        const col = at - before.lastIndexOf('\n');
        const lineStart = text.lastIndexOf('\n', at - 1) + 1;
        const nl = text.indexOf('\n', at);
        let snippet = text.slice(lineStart, nl < 0 ? text.length : nl).trim();
        if (snippet.length > 240) snippet = snippet.slice(0, 240);
        if (!snippet || !snippet.toLowerCase().includes(needle)) {
          snippet = text.slice(Math.max(0, at - 80), Math.min(text.length, at + needle.length + 120)).replace(/\s+/g, ' ').trim();
        }
        let score = 60 + scoreStr(rel, 0.4) + (direct >= 0 ? 10 : hitN * 10);
        if (rel.toLowerCase().split('/').pop().includes(needle)) score += 20;
        code.push({ file: rel, line, column: Math.max(1, col), snippet, matched: text.slice(at, at + needle.length) || rawQ, score, moduleId: moduleByFile.get(rel) || null });
        // up to 2 hits per file
        const secondAt = lower.indexOf(needle, at + Math.max(1, needle.length));
        if (secondAt >= 0 && code.length < maxCode * 2) {
          const b2 = text.slice(0, secondAt);
          const l2 = b2.split('\n').length;
          const ls2 = text.lastIndexOf('\n', secondAt - 1) + 1;
          const nl2 = text.indexOf('\n', secondAt);
          let sn2 = text.slice(ls2, nl2 < 0 ? text.length : nl2).trim();
          if (sn2.length > 240) sn2 = sn2.slice(0, 240);
          code.push({ file: rel, line: l2, column: Math.max(1, secondAt - b2.lastIndexOf('\n')), snippet: sn2 || snippet, matched: rawQ, score: score - 1, moduleId: moduleByFile.get(rel) || null });
        }
      }
      code.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
    }

    return {
      symbols, fields, endpoints, models, files, modules,
      pages: pages.slice(0, lim),
      pagesTotal: pages.length,
      code: code.slice(0, maxCode),
      codeTotal: code.length,
      concepts: expansion.concepts || [],
    };
  }

  symbolLookup(rootInput, query, limit = 15) {
    const root = path.resolve(rootInput);
    const { atlas, manifest } = this.getState(root);
    if (!atlas) return null;
    const q = String(query || '').trim();
    const lq = q.toLowerCase();
    const fileGraph = atlas.fileGraph || {};
    const scored = [];
    for (const s of atlas.symbols || []) {
      const ln = s.name.toLowerCase();
      let sc = 0;
      if (ln === lq) sc = 120;
      else if (ln.startsWith(lq)) sc = 70;
      else if (ln.includes(lq)) sc = 40;
      else if (s.doc && s.doc.toLowerCase().includes(lq)) sc = 20;
      if (sc > 0) sc += (s.exported ? 12 : 0) + (s.kind === 'function' || s.kind === 'class' ? 5 : 0);
      if (sc > 0) scored.push({ s, sc });
    }
    scored.sort((a, b) => b.sc - a.sc);
    const items = scored.slice(0, Math.max(1, Math.min(50, limit))).map(({ s }) => {
      const dependents = fileGraph[s.file]?.r || [];
      const mod = (atlas.modules || []).find((m) => m.id === s.moduleId);
      return {
        name: s.parent ? `${s.parent}.${s.name}` : s.name,
        rawName: s.name, kind: s.kind, exported: s.exported,
        file: s.file, line: s.line, endLine: s.endLine,
        cite: `${s.file}#L${s.line}`, signature: s.sig || '', doc: s.doc || '',
        module: mod ? mod.shortName : '', dependentsCount: dependents.length,
        importedBySample: dependents.slice(0, 6),
      };
    });
    void manifest;
    return items;
  }

  impactOf(rootInput, target, maxDepth = 3) {
    const root = path.resolve(rootInput);
    const { atlas } = this.getState(root);
    if (!atlas) return null;
    // target may be file path or symbol name
    let file = this.matchFile(root, target);
    let viaSymbol = null;
    if (!file) {
      const syms = this.symbolLookup(root, target, 5) || [];
      if (syms.length && (syms[0].rawName.toLowerCase() === target.toLowerCase() || syms.length === 1)) {
        file = syms[0].file;
        viaSymbol = syms[0].name;
      }
    }
    if (!file) return { error: `未找到匹配的文件或符号: ${target}` };
    const graph = atlas.fileGraph || {};
    const bfs = (start, dir) => {
      const dist = new Map([[start, 0]]);
      const queue = [start];
      while (queue.length) {
        const cur = queue.shift();
        const d = dist.get(cur);
        if (d >= maxDepth) continue;
        const edges = dir === 'out' ? (graph[cur]?.d || []) : (graph[cur]?.r || []);
        for (const nx of edges) {
          if (!dist.has(nx)) { dist.set(nx, d + 1); queue.push(nx); }
        }
      }
      dist.delete(start);
      return [...dist.entries()].sort((a, b) => a[1] - b[1]);
    };
    const upstream = bfs(file, 'out'); // what this file depends on (broken if changed)
    const downstream = bfs(file, 'in'); // files that import this file (impacted by change)
    const modIds = new Set((atlas.modules || []).filter((m) => m.files.some((f) => f.path === file)).map((m) => m.id));
    return {
      target: file, viaSymbol,
      dependsOnDirect: (graph[file]?.d || []).slice(0, 40),
      importedByDirect: (graph[file]?.r || []).slice(0, 60),
      directUpstreamCount: (graph[file]?.d || []).length,
      directDownstreamCount: (graph[file]?.r || []).length,
      transitiveUpstreamCount: upstream.length,
      transitiveDownstreamCount: downstream.length,
      impactedFilesWithinDepth: downstream.filter(([, d]) => d <= maxDepth).slice(0, 60).map(([p, d]) => ({ file: p, depth: d })),
      moduleCountAffected: new Set(downstream.map(([p]) => p)).size,
      modIds: [...modIds],
    };
  }

  // Validate a file#line reference against the current working tree.
  verifyCitation(root, file, line, endLine = null) {
    const rel = String(file || '').replace(/\\/g, '/');
    if (!rel) return { ok: false, reason: 'empty-file' };
    let matched = '';
    try { matched = this.matchFile(root, rel) || ''; } catch { matched = ''; }
    if (!matched) {
      try {
        const abs = path.resolve(root, rel);
        const rootAbs = path.resolve(root);
        if (abs.startsWith(rootAbs + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) matched = rel;
      } catch { /* ignore */ }
    }
    if (!matched) return { ok: false, reason: 'missing-file', file: rel };
    try {
      const abs = path.resolve(root, matched);
      const raw = fs.readFileSync(abs, 'utf8');
      const total = raw.split(/\r?\n/).length;
      const s = Number(line);
      const e = endLine ? Number(endLine) : s;
      if (!Number.isFinite(s) || s < 1 || s > total) return { ok: false, reason: 'line-out-of-range', file: matched, totalLines: total };
      if (endLine && (!Number.isFinite(e) || e < s || e > total)) return { ok: false, reason: 'line-out-of-range', file: matched, totalLines: total };
      return { ok: true, file: matched, totalLines: total };
    } catch {
      return { ok: false, reason: 'missing-file', file: matched };
    }
  }

  validateContextRefs(root, text, limit = 80) {
    const refs = new Map();
    const re = /([A-Za-z0-9_./@\\-]+)#L(\d+)(?:-L?(\d+))?/g;
    let m;
    while ((m = re.exec(String(text || ''))) && refs.size < limit) {
      if (!refs.has(m[0])) refs.set(m[0], { token: m[0], file: m[1], line: Number(m[2]), endLine: m[3] ? Number(m[3]) : null });
    }
    let valid = 0;
    const invalid = [];
    for (const ref of refs.values()) {
      const v = this.verifyCitation(root, ref.file, ref.line, ref.endLine);
      if (v.ok) valid++;
      else invalid.push({ ...ref, reason: v.reason || 'missing-file' });
    }
    return { checked: refs.size, valid, invalid: invalid.length, invalidRefs: invalid.slice(0, 12) };
  }

  // Budget-bounded, citation-rich context for coding agents. Human-readable Wiki pages stay narrative.
  aiContext(rootInput, options = {}) {
    const root = path.resolve(rootInput);
    const { atlas, manifest, paths } = this.getState(root);
    const asJson = options.format === 'json';
    if (!atlas) return asJson ? JSON.stringify({ schema: 'kordvane.context.v1', error: 'no-index' }) : '';
    const budget = Math.max(1200, Math.min(20000, Number(options.budget) || 6000));
    const zh = (atlas.language || 'zh') !== 'en';
    const one = (value, n) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const lc = (value) => String(value || '').toLowerCase();
    const toList = (v) => (Array.isArray(v) ? v : (v == null ? [] : [v])).flatMap((x) => String(x || '').split(/[,\n，;；]+/)).map((x) => x.trim()).filter(Boolean);
    const moduleScope = toList(options.modules);
    const rawFileScope = toList(options.files);
    const fileScope = rawFileScope.map((f) => {
      let p = String(f || '').trim();
      try { if (path.isAbsolute(p)) { const rel = path.relative(root, p); if (!rel.startsWith('..')) p = rel; } } catch { /* ignore */ }
      return lc(p).replace(/\\/g, '/').replace(/^\.\//, '');
    }).filter(Boolean);
    const fileFilters = fileScope;
    const symbolScope = toList(options.symbols);
    const rawQuery = String(options.query || options.task || '').trim();
    const hasScope = moduleScope.length > 0 || fileScope.length > 0 || symbolScope.length > 0;
    const taskLabel = rawQuery || [...moduleScope, ...symbolScope, ...rawFileScope].join(', ');
    const renderBudget = budget;
    const freshness = options.changes ? (() => {
      const ch = options.changes;
      return {
        stale: Boolean(ch.stale || ch.gitHeadChanged),
        modifiedCount: ch.modifiedCount ?? (ch.modified?.length || 0),
        addedCount: ch.addedCount ?? (ch.added?.length || 0),
        removedCount: ch.removedCount ?? (ch.removed?.length || 0),
        affectedModuleIds: (ch.affectedModuleIds || []).slice(0, 20),
        generatedAt: manifest?.generatedAt || null,
        indexedGitHead: manifest?.git?.head || null,
        scope: 'full-scan',
      };
    })() : this.quickFreshness(root);

    if (!rawQuery && !hasScope) {
      let text = '';
      try { text = fs.readFileSync(paths.aiContextFile, 'utf8'); } catch { /* fallback below */ }
      if (!text) {
        const L = [`# AI 精简知识上下文 · ${atlas.project?.name || path.basename(root)}`];
        for (const m of (atlas.modules || []).filter((x) => x.role !== 'root').slice(0, 18)) L.push(`- [${m.roleLabel}] ${m.title} (id=${m.id}) :: ${String(m.summary || '').slice(0, 90)}`);
        const spec = (atlas.cards || []).filter((c) => c.type === 'spec').flatMap((c) => c.points.map((p) => `- ${p}`));
        if (spec.length) L.push('', '## 工程规约', ...spec.slice(0, 8));
        L.push('', '## 使用方式', '- kordvane({action:"context", task:"任务关键词", budget:6000}) 取相关精简上下文；', '- module（默认 brief，detail:"full" 全量）/ symbol / impact / page（默认截断，detail:"full" 全文）。');
        text = L.join('\n');
      }
      if (freshness?.stale) text = `> ⚠️ 索引可能滞后（已记录文件中有 ${freshness.modifiedCount || 0} 个修改、${freshness.missingCount || 0} 个缺失）；请以当前源码为准或更新索引。\n\n${text}`;
      if (text.length > budget) text = text.slice(0, Math.max(0, budget - 40)).replace(/\s+\S*$/, '') + `\n…（按预算 ${budget} 字符截断）`;
      if (asJson) {
        const payload = { schema: 'kordvane.context.v1', task: '', budgetChars: budget, freshness, citations: this.validateContextRefs(root, text), text };
        let json = JSON.stringify(payload);
        if (json.length > budget) {
          const base = JSON.stringify({ ...payload, text: '' }).length;
          payload.text = text.slice(0, Math.max(0, budget - base - 2));
          json = JSON.stringify(payload);
        }
        return json;
      }
      return text;
    }

    const effectiveQuery = rawQuery || [...moduleScope, ...symbolScope, ...fileScope].join(' ');
    const search = this.searchAll(root, effectiveQuery, 12) || {};
    const dossiers = this.readDossiers(root);
    const modulesById = new Map((atlas.modules || []).map((m) => [m.id, m]));
    const fileToMod = new Map();
    for (const m of atlas.modules || []) for (const f of m.files || []) { const fp = typeof f === 'string' ? f : f.path; if (fp) fileToMod.set(String(fp).replace(/\\/g, '/'), m.id); }
    const fileToModLower = new Map([...fileToMod].map(([k, v]) => [lc(k), v]));
    const midOf = (o) => o && (o.moduleId || fileToMod.get(String(o.file || '').replace(/\\/g, '/'))) || null;
    const modFilters = moduleScope.map(lc);
    const symFilters = symbolScope.map(lc);
    const moduleMatches = (m) => {
      if (!modFilters.length) return true;
      const keys = [m.id, m.shortName, m.key, m.title].filter(Boolean).map(lc);
      return modFilters.some((f) => keys.some((k) => k === f || k.includes(f) || f.includes(k)));
    };
    const allowedModuleIds = new Set((atlas.modules || []).filter(moduleMatches).map((m) => m.id));
    const moduleOkById = (id) => !modFilters.length || (id && allowedModuleIds.has(id));
    const fileOk = (file) => {
      if (!fileFilters.length) return true;
      const p = lc(file).replace(/\\/g, '/');
      return fileFilters.some((f) => p === f || p.endsWith('/' + f) || f.endsWith('/' + p) || (!f.includes('/') && p.split('/').pop() === f));
    };
    const symbolOk = (name) => !symFilters.length || symFilters.some((f) => lc(name).includes(f));

    const scopedSymbols = (search.symbols || []).map((s) => ({ ...s, moduleId: midOf(s) })).filter((s) => moduleOkById(s.moduleId) && fileOk(s.file) && symbolOk(s.name));
    const scopedFields = (search.fields || []).map((f) => ({ ...f, moduleId: midOf(f) })).filter((f) => moduleOkById(f.moduleId) && fileOk(f.file));
    const scopedEndpoints = (search.endpoints || []).map((e) => ({ ...e, moduleId: midOf(e) })).filter((e) => moduleOkById(e.moduleId) && fileOk(e.file));
    const scopedModels = (search.models || []).map((m) => ({ ...m, moduleId: midOf(m) })).filter((m) => moduleOkById(m.moduleId) && fileOk(m.file));
    const scopedPages = fileFilters.length ? [] : (search.pages || []).filter((p) => moduleOkById(p.moduleId));
    let scopedCode = (search.code || []).map((c) => ({ ...c, moduleId: midOf(c) })).filter((c) => fileOk(c.file) && moduleOkById(c.moduleId));

    const extraCode = [];
    for (const rawF of rawFileScope) {
      let matched = '';
      try { matched = path.isAbsolute(rawF) ? (fs.existsSync(rawF) && fs.statSync(rawF).isFile() ? path.relative(root, rawF).replace(/\\/g, '/') : '') : (this.matchFile(root, rawF) || ''); } catch { matched = ''; }
      if (!matched) continue;
      if (scopedCode.some((c) => lc(c.file) === lc(matched))) continue;
      let first = '';
      let line = 1;
      try {
        const raw = fs.readFileSync(path.resolve(root, matched), 'utf8');
        if (raw.includes('\u0000')) continue;
        const ls = raw.split(/\r?\n/);
        const idx = ls.findIndex((x) => x.trim());
        line = idx >= 0 ? idx + 1 : 1;
        first = String(ls[idx >= 0 ? idx : 0] || '').trim().slice(0, 240);
      } catch { continue; }
      extraCode.push({ file: matched, line, column: 1, snippet: first, matched: 'scope', score: 0, moduleId: fileToModLower.get(lc(matched)) || null });
    }
    if (extraCode.length) scopedCode = [...extraCode, ...scopedCode].slice(0, 12);

    const scores = new Map();
    const addScore = (mid, n) => { if (mid && modulesById.has(mid) && moduleOkById(mid)) scores.set(mid, (scores.get(mid) || 0) + n); };
    for (const m of search.modules || []) addScore(m.id, 8);
    for (const s of scopedSymbols) addScore(s.moduleId, 3);
    for (const f of scopedFields) addScore(f.moduleId, 3);
    for (const e of scopedEndpoints) addScore(e.moduleId, 4);
    for (const m of scopedModels) addScore(m.moduleId, 2);
    for (const c of scopedCode) addScore(c.moduleId, 1);
    for (const p of scopedPages) { const pm = manifest?.pages?.[p.pageId]; addScore(pm?.moduleId, 2); }
    for (const id of allowedModuleIds) if (modFilters.length) addScore(id, 20);
    for (const f of fileFilters) { const mid = fileToModLower.get(lc(f)); if (mid) addScore(mid, 8); }
    let ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
    if (modFilters.length) ranked = ranked.filter((id) => allowedModuleIds.has(id));
    const topModuleIds = ranked.slice(0, modFilters.length ? Math.min(5, Math.max(1, modFilters.length)) : 3);

    const evidence = [];
    const addEvidence = (kind, label, file, line, endLine = null, moduleId = null, extra = {}) => {
      const v = file && line ? this.verifyCitation(root, file, line, endLine) : null;
      evidence.push({ kind, label, file: file || null, line: line || null, endLine: endLine || null, moduleId: moduleId || null, verified: v ? v.ok : null, ...extra });
    };

    const stateBits = [];
    if (freshness) {
      if (freshness.stale) {
        if (freshness.modifiedCount) stateBits.push(`修改 ${freshness.modifiedCount}`);
        if (freshness.addedCount) stateBits.push(`新增 ${freshness.addedCount}`);
        if (freshness.removedCount) stateBits.push(`删除 ${freshness.removedCount}`);
        if (!stateBits.length) stateBits.push('检测到变更');
      }
    }
    const freshnessText = !freshness ? '未知' : (freshness.stale ? `⚠️ 可能滞后（${stateBits.join(' / ')}${(freshness.affectedModuleIds || []).length ? `；受影响模块：${(freshness.affectedModuleIds || []).slice(0, 5).join('、')}` : ''}）` : (freshness.scope === 'full-scan' ? '已与当前代码同步（全量检查）' : '索引内文件未见改动'));
    const shortHead = String(manifest?.git?.head || atlas.git?.head || '').slice(0, 10);
    const branch = String(manifest?.git?.branch || atlas.git?.branch || '');
    const generatedAt = String(manifest?.generatedAt || atlas.generatedAt || '').slice(0, 16).replace('T', ' ');
    const header = [
      `# AI 上下文简报：${taskLabel}`,
      `项目：${atlas.project?.name || path.basename(root)} · 模块 ${atlas.stats?.modules ?? (atlas.modules || []).length} · 接口 ${atlas.stats?.endpoints ?? (atlas.endpoints || []).length}`,
      `预算：${budget} 字符 · 索引生成：${generatedAt || '未知'} · Git：${branch ? branch + '@' : ''}${shortHead || '未知'} · 状态：${freshnessText}`,
      '> 优先返回精确符号/接口/字段、当前源码片段与改动影响面；所有 file#L 引用会在末尾做实时校验。',
    ].join('\n');
    const footer = zh ? `\n\n…（预算上限 ${renderBudget} 字符；继续查可用 action:"context" 缩小 task/files 范围，或用 module / impact / symbol 深入）` : `\n\n… (budget ${renderBudget} chars; refine task/files or use module/impact/symbol for more)`;
    const renderContentLimit = Math.max(280, renderBudget - footer.length - 300);
    let outParts = header;
    const addSection = (title, lines, limit) => {
      if (!lines || !lines.length || outParts.length >= limit) return false;
      const head = `\n\n## ${title}`;
      if (outParts.length + head.length > limit) return false;
      let block = head;
      let added = 0;
      for (const line of lines) {
        if (outParts.length + block.length + line.length + 1 > limit) break;
        block += '\n' + line;
        added++;
      }
      if (!added) {
        const room = limit - outParts.length - head.length - 8;
        if (room > 30) { outParts += head + '\n' + lines[0].slice(0, room); return true; }
      }
      if (added) { outParts += block; return true; }
      return false;
    };

    const symbolLines = [];
    for (const s of scopedSymbols.slice(0, 6)) {
      const end = s.endLine && s.endLine > s.line ? `-L${s.endLine}` : '';
      if (s.file && s.line) addEvidence('symbol', s.name, s.file, s.line, s.endLine || null, s.moduleId, s.sig ? { signature: one(s.sig, 140) } : {});
      symbolLines.push(`- \`${s.name}\` [${s.kind || 'symbol'}] @ \`${s.file}#L${s.line}${end}\`${s.sig ? ` — ${one(s.sig, 130)}` : ''}`);
    }
    const endpointLines = scopedEndpoints.slice(0, 5).map((e) => {
      if (e.file && e.line) addEvidence('endpoint', `${e.method} ${e.path}`, e.file, e.line, null, e.moduleId, { method: e.method, path: e.path, handler: e.handler || null });
      return `- ${e.method} \`${e.path}\` → ${e.handler || '-'} @ \`${e.file}#L${e.line}\``;
    });
    const fieldLines = scopedFields.slice(0, 6).map((f) => {
      if (f.file && f.line) addEvidence('field', `${f.owner || ''}.${f.name}`, f.file, f.line, null, f.moduleId, { type: f.type || null });
      return `- \`${f.owner || ''}.${f.name || ''}\` : ${f.type || '-'} @ \`${f.file}#L${f.line}\``;
    });
    const modelLines = scopedModels.slice(0, 4).map((m) => {
      if (m.file && m.line) addEvidence('model', m.name, m.file, m.line, null, m.moduleId);
      return `- \`${m.name}\` (${m.framework || m.kind || 'model'}) @ \`${m.file}#L${m.line}\`：${(m.fields || []).slice(0, 8).join(', ') || '见源码'}`;
    });
    const codeLines = scopedCode.slice(0, 4).map((c) => {
      if (c.file && c.line) addEvidence('code', `${c.file}:${c.line}`, c.file, c.line, null, c.moduleId);
      return `- \`${c.file}#L${c.line}\`：${one(c.snippet, 180)}`;
    });
    const wikiLines = scopedPages.slice(0, 3).map((p) => `- 「${p.title}」(\`${p.pageId}\`${p.line ? `, L${p.line}` : ''})：${one(p.snippet, 180)}`);

    const rawSrcCache = new Map();
    const sourceLines = (file) => {
      try {
        const matched = this.matchFile(root, file) || '';
        if (!matched) return null;
        if (rawSrcCache.has(matched)) return rawSrcCache.get(matched);
        const raw = fs.readFileSync(path.resolve(root, matched), 'utf8');
        if (raw.includes('\u0000')) return null;
        const obj = { file: matched, lines: raw.split(/\r?\n/) };
        rawSrcCache.set(matched, obj);
        return obj;
      } catch { return null; }
    };
    const excerpt = (file, line, endLine, maxLines = 6, maxChars = 760) => {
      const src = sourceLines(file);
      if (!src) return null;
      const total = src.lines.length;
      const start = Math.max(1, Number(line) || 1);
      if (start > total) return null;
      const end = Math.min(total, Math.max(start, Number(endLine) || start), start + maxLines - 1);
      const rows = [];
      let usedChars = 0;
      for (let n = start; n <= end; n++) {
        let t = String(src.lines[n - 1] || '').replace(/\t/g, '  ');
        if (t.length > 220) t = t.slice(0, 220) + '…';
        const row = `${String(n).padStart(4, ' ')}: ${t}`;
        if (usedChars + row.length > maxChars && rows.length) break;
        rows.push(row);
        usedChars += row.length + 1;
      }
      return { file: src.file, start, end, text: rows.join('\n') };
    };
    const excerptCandidates = [];
    for (const s of scopedSymbols.slice(0, 3)) if (s.file && s.line) excerptCandidates.push({ file: s.file, line: s.line, endLine: s.endLine || s.line });
    for (const e of scopedEndpoints.slice(0, 1)) if (e.file && e.line) excerptCandidates.push({ file: e.file, line: e.line, endLine: null });
    for (const c of scopedCode.slice(0, 3)) if (c.file && c.line) excerptCandidates.push({ file: c.file, line: c.line, endLine: null });
    const snippets = [];
    const snippetKeys = new Set();
    for (const cand of excerptCandidates) {
      const info = excerpt(cand.file, cand.line, cand.endLine);
      if (!info) continue;
      const key = `${info.file}:${info.start}`;
      if (snippetKeys.has(key)) continue;
      snippetKeys.add(key);
      snippets.push(info);
      if (snippets.length >= 3) break;
    }
    const snippetLines = snippets.map((s) => `- \`${s.file}#L${s.start}-L${s.end}\`\n\`\`\`\n${s.text}\n\`\`\``);

    let relatedTests = [];
    if (options.includeTests !== false) {
      const testPaths = Object.keys(manifest?.fileMeta || {}).filter((p) => /(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\.[^.]+$/i.test(p));
      const keyTerms = [...new Set([
        ...String(rawQuery).toLowerCase().split(/[\s,，。;；]+/).filter((t) => t.length >= 3 && t.length <= 40),
        ...symbolScope.map(lc),
        ...scopedSymbols.slice(0, 4).map((s) => lc(s.name)),
      ])];
      const targetDirs = new Set();
      for (const f of [...scopedCode.slice(0, 3).map((c) => c.file), ...scopedSymbols.slice(0, 3).map((s) => s.file), ...rawFileScope]) {
        const d = path.posix.dirname(String(f || '').replace(/\\/g, '/'));
        if (d && d !== '.') targetDirs.add(d);
      }
      const scoredTests = testPaths.map((p) => {
        const lp = lc(p);
        let score = 0;
        for (const t of keyTerms) if (t && lp.includes(t)) score += 4;
        for (const d of targetDirs) if (lp.startsWith(lc(d) + '/')) score += 2;
        return { p, score };
      }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.p.length - b.p.length);
      relatedTests = scoredTests.slice(0, 4).map((x) => x.p);
    }
    const testLines = relatedTests.map((p) => `- \`${p}#L1\``);

    const impact = [];
    if (options.includeImpact !== false) {
      const impactFiles = [...new Set([
        ...scopedSymbols.slice(0, 2).map((s) => s.file),
        ...scopedCode.slice(0, 2).map((c) => c.file),
        ...rawFileScope,
      ].filter(Boolean))].slice(0, 2);
      const depth = Math.max(1, Math.min(6, Number(options.depth) || 2));
      for (const f of impactFiles) {
        let imp = null;
        try { imp = this.impactOf(root, f, depth); } catch { imp = null; }
        if (!imp || imp.error) continue;
        impact.push({
          file: imp.target, symbol: imp.viaSymbol || null,
          directUpstreamCount: imp.directUpstreamCount, directDownstreamCount: imp.directDownstreamCount,
          transitiveDownstreamCount: imp.transitiveDownstreamCount,
          sampleImportedBy: imp.importedByDirect.slice(0, 5),
        });
      }
    }
    const impactLines = impact.map((imp) => `- \`${imp.file}#L1\`${imp.symbol ? `（符号 ${imp.symbol}）` : ''}：直接调用方 ${imp.directDownstreamCount} · 传递影响 ${imp.transitiveDownstreamCount} · 直接依赖 ${imp.directUpstreamCount}${imp.sampleImportedBy?.length ? `；上游示例：${imp.sampleImportedBy.slice(0, 3).map((p) => `\`${p}\``).join('、')}` : ''}`);

    const exactLimit = Math.min(renderContentLimit, header.length + Math.floor(Math.max(0, renderContentLimit - header.length) * 0.62));
    let appendedAny = false;
    for (const [title, lines] of [
      ['相关符号', symbolLines],
      ['实时源码片段', snippetLines],
      ['相关接口', endpointLines],
      ['相关字段', fieldLines],
      ['相关数据模型', modelLines],
      ['影响面（改动前检查）', impactLines],
      ['相关测试（路径启发式）', testLines],
      ['源码命中', codeLines],
      ['Wiki 正文命中', wikiLines],
    ]) {
      if (addSection(title, lines, exactLimit)) appendedAny = true;
    }

    for (const id of topModuleIds) {
      const m = modulesById.get(id);
      if (!m) continue;
      const room = renderContentLimit - outParts.length;
      if (room < 260) break;
      const brief = buildModuleBrief(m, dossiers?.modules?.[id], zh, Math.min(1600, room - 2));
      const block = '\n\n' + brief;
      if (outParts.length + block.length <= renderContentLimit) { outParts += block; appendedAny = true; }
      else { const cut = block.slice(0, Math.max(0, room)); if (cut.length > 200) { outParts += cut; appendedAny = true; } break; }
    }

    if (!appendedAny && outParts.length === header.length) {
      addSection('未找到直接匹配', [`未找到与「${effectiveQuery}」直接匹配的索引条目；可尝试类名/字段名/英文标识符、缩短关键词，或去掉 modules/files/symbols 过滤。`], renderContentLimit);
    }

    let out = outParts;
    const preRefs = this.validateContextRefs(root, out);
    if (preRefs.invalid > 0) {
      const names = preRefs.invalidRefs.slice(0, 4).map((r) => r.token).join('、');
      const warning = zh ? `\n\n> ⚠️ 引用校验：${preRefs.checked} 个源码引用中 ${preRefs.invalid} 个失效（${names}）；对应代码可能已移动或删除，请以当前源码为准，必要时更新索引。` : `\n\n> Citation check: ${preRefs.invalid}/${preRefs.checked} source references are invalid (${names}); code may have moved or been deleted.`;
      const beforeFooter = renderBudget - footer.length;
      const room = Math.max(0, beforeFooter - out.length);
      if (room > 0) out += warning.slice(0, room);
    }
    if (out.length > renderBudget - footer.length) out = out.slice(0, Math.max(0, renderBudget - footer.length));
    out += footer;
    if (out.length > renderBudget) out = out.slice(0, renderBudget);
    const citations = this.validateContextRefs(root, out);

    if (!asJson) return out;

    const payload = {
      schema: 'kordvane.context.v1',
      task: rawQuery || taskLabel,
      budgetChars: budget,
      freshness: freshness ? {
        stale: freshness.stale,
        modifiedCount: freshness.modifiedCount || 0,
        addedCount: freshness.addedCount ?? null,
        removedCount: freshness.removedCount || 0,
        affectedModuleIds: (freshness.affectedModuleIds || []).slice(0, 20),
        generatedAt: freshness.generatedAt || null,
        indexedGitHead: freshness.indexedGitHead || null,
        scope: freshness.scope || null,
      } : null,
      citations,
      evidence: evidence.slice(0, 18),
      modules: topModuleIds.map((id) => {
        const m = modulesById.get(id);
        return m ? { id: m.id, title: m.title, role: m.role, roleLabel: m.roleLabel, fileCount: m.fileCount, summary: zh ? m.summary : m.summaryEn } : null;
      }).filter(Boolean),
      impact,
      tests: relatedTests,
      snippets: snippets.map((s) => ({ file: s.file, startLine: s.start, endLine: s.end, text: s.text })),
      wiki: scopedPages.slice(0, 3).map((p) => ({ pageId: p.pageId, title: p.title, line: p.line || null, snippet: one(p.snippet, 180) })),
    };
    let json = JSON.stringify(payload);
    const trimToFit = (key, min = 0) => {
      while (json.length > budget && Array.isArray(payload[key]) && payload[key].length > min) {
        payload[key].pop();
        json = JSON.stringify(payload);
      }
    };
    trimToFit('wiki', 0);
    trimToFit('tests', 0);
    trimToFit('impact', 0);
    trimToFit('modules', 0);
    trimToFit('snippets', 1);
    trimToFit('evidence', 1);
    if (json.length > budget && payload.snippets?.length) {
      for (let i = payload.snippets.length - 1; i >= 0 && json.length > budget; i--) {
        const over = json.length - budget;
        payload.snippets[i].text = payload.snippets[i].text.slice(0, Math.max(80, payload.snippets[i].text.length - over - 20));
        json = JSON.stringify(payload);
      }
    }
    if (json.length > budget) {
      payload.evidence = [];
      payload.modules = [];
      payload.snippets = [];
      payload.impact = [];
      payload.tests = [];
      payload.wiki = [];
      json = JSON.stringify(payload);
      if (json.length > budget) return JSON.stringify({ schema: 'kordvane.context.v1', task: rawQuery || taskLabel, budgetChars: budget, error: 'budget-too-small', freshness: payload.freshness });
    }
    return json;
  }


  contextPack(rootInput) {
    const root = path.resolve(rootInput);
    const { atlas, paths } = this.getState(root);
    if (!atlas) return null;
    let text = '';
    try { text = fs.readFileSync(paths.aiContextFile, 'utf8'); } catch { /* fallback */ }
    if (!text) text = this.aiContext(root, { budget: 8000 });
    return text.length > 8000 ? text.slice(0, 7960) + '\n…（已按 AI 预算截断；见 .kordvane/ai/context.md）' : text;
  }

  moduleContext(rootInput, moduleId) {
    const root = path.resolve(rootInput);
    const { atlas } = this.getState(root);
    if (!atlas) return '';
    const m = (atlas.modules || []).find((x) => x.id === moduleId || x.shortName === moduleId);
    if (!m) return '';
    const dossiers = this.readDossiers(root);
    const dd = dossiers?.modules?.[m.id];
    return buildModuleBrief(m, dd, (atlas.language || 'zh') !== 'en', 3600);
  }

  // Cheap, cached freshness check for system-prompt injection. It checks files
  // recorded in the manifest (size/mtime/hash); full scans remain in detectChanges.
  quickFreshness(rootInput, ttlMs = 15000) {
    const root = path.resolve(rootInput);
    const { manifest } = this.getState(root);
    if (!manifest?.fileMeta || !manifest.generatedAt) return null;
    const key = normRoot(root) + ':freshness';
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;
    let modifiedCount = 0;
    let missingCount = 0;
    let checked = 0;
    const affected = new Set();
    const entries = Object.entries(manifest.fileMeta || {});
    for (const [rel, meta] of entries) {
      if (!meta || typeof meta !== 'object') continue;
      const abs = path.resolve(root, rel);
      try {
        const st = fs.statSync(abs);
        checked++;
        if (meta.s === st.size && (meta.m == null || Math.abs(st.mtimeMs - meta.m) < 2)) continue;
        let hash = '';
        if (meta.h) {
          try { hash = crypto.createHash('sha1').update(fs.readFileSync(abs, 'utf8')).digest('hex').slice(0, 16); } catch { /* ignore */ }
        }
        if (hash && hash === meta.h) continue;
        modifiedCount++;
        if (meta.mod) affected.add(meta.mod);
      } catch {
        missingCount++;
        if (meta.mod) affected.add(meta.mod);
      }
    }
    const data = {
      stale: modifiedCount + missingCount > 0,
      modifiedCount, missingCount, addedCount: null,
      checkedFiles: checked, totalIndexedFiles: entries.length,
      affectedModuleIds: [...affected].slice(0, 30),
      generatedAt: manifest.generatedAt || null,
      indexedGitHead: manifest.git?.head || null,
      scope: 'indexed-files',
    };
    this.cache.set(key, { at: Date.now(), data });
    return data;
  }

  buildAiPromptSection(context = {}) {
    if (!this.config.autoInject) return '';
    const sessionObj = context?.session || context?.agent?.session;
    let sessionDir = '';
    if (sessionObj) {
      try { sessionDir = this.ctx.get('workingDirectory')?.get(sessionObj) || ''; } catch { /* ignore */ }
      if (!sessionDir && typeof sessionObj?.header?.cwd === 'string') sessionDir = sessionObj.header.cwd;
    }
    const wd = context?.cwd || sessionDir || this.defaultRoot();
    const root = path.resolve(wd || this.defaultRoot());
    const { atlas, manifest } = this.getState(root);
    if (!atlas || !manifest) {
      return `项目知识指北：当前项目尚未生成知识库。当需要系统性理解大型/陌生项目、梳理架构或模块依赖时，可建议用户使用侧边栏「项目知识指北」或调用 kordvane_build 工具生成。`;
    }
    const freshness = this.quickFreshness(root);
    const zh = (atlas.language || 'zh') !== 'en';
    const compact = buildPromptContext({ atlas, manifest, freshness, zh, maxChars: this.config.promptContextChars });
    return [
      compact,
      '',
      '## 使用项目知识指北（默认上下文已加载）',
      '1) 上述项目上下文已自动进入本次模型请求，无需先读整个 Wiki；处理具体任务时优先调用 `kordvane({action:"context", task:"<自然语言任务>", files:[...], budget:6000})`，它会优先返回精确符号/接口/字段、实时源码片段、相关测试与改动影响面，并校验引用。',
      '2) 需要深入时用 `action:"module"`（默认 brief；`detail:"full"` 才返回完整档案）、`action:"symbol"`、`action:"impact"`（改代码前推荐）、`action:"api"` / `action:"models"` / `action:"cards"`；只有需要完整人类叙述或图表时才用 `action:"page"`（默认截断 12k 字符，`detail:"full"` 取全文）。',
      '3) `action:"context"` 默认 action 可省略，支持 `task`（自然语言）、`modules` / `files` / `symbols` 范围过滤、`includeTests`、`includeImpact`、`format:"json"`；`search` 支持类名、字段名、接口、任意中英文正文与源码全文匹配。结论与代码定位请引用 `文件#L行号`，避免大范围盲目 grep。',
      '4) 人类可读完整 Wiki 位于 `.kordvane/wiki/`；AI 精简知识包位于 `.kordvane/ai/context.md`、`ai/index.json`、`ai/modules/<id>.md`。`context` 会实时校验 `file#L` 引用并标注索引是否滞后；若代码已变更，可用 `action:"changes"` 检查，或 `kordvane_build({action:"update", mode:"ai"})` 增量更新；也可通过 `action:"write_page"` 将深度理解沉淀回 Wiki。',
    ].join('\n');
  }

  // Dynamic runtime context contribution: evaluated on every model request.
  // Only the project brief (not long tool instructions) goes into the snapshot
  // so it stays stable and is re-emitted only when code or Wiki changes.
  buildAutoContext(context = {}) {
    if (!this.config.autoInject) return '';
    const sessionObj = context?.session || context?.agent?.session;
    let sessionDir = '';
    if (sessionObj) {
      try { sessionDir = this.ctx.get('workingDirectory')?.get(sessionObj) || ''; } catch { /* ignore */ }
      if (!sessionDir && typeof sessionObj?.header?.cwd === 'string') sessionDir = sessionObj.header.cwd;
    }
    const root = path.resolve(context?.cwd || sessionDir || this.defaultRoot());
    const { atlas, manifest } = this.getState(root);
    if (!atlas || !manifest) {
      return '';
    }
    const freshness = this.quickFreshness(root);
    const zh = (atlas.language || 'zh') !== 'en';
    const brief = buildPromptContext({ atlas, manifest, freshness, zh, maxChars: this.config.promptContextChars });
    const maxChars = this.config.promptContextChars + 500;
    const guidance = `\n> 使用方式：上述为已默认加载的项目知识。处理具体任务时优先调用 \`kordvane({action:"context", task:"<自然语言任务>", files:[...], budget:6000})\` 获取当前源码片段、精确符号/接口、影响面与引用校验；改代码前用 \`action:"impact"\`。不要重复全文读取 Wiki。`;
    return (brief + guidance).slice(0, maxChars);
  }
}
