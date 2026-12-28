// Main Kordvane panel orchestrating pages, graph map, knowledge cards, search and builds.

const LS_ROOT_KEY = 'kordvane:lastRoot';
const LS_LANG_KEY = 'kordvane:lang';
const LS_MODE_KEY = 'kordvane:mode';
const LS_RECENT_KEY = 'kordvane:recentRoots';

function lsGet(k, def) { try { return localStorage.getItem(k) || def; } catch { return def; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }
// Keep existing users' remembered workspace after the Kordvane rename.
function lsGetCompat(k, def) {
  const cur = lsGet(k, '');
  if (cur) return cur;
  const old = lsGet(k.replace(/^kordvane:/, 'project-atlas:'), '');
  if (old) { lsSet(k, old); return old; }
  return def;
}

function loadRecentRoots() {
  try {
    const raw = JSON.parse(lsGet(LS_RECENT_KEY, '[]'));
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string' && x.trim()).slice(0, 12) : [];
  } catch { return []; }
}

function cleanPathInput(v) { return String(v || '').trim().replace(/^["']|["']$/g, '').trim(); }

function pathNorm(s) { return String(s || '').replace(/\\/g, '/'); }

function resolveWikiHref(href, fromId) {
  let clean = String(href || '').split('#')[0].trim();
  try { clean = decodeURI(clean); } catch { /* keep raw */ }
  clean = pathNorm(clean).replace(/^wiki\//, '');
  if (/\.md$/i.test(clean)) clean = clean.slice(0, -3);
  const baseDir = fromId && fromId.includes('/') ? fromId.slice(0, fromId.lastIndexOf('/')) : '';
  const parts = [];
  if (!clean.startsWith('/')) for (const s of (baseDir ? baseDir.split('/') : [])) parts.push(s);
  for (const seg of clean.replace(/^\/+/, '').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop(); else parts.push(seg);
  }
  return parts.join('/');
}

function flattenSearchResults(r, query) {
  if (!r) return [];
  const q = String(query || '').trim().toLowerCase();
  const labelScore = (v) => {
    const t = String(v || '').toLowerCase();
    if (!q || !t) return 0;
    if (t === q) return 200;
    if (t.startsWith(q)) return 130;
    if (t.includes(q)) return 80;
    return 0;
  };
  const out = [];
  const push = (kind, key, label, badge, sub, data, weight = 1) => {
    const sc = labelScore(label) * weight + labelScore(sub) * 0.32 + (kind === 'symbol' || kind === 'field' ? 10 : kind === 'module' ? 6 : kind === 'endpoint' ? 5 : 4);
    out.push({ kind, key, label, badge, sub, data, _sc: sc });
  };
  for (const m of r.modules || []) push('module', 'm-' + m.id, m.title || m.shortName, m.roleLabel || '模块', String(m.summary || '').slice(0, 150), m);
  for (const s of r.symbols || []) push('symbol', `s-${s.file}:${s.line}:${s.name}`, s.name, s.kind, `${s.file}:${s.line}`, s, 1.1);
  for (const f of r.fields || []) push('field', `fi-${f.file}:${f.line}:${f.owner}.${f.name}`, `${f.owner}.${f.name}`, '字段', `${f.type || ''}${f.column ? ' · ' + f.column : ''} · ${f.file}:${f.line}`, f, 1.1);
  for (const e of r.endpoints || []) push('endpoint', `e-${e.file}:${e.line}:${e.method}:${e.path}`, `${e.method} ${e.path}`, 'API', `${e.handler || ''}${e.summary ? ' · ' + e.summary : ''} · ${e.file}:${e.line}`, e);
  for (const m of r.models || []) push('model', `mo-${m.file}:${m.line}:${m.name}`, m.name, m.framework || '模型', `${m.file || ''}${m.line ? ':' + m.line : ''}`, m);
  for (const pg of r.pages || []) push('page', `pg-${pg.pageId}`, `${pg.title} · L${pg.line || 1}`, '页面', pg.snippet || '', pg, 1.15);
  for (const c of r.code || []) push('code', `cd-${c.file}:${c.line}:${c.column || 1}`, `${c.file}:${c.line}`, '代码', c.snippet || '', c);
  for (const f of r.files || []) push('file', 'f-' + f, f, '文件', '', f);
  out.sort((a, b) => b._sc - a._sc);
  return out.map(({ _sc, ...rest }) => rest);
}

function SearchResultsView({ query, items, loading, error, searchIndex, onSelect, onHover, onBack }) {
  const listRef = useRef(null);
  useEffect(() => {
    const box = listRef.current;
    if (!box) return;
    const row = box.querySelector('.pa-search-row-active');
    if (row && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
  }, [searchIndex, items, query]);
  const goLabel = (kind) => kind === 'page' ? '打开页面 →'
    : kind === 'module' ? '阅读模块 Wiki →'
      : kind === 'file' || kind === 'code' ? '定位到归属模块 →' : '打开相关页面 →';
  return h('div', { className: 'pa-search-page' },
    h('div', { className: 'pa-search-page-inner' },
      h('div', { className: 'pa-search-head' },
        h('div', { style: { minWidth: 0 } },
          h('h2', null, `搜索「${query}」`),
          h('div', { className: 'pa-search-meta' },
            loading ? '正在检索知识库…' : error ? `检索失败：${error}` : items.length ? `找到 ${items.length} 条结果 · 点击任意结果进入对应的知识库页面 · ↑↓ 选择 / Enter 打开 / Esc 关闭` : '未找到匹配内容')
        ),
        h('button', { className: 'pa-btn', type: 'button', onClick: onBack }, '返回当前页面')
      ),
      loading && !items.length ? h('div', { className: 'pa-search-empty' }, '正在检索知识库…') :
      error ? h('div', { className: 'pa-search-empty' }, error) :
      !items.length ? h('div', { className: 'pa-search-empty' }, '可以尝试类名、字段名、接口路径、中文业务词，或页面正文中的任意片段。') :
      h('div', { ref: listRef, style: loading ? { opacity: 0.55, transition: 'opacity .12s ease' } : undefined },
        ...items.map((it, idx) => h('button', {
          key: it.key, type: 'button',
          className: 'pa-search-result' + (idx === searchIndex ? ' pa-search-row-active' : ''),
          onClick: () => onSelect(it),
          onMouseEnter: () => onHover(idx),
        },
          h('div', { className: 'pa-search-result-top' },
            h('span', { className: 'pa-badge' + (it.kind === 'module' || it.kind === 'endpoint' ? ' pa-badge-brand' : it.kind === 'model' ? ' pa-badge-ok' : '') }, it.badge),
            h('span', { className: 'pa-search-result-label' }, ...highlightTextParts(it.label, query)),
            h('span', { className: 'pa-search-result-go' }, goLabel(it.kind))
          ),
          it.sub ? h('div', { className: 'pa-search-result-sub' }, ...highlightTextParts(it.sub, query)) : null
        ))
      )
    )
  );
}

function shortRootLabel(r) {
  const s = String(r || '');
  return s.split(/[\\/]/).filter(Boolean).slice(-2).join('/') || s || '未选择';
}

function ProjectHubModal({ currentRoot, suggestedRoots, recentRoots, initialTab, defaultMode, onClose, onOpenRoot, onCreate, onImport }) {
  const [tab, setTab] = useState(initialTab || 'switch');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [openPath, setOpenPath] = useState('');
  const [newPath, setNewPath] = useState('');
  const [newMode, setNewMode] = useState(defaultMode === 'ai' ? 'ai' : 'static');
  const [importSource, setImportSource] = useState('');
  const [importTarget, setImportTarget] = useState(currentRoot || '');
  useEffect(() => { setImportTarget(currentRoot || ''); }, [currentRoot]);
  useEffect(() => { setError(''); }, [tab]);
  const dialogRef = useDialogA11y(() => { if (!busy) onClose(); });
  const roots = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const r of [currentRoot, ...(recentRoots || []), ...(suggestedRoots || [])]) {
      if (typeof r !== 'string' || !r.trim()) continue;
      const k = r.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(r);
    }
    return out;
  }, [currentRoot, recentRoots, suggestedRoots]);
  const run = async (kind, fn) => {
    if (busy) return;
    setBusy(kind); setError('');
    try {
      const res = await fn();
      if (res && res.error) setError(res.error);
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy('');
    }
  };
  const doOpen = (p) => {
    const root = cleanPathInput(p);
    if (!root) { setError('请输入项目目录'); return; }
    run('switch', () => onOpenRoot(root));
  };
  const doCreate = () => {
    const root = cleanPathInput(newPath);
    if (!root) { setError('请输入项目目录'); return; }
    run('create', () => onCreate({ root, mode: newMode }));
  };
  const doImport = () => {
    const source = cleanPathInput(importSource);
    const target = cleanPathInput(importTarget);
    if (!source) { setError('请输入来源路径'); return; }
    if (!target) { setError('请输入目标项目目录'); return; }
    run('import', () => onImport({ source, target, overwrite: false }));
  };
  const onEnter = (e, fn) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } };
  const tabBtn = (id, label) => h('button', {
    key: id, type: 'button', disabled: Boolean(busy),
    className: 'pa-hub-tab' + (tab === id ? ' pa-hub-tab-active' : ''),
    onClick: () => setTab(id),
  }, label);

  return h('div', { className: 'pa-modal-mask', onMouseDown: (e) => { if (e.target === e.currentTarget && !busy) onClose(); } },
    h('div', { className: 'pa-modal pa-hub-modal', role: 'dialog', 'aria-modal': true, 'aria-label': '项目与知识库', ref: dialogRef },
      h('div', { className: 'pa-modal-head' },
        h('div', { style: { minWidth: 0 } },
          h('strong', { style: { fontSize: 14 } }, '项目与知识库'),
          h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `当前：${currentRoot || '未选择'}`)
        ),
        h('button', { className: 'pa-btn pa-btn-ghost', onClick: onClose, disabled: Boolean(busy), title: '关闭' }, '×')
      ),
      h('div', { className: 'pa-hub-tabs' }, tabBtn('switch', '切换项目'), tabBtn('create', '新建知识库'), tabBtn('import', '导入知识库')),
      h('div', { className: 'pa-hub-body' },
        error ? h('div', { className: 'pa-hub-error' }, error) : null,
        tab === 'switch' ? h('div', null,
          h('div', { className: 'pa-hub-section-title' }, '最近项目 / 工作区'),
          roots.length ? h('div', { className: 'pa-hub-list' },
            ...roots.map((r) => {
              const isCur = Boolean(currentRoot) && r.toLowerCase() === currentRoot.toLowerCase();
              return h('button', {
                key: r, type: 'button', title: r, disabled: Boolean(busy),
                className: 'pa-hub-item' + (isCur ? ' pa-hub-item-current' : ''),
                onClick: () => { if (isCur) { if (!busy) onClose(); } else doOpen(r); },
              },
                h('span', { className: 'pa-hub-item-name' }, shortRootLabel(r)),
                isCur ? h('span', { className: 'pa-badge pa-badge-brand' }, '当前') : null,
                h('span', { className: 'pa-hub-item-go' }, isCur ? '已打开' : (busy === 'switch' ? '打开中…' : '打开 →'))
              );
            })
          ) : h('div', { className: 'pa-hub-hint' }, '暂无最近项目；可在下方输入项目目录打开。'),
          h('div', { className: 'pa-hub-section-title', style: { marginTop: 16 } }, '按目录打开'),
          h('div', { className: 'pa-form-row' },
            h('input', {
              className: 'pa-input', style: { flex: 1, minWidth: 240 }, value: openPath, 'data-autofocus': '1',
              placeholder: '输入项目绝对路径，例如 D:/projects/my-project',
              onChange: (e) => setOpenPath(e.target.value),
              onKeyDown: (e) => onEnter(e, () => doOpen(openPath)),
              disabled: Boolean(busy),
            }),
            h('button', { className: 'pa-btn pa-btn-primary', disabled: Boolean(busy), onClick: () => doOpen(openPath) }, busy === 'switch' ? '正在打开…' : '打开项目')
          ),
          h('div', { className: 'pa-hub-hint' }, '切换项目不会复制或删除原项目数据；若目标目录尚无知识库，会进入新建/导入入口。')
        ) : tab === 'create' ? h('div', null,
          h('div', { className: 'pa-hub-section-title' }, '为项目目录新建知识库'),
          h('label', { className: 'pa-field-label' }, '项目目录（需已存在）'),
          h('div', { className: 'pa-form-row', style: { marginTop: 0 } },
            h('input', {
              className: 'pa-input', style: { flex: 1, minWidth: 240 }, value: newPath,
              placeholder: '输入项目绝对路径，例如 D:/projects/my-project',
              onChange: (e) => setNewPath(e.target.value),
              onKeyDown: (e) => onEnter(e, doCreate),
              disabled: Boolean(busy),
            }),
            h('button', { className: 'pa-btn', disabled: Boolean(busy), onClick: () => setNewPath(currentRoot || '') }, '使用当前目录')
          ),
          h('label', { className: 'pa-field-label', style: { marginTop: 12 } }, '生成方式'),
          h('select', { className: 'pa-select', value: newMode, onChange: (e) => setNewMode(e.target.value), disabled: Boolean(busy) },
            h('option', { value: 'static' }, '静态极速（零 Token，几秒出结果）'),
            h('option', { value: 'ai' }, 'AI 深度（调用当前已配置模型）')
          ),
          h('div', { className: 'pa-hub-hint', style: { marginTop: 10 } }, '知识库将创建在目标项目的 .kordvane/ 目录下，不修改业务源码。若目标已有知识库，会先询问并保留手动修改过的页面。'),
          h('div', { className: 'pa-form-actions' },
            h('button', { className: 'pa-btn pa-btn-primary', disabled: Boolean(busy) || !cleanPathInput(newPath), onClick: doCreate }, busy === 'create' ? '正在创建知识库…' : '新建并生成知识库')
          )
        ) : h('div', null,
          h('div', { className: 'pa-hub-section-title' }, '从本地目录导入已有知识库'),
          h('label', { className: 'pa-field-label' }, '来源路径'),
          h('input', {
            className: 'pa-input', style: { width: '100%' }, value: importSource,
            placeholder: '例如 D:/other-project 或 D:/other-project/.kordvane',
            onChange: (e) => setImportSource(e.target.value), disabled: Boolean(busy),
          }),
          h('div', { className: 'pa-hub-hint', style: { marginTop: 6 } }, '支持：项目根目录（内含 .kordvane/）、直接选择 .kordvane 目录，或旧版 .project-atlas 目录。'),
          h('label', { className: 'pa-field-label', style: { marginTop: 12 } }, '导入到（目标项目目录，需已存在）'),
          h('input', {
            className: 'pa-input', style: { width: '100%' }, value: importTarget,
            placeholder: '目标项目绝对路径，默认当前项目',
            onChange: (e) => setImportTarget(e.target.value), disabled: Boolean(busy),
          }),
          h('div', { className: 'pa-hub-hint', style: { marginTop: 6 } }, '知识库将写入目标项目的 .kordvane/。目标已有知识库时会先确认，并自动把旧知识库备份为 .kordvane.import-backup-* 目录后再替换。'),
          h('div', { className: 'pa-form-actions' },
            h('button', { className: 'pa-btn pa-btn-primary', disabled: Boolean(busy) || !cleanPathInput(importSource) || !cleanPathInput(importTarget), onClick: doImport }, busy === 'import' ? '正在导入知识库…' : '导入知识库')
          )
        )
      )
    )
  );
}

