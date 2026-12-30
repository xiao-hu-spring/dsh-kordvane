// Graph / navigation map view and Knowledge Cards view.

function GraphView({ atlas, root, rpcCall, onOpenFile, onOpenPage, showToast }) {
  const [gTab, setGTab] = useState('deps');
  return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
    h('div', { className: 'pa-graph-toolbar' },
      h('button', { className: 'pa-pill' + (gTab === 'deps' ? ' pa-pill-active' : ''), onClick: () => setGTab('deps') }, '模块依赖图谱'),
      h('button', { className: 'pa-pill' + (gTab === 'map' ? ' pa-pill-active' : ''), onClick: () => setGTab('map') }, '入口与枢纽地图'),
      h('button', { className: 'pa-pill' + (gTab === 'flows' ? ' pa-pill-active' : ''), onClick: () => setGTab('flows') }, `业务流程（${(atlas.workflows || []).length}）`),
      (atlas.cycles || []).length ? h('span', { className: 'pa-badge pa-badge-warn', style: { marginLeft: 8 } }, `${atlas.cycles.length} 组模块循环依赖`) : h('span', { className: 'pa-badge pa-badge-ok', style: { marginLeft: 8 } }, '无跨模块循环依赖')
    ),
    gTab === 'deps'
      ? h(ModuleDepGraph, { atlas, root, rpcCall, onOpenFile, onOpenPage, showToast })
      : gTab === 'map'
        ? h(NavigationMapData, { atlas, onOpenFile, onOpenPage })
        : h(WorkflowsView, { atlas, onOpenFile, showToast })
  );
}

function ModuleDepGraph({ atlas, root, rpcCall, onOpenFile, onOpenPage, showToast }) {
  const [hideMinor, setHideMinor] = useState(true);
  const [hoverId, setHoverId] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [view, setView] = useState({ x: 24, y: 24, k: 1 });
  const [wrapSize, setWrapSize] = useState({ w: 1000, h: 650 });
  const wrapRef = useRef(null);
  const dragRef = useRef(null);

  const laneOf = (m) => {
    const key = `${m.id} ${m.title || ''}`;
    if (m.role === 'domain' || /backend|java:/.test(key)) return 'backend';
    if (/frontend|apps|views|store|component|details|api|ui-kit|shadcn|effects|packages|web\//.test(key)) return 'frontend';
    return 'support';
  };
  const isPeripheral = (m) => ['docs', 'test', 'script', 'infra', 'config', 'type', 'root'].includes(m.role)
    || /frontend\/packages|ui-kit|shadcn|common-ui|packages-|internal-|\.github|\.vscode|\.tmp|effects-/.test(`${m.id} ${m.title || ''}`);
  const displayName = (m) => {
    let t = String(m.title || m.shortName || m.id);
    if (t.includes('（')) t = t.split('（')[0].replace(/^后端\s*·\s*/, '').trim();
    else if (t.includes(' · ')) t = t.split(' · ').slice(1).join(' · ');
    return t.replace(/^frontend\//, '').replace(/\/src\/.*$/, '');
  };

  const allModules = useMemo(() => {
    const mods = atlas.modules || [];
    if (!hideMinor) return mods;
    const core = mods.filter((m) => !isPeripheral(m));
    return core.length ? core : mods;
  }, [atlas.modules, hideMinor]);
  const byId = useMemo(() => new Map((atlas.modules || []).map((m) => [m.id, m])), [atlas.modules]);

  const layout = useMemo(() => {
    const mods = [...allModules];
    const ids = new Set(mods.map((m) => m.id));
    const W = 196, H = 58, colGap = 54, rowGap = 22, padX = 24, topPad = 56, maxRowsPerCol = 10;
    const lanesDef = [
      { id: 'backend', label: '后端业务领域', color: '#4176e6' },
      { id: 'frontend', label: '前端应用', color: '#7aaaff' },
      { id: 'support', label: '支撑 / 公共', color: '#94a3b8' },
    ];
    const pos = new Map();
    const laneBoxes = [];
    let cursorX = padX;
    let maxUsedRows = 1;
    for (const lane of lanesDef) {
      const laneMods = mods.filter((m) => laneOf(m) === lane.id)
        .sort((a, b) => ((b.dependents?.length || 0) - (a.dependents?.length || 0)) || ((b.layer || 0) - (a.layer || 0)) || String(a.title).localeCompare(String(b.title)));
      if (!laneMods.length) continue;
      const cols = Math.max(1, Math.ceil(laneMods.length / maxRowsPerCol));
      const nodeStartX = cursorX + 12;
      laneMods.forEach((m, idx) => {
        const col = Math.floor(idx / maxRowsPerCol), row = idx % maxRowsPerCol;
        pos.set(m.id, { x: nodeStartX + col * (W + colGap), y: topPad + row * (H + rowGap), w: W, h: H, m });
      });
      const usedRows = Math.min(maxRowsPerCol, laneMods.length);
      maxUsedRows = Math.max(maxUsedRows, usedRows);
      const laneW = cols * W + (cols - 1) * colGap + 24;
      const laneH = 36 + usedRows * (H + rowGap);
      laneBoxes.push({ ...lane, x: cursorX, y: 10, w: laneW, h: laneH, count: laneMods.length });
      cursorX += laneW + 26;
    }
    const edges = (atlas.edges || []).filter((e) => ids.has(e.from) && ids.has(e.to)).slice(0, 600);
    const width = Math.max(760, cursorX + padX);
    const height = Math.max(420, topPad + maxUsedRows * (H + rowGap) + 26);
    return { pos, edges, width, height, laneBoxes };
  }, [allModules, atlas.edges]);

  const fitView = useCallback(() => {
    const availW = Math.max(280, wrapSize.w - 40), availH = Math.max(220, wrapSize.h - 40);
    const k = Math.min(1.1, Math.max(0.12, Math.min(availW / layout.width, availH / layout.height)));
    setView({ x: Math.max(10, (wrapSize.w - layout.width * k) / 2), y: Math.max(10, (wrapSize.h - layout.height * k) / 2), k: Number(k.toFixed(3)) });
  }, [layout.width, layout.height, wrapSize.w, wrapSize.h]);

  // Observe container resize & attach non-passive wheel handler for zooming
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const updateSize = () => setWrapSize({ w: el.clientWidth || 1000, h: el.clientHeight || 650 });
    updateSize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
    if (ro) ro.observe(el);
    const onWheel = (e) => {
      e.preventDefault();
      setView((v) => {
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        const nk = Math.min(2.5, Math.max(0.12, v.k * factor));
        const rect = el.getBoundingClientRect();
        const mx = e.clientX - rect.left, my = e.clientY - rect.top;
        const nx = mx - ((mx - v.x) / v.k) * nk;
        const ny = my - ((my - v.y) / v.k) * nk;
        return { x: nx, y: ny, k: nk };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { if (ro) ro.disconnect(); el.removeEventListener('wheel', onWheel); };
  }, []);

  // Fit all lanes into view whenever the visible module set or layout changes
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const t = setTimeout(() => {
      const w = el.clientWidth || 1000, h = el.clientHeight || 650;
      const k = Math.min(1.1, Math.max(0.12, Math.min((w - 40) / layout.width, (h - 40) / layout.height)));
      setView({ x: Math.max(10, (w - layout.width * k) / 2), y: Math.max(10, (h - layout.height * k) / 2), k: Number(k.toFixed(3)) });
    }, 60);
    return () => clearTimeout(t);
  }, [layout.width, layout.height, hideMinor]);

  const neighbors = useMemo(() => {
    if (!hoverId && !selectedId) return null;
    const focus = hoverId || selectedId;
    const out = new Set([focus]), inc = new Set();
    for (const e of (atlas.edges || [])) {
      if (e.from === focus) out.add(e.to);
      if (e.to === focus) inc.add(e.from);
    }
    return { out, inc, focus };
  }, [hoverId, selectedId, atlas.edges]);

  const onBgPointerDown = (e) => {
    if (e.button !== 0) return;
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const onPointerMove = (e) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.sx, dy = e.clientY - dragRef.current.sy;
    setView((v) => ({ ...v, x: dragRef.current.ox + dx, y: dragRef.current.oy + dy }));
  };
  const onPointerUp = () => { dragRef.current = null; };
  const selMod = selectedId ? byId.get(selectedId) : null;
  const copyModuleCtx = async (m) => {
    try {
      const res = await rpcCall('moduleContext', { root, moduleId: m.id });
      const ok = await copyText(res.text || m.summary);
      showToast(ok ? '已复制模块上下文，可直接粘贴给编码 AI' : '复制失败，请检查剪贴板权限');
    } catch (e) {
      showToast('获取模块上下文失败：' + (e.message || e));
    }
  };

  return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', borderBottom: '1px solid var(--dsw-alias-border-l1)', flexWrap: 'wrap', fontSize: 11.5 } },
      h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', color: 'var(--dsw-alias-label-secondary)' } },
        h('input', { type: 'checkbox', checked: hideMinor, onChange: (e) => { setHideMinor(e.target.checked); setSelectedId(null); } }), '仅显示核心模块（隐藏 UI 库 / 配置 / 测试）'
      ),
      h('div', { style: { display: 'flex', gap: 10, flexWrap: 'wrap', marginLeft: 6 } },
        ...layout.laneBoxes.map((l) => h('span', { key: l.id, style: { display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--dsw-alias-label-secondary)' } },
          h('span', { className: 'pa-dot', style: { background: l.color } }), `${l.label} ${l.count}`))
      ),
      h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 5, alignItems: 'center' } },
        h('button', { className: 'pa-btn', style: { padding: '2px 8px' }, onClick: () => setView((v) => ({ ...v, k: Math.min(2.5, v.k * 1.2) })) }, '＋'),
        h('button', { className: 'pa-btn', style: { padding: '2px 8px' }, onClick: () => setView((v) => ({ ...v, k: Math.max(0.12, v.k * 0.83) })) }, '－'),
        h('button', { className: 'pa-btn', style: { padding: '2px 8px' }, onClick: fitView }, '适应屏幕'),
        h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', marginLeft: 6 } }, `缩放 ${Math.round(view.k * 100)}% · 滚轮缩放 / 拖拽平移 / 点击节点`)
      )
    ),
    h('div', { style: { flex: 1, display: 'flex', minHeight: 0 } },
      h('div', {
        ref: wrapRef, onPointerDown: onBgPointerDown, onPointerMove, onPointerUp,
        style: { flex: 1, overflow: 'hidden', position: 'relative', cursor: dragRef.current ? 'grabbing' : 'grab', background: 'var(--dsw-alias-bg-base)', touchAction: 'none' },
      },
        h('svg', { width: '100%', height: '100%', style: { display: 'block' } },
          h('defs', null, h('marker', { id: 'pa-g-arr', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6', markerHeight: '6', orient: 'auto' },
            h('path', { d: 'M 0 1.5 L 9 5 L 0 8.5 z', fill: 'var(--dsw-alias-label-secondary, #64748b)' })),
          h('marker', { id: 'pa-g-arr-hi', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto' },
            h('path', { d: 'M 0 1.5 L 9 5 L 0 8.5 z', fill: 'var(--dsw-alias-link, #4176e6)' }))),
          h('g', { transform: `translate(${view.x}, ${view.y}) scale(${view.k})` },
            ...layout.laneBoxes.map((l) => h('g', { key: 'lane-' + l.id },
              h('rect', { x: l.x, y: l.y, width: l.w, height: l.h, rx: 12, fill: l.color, fillOpacity: 0.035, stroke: l.color, strokeOpacity: 0.22, strokeDasharray: '5,4' }),
              h('text', { x: l.x + 12, y: l.y + 22, fontSize: 12, fontWeight: 650, fill: l.color, style: { fontFamily: 'inherit' } }, `${l.label}（${l.count}）`)
            )),
            layout.edges.map((e, i) => {
              const a = layout.pos.get(e.from), b = layout.pos.get(e.to);
              if (!a || !b) return null;
              const isHi = neighbors && (e.from === neighbors.focus || e.to === neighbors.focus);
              const dim = neighbors && !isHi;
              const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x - 4, y2 = b.y + b.h / 2;
              const dx = Math.max(30, Math.abs(x2 - x1) * 0.5);
              return h('path', {
                key: i,
                d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
                fill: 'none',
                stroke: isHi ? 'var(--dsw-alias-link, #4176e6)' : e.crossStack ? '#7aaaff' : 'var(--dsw-alias-label-secondary, #94a3b8)',
                strokeOpacity: isHi ? 0.95 : dim ? 0.06 : e.crossStack ? 0.35 : 0.24,
                strokeWidth: isHi ? Math.min(4, 1.5 + Math.log2(1 + e.weight) * 0.4) : 1.05,
                markerEnd: isHi ? 'url(#pa-g-arr-hi)' : 'url(#pa-g-arr)',
              });
            }),
            ...[...layout.pos.values()].map((p) => {
              const m = p.m;
              const isSelected = selectedId === m.id;
              const isNeighbor = neighbors && (neighbors.out.has(m.id) || neighbors.inc.has(m.id));
              const dim = neighbors && !isNeighbor;
              const color = roleColor(m.role);
              return h('g', {
                key: m.id, transform: `translate(${p.x}, ${p.y})`,
                style: { cursor: 'pointer', opacity: dim ? 0.28 : 1 },
                onMouseEnter: () => setHoverId(m.id), onMouseLeave: () => setHoverId(null),
                onPointerDown: (e) => e.stopPropagation(),
                onClick: (e) => { e.stopPropagation(); setSelectedId(m.id === selectedId ? null : m.id); },
              },
                h('rect', {
                  width: p.w, height: p.h, rx: 9,
                  fill: 'var(--dsw-alias-bg-layer-1, #fff)',
                  stroke: isSelected ? 'var(--dsw-alias-link, #4176e6)' : color,
                  strokeWidth: isSelected ? 2.5 : 1.4, strokeOpacity: isSelected ? 1 : 0.75,
                }),
                h('rect', { width: 5, height: p.h - 16, x: 8, y: 8, rx: 2.5, fill: color }),
                h('foreignObject', { x: 18, y: 5, width: p.w - 24, height: p.h - 8 },
                  h('div', { xmlns: 'http://www.w3.org/1999/xhtml', style: { fontFamily: 'inherit', fontSize: '11.5px', lineHeight: '15px', color: 'var(--dsw-alias-label-primary)' } },
                    h('div', { style: { fontWeight: 600, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } }, displayName(m)),
                    h('div', { style: { fontSize: '10.5px', color: 'var(--dsw-alias-label-secondary)', marginTop: '2px' } }, `${m.roleLabel} · ${m.fileCount}f`)))
              );
            })
          )
        )
      ),
      selMod ? h('div', { style: { width: 310, flexShrink: 0, borderLeft: '1px solid var(--dsw-alias-border-l1)', overflowY: 'auto', padding: 14, background: 'var(--dsw-alias-bg-layer-1)' } },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 } },
          h('div', { style: { fontWeight: 650, fontSize: 14 } }, selMod.title),
          h('button', { className: 'pa-btn pa-btn-ghost', style: { padding: '0 6px' }, onClick: () => setSelectedId(null) }, '×')
        ),
        h('div', { style: { marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' } },
          h('span', { className: 'pa-badge', style: { background: roleColor(selMod.role) + '22', color: roleColor(selMod.role) } }, selMod.roleLabel),
          h('span', { className: 'pa-badge' }, `${selMod.fileCount} 文件 · ${selMod.loc} 行`),
          h('span', { className: 'pa-badge' }, `内聚度 ${Math.round(selMod.cohesion * 100)}%`)
        ),
        h('p', { style: { fontSize: 12, lineHeight: 1.7, margin: '10px 0' } }, selMod.summary),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 } },
          h('button', { className: 'pa-btn pa-btn-primary', onClick: () => onOpenPage(`modules/${selMod.id}`) }, '阅读模块 Wiki'),
          h('button', { className: 'pa-btn', onClick: () => copyModuleCtx(selMod) }, '复制模块上下文给 AI')
        ),
        h('div', { className: 'pa-group-label' }, '核心文件（点击看源码）'),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 10 } },
          ...(selMod.keyFiles || []).map((f) => h('button', { key: f, className: 'pa-page-item', style: { fontSize: 11.5, fontFamily: 'ui-monospace, monospace' }, onClick: () => onOpenFile(f, 1) }, f))
        ),
        selMod.dependencies.length ? h('div', { style: { marginTop: 8 } },
          h('div', { className: 'pa-group-label' }, `下游依赖（${selMod.dependencies.length}）`),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5 } }, ...selMod.dependencies.slice(0, 16).map((id) => {
            const t = byId.get(id);
            return t ? h('button', { key: id, className: 'pa-pill', onClick: () => setSelectedId(id) }, displayName(t)) : null;
          }))
        ) : null,
        selMod.dependents.length ? h('div', { style: { marginTop: 8 } },
          h('div', { className: 'pa-group-label' }, `上游调用方 / 影响面（${selMod.dependents.length}）`),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5 } }, ...selMod.dependents.slice(0, 16).map((id) => {
            const t = byId.get(id);
            return t ? h('button', { key: id, className: 'pa-pill', onClick: () => setSelectedId(id) }, displayName(t)) : null;
          }))
        ) : null
      ) : null
    )
  );
}