function findNavTrail(nodes, targetId, trail = []) {
  for (const n of nodes || []) {
    const next = [...trail, n];
    if (n.pageId === targetId) return next;
    if (n.children) {
      const hit = findNavTrail(n.children, targetId, next);
      if (hit) return hit;
    }
  }
  return null;
}

function countNavPages(nodes) {
  let total = 0;
  for (const n of nodes || []) {
    if (n.pageId) total++;
    if (n.children) total += countNavPages(n.children);
  }
  return total;
}

function pickInitialPage(pages) {
  const list = pages || [];
  if (list.some((p) => p.id === 'README')) return 'README';
  return list[0]?.id || 'README';
}

function formatElapsed(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const PHASE_LABELS = {
  'diff-check': '正在比对文件哈希变更…',
  scan: '正在扫描代码与解析符号依赖…',
  analyze: '正在智能划分模块与构建依赖图谱…',
  'write-static': '正在生成结构化 Wiki 与知识卡片…',
  ai: 'AI 正在深度撰写模块与架构文档…',
  done: '已完成',
  cancelled: '已取消',
};

function MainPanel({ rpc }) {
  const [root, setRoot] = useState(() => lsGetCompat(LS_ROOT_KEY, ''));
  const [recentRoots, setRecentRoots] = useState(() => loadRecentRoots());
  const [hubOpen, setHubOpen] = useState(false);
  const [hubTab, setHubTab] = useState('switch');
  const [lang, setLang] = useState(() => lsGetCompat(LS_LANG_KEY, 'zh'));
  const [mode, setMode] = useState(() => lsGetCompat(LS_MODE_KEY, 'static'));

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [changes, setChanges] = useState(null);
  const [tab, setTab] = useState('wiki');

  const [pageId, setPageId] = useState('README');
  const [pageNonce, setPageNonce] = useState(0);
  const [page, setPage] = useState(null);
  const [pageLoading, setPageLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const [pageFilter, setPageFilter] = useState('');
  const [collapsed, setCollapsed] = useState({});
  const [modalTarget, setModalTarget] = useState(null);
  const [activeTocId, setActiveTocId] = useState('');
  const [pageHistory, setPageHistory] = useState({ list: [], index: -1 });
  const historyNavRef = useRef(false);
  const lastAutoExpandRef = useRef('');
  const articleScrollRef = useRef(null);
  const searchInputRef = useRef(null);

  const [searchQ, setSearchQ] = useState('');
  const [searchRes, setSearchRes] = useState(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchErr, setSearchErr] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const searchItems = useMemo(() => flattenSearchResults(searchRes, searchQ), [searchRes, searchQ]);
  useEffect(() => { setSearchIndex(0); }, [searchRes]);
  const clearSearch = useCallback(() => {
    setSearchQ(''); setSearchRes(null); setSearchLoading(false); setSearchErr(''); setSearchIndex(0);
  }, []);
  const rememberRoot = useCallback((r) => {
    const nr = String(r || '').trim();
    if (!nr) return;
    setRecentRoots((prev) => {
      const next = [nr, ...prev.filter((x) => x.toLowerCase() !== nr.toLowerCase())].slice(0, 12);
      lsSet(LS_RECENT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const openHub = useCallback((t = 'switch') => { setHubTab(t); setHubOpen(true); }, []);

  const [buildMenuOpen, setBuildMenuOpen] = useState(false);
  const [aiMaxModules, setAiMaxModules] = useState('');
  const [instructions, setInstructions] = useState('');
  const [aiProvider, setAiProvider] = useState('');
  const [aiModel, setAiModel] = useState('');
  const [forceBuild, setForceBuild] = useState(false);
  const [toast, setToast] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const toastTimer = useRef(null);
  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2800);
  }, []);

  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  const isRunning = data?.job?.status === 'running';
  const wasRunningRef = useRef(false);
  useEffect(() => {
    if (!isRunning) return undefined;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isRunning]);
  const reqSeqRef = useRef(0);
  const activeRootRef = useRef('');
  activeRootRef.current = root || data?.root || '';
  const dirtyDraftRef = useRef(false);
  dirtyDraftRef.current = Boolean(editing && draft !== (page?.markdown || ''));

  const refreshOpen = useCallback(async (targetRoot, withChanges = false) => {
    const seq = ++reqSeqRef.current;
    const res = await rpc('open', { root: targetRoot || undefined, withChanges });
    if (seq !== reqSeqRef.current) return null; // stale response, drop
    setData(res);
    setLoadErr('');
    if (res.changes) setChanges(res.changes);
    return res;
  }, [rpc]);

  // Initial load & root reload
  useEffect(() => {
    let alive = true;
    const loadInitial = async () => {
      setLoading(true); setLoadErr('');
      const remembered = root || undefined;
      try {
        const res = await refreshOpen(remembered, false);
        if (!alive) return;
        if (!res) { setLoading(false); return; }
        if (res.root) {
          if (root && pathNorm(root).toLowerCase() !== pathNorm(res.root).toLowerCase()) { setRoot(res.root); lsSet(LS_ROOT_KEY, res.root); }
          rememberRoot(res.root);
        }
        setLoading(false);
        if (res.hasWiki) rpc('changes', { root: res.root }).then((c) => { if (alive) setChanges(c); }).catch(() => {});
      } catch (e) {
        if (!alive) return;
        if (remembered) {
          // Remembered project may have been moved/deleted: fall back to the current workspace instead of dead-ending the panel.
          lsSet(LS_ROOT_KEY, '');
          try {
            const res = await refreshOpen(undefined, false);
            if (!alive) return;
            if (!res) { setLoading(false); return; }
            setRoot(res.root || '');
            if (res.root) { lsSet(LS_ROOT_KEY, res.root); rememberRoot(res.root); }
            setLoading(false);
            if (res.hasWiki) rpc('changes', { root: res.root }).then((c) => { if (alive) setChanges(c); }).catch(() => {});
            return;
          } catch (e2) {
            if (!alive) return;
            setLoadErr(e2.message || String(e2)); setLoading(false); return;
          }
        }
        setLoadErr(e.message || String(e)); setLoading(false);
      }
    };
    loadInitial();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rpc]);

  const switchRoot = async (nextRoot, opts = {}) => {
    const nr = cleanPathInput(nextRoot);
    if (!nr) return { ok: false, error: '请输入项目目录' };
    if (!opts.skipDraftCheck) {
      if (isRunning && typeof window !== 'undefined' && !window.confirm('当前项目正在生成知识库，切换后生成仍会在后台继续。确定切换吗？')) return { ok: false, cancelled: true };
      if (dirtyDraftRef.current && typeof window !== 'undefined' && !window.confirm('当前知识库页面有未保存的修改，切换项目后将丢失。确定切换吗？')) return { ok: false, cancelled: true };
    }
    setLoading(true);
    try {
      const res = await refreshOpen(nr, false);
      if (!res) { setLoading(false); return { ok: false, error: '切换请求已被新的操作取代' }; }
      const finalRoot = res.root || nr;
      setRoot(finalRoot); lsSet(LS_ROOT_KEY, finalRoot); rememberRoot(finalRoot);
      const nextPages = res.meta?.pages || [];
      const initialId = pickInitialPage(nextPages);
      setChanges(null); setPage(null); setEditing(false);
      lastAutoExpandRef.current = '';
      historyNavRef.current = false;
      setPageHistory(res.hasWiki && nextPages.length ? { list: [initialId], index: 0 } : { list: [], index: -1 });
      setPageId(initialId);
      setActiveTocId('');
      clearSearch(); setTab('wiki'); setCollapsed({}); setPageFilter('');
      setLoading(false);
      if (res.hasWiki) rpc('changes', { root: finalRoot }).then((c) => { if (activeRootRef.current.toLowerCase() === pathNorm(finalRoot).toLowerCase()) setChanges(c); }).catch(() => {});
      return { ok: true, root: finalRoot, data: res };
    } catch (e) {
      setLoading(false);
      return { ok: false, error: e.message || String(e) };
    }
  };

  const createKnowledgeBase = async ({ root: targetRoot, mode: buildMode }) => {
    const nr = cleanPathInput(targetRoot);
    if (!nr) return { ok: false, error: '请输入项目目录' };
    let st;
    try { st = await rpc('status', { root: nr }); } catch (e) { return { ok: false, error: e.message || String(e) }; }
    const finalRoot = st?.root || nr;
    if (st?.hasWiki && typeof window !== 'undefined' && !window.confirm(`目录「${finalRoot}」已有知识库。继续将重新生成知识库（保留手动修改过的页面），是否继续？`)) return { ok: false, cancelled: true };
    if (dirtyDraftRef.current && typeof window !== 'undefined' && !window.confirm('当前知识库页面有未保存的修改，切换项目后将丢失。确定继续吗？')) return { ok: false, cancelled: true };
    if (isRunning && pathNorm(activeRootRef.current).toLowerCase() !== pathNorm(finalRoot).toLowerCase() && typeof window !== 'undefined' && !window.confirm('当前项目正在生成知识库，切换后生成仍会在后台继续。确定继续吗？')) return { ok: false, cancelled: true };
    const sw = await switchRoot(finalRoot, { skipDraftCheck: true });
    if (!sw.ok) return sw;
    try {
      await rpc('build', {
        root: finalRoot, mode: buildMode || mode, language: lang, incremental: false, force: false,
        aiMaxModules: aiMaxModules !== '' ? Number(aiMaxModules) : undefined,
        instructions: instructions || undefined,
        provider: aiProvider.trim() || undefined,
        model: aiModel.trim() || undefined,
      });
      await refreshOpen(finalRoot, false);
      return { ok: true, root: finalRoot };
    } catch (e) {
      return { ok: false, error: '启动生成失败：' + (e.message || e) };
    }
  };

  const importKnowledgeBase = async ({ source, target, overwrite = false }) => {
    const src = cleanPathInput(source);
    const dst = cleanPathInput(target) || rootDisplay;
    if (!src) return { ok: false, error: '请输入来源路径' };
    if (!dst) return { ok: false, error: '请输入目标项目目录' };
    if (dirtyDraftRef.current && typeof window !== 'undefined' && !window.confirm('当前知识库页面有未保存的修改，切换项目后将丢失。确定继续吗？')) return { ok: false, cancelled: true };
    try {
      let res = await rpc('importKnowledge', { source: src, target: dst, overwrite: Boolean(overwrite) });
      if (res && res.needsOverwrite) {
        if (typeof window === 'undefined' || !window.confirm(`目标项目已存在知识库：\n${res.targetDir || dst}\n\n导入会先把旧知识库自动备份，再替换为导入内容。是否继续？`)) return { ok: false, cancelled: true };
        res = await rpc('importKnowledge', { source: src, target: dst, overwrite: true });
      }
      if (!res || !res.ok) return { ok: false, error: (res && res.message) || '导入失败' };
      const finalRoot = res.root;
      const sw = await switchRoot(finalRoot, { skipDraftCheck: true });
      if (!sw.ok) return sw;
      return { ok: true, root: finalRoot, message: res.message || `已导入知识库（${res.pages || 0} 页）`, backup: res.backup || null };
    } catch (e) {
      return { ok: false, error: e.message || String(e) };
    }
  };

  // Keep current page valid for loaded wiki
  const pages = data?.meta?.pages || [];
  const searching = Boolean(searchQ.trim()) && Boolean(data?.hasWiki);
  useEffect(() => {
    if (!pages.length) return;
    if (!pages.some((p) => p.id === pageId)) {
      const first = pages.find((p) => p.id === 'README') || pages[0];
      setPageId(first.id);
    }
  }, [pages, pageId]);

  const pageToc = useMemo(() => extractToc(page?.markdown || ''), [page?.markdown]);
  const navTrail = useMemo(() => {
    if (!data?.hasWiki || !pageId) return null;
    return findNavTrail((data.atlas && data.atlas.nav) || [], pageId);
  }, [data?.atlas, data?.hasWiki, pageId]);

  // Record visited pages for back/forward navigation (Alt+←/→).
  useEffect(() => {
    if (!data?.hasWiki || !pageId) return;
    if (historyNavRef.current) { historyNavRef.current = false; return; }
    if (pages.length && !pages.some((p) => p.id === pageId)) return;
    setPageHistory((h) => {
      if (h.list[h.index] === pageId) return h;
      const list = h.list.slice(0, h.index + 1);
      list.push(pageId);
      while (list.length > 60) list.shift();
      return { list, index: list.length - 1 };
    });
  }, [pageId, data?.root, data?.hasWiki, pages]);

  // Reset scroll position and TOC highlight when the page changes.
  useEffect(() => {
    const el = articleScrollRef.current;
    if (el) el.scrollTop = 0;
    setActiveTocId('');
  }, [pageId]);

  // The editor replaces the article body; make sure it starts at the top.
  useEffect(() => {
    if (!editing) return;
    const el = articleScrollRef.current;
    if (el) el.scrollTop = 0;
  }, [editing]);

  // Expand sidebar ancestors of the active page so the current page is always visible in the tree.
  useEffect(() => {
    if (!pageId || !data?.hasWiki) return;
    if (lastAutoExpandRef.current === pageId) return;
    lastAutoExpandRef.current = pageId;
    const trail = findNavTrail((data.atlas && data.atlas.nav) || [], pageId);
    if (!trail || trail.length < 2) return;
    const ancestors = trail.slice(0, -1);
    setCollapsed((s) => {
      let changed = false;
      const next = { ...s };
      for (const a of ancestors) {
        if (!a.id) continue;
        const key = 'nav:' + a.id;
        if (next[key] !== false) { next[key] = false; changed = true; }
      }
      return changed ? next : s;
    });
  }, [pageId, data?.atlas, data?.hasWiki]);

  // TOC scroll-spy: highlight the heading currently in view.
  useEffect(() => {
    if (tab !== 'wiki' || searching || editing) return undefined;
    const el = articleScrollRef.current;
    if (!el || pageToc.length < 2) return undefined;
    let raf = 0;
    const compute = () => {
      raf = 0;
      const top = el.getBoundingClientRect().top;
      let cur = pageToc[0].id;
      for (const t of pageToc) {
        const head = typeof document !== 'undefined' ? document.getElementById(t.id) : null;
        if (!head) continue;
        if (head.getBoundingClientRect().top - top <= 88) cur = t.id;
        else break;
      }
      setActiveTocId((prev) => (prev === cur ? prev : cur));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(compute); };
    compute();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [tab, searching, editing, pageId, pageToc, pageNonce]);

  // Keep the highlighted TOC entry visible inside the TOC pane.
  useEffect(() => {
    if (!activeTocId || typeof document === 'undefined') return;
    const el = document.querySelector(`[data-toc-id="${activeTocId}"]`);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }, [activeTocId]);

  // Load page markdown (not on tab switch so unsaved drafts survive Graph/Cards tabs)
  useEffect(() => {
    if (!data?.hasWiki || !pageId) return;
    let alive = true;
    setPageLoading(true);
    rpc('page', { root: root || data.root, pageId })
      .then((p) => {
        if (!alive) return;
        setPage(p); setPageLoading(false);
        setData((prev) => prev?.meta?.pages ? { ...prev, meta: { ...prev.meta, pages: prev.meta.pages.map((pm) => pm.id === p.id ? { ...pm, userModified: p.userModified } : pm) } } : prev);
      })
      .catch((e) => { if (alive) { setPageLoading(false); setPage({ markdown: `加载页面失败：${e.message}`, title: pageId }); } });
    return () => { alive = false; };
  }, [pageId, root, data?.hasWiki, data?.meta?.generatedAt, pageNonce, rpc]);

  // Poll job status while running; reload data on completion
  useEffect(() => {
    if (!isRunning) return;
    const r = root || data?.root;
    const timer = setInterval(async () => {
      try {
        const st = await rpc('status', { root: r });
        if ((activeRootRef.current || '').toLowerCase() !== String(r || '').toLowerCase()) return; // switched project meanwhile
        const jobStatus = st?.job?.status;
        setData((prev) => prev ? { ...prev, job: st.job } : prev);
        if (jobStatus && jobStatus !== 'running') {
          clearInterval(timer);
          const refreshed = await refreshOpen(r, false);
          if (refreshed && refreshed.hasWiki) {
            const ch = await rpc('changes', { root: r });
            setChanges(ch);
            setPageNonce((n) => n + 1); // refresh article content (editing draft preserved)
          }
          if (st.job?.summary?.ai?.error) showToast(st.job.error || 'AI 深度撰写部分未完成，静态 Wiki 已生成');
          else if (st.job?.status === 'done') showToast('Kordvane 知识库生成完成');
        }
      } catch { /* transient RPC failure, keep polling */ }
    }, 1400);
    return () => clearInterval(timer);
  }, [isRunning, root, data?.root, rpc, refreshOpen, showToast]);

  useEffect(() => { wasRunningRef.current = isRunning; }, [isRunning]);

  // Global search debounce
  useEffect(() => {
    const q = searchQ.trim();
    if (!q || !data?.hasWiki) { setSearchRes(null); setSearchLoading(false); setSearchErr(''); return; }
    let alive = true;
    setSearchLoading(true); setSearchErr('');
    const t = setTimeout(() => {
      rpc('search', { root: root || data.root, query: q, limit: 10 })
        .then((r) => { if (alive) { setSearchRes(r); setSearchLoading(false); } })
        .catch((e) => { if (alive) { setSearchRes(null); setSearchErr((e && e.message) || String(e)); setSearchLoading(false); } });
    }, 220);
    return () => { alive = false; clearTimeout(t); };
  }, [searchQ, root, data?.root, data?.hasWiki, rpc]);

  const openFile = useCallback((file, line, endLine, query) => {
    setModalTarget({ file, line: line || 1, endLine: endLine || null, query: query || null });
  }, []);

  const openPageLink = useCallback((href, fromId) => {
    const targetId = resolveWikiHref(href, fromId);
    const candidates = [targetId, targetId.replace(/^modules\//, ''), `modules/${targetId}`];
    for (const c of candidates) {
      if (c && pages.some((p) => p.id === c)) { selectPageSafe(c); return; }
    }
    const byTitle = pages.find((p) => p.title === targetId || p.file === href);
    if (byTitle) { selectPageSafe(byTitle.id); return; }
    showToast(`未找到目标页面：${href}`);
  }, [pages, showToast, pageId, editing, draft, page]);

  const selectPageSafe = useCallback((nextId) => {
    if (nextId === pageId) {
      if (tab !== 'wiki') setTab('wiki');
      return;
    }
    if (dirtyDraftRef.current && typeof window !== 'undefined' && !window.confirm('当前页面有未保存的修改，切换后将丢失。确定切换吗？')) return;
    setEditing(false);
    setTab('wiki');
    setPageId(nextId);
  }, [pageId, tab]);

  const goHistory = useCallback((dir) => {
    const h = pageHistory;
    let ni = h.index + dir;
    while (ni >= 0 && ni < h.list.length && !pages.some((p) => p.id === h.list[ni])) ni += dir;
    if (ni < 0 || ni >= h.list.length) return;
    const target = h.list[ni];
    if (dirtyDraftRef.current && typeof window !== 'undefined' && !window.confirm('当前页面有未保存的修改，切换后将丢失。确定切换吗？')) return;
    historyNavRef.current = true;
    setEditing(false);
    setTab('wiki');
    clearSearch();
    setPageHistory({ list: h.list, index: ni });
    setPageId(target);
  }, [pageHistory, pages, clearSearch]);

  // Global shortcuts: Ctrl/⌘+K or / focuses search; Alt+←/→ navigates page history.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onKey = (e) => {
      if (hubOpen || modalTarget) return;
      const t = e.target;
      const typing = Boolean(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable));
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        if (!data?.hasWiki) return;
        e.preventDefault();
        if (searchInputRef.current) { searchInputRef.current.focus(); searchInputRef.current.select(); }
        return;
      }
      if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && data?.hasWiki) {
        e.preventDefault();
        if (searchInputRef.current) { searchInputRef.current.focus(); searchInputRef.current.select(); }
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (!data?.hasWiki) return;
        e.preventDefault();
        goHistory(e.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hubOpen, modalTarget, data?.hasWiki, goHistory]);

  const openModuleWiki = useCallback((pid) => {
    selectPageSafe(pid);
  }, [selectPageSafe]);

  const openSearchItem = useCallback((item) => {
    if (!item) return;
    clearSearch();
    const pageIds = new Set(pages.map((p) => p.id));
    const go = (pid) => {
      if (pid && pageIds.has(pid)) { selectPageSafe(pid); return true; }
      return false;
    };
    const moduleForFile = (file) => {
      if (!file) return null;
      for (const m of data?.atlas?.modules || []) {
        for (const f of m.files || []) {
          const fp = typeof f === 'string' ? f : f.path;
          if (fp === file) return m.id;
        }
      }
      return null;
    };
    if (item.kind === 'module') { if (go(`modules/${item.data.id}`)) return; }
    else if (item.kind === 'page') { if (go(item.data.pageId)) return; }
    else if (item.kind === 'symbol' || item.kind === 'field' || item.kind === 'endpoint' || item.kind === 'model' || item.kind === 'code') {
      const mid = item.data.moduleId || moduleForFile(item.data.file);
      if (mid && go(`modules/${mid}`)) return;
      if (item.kind === 'endpoint' && go('api-reference')) return;
      if (item.kind === 'model' && go('data-models')) return;
    } else if (item.kind === 'file') {
      const mid = moduleForFile(item.data);
      if (mid && go(`modules/${mid}`)) return;
    }
    // Never jump straight into source from search: always land on a knowledge page.
    const fallback = go('03-module-map') || go('README') || go(pages[0]?.id);
    if (!fallback) showToast('未找到对应的知识库页面');
  }, [clearSearch, pages, data?.atlas, selectPageSafe, showToast]);

  const doBuild = async (opts) => {
    setBuildMenuOpen(false);
    const r = root || data?.root;
    try {
      await rpc('build', {
        root: r,
        mode: opts.mode || mode,
        language: opts.language || lang,
        incremental: Boolean(opts.incremental),
        force: Boolean(opts.force || forceBuild),
        aiMaxModules: aiMaxModules !== '' ? Number(aiMaxModules) : undefined,
        instructions: instructions || undefined,
        provider: aiProvider.trim() || undefined,
        model: aiModel.trim() || undefined,
      });
      await refreshOpen(r, false);
      setBuildMenuOpen(false);
    } catch (e) {
      showToast('启动失败：' + (e.message || e));
    }
  };

  const doCancel = async () => {
    const j = data?.job;
    if (j && j.phase === 'ai' && typeof window !== 'undefined' && !window.confirm('AI 深度撰写正在进行，取消后剩余模块将不再撰写（已生成的页面会保留）。确定取消吗？')) return;
    try { await rpc('cancel', { root: root || data?.root }); showToast('已取消生成任务'); await refreshOpen(root || data?.root, false); } catch (e) { showToast(e.message); }
  };

  const doCheckChanges = async () => {
    try {
      const c = await rpc('changes', { root: root || data?.root });
      setChanges(c);
      showToast(c.stale ? `检测到代码变更：+${c.addedCount} / 修改 ${c.modifiedCount} / -${c.removedCount}，可点击「增量更新」` : '代码与 Wiki 完全同步');
    } catch (e) { showToast(e.message); }
  };

  const doSavePage = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await rpc('savePage', { root: root || data?.root, pageId, markdown: draft });
      showToast('Wiki 页面已保存（后续增量更新将保留你的手动修改）');
      setEditing(false);
      const p = await rpc('page', { root: root || data?.root, pageId });
      setPage(p);
      setData((prev) => prev?.meta?.pages ? { ...prev, meta: { ...prev.meta, pages: prev.meta.pages.map((pm) => pm.id === p.id ? { ...pm, userModified: p.userModified } : pm) } } : prev);
    } catch (e) { showToast('保存失败：' + e.message); }
    setSaving(false);
  };

  // Render sidebar page groups
  const renderSidebar = () => {
    const q = pageFilter.trim().toLowerCase();
    const pageMeta = new Map(pages.map((p) => [p.id, p]));
    const navRaw = (data?.atlas && data.atlas.nav) || [];
    // Fallback for older manifests without nav: flat groups
    const fallbackNav = () => {
      const groups = [
        ['core', '核心总览'], ['topics', '深度专题'], ['reference', '参考资料'],
        ['custom', '自定义页面'], ['modules', '模块百科'],
      ];
      const out = [];
      for (const [g, label] of groups) {
        const list = pages.filter((p) => p.group === g || (g === 'reference' && !['core', 'topics', 'modules', 'custom'].includes(p.group)));
        if (!list.length) continue;
        out.push({
          id: 'fb-' + g, type: 'section', label, defaultCollapsed: g === 'modules',
          children: list.map((p) => ({ id: 'n-' + p.id, pageId: p.id, label: p.title })),
        });
      }
      return out;
    };
    const nav = navRaw.length ? navRaw : fallbackNav();
    const filterNav = (nodes) => {
      if (!q) return nodes;
      const out = [];
      for (const n of nodes) {
        const label = String(n.label || '').toLowerCase();
        const pm = n.pageId ? pageMeta.get(n.pageId) : null;
        const selfMatch = label.includes(q) || (n.pageId && n.pageId.toLowerCase().includes(q)) || (pm && (pm.title || '').toLowerCase().includes(q));
        const kids = n.children ? filterNav(n.children) : [];
        if (selfMatch || kids.length) {
          const copy = { ...n };
          if (kids.length) copy.children = kids;
          else if (selfMatch && n.children) copy.children = n.children;
          copy._open = true;
          out.push(copy);
        }
      }
      return out;
    };
    const visible = filterNav(nav);
    const kidsOf = (n) => Array.isArray(n.children) && n.children.length > 0;
    const collapsedOf = (n) => {
      if (q || n._open) return false;
      const override = collapsed['nav:' + n.id];
      return override !== undefined ? override : Boolean(n.defaultCollapsed);
    };
    const toggleNav = (n) => {
      const cur = collapsedOf(n);
      setCollapsed((s) => ({ ...s, ['nav:' + n.id]: !cur }));
    };
    const rowBadges = (p) => [
      p && p.aiEnhanced ? h('span', { key: 'ai', className: 'pa-badge pa-badge-ai', style: { padding: '0 4px', fontSize: 10 } }, 'AI') : null,
      p && p.userModified ? h('span', { key: 'mod', className: 'pa-badge pa-badge-warn', style: { padding: '0 4px', fontSize: 10 }, title: '已被手动修改，增量更新不会覆盖' }, '改') : null,
    ];
    const renderNode = (node, depth) => {
      const isPage = Boolean(node.pageId);
      const pm = isPage ? pageMeta.get(node.pageId) : null;
      const kids = kidsOf(node);
      const isCollapsed = kids && collapsedOf(node);
      const isActive = isPage && node.pageId === pageId;
      const chevron = kids
        ? h('button', {
          className: 'pa-nav-chevron', type: 'button', 'aria-label': isCollapsed ? '展开' : '收起', 'aria-expanded': !isCollapsed,
          onClick: (e) => { e.stopPropagation(); toggleNav(node); },
        }, isCollapsed ? '▸' : '▾')
        : h('span', { className: 'pa-nav-chevron pa-nav-chevron-empty', 'aria-hidden': true }, depth > 0 ? '·' : '');
      const labelEl = isPage
        ? h('button', {
          className: 'pa-page-item' + (isActive ? ' pa-page-active' : ''), title: (pm && pm.title) || node.label,
          onClick: () => selectPageSafe(node.pageId),
        },
          h('span', { className: 'pa-page-title' }, node.label),
          ...rowBadges(pm),
        )
        : h('button', {
          className: 'pa-nav-section', title: node.label,
          onClick: kids ? () => toggleNav(node) : undefined,
        }, h('span', { className: 'pa-page-title' }, node.label));
      const childEls = kids && !isCollapsed ? node.children.map((c) => renderNode(c, depth + 1)) : null;
      return h('div', { key: node.id || `${node.pageId || 'sec'}-${depth}`, className: 'pa-nav-node' },
        h('div', { className: 'pa-nav-row' + (depth === 0 ? ' pa-nav-row-top' : ''), style: { paddingLeft: 4 + depth * 14 } }, chevron, labelEl),
        childEls ? h('div', { className: 'pa-nav-children' }, ...childEls) : null
      );
    };
    return h('div', { className: 'pa-sidebar' },
      h('div', { className: 'pa-sidebar-filter' },
        h('div', { className: 'pa-sidebar-filter-row' },
          h('input', {
            className: 'pa-input', style: { flex: 1, minWidth: 0 },
            placeholder: '筛选知识库目录…', value: pageFilter, 'aria-label': '筛选知识库目录',
            onChange: (e) => setPageFilter(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Escape') { e.preventDefault(); setPageFilter(''); } },
          }),
          pageFilter ? h('button', {
            type: 'button', className: 'pa-btn pa-btn-ghost pa-icon-btn', title: '清空筛选 (Esc)', 'aria-label': '清空筛选',
            onClick: () => setPageFilter(''),
          }, '×') : null
        ),
        q ? h('div', { className: 'pa-sidebar-count' },
          visible.length ? `匹配 ${countNavPages(visible)} / ${pages.length} 页` : '没有匹配的页面'
        ) : null
      ),
      h('div', { className: 'pa-sidebar-list' },
        ...(visible.length ? visible.map((n) => renderNode(n, 0)) : [h('div', { key: 'empty', style: { padding: 14, fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, '没有匹配的页面，按 Esc 清空筛选')])
      )
    );
  };

  const renderArticle = () => {
    if (!page && pageLoading) return h('div', { className: 'pa-empty' }, '正在加载文档…');
    if (!page) return h('div', { className: 'pa-empty' }, '请选择左侧文档页面');
    const toc = pageToc;
    const isDirty = Boolean(editing && draft !== (page?.markdown || ''));
    const bcTrail = (navTrail || []).slice(0, -1);
    const canBack = pageHistory.index > 0;
    const canFwd = pageHistory.index >= 0 && pageHistory.index < pageHistory.list.length - 1;
    const cancelEdit = () => {
      if (isDirty && typeof window !== 'undefined' && !window.confirm('当前页面有未保存的修改，确定放弃修改吗？')) return;
      setEditing(false);
    };

    return h('div', { className: 'pa-article-wrap' },
      h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 20px', borderBottom: '1px solid var(--dsw-alias-border-l1)', flexWrap: 'wrap', flexShrink: 0 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 } },
            h('button', {
              type: 'button', className: 'pa-btn pa-btn-ghost pa-icon-btn', disabled: !canBack,
              title: '后退到上一页 (Alt+←)', 'aria-label': '后退到上一页', onClick: () => goHistory(-1),
            }, '←'),
            h('button', {
              type: 'button', className: 'pa-btn pa-btn-ghost pa-icon-btn', disabled: !canFwd,
              title: '前进到下一页 (Alt+→)', 'aria-label': '前进到下一页', onClick: () => goHistory(1),
            }, '→')
          ),
          h('div', { style: { minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 } },
            bcTrail.length ? h('div', { className: 'pa-breadcrumb' },
              ...bcTrail.flatMap((n, i) => {
                const label = n.label || n.pageId || '';
                const els = [];
                if (i > 0) els.push(h('span', { key: 'sep-' + i, className: 'pa-breadcrumb-sep' }, '›'));
                els.push(n.pageId
                  ? h('button', { key: 'bc-' + i, type: 'button', className: 'pa-breadcrumb-item', title: label, onClick: () => selectPageSafe(n.pageId) }, label)
                  : h('span', { key: 'bc-' + i, className: 'pa-breadcrumb-item', title: label }, label));
                return els;
              })
            ) : null,
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flexWrap: 'wrap' } },
              h('span', { style: { fontWeight: 600, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, page.title),
              page.aiEnhanced ? h('span', { className: 'pa-badge pa-badge-ai' }, 'AI 深度') : h('span', { className: 'pa-badge' }, '结构化'),
              page.userModified ? h('span', { className: 'pa-badge pa-badge-warn' }, '手动已改') : null,
              isDirty ? h('span', { className: 'pa-badge pa-badge-warn' }, '未保存') : null
            )
          ),
          h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' } },
            !editing ? h('button', { className: 'pa-btn', type: 'button', onClick: () => { setDraft(page.markdown); setEditing(true); } }, '编辑 Markdown') :
              h('button', { className: 'pa-btn pa-btn-primary', type: 'button', disabled: saving, title: '保存修改 (Ctrl/⌘+S)', onClick: doSavePage }, saving ? '保存中…' : '保存修改'),
            editing ? h('button', { className: 'pa-btn', type: 'button', title: '取消编辑 (Esc)', onClick: cancelEdit }, '取消') : null,
            h('button', {
              className: 'pa-btn', type: 'button', title: '复制一段提示词，粘贴到对话框让当前 AI 基于本页协助你',
              onClick: async () => {
                const ok = await copyText(`请基于 Kordvane 项目知识库文档「${page.title}」（文件位于 ${data?.root}/${data?.outputDir || '.kordvane'}/wiki/${page.file}，也可用 kordvane 工具查询相关模块与符号）协助我：`);
                showToast(ok ? '已复制提示词模板，粘贴到聊天框即可让当前 AI 深入讲解或修改' : '复制失败，请检查剪贴板权限');
              },
            }, '交给 AI 处理')
          )
        ),
        h('div', { ref: articleScrollRef, style: { flex: 1, overflowY: 'auto' } },
          editing
            ? h('div', { style: { padding: 16, height: '100%', display: 'flex', flexDirection: 'column', gap: 8, boxSizing: 'border-box' } },
                h('textarea', {
                  className: 'pa-textarea', value: draft, spellCheck: false,
                  style: { flex: 1, minHeight: 0, fontFamily: 'ui-monospace, monospace', fontSize: 12.5, lineHeight: 1.65, resize: 'none' },
                  onChange: (e) => setDraft(e.target.value),
                  onKeyDown: (e) => {
                    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); doSavePage(); return; }
                    if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
                  },
                }),
                h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', flexShrink: 0 } },
                  h('span', null, `Markdown · ${draft.length} 字符${isDirty ? ' · 有未保存的修改' : ''}`),
                  h('span', null, 'Ctrl/⌘+S 保存 · Esc 取消')
                )
              )
            : h('div', { className: 'pa-article' },
                h(MarkdownView, {
                  markdown: page.markdown, onOpenFile: openFile,
                  onOpenPage: openPageLink, currentPageId: page.id, showToast,
                })
              )
        )
      ),
      !editing && toc.length >= 2 ? h('div', { className: 'pa-toc' },
        h('div', { style: { fontWeight: 600, fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginBottom: 8 } }, '本页目录'),
        ...toc.map((t, i) => h('div', {
          key: i, className: 'pa-toc-link' + (activeTocId === t.id ? ' pa-toc-link-active' : ''),
          style: { paddingLeft: t.level === 3 ? 16 : 6 },
          title: t.text, 'data-toc-id': t.id,
          onClick: () => {
            setActiveTocId(t.id);
            const el = typeof document !== 'undefined' ? document.getElementById(t.id) : null;
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          },
        }, t.text))
      ) : null
    );
  };

  const rootDisplay = root || data?.root || '';
  const chCount = changes?.stale ? (changes.addedCount + changes.modifiedCount + changes.removedCount) : 0;
  const job = data?.job;
  const jobStartedMs = job?.startedAt ? Date.parse(job.startedAt) : NaN;
  const elapsedSec = isRunning && Number.isFinite(jobStartedMs) ? Math.max(0, Math.floor((nowMs - jobStartedMs) / 1000)) : 0;
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || '');

  return h('div', { className: 'pa-root' },
    h('div', { className: 'pa-topbar' },
      h('div', { className: 'pa-brand' },
        h('img', { src: KORDVANE_ICON_URI, width: 22, height: 22, alt: '', draggable: false, style: { display: 'block', borderRadius: 5 } }),
        h('span', null, 'Kordvane 项目知识库')
      ),
      data?.hasWiki ? h('span', { className: 'pa-badge pa-badge-brand' }, data.atlas?.mode === 'ai' ? 'AI 深度百科' : '结构化百科') : null,
      data?.meta?.stats ? h('span', { className: 'pa-badge', title: `共 ${data.meta.stats.loc} 行代码` }, `${data.meta.stats.modules} 模块 · ${data.meta.stats.files} 文件`) : null,

      h('div', { className: 'pa-search-wrap', role: 'search' },
        h('input', {
          ref: searchInputRef, className: 'pa-input pa-search-input', style: { width: '100%' },
          placeholder: data?.hasWiki ? `搜索类、字段、接口、页面正文或任意代码…（${isMac ? '⌘K' : 'Ctrl K'}）` : '生成 Wiki 后可全文检索',
          'aria-label': '搜索知识库',
          disabled: !data?.hasWiki,
          value: searchQ,
          onKeyDown: (e) => {
            if (e.key === 'Escape') { e.preventDefault(); clearSearch(); return; }
            if (!searchQ.trim()) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setSearchIndex((i) => Math.min(Math.max(0, searchItems.length - 1), i + 1)); return; }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSearchIndex((i) => Math.max(0, i - 1)); return; }
            if (e.key === 'Enter') { e.preventDefault(); const item = searchItems[searchIndex] || searchItems[0]; if (item) openSearchItem(item); }
          },
          onChange: (e) => { setSearchQ(e.target.value); setSearchIndex(0); },
        }),
        searchQ
          ? h('button', {
            type: 'button', className: 'pa-search-clear', title: '清空搜索 (Esc)', 'aria-label': '清空搜索',
            onClick: () => { clearSearch(); if (searchInputRef.current) searchInputRef.current.focus(); },
          }, '×')
          : (data?.hasWiki ? h('span', { className: 'pa-kbd', 'aria-hidden': true }, isMac ? '⌘K' : 'Ctrl K') : null)
      ),

      h('div', { style: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
        h('button', {
          className: 'pa-btn',
          title: rootDisplay ? `${rootDisplay}（点击切换项目、新建或导入知识库）` : '选择项目与知识库',
          onClick: () => openHub('switch'),
          style: { maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis', display: 'inline-block' },
        }, `${rootDisplay ? shortRootLabel(rootDisplay) : '选择项目'} ▾`),

        h('select', { className: 'pa-select', value: lang, onChange: (e) => { setLang(e.target.value); lsSet(LS_LANG_KEY, e.target.value); }, title: 'Wiki 输出语言' },
          h('option', { value: 'zh' }, '简体中文'),
          h('option', { value: 'en' }, 'English')
        ),
        h('select', { className: 'pa-select', value: mode, onChange: (e) => { setMode(e.target.value); lsSet(LS_MODE_KEY, e.target.value); }, title: '静态分析零 Token 秒级完成；AI 深度撰写将调用你已配置的模型补充深度架构与模块洞察' },
          h('option', { value: 'static' }, '静态极速模式'),
          h('option', { value: 'ai' }, 'AI 深度模式')
        ),
        h('button', { className: 'pa-btn', onClick: () => setBuildMenuOpen((v) => !v), title: '高级生成选项与模型参数设置' }, '高级选项'),

        !data?.hasWiki
          ? h('button', { className: 'pa-btn pa-btn-primary', disabled: isRunning, onClick: () => doBuild({ incremental: false, force: false }) }, '生成知识库')
          : h('div', { style: { display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' } },
              chCount > 0 ? h('span', { className: 'pa-badge pa-badge-warn', title: `新增 ${changes.addedCount}，修改 ${changes.modifiedCount}，删除 ${changes.removedCount}` }, `+${changes.addedCount} ~${changes.modifiedCount} -${changes.removedCount}`) : null,
              mode === 'ai'
                ? h('button', { className: 'pa-btn pa-btn-primary', disabled: isRunning, onClick: () => doBuild({ mode: 'ai', incremental: true }), title: '只为变更模块及尚未 AI 深化的页面生成深度解析，节省 Token' }, chCount > 0 ? 'AI 增量深化' : 'AI 深度补强')
                : h('button', { className: 'pa-btn pa-btn-primary', disabled: isRunning, onClick: () => doBuild({ mode: 'static', incremental: true }), title: '零 Token 静态增量更新，手动修改的页面不受影响' }, chCount > 0 ? '增量更新' : '增量同步'),
              h('button', {
                className: 'pa-btn', disabled: isRunning,
                onClick: () => {
                  if (mode === 'ai' && typeof window !== 'undefined' && !window.confirm('AI 全量重建会调用模型重新生成全部模块的深度解析（消耗 Token），确定继续？')) return;
                  doBuild({ incremental: false, force: false });
                },
                title: mode === 'ai' ? '全量重新扫描并用 AI 深度生成（消耗 Token）' : '重新扫描并生成全部文档（零 Token，仍保护手动修改页面）',
              }, mode === 'ai' ? 'AI 全量重建' : '全量重建')
            )
      )
    ),

    // Advanced options popover bar
    buildMenuOpen ? h('div', { style: { padding: '12px 16px', background: 'var(--dsw-alias-bg-layer-1)', borderBottom: '1px solid var(--dsw-alias-border-l1)', display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0 } },
      h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 } },
        h('span', { style: { fontWeight: 600 } }, 'AI 深度撰写设置：'),
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 6 } }, '最多深化模块数',
          h('input', { className: 'pa-input', style: { width: 70 }, placeholder: '默认30', value: aiMaxModules, onChange: (e) => setAiMaxModules(e.target.value.replace(/\D/g, '')) })),
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 6 } }, 'Provider(可空)',
          h('input', { className: 'pa-input', style: { width: 130 }, placeholder: '默认跟随当前模型', value: aiProvider, onChange: (e) => setAiProvider(e.target.value) })),
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 6 } }, 'Model(可空)',
          h('input', { className: 'pa-input', style: { width: 170 }, placeholder: '默认跟随当前模型', value: aiModel, onChange: (e) => setAiModel(e.target.value) })),
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' } },
          h('input', { type: 'checkbox', checked: forceBuild, onChange: (e) => setForceBuild(e.target.checked) }), '覆盖手动修改过的页面')
      ),
      h('div', { style: { display: 'flex', gap: 10, alignItems: 'center' } },
        h('input', { className: 'pa-input', style: { flex: 1 }, placeholder: '给 AI 的引导语（例如：重点解释支付与风控模块；术语保持英文；团队规范偏向函数式）', value: instructions, onChange: (e) => setInstructions(e.target.value) }),
        h('button', { className: 'pa-btn', onClick: doCheckChanges }, '立即检测代码变更'),
        h('button', { className: 'pa-btn pa-btn-primary', disabled: isRunning, onClick: () => doBuild({ mode: 'ai', incremental: true }) }, '用 AI 深度补强/续写')
      ),
      h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)' } },
        `说明：静态模式零 Token 消耗，几秒内完成；AI 模式会先秒级生成完整结构化 Wiki，再在后台并发撰写深度内容。默认复用 DSH 当前模型（${data?.llmModel || '未检测到，可手动填写'}），无需额外付费订阅。你也可以直接修改仓库内 ${data?.outputDir || '.kordvane'}/kordvane.yaml 引导生成。`)
    ) : null,

    // Progress banner
    isRunning ? h('div', { className: 'pa-progress-wrap' },
      h('div', { className: 'pa-progress-meta', style: { gap: 10 } },
        h('span', { className: 'pa-badge pa-badge-brand' }, `${job.progress}%`),
        h('span', { style: { fontWeight: 600 } }, PHASE_LABELS[job.phase] || job.phase),
        job.total > 0 ? h('span', { className: 'pa-badge' }, `${job.completed}/${job.total}`) : null,
        h('span', { className: 'pa-badge', title: '本次生成已用时' }, `已用时 ${formatElapsed(elapsedSec)}`),
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)', flex: 1, minWidth: 80, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, job.currentItem || ''),
        h('button', { type: 'button', className: 'pa-btn', style: { padding: '1px 8px' }, onClick: doCancel, title: job.phase === 'ai' ? '取消 AI 深度撰写（会保留已生成内容）' : '取消生成任务' }, '取消')
      ),
      h('div', { className: 'pa-progress-bar' }, h('div', { className: 'pa-progress-fill', style: { width: `${job.progress}%` } }))
    ) : null,

    // Non-running error / warning notice
    !isRunning && job?.error ? h('div', { style: { padding: '6px 16px', background: 'var(--pa-blue-soft)', fontSize: 12, color: 'var(--pa-blue)', borderBottom: '1px solid var(--pa-blue-border)' } }, `提示：${job.error}`) : null,

    // Main Tabs
    data?.hasWiki ? h('div', { className: 'pa-tabs' },
      h('button', { className: 'pa-tab' + (tab === 'wiki' && !searching ? ' pa-tab-active' : ''), onClick: () => { clearSearch(); setTab('wiki'); } }, `知识库（${pages.length} 页）`),
      h('button', { className: 'pa-tab' + (tab === 'graph' && !searching ? ' pa-tab-active' : ''), onClick: () => { clearSearch(); setTab('graph'); } }, '代码导航地图'),
      h('button', { className: 'pa-tab' + (tab === 'cards' && !searching ? ' pa-tab-active' : ''), onClick: () => { clearSearch(); setTab('cards'); } }, '知识卡片'),
      h('div', { style: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, paddingRight: 6, fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)' } },
        changes && !changes.stale ? h('span', { className: 'pa-badge pa-badge-ok' }, '与代码同步') : null,
        data.meta?.git?.branch ? h('span', null, `Git: ${data.meta.git.branch}`) : null,
        h('button', { className: 'pa-btn pa-btn-ghost', style: { fontSize: 11.5, padding: '2px 6px' }, onClick: async () => {
          const wikiPath = `${rootDisplay}/${data.outputDir || '.kordvane'}/wiki`;
          const ok = await copyText(wikiPath);
          showToast(ok ? 'Wiki 目录路径已复制，可在 Git 中提交共享' : `复制失败，路径：${wikiPath}`);
        } }, 'Wiki 已存于仓库 .kordvane')
      )
    ) : null,

    // Content body
    loading ? h('div', { className: 'pa-empty' }, '正在连接 Kordvane Host 服务…') :
    loadErr ? h('div', { className: 'pa-empty' },
      h('div', { style: { color: 'var(--dsw-alias-state-error-primary)', maxWidth: 640, lineHeight: 1.7 } }, '连接失败：', loadErr),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 14 } },
        h('button', { className: 'pa-btn pa-btn-primary', onClick: () => openHub('switch') }, '切换项目 / 导入知识库'),
        h('button', { className: 'pa-btn', onClick: () => { try { window.location.reload(); } catch { /* ignore */ } } }, '刷新页面')
      )
    ) :
    !data?.hasWiki ? h('div', { className: 'pa-empty' },
      h('img', { src: KORDVANE_ICON_URI, width: 54, height: 54, alt: '', draggable: false, style: { display: 'block', marginBottom: 12, borderRadius: 12 } }),
      h('h2', { style: { margin: '0 0 10px', color: 'var(--dsw-alias-label-primary)', fontSize: 20 } }, '为当前项目构建 Kordvane 知识库'),
      h('p', { style: { maxWidth: 580, lineHeight: 1.8, margin: '0 0 18px', whiteSpace: 'pre-line' } },
        `目标目录：${rootDisplay || '（点击右上角切换目录）'}\n自动生成项目架构、模块深挖、API 手册、数据模型、核心业务流程时序图、代码规约与技术栈知识卡片，并保存在仓库内 .kordvane/ 目录供团队共享，同时让 AI 编码智能体通过 kordvane 工具随时调用。`
      ),
      h('div', { style: { display: 'flex', gap: 10 } },
        h('button', { className: 'pa-btn pa-btn-primary', style: { padding: '8px 20px', fontSize: 14 }, disabled: isRunning, onClick: () => doBuild({ mode: 'static', incremental: false }) }, '秒级静态生成（推荐先试）'),
        h('button', { className: 'pa-btn', style: { padding: '8px 16px' }, disabled: isRunning, onClick: () => doBuild({ mode: 'ai', incremental: false }) }, 'AI 深度生成知识库')
      ),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 12 } },
        h('button', { className: 'pa-btn', onClick: () => openHub('switch') }, '打开其他项目'),
        h('button', { className: 'pa-btn', onClick: () => openHub('create') }, '新建到其他目录'),
        h('button', { className: 'pa-btn', onClick: () => openHub('import') }, '导入已有知识库')
      ),
      h('p', { style: { marginTop: 18, fontSize: 12, maxWidth: 560, lineHeight: 1.7 } },
        '小提示：静态模式不消耗任何 Token、几秒内出结果；想要更深入的业务洞察与流程图时，再切换顶部「AI 深度模式」增量补强即可（只处理变更或尚未深化的模块）。'
      )
    ) :
    searching ? h(SearchResultsView, {
      query: searchQ.trim(), items: searchItems, loading: searchLoading, error: searchErr,
      searchIndex, onSelect: openSearchItem, onHover: setSearchIndex, onBack: clearSearch,
    }) :
    tab === 'wiki' ? h('div', { className: 'pa-body' }, renderSidebar(), renderArticle()) :
    tab === 'graph' ? h(GraphView, { atlas: data.atlas, root: root || data.root, rpcCall: rpc, onOpenFile: openFile, onOpenPage: openModuleWiki, showToast }) :
    h(CardsView, { atlas: data.atlas, root: root || data.root, rpcCall: rpc, onOpenFile: openFile, showToast }),

    hubOpen ? h(ProjectHubModal, {
      currentRoot: rootDisplay,
      suggestedRoots: data?.suggestedRoots || [],
      recentRoots,
      initialTab: hubTab,
      defaultMode: mode,
      onClose: () => setHubOpen(false),
      onOpenRoot: async (r) => { const res = await switchRoot(r); if (res.ok) { setHubOpen(false); showToast(`已切换项目：${shortRootLabel(res.root)}`); } return res; },
      onCreate: async (opts) => { const res = await createKnowledgeBase(opts); if (res.ok) { setHubOpen(false); showToast('已开始生成知识库'); } return res; },
      onImport: async (opts) => { const res = await importKnowledgeBase(opts); if (res.ok) { setHubOpen(false); showToast(res.message || '导入完成'); } return res; },
    }) : null,
    modalTarget ? h(CodeViewerModal, { target: modalTarget, root: root || data?.root, rpcCall: rpc, onClose: () => setModalTarget(null) }) : null,
    toast ? h('div', { className: 'pa-toast' }, toast) : null
  );
}