function NavigationMapData({ atlas, onOpenFile, onOpenPage }) {
  const byId = new Map((atlas.modules || []).map((m) => [m.id, m]));
  const entryPoints = atlas.entryPoints || [];
  const hubFiles = atlas.topHubFiles || [];
  const tdStyle = { padding: '7px 10px', borderBottom: '1px solid var(--dsw-alias-border-l1)', verticalAlign: 'middle' };
  return h('div', { style: { flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 18 } },
    h('div', { className: 'pa-card' },
      h('div', { style: { fontWeight: 650, fontSize: 14, marginBottom: 10 } }, '关键入口文件（AI 接手项目的起点）'),
      entryPoints.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 8, alignItems: 'stretch' } },
        ...entryPoints.map((e) => h('div', { key: e.file, style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 5, minWidth: 0, padding: '7px 10px', borderRadius: 7, background: 'var(--dsw-alias-bg-base)', border: '1px solid var(--dsw-alias-border-l1)' } },
          h('button', {
            type: 'button', className: 'pa-cite', title: '查看源码 ' + e.file,
            style: { display: 'block', width: '100%', minWidth: 0, boxSizing: 'border-box', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', wordBreak: 'normal', border: 'none', background: 'transparent', padding: 0, textAlign: 'left', lineHeight: '18px' },
            onClick: () => onOpenFile(e.file, 1),
          }, e.file),
          e.reason ? h('span', {
            className: 'pa-badge', title: e.reason,
            style: { display: 'block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', lineHeight: '18px' },
          }, e.reason) : null
        ))
      ) : h('div', { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: 12 } }, '暂无入口文件信息')
    ),
    h('div', { className: 'pa-card' },
      h('div', { style: { fontWeight: 650, fontSize: 14, marginBottom: 10 } }, '高被引枢纽文件 Top 30（改动影响面最大）'),
      hubFiles.length ? h('div', { className: 'pa-table-wrap', style: { margin: 0, overflowX: 'auto' } },
        h('table', { style: { width: '100%', minWidth: 760, tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: 12 } },
          h('colgroup', null,
            h('col', { style: { width: 'auto' } }),
            h('col', { style: { width: 84 } }),
            h('col', { style: { width: 76 } }),
            h('col', { style: { width: 76 } }),
            h('col', { style: { width: 190 } })
          ),
          h('thead', null, h('tr', null,
            ...[['文件'], ['被引用数'], ['依赖数'], ['行数'], ['所属模块']].map(([label]) => h('th', {
              key: label,
              style: { textAlign: 'left', fontWeight: 600, padding: '8px 10px', background: 'var(--dsw-alias-bg-layer-1)', borderBottom: '1px solid var(--dsw-alias-border-l1)', whiteSpace: 'nowrap' },
            }, label))
          )),
          h('tbody', null, ...hubFiles.map((f) => h('tr', { key: f.path },
            h('td', { style: { ...tdStyle, minWidth: 0, overflow: 'hidden' } },
              h('button', {
                type: 'button', className: 'pa-cite', title: '查看源码 ' + f.path,
                style: { display: 'block', width: '100%', minWidth: 0, boxSizing: 'border-box', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', wordBreak: 'normal', border: 'none', background: 'transparent', padding: 0, textAlign: 'left' },
                onClick: () => onOpenFile(f.path, 1),
              }, f.path)
            ),
            h('td', { style: tdStyle }, f.fanIn),
            h('td', { style: tdStyle }, f.fanOut),
            h('td', { style: tdStyle }, f.lines),
            h('td', { style: { ...tdStyle, minWidth: 0, overflow: 'hidden' } },
              f.moduleId && byId.get(f.moduleId)
                ? h('button', { className: 'pa-link', title: byId.get(f.moduleId).shortName, style: { display: 'block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }, onClick: () => onOpenPage(`modules/${f.moduleId}`) }, byId.get(f.moduleId).shortName)
                : '-'
            )
          )))
        )
      ) : h('div', { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: 12 } }, '暂无枢纽文件信息')
    )
  );
}

function WorkflowsView({ atlas, onOpenFile, showToast }) {
  return h('div', { style: { flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 } },
    (atlas.workflows || []).length ? atlas.workflows.map((w) => h('div', { className: 'pa-card', key: w.name },
      h('div', { style: { fontWeight: 650, fontSize: 14, marginBottom: 4 } }, w.name),
      h('div', { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: 12, marginBottom: 10 } }, w.summary),
      w.flowchart ? h('div', { style: { marginBottom: 10 } },
        h('div', { className: 'pa-group-label', style: { padding: '4px 0' } }, '执行流程图'),
        h(MermaidBoundary, { key: 'flow-' + w.name, code: w.flowchart, showToast })
      ) : null,
      (w.sequenceDiagram || w.mermaid) ? h('div', { style: { marginBottom: 10 } },
        h('div', { className: 'pa-group-label', style: { padding: '4px 0' } }, '调用时序图'),
        h(MermaidBoundary, { key: 'seq-' + w.name, code: w.sequenceDiagram || w.mermaid, showToast })
      ) : null,
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 } },
        ...w.steps.map((s, idx) => h('div', { key: idx, style: { display: 'flex', alignItems: 'center', gap: 6 } },
          idx > 0 ? h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, '→') : null,
          h('button', { className: 'pa-pill', title: `${s.file}:${s.line}`, onClick: () => onOpenFile(s.file, s.line) },
            h('span', { className: 'pa-badge' }, s.role), s.label)
        ))
      )
    )) : h('div', { className: 'pa-empty' }, h('p', null, '未识别到足够的成组 API 业务流程，请查看模块 Wiki 了解执行流程。'))
  );
}