function apply(ctx) {
  const styles = createStylesCleaner(typeof document !== 'undefined' ? document : { createElement: () => ({}), head: null, documentElement: null });
  ctx.effect(() => {
    styles.mount();
    return () => styles.unmount();
  }, 'kordvane: panel styles');

  const rpcCall = async (method, payload) => {
    const conn = ctx.get('connection') || ctx.connection;
    if (!conn || !conn.rpc) throw new Error('Connection 服务未就绪，请稍后重试或刷新页面');
    const res = await conn.rpc.call('/kordvane', method, payload || {});
    if (!res || !res.ok) throw new Error(res?.error?.message || '请求失败');
    return res.value;
  };

  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: 'kordvane',
    order: 40,
    label: () => 'Kordvane',
  }, PanelIcon));

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: 'kordvane',
  }, function PanelComponent() {
    return h(KordvaneErrorBoundary, null, h(MainPanel, { rpc: rpcCall }));
  }));
}

// Never let a rendering exception blank the whole panel: show a recoverable diagnostic instead.
class KordvaneErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    try { console.error('kordvane panel render error:', error, info); } catch { /* ignore */ }
  }
  render() {
    if (!this.state.error) return this.props.children;
    const err = this.state.error;
    const msg = String((err && err.stack) || err || 'unknown error');
    return h('div', { className: 'pa-root' },
      h('div', { className: 'pa-empty', style: { alignItems: 'stretch', textAlign: 'left', maxWidth: 860, margin: '0 auto' } },
        h('h2', { style: { fontSize: 18 } }, 'Kordvane 面板渲染出错（已保护，不再白屏）'),
        h('pre', { style: { maxHeight: '45vh', overflow: 'auto', padding: 12, borderRadius: 8, background: 'var(--dsw-alias-bg-layer-1)', fontSize: 11.5, lineHeight: 1.6, whiteSpace: 'pre-wrap' } }, msg),
        h('div', { style: { display: 'flex', gap: 8, marginTop: 12 } },
          h('button', { className: 'pa-btn pa-btn-primary', onClick: () => this.setState({ error: null }) }, '重试渲染'),
          h('button', { className: 'pa-btn', onClick: () => { try { window.location.reload(); } catch { /* ignore */ } } }, '刷新页面')
        )
      )
    );
  }
}