function CardsView({ atlas, root, rpcCall, onOpenFile, showToast }) {
  const [typeFilter, setTypeFilter] = useState('all');
  const [q, setQ] = useState('');
  const [cards, setCards] = useState([]);
  const [expanded, setExpanded] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true); setLoadErr('');
    rpcCall('cards', { root, type: 'all', limit: 200 })
      .then((list) => { if (alive) { setCards(Array.isArray(list) ? list : []); setLoading(false); } })
      .catch((e) => { if (alive) { setCards(atlas.cards || []); setLoadErr((e && e.message) || String(e)); setLoading(false); } });
    return () => { alive = false; };
  }, [root, atlas.generatedAt]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return cards.filter((c) => {
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (!query) return true;
      return c.title.toLowerCase().includes(query) || (c.summary || '').toLowerCase().includes(query) || (c.points || []).some((p) => p.toLowerCase().includes(query));
    });
  }, [cards, typeFilter, q]);

  const copyPack = async () => {
    try {
      const r = await rpcCall('context', { root });
      const ok = await copyText(r.text || '');
      showToast(ok ? '已复制 AI 精简上下文包，可直接粘贴给编码 AI' : '复制失败，请检查剪贴板权限');
    } catch (e) {
      showToast('获取 AI 精简上下文失败：' + (e.message || e));
    }
  };
  const clearCardFilters = () => { setTypeFilter('all'); setQ(''); };

  const typeLabel = (t) => t === 'architecture' ? '架构设计' : t === 'spec' ? '代码规约' : '技术栈';
  const typeBadgeCls = (t) => t === 'architecture' ? 'pa-badge-brand' : t === 'spec' ? 'pa-badge-warn' : 'pa-badge-ok';

  return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
    h('div', { className: 'pa-graph-toolbar', style: { gap: 8 } },
      ...[['all', '全部'], ['architecture', '架构设计'], ['spec', '代码规约'], ['stack', '技术栈']].map(([id, label]) =>
        h('button', { key: id, className: 'pa-pill' + (typeFilter === id ? ' pa-pill-active' : ''), onClick: () => setTypeFilter(id) }, label)),
      h('input', { className: 'pa-input', placeholder: '搜索知识卡片…', value: q, spellCheck: false, autoCorrect: 'off', autoCapitalize: 'off', onChange: (e) => setQ(e.target.value), style: { marginLeft: 8, width: 200 } }),
      h('span', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)' } }, `${filtered.length} 张卡片`),
      h('div', { style: { marginLeft: 'auto' } },
        h('button', { className: 'pa-btn pa-btn-primary', onClick: copyPack }, '复制 AI 精简上下文')
      )
    ),
    h('div', { style: { flex: 1, overflowY: 'auto', padding: 18 } },
      loading ? h('div', { className: 'pa-search-empty', style: { padding: '24px 4px' } }, '正在加载知识卡片…') :
      loadErr && !cards.length ? h('div', { className: 'pa-search-empty', style: { padding: '24px 4px' } }, `加载知识卡片失败：${loadErr}`) :
      !cards.length ? h('div', { className: 'pa-empty' },
        h('div', { style: { maxWidth: 480, lineHeight: 1.8 } }, '当前知识库还没有知识卡片。点击「全量重建」或「增量更新」即可自动生成架构设计、代码规约与技术栈卡片。')
      ) :
      !filtered.length ? h('div', { className: 'pa-empty' },
        h('div', { style: { marginBottom: 12 } }, '没有符合当前筛选条件的知识卡片'),
        h('button', { className: 'pa-btn', onClick: clearCardFilters }, '清空筛选条件')
      ) :
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 14, alignItems: 'start' } },
        ...filtered.map((c) => {
          const isOpen = expanded[c.id] || c.points.length <= 5;
          return h('div', { key: c.id, className: 'pa-card' },
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 } },
              h('span', { className: `pa-badge ${typeBadgeCls(c.type)}` }, typeLabel(c.type)),
              h('button', {
                className: 'pa-btn pa-btn-ghost', style: { padding: '1px 6px', fontSize: 11 },
                onClick: async () => {
                  const ok = await copyText(`# ${c.title}\n${c.summary}\n${c.points.map((p) => '- ' + p).join('\n')}`);
                  showToast(ok ? '已复制卡片内容' : '复制失败，请检查剪贴板权限');
                },
              }, '复制')
            ),
            h('div', { style: { fontWeight: 650, fontSize: 13.5, marginBottom: 6, lineHeight: 1.4 } }, c.title),
            h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.65, marginBottom: 8 } }, c.summary),
            h('ul', { style: { margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.65 } },
              ...(isOpen ? c.points : c.points.slice(0, 3)).map((pt, i) => h('li', { key: i, style: { marginBottom: 4 } }, pt))
            ),
            c.points.length > 5 ? h('button', { className: 'pa-link', style: { fontSize: 12, marginTop: 6 }, onClick: () => setExpanded((s) => ({ ...s, [c.id]: !s[c.id] })) }, isOpen ? '收起' : `展开全部 ${c.points.length} 条要点`) : null,
            c.files && c.files.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 10 } },
              ...c.files.slice(0, 4).map((f) => h('button', { key: f, className: 'pa-cite', onClick: () => onOpenFile(f, 1) }, f.length > 38 ? '…' + f.slice(-35) : f))
            ) : null
          );
        })
      )
    )
  );
}
