// Offline Mermaid SVG renderer (flowchart/graph + sequenceDiagram) and safe React Markdown renderer.

const MERMAID_ARROW_DEF_ID = 'pa-mermaid-arrowhead';

function stripMmdLabel(s) {
  return String(s || '').trim().replace(/^["']|["']$/g, '').replace(/<br\s*\/?>/gi, ' | ').replace(/\\"/g, '"');
}

function parseMermaid(code) {
  const lines = String(code || '').split(/\r?\n/);
  const firstIdx = lines.findIndex((l) => l.trim() && !l.trim().startsWith('%%'));
  if (firstIdx < 0) return null;
  const header = lines[firstIdx].trim();
  const fm = header.match(/^(flowchart|graph)\s*(LR|RL|TB|BT|TD)?/i);
  if (fm) {
    const dir = (fm[2] || 'TB').toUpperCase();
    const nodes = new Map(); // id -> { id, label, sub }
    const edges = []; // { from, to, label }
    const subs = []; // { id, title }
    const subStack = [];
    const ensureNode = (id, label) => {
      if (!nodes.has(id)) nodes.set(id, { id, label: label || id, sub: subStack.length ? subStack[subStack.length - 1] : null });
      else if (label && nodes.get(id).label === id) nodes.get(id).label = label;
      if (subStack.length && !nodes.get(id).sub) nodes.get(id).sub = subStack[subStack.length - 1];
    };
    const nodeRe = /^([A-Za-z_][\w]*)\s*(?:\["([^"]*)"\]|\[([^\]]*)\]|\("([^"]*)"\)|\["([^"]*)"\])?/;
    for (let i = firstIdx + 1; i < lines.length; i++) {
      const raw = lines[i];
      const t = raw.trim();
      if (!t || t.startsWith('%%') || t.startsWith('classDef') || t.startsWith('class ') || t.startsWith('style ') || t.startsWith('linkStyle') || t.startsWith('click ')) continue;
      const sm = t.match(/^subgraph\s+(\w+)?\s*(?:\["([^"]*)"\]|\[([^\]]*)\])?/);
      if (sm) {
        const sid = sm[1] || `sg${subs.length + 1}`;
        const title = stripMmdLabel(sm[2] || sm[3] || sm[1] || '分组');
        subs.push({ id: sid, title });
        subStack.push(sid);
        continue;
      }
      if (/^end\b/i.test(t)) { subStack.pop(); continue; }
      if (!t.includes('-->') && !t.includes('-.->') && !t.includes('---') && !t.includes('==>')) {
        const nm = t.match(nodeRe);
        if (nm) ensureNode(nm[1], stripMmdLabel(nm[2] || nm[3] || nm[4] || nm[5] || nm[1]));
        continue;
      }
      // Edge chain line: split by arrows with optional labels
      const labels = [];
      for (const lm of t.matchAll(/-->\|([^|]*)\||-\.->\|([^|]*)\|/g)) labels.push(stripMmdLabel(lm[1] || lm[2] || ''));
      const segs = t.split(/\s*(?:-->\|[^|]*\||-\.->\|[^|]*\||-->|-.->|==>|---)\s*/).filter(Boolean);
      const idsInLine = [];
      for (const seg of segs) {
        const nm = seg.trim().match(nodeRe);
        if (nm) {
          ensureNode(nm[1], stripMmdLabel(nm[2] || nm[3] || nm[4] || nm[5] || nm[1]));
          idsInLine.push(nm[1]);
        }
      }
      for (let k = 0; k < idsInLine.length - 1; k++) {
        edges.push({ from: idsInLine[k], to: idsInLine[k + 1], label: labels[k] || '' });
      }
    }
    if (!nodes.size) return null;
    return { type: 'flowchart', dir, nodes: [...nodes.values()], edges, subs };
  }

  if (/^sequenceDiagram/i.test(header)) {
    const parts = [];
    const partMap = new Map();
    const msgs = [];
    const ensurePart = (id, label) => {
      if (!partMap.has(id)) {
        const p = { id, label: label || id };
        partMap.set(id, p); parts.push(p);
      } else if (label) partMap.get(id).label = label;
    };
    for (let i = firstIdx + 1; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t || t.startsWith('%%')) continue;
      const pm = t.match(/^(?:participant|actor)\s+([A-Za-z0-9_]+)(?:\s+as\s+(.+))?$/i);
      if (pm) { ensurePart(pm[1], stripMmdLabel(pm[2] || pm[1])); continue; }
      const mm = t.match(/^([A-Za-z0-9_]+)\s*(-->>|->>|--\)>|--\>|->|-\)|--x|-x)\s*([+-]?)([A-Za-z0-9_]+)\s*:\s*(.+)$/);
      if (mm) {
        const from = mm[1], to = mm[4];
        ensurePart(from, from); ensurePart(to, to);
        msgs.push({ from, to, label: mm[5].trim(), dashed: mm[2].startsWith('--') });
      }
    }
    if (!parts.length) return null;
    return { type: 'sequence', parts, msgs };
  }

  if (/^erDiagram/i.test(header)) {
    const entities = [];
    const relations = [];
    let cur = null;
    for (let i = firstIdx + 1; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t || t.startsWith('%%')) continue;
      const em = t.match(/^([A-Za-z_][\w]*)\s*\{$/);
      if (em) { cur = { name: em[1], fields: [] }; entities.push(cur); continue; }
      if (cur) {
        if (t === '}') { cur = null; continue; }
        const fm = t.match(/^([A-Za-z0-9_]+)\s+([A-Za-z0-9_]+)(?:\s+(PK|FK|UK))?\s*$/);
        if (fm) { cur.fields.push({ type: fm[1], name: fm[2], key: fm[3] || '' }); continue; }
        cur = null;
      }
      const rm = t.match(/^([A-Za-z_][\w]*)\s+([|}o{<>-]+)--([|}o{<>-]+)\s+([A-Za-z_][\w]*)\s*:\s*(.*)$/);
      if (rm) relations.push({ from: rm[1], to: rm[4], label: stripMmdLabel(rm[5]) });
    }
    if (!entities.length) return null;
    return { type: 'er', entities: entities.slice(0, 28), relations };
  }

  if (/^stateDiagram(?:-v2)?/i.test(header)) {
    const states = new Map();
    const transitions = [];
    const ensure = (id, label) => { if (!states.has(id)) states.set(id, { id, label: label || id }); };
    for (let i = firstIdx + 1; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t || t.startsWith('%%') || t.startsWith('direction ') || t.startsWith('note ')) continue;
      const tm = t.match(/^(\[\*\]|[A-Za-z0-9_]+)\s*-->\s*(\[\*\]|[A-Za-z0-9_]+)\s*(?::\s*(.+))?$/);
      if (tm) { ensure(tm[1]); ensure(tm[2]); transitions.push({ from: tm[1], to: tm[2], label: (tm[3] || '').trim() }); continue; }
      const sm = t.match(/^state\s+(?:"([^"]+)"\s+as\s+)?([A-Za-z0-9_]+)/);
      if (sm) ensure(sm[2], sm[1] || sm[2]);
    }
    if (!states.size) return null;
    return { type: 'state', states: [...states.values()], transitions };
  }
  return { type: 'unsupported' };
}

function layoutFlowchart(model) {
  const nodes = model.nodes.slice(0, 90);
  const allowed = new Set(nodes.map((n) => n.id));
  const edges = model.edges.filter((e) => allowed.has(e.from) && allowed.has(e.to)).slice(0, 180);
  const isLR = model.dir === 'LR' || model.dir === 'RL';
  const W = 228, H = 76, GAP_MAIN = 100, GAP_CROSS = 40;

  // Longest-path depth (bounded to avoid infinite loops on cycles)
  const depth = new Map(nodes.map((n) => [n.id, 0]));
  const maxIter = Math.min(14, nodes.length);
  for (let it = 0; it < maxIter; it++) {
    let changed = false;
    for (const e of edges) {
      const du = depth.get(e.from) || 0, dv = depth.get(e.to) || 0;
      if (du + 1 > dv && du + 1 <= maxIter) { depth.set(e.to, du + 1); changed = true; }
    }
    if (!changed) break;
  }
  const layers = new Map();
  for (const n of nodes) {
    const d = depth.get(n.id) || 0;
    if (!layers.has(d)) layers.set(d, []);
    layers.get(d).push(n);
  }
  const sortedDepths = [...layers.keys()].sort((a, b) => a - b);
  const pos = new Map();
  let mainCursor = 30;
  const layerInfo = [];
  for (const d of sortedDepths) {
    const list = layers.get(d);
    const crossSpan = (list.length - 1) * (W + GAP_CROSS) + W;
    layerInfo.push({ d, list, crossSpan });
  }
  const maxCross = Math.max(...layerInfo.map((l) => l.crossSpan), 400);
  for (const l of layerInfo) {
    const offset = Math.round((maxCross - l.crossSpan) / 2);
    l.list.forEach((n, idx) => {
      const cross = 30 + offset + idx * (W + GAP_CROSS);
      const x = isLR ? mainCursor : cross;
      const y = isLR ? cross : mainCursor;
      pos.set(n.id, { x, y, w: W, h: H });
    });
    mainCursor += (isLR ? W : H) + GAP_MAIN;
  }
  const totalW = (isLR ? mainCursor - GAP_MAIN + 30 : maxCross + 60);
  const totalH = (isLR ? maxCross + 60 : mainCursor - GAP_MAIN + 30);

  const subBoxes = model.subs.map((sg) => {
    const members = nodes.filter((n) => n.sub === sg.id).map((n) => pos.get(n.id)).filter(Boolean);
    if (!members.length) return null;
    const minX = Math.min(...members.map((m) => m.x)) - 16;
    const minY = Math.min(...members.map((m) => m.y)) - 34;
    const maxX = Math.max(...members.map((m) => m.x + m.w)) + 16;
    const maxY = Math.max(...members.map((m) => m.y + m.h)) + 14;
    return { ...sg, x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }).filter(Boolean);

  return { pos, edges, nodes, subBoxes, totalW, totalH, isLR };
}

function MermaidView({ code, showToast, diagramContext }) {
  const [showSrc, setShowSrc] = useState(false);
  const [selectedNode, setSelectedNode] = useState(null);
  const [zoom, setZoom] = useState(100);
  const [previewOpen, setPreviewOpen] = useState(false);
  const zoomAreaRef = useRef(null);
  useEffect(() => { setSelectedNode(null); setZoom(100); setPreviewOpen(false); setShowSrc(false); }, [code]);
  useEffect(() => {
    if (!previewOpen || typeof window === 'undefined') return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setPreviewOpen(false); setZoom(100); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [previewOpen]);
  const copySource = async () => {
    const ok = await copyText(code);
    if (typeof showToast === 'function') showToast(ok ? '已复制 Mermaid 源码' : '复制失败，请手动选择源码复制');
  };
  const model = useMemo(() => {
    try { return parseMermaid(code); } catch { return null; }
  }, [code]);
  const toggleNode = (id) => setSelectedNode((cur) => (cur === id ? null : id));
  const clearSelection = () => setSelectedNode(null);
  const adjustZoom = (fn) => setZoom((z) => Math.max(40, Math.min(300, typeof fn === 'function' ? fn(z) : fn)));
  const selectable = Boolean(model && (model.type === 'flowchart' || model.type === 'sequence' || model.type === 'er' || model.type === 'state'));
  const interactive = selectable && !showSrc;
  useEffect(() => {
    const el = zoomAreaRef.current;
    if (!el || !interactive) return undefined;
    const onWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const step = e.deltaY < 0 ? 10 : -10;
      setZoom((z) => Math.max(40, Math.min(300, z + step)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [interactive, previewOpen]);
  const diagramTitle = !model || model.type === 'unsupported' ? 'Mermaid 图表源码'
    : model.type === 'sequence' ? 'Mermaid 时序图'
      : model.type === 'er' ? 'Mermaid 实体关系图（ER）'
        : model.type === 'state' ? 'Mermaid 状态图'
          : 'Mermaid 架构 / 流程图';
  const selectedLabel = useMemo(() => {
    if (!selectedNode || !model) return '';
    if (model.type === 'flowchart') { const n = model.nodes.find((x) => x.id === selectedNode); return n ? String(n.label).split('|')[0] : selectedNode; }
    if (model.type === 'sequence') { const p = model.parts.find((x) => x.id === selectedNode); return p ? p.label : selectedNode; }
    if (model.type === 'state') { if (selectedNode === '[*]') return '起始 / 结束'; const s = model.states.find((x) => x.id === selectedNode); return s ? s.label : selectedNode; }
    return selectedNode;
  }, [selectedNode, model]);
  const ds = diagramContext || {};
  const atlasModules = ds.atlas?.modules || [];
  const moduleLookup = useMemo(() => {
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
    const byId = new Map();
    const byKey = new Map();
    for (const m of atlasModules) {
      byId.set(m.id, m);
      for (const k of [m.id, m.shortName, m.key, m.title]) {
        const key = norm(k);
        if (key && !byKey.has(key)) byKey.set(key, m.id);
      }
    }
    return { byId, byKey, norm };
  }, [atlasModules]);
  const selectedModule = useMemo(() => {
    if (!selectedNode || !atlasModules.length) return null;
    const { byId, byKey, norm } = moduleLookup;
    if (selectedNode === 'focus' && ds.currentModuleId && byId.has(ds.currentModuleId)) return byId.get(ds.currentModuleId);
    const labelLine = String(selectedLabel || '').split('|')[0].trim();
    const candidates = [selectedNode, selectedNode.replace(/^[mn][_-]/i, ''), labelLine];
    for (const c of candidates) {
      const key = norm(c);
      if (!key) continue;
      const id = byKey.get(key);
      if (id) return byId.get(id);
      if (key.length >= 8) {
        const fuzzy = atlasModules.filter((m) => {
          const mk = norm(m.id);
          return mk.endsWith(key) || key.endsWith(mk);
        });
        if (fuzzy.length === 1) return fuzzy[0];
      }
    }
    return null;
  }, [selectedNode, selectedLabel, atlasModules, moduleLookup, ds.currentModuleId]);
  const neighborLabels = useMemo(() => {
    if (!selectedNode || !model) return [];
    const labelOf = (id) => {
      if (id === '[*]') return '起始 / 结束';
      if (model.type === 'flowchart') { const n = (model.nodes || []).find((x) => x.id === id); return n ? String(n.label).split('|')[0] : id; }
      if (model.type === 'state') { const s = (model.states || []).find((x) => x.id === id); return s ? s.label : id; }
      if (model.type === 'sequence') { const p = (model.parts || []).find((x) => x.id === id); return p ? p.label : id; }
      return id;
    };
    const ids = new Set();
    if (model.type === 'flowchart' || model.type === 'state') {
      const edges = model.type === 'flowchart' ? (model.edges || []) : (model.transitions || []);
      for (const e of edges) {
        if (e.from === selectedNode && e.to !== selectedNode) ids.add(e.to);
        if (e.to === selectedNode && e.from !== selectedNode) ids.add(e.from);
      }
    } else if (model.type === 'sequence') {
      for (const m of model.msgs || []) {
        if (m.from === selectedNode && m.to !== selectedNode) ids.add(m.to);
        if (m.to === selectedNode && m.from !== selectedNode) ids.add(m.from);
      }
    } else if (model.type === 'er') {
      for (const r of model.relations || []) {
        if (r.from === selectedNode && r.to !== selectedNode) ids.add(r.to);
        if (r.to === selectedNode && r.from !== selectedNode) ids.add(r.from);
      }
    }
    return [...ids].map(labelOf);
  }, [selectedNode, model]);
  const svgStyle = {
    display: 'block', width: `${zoom}%`, maxWidth: zoom <= 100 ? '100%' : 'none', height: 'auto',
    margin: zoom < 100 ? '0 auto' : undefined, userSelect: 'none',
  };
  const svgBase = (w, h) => ({ width: w, height: h, viewBox: `0 0 ${w} ${h}`, style: svgStyle, role: 'img', onClick: clearSelection });
  const accent = 'var(--dsw-alias-link, #4176e6)';
  const edgeColor = 'var(--dsw-alias-label-secondary, #64748b)';
  const txtColor = 'var(--dsw-alias-label-primary, #1f2937)';
  const dimStyle = (on) => ({ opacity: on ? 1 : 0.14, transition: 'opacity .12s ease' });
  const wrapTwo = (text, max) => {
    const s = String(text || '').trim();
    if (s.length <= max) return [s];
    let cut = s.lastIndexOf(' ', max);
    if (cut < Math.floor(max * 0.45)) cut = max;
    return [s.slice(0, cut).trim(), s.slice(cut).trim()].filter(Boolean);
  };

  const diagram = (() => {
    if (showSrc || !model || model.type === 'unsupported') {
      return h('div', { className: 'pa-codeblock', style: { margin: 0, border: 'none' } },
        h('pre', null, h('code', null, code)));
    }

    if (model.type === 'sequence') {
      const colW = 236, boxW = 196;
      const width = Math.max(560, model.parts.length * colW + 90);
      const height = Math.max(220, 130 + model.msgs.length * 56);
      const xOf = new Map(model.parts.map((p, i) => [p.id, 45 + i * colW + boxW / 2]));
      const lineColor = 'var(--dsw-alias-border-l2, #cbd5e1)';
      const secColor = 'var(--dsw-alias-label-secondary, #64748b)';
      const sel = selectedNode;
      const related = new Set();
      if (sel) {
        related.add(sel);
        for (const m of model.msgs) if (m.from === sel || m.to === sel) { related.add(m.from); related.add(m.to); }
      }
      return h('svg', { ...svgBase(width, height) },
        h('defs', null, h('marker', { id: 'pa-seq-arrow', viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' },
          h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: accent }))),
        ...model.parts.map((p) => {
          const x = xOf.get(p.id) - boxW / 2;
          const on = !sel || related.has(p.id);
          const isSel = p.id === sel;
          return h('g', { key: p.id, onClick: (e) => { e.stopPropagation(); toggleNode(p.id); }, style: { cursor: 'pointer', ...dimStyle(on) } },
            h('title', null, p.label),
            h('line', { x1: x + boxW / 2, y1: 60, x2: x + boxW / 2, y2: height - 24, stroke: lineColor, strokeDasharray: '5,4', strokeOpacity: sel ? (on ? 0.9 : 0.35) : 1 }),
            h('rect', { x, y: 18, width: boxW, height: 42, rx: 8, fill: 'var(--dsw-alias-bg-layer-1, #f8fafc)', stroke: accent, strokeOpacity: isSel ? 1 : ((sel && on) ? 0.8 : 0.5), strokeWidth: isSel ? 2.2 : ((sel && on) ? 1.6 : 1) }),
            h('foreignObject', { x: x + 6, y: 20, width: boxW - 12, height: 38 },
              h('div', { xmlns: 'http://www.w3.org/1999/xhtml', style: { fontSize: '11px', lineHeight: '17px', textAlign: 'center', color: txtColor, overflow: 'hidden', maxHeight: '34px', fontFamily: 'inherit', wordBreak: 'break-word' } }, p.label))
          );
        }),
        ...model.msgs.map((m, i) => {
          const y = 100 + i * 56;
          const x1 = xOf.get(m.from), x2 = xOf.get(m.to);
          const mid = (x1 + x2) / 2;
          const on = !sel || m.from === sel || m.to === sel;
          const lines = wrapTwo(m.label, 46);
          const textX = x1 === x2 ? x1 + 52 : mid;
          const startY = lines.length > 1 ? y - 21 : y - 7;
          return h('g', { key: i, style: dimStyle(on) },
            h('title', null, m.label),
            x1 === x2
              ? h('path', { d: `M ${x1} ${y - 12} C ${x1 + 45} ${y - 28}, ${x1 + 45} ${y + 16}, ${x1} ${y + 6}`, fill: 'none', stroke: accent, strokeWidth: (sel && on) ? 2.2 : 1.5, markerEnd: 'url(#pa-seq-arrow)' })
              : h('line', { x1, y1: y, x2: x2 > x1 ? x2 - 4 : x2 + 4, y2: y, stroke: m.dashed ? secColor : accent, strokeWidth: (sel && on) ? 2.2 : 1.5, strokeDasharray: m.dashed ? '5,4' : undefined, markerEnd: 'url(#pa-seq-arrow)' }),
            h('text', { x: textX, y: startY, textAnchor: 'middle', fontSize: 11, fill: (sel && on) ? accent : txtColor, fontWeight: (sel && on) ? 600 : 400, style: { fontFamily: 'inherit' } },
              ...lines.map((ln, li) => h('tspan', { key: li, x: textX, dy: li === 0 ? 0 : 13 }, ln)))
          );
        })
      );
    }

    if (model.type === 'er') {
      const ents = model.entities.slice(0, 24);
      const cols = ents.length <= 4 ? 2 : 3;
      const colW = 252, gapX = 64, gapY = 26, pad = 20;
      const heights = ents.map((e) => 38 + Math.min(12, e.fields.length) * 16 + 10);
      const colH = new Array(cols).fill(pad);
      const pos = new Map();
      ents.forEach((e, idx) => {
        const hgt = heights[idx];
        let ci = 0;
        for (let i = 1; i < cols; i++) if (colH[i] < colH[ci]) ci = i;
        pos.set(e.name, { x: pad + ci * (colW + gapX), y: colH[ci], w: colW, h: hgt });
        colH[ci] += hgt + gapY;
      });
      const width = pad * 2 + cols * colW + (cols - 1) * gapX;
      const height = Math.max(...colH) + pad;
      const sel = selectedNode;
      const related = new Set();
      if (sel) { related.add(sel); for (const r of (model.relations || [])) { if (r.from === sel) related.add(r.to); if (r.to === sel) related.add(r.from); } }
      const relEdges = (model.relations || []).map((r, i) => {
        const a = pos.get(r.from), b = pos.get(r.to);
        if (!a || !b) return null;
        const forward = a.x <= b.x;
        const x1 = forward ? a.x + a.w : a.x, x2 = forward ? b.x : b.x + b.w;
        const y1 = a.y + 20, y2 = b.y + 20;
        const c1x = x1 + (forward ? 34 : -34), c2x = x2 - (forward ? 34 : -34);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - 8;
        const on = !sel || r.from === sel || r.to === sel;
        return h('g', { key: 'er-rel-' + i, style: dimStyle(on) },
          h('title', null, r.label || ''),
          h('path', { d: `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`, fill: 'none', stroke: (sel && on) ? accent : edgeColor, strokeOpacity: (sel && on) ? 0.95 : 0.7, strokeWidth: (sel && on) ? 2.1 : 1.4, markerEnd: (sel && on) ? 'url(#pa-er-arr-hi)' : 'url(#pa-er-arr)' }),
          r.label ? h('text', { x: mx, y: my, textAnchor: 'middle', fontSize: 10, fill: (sel && on) ? accent : edgeColor, fontWeight: (sel && on) ? 600 : 400, style: { fontFamily: 'inherit', paintOrder: 'stroke', stroke: 'var(--dsw-alias-bg-base, #ffffff)', strokeWidth: 3, strokeJoin: 'round' } }, r.label) : null
        );
      });
      const nodes = ents.map((e) => {
        const p = pos.get(e.name);
        const on = !sel || related.has(e.name);
        const isSel = e.name === sel;
        return h('g', { key: 'er-' + e.name, onClick: (ev) => { ev.stopPropagation(); toggleNode(e.name); }, style: { cursor: 'pointer', ...dimStyle(on) } },
          h('title', null, e.name),
          h('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 8, fill: isSel ? 'color-mix(in srgb, var(--dsw-alias-link, #4176e6) 8%, var(--dsw-alias-bg-layer-1, #ffffff))' : 'var(--dsw-alias-bg-layer-1, #ffffff)', stroke: isSel ? accent : 'var(--dsw-alias-border-l2, #cbd5e1)', strokeOpacity: isSel ? 1 : ((sel && on) ? 0.9 : 1), strokeWidth: isSel ? 2.4 : ((sel && on) ? 1.6 : 1) }),
          h('rect', { x: p.x, y: p.y, width: p.w, height: 28, rx: 8, fill: accent, fillOpacity: isSel ? 0.22 : 0.12 }),
          h('text', { x: p.x + 10, y: p.y + 19, fontSize: 12.5, fontWeight: 650, fill: accent, style: { fontFamily: 'inherit' } }, e.name),
          ...e.fields.slice(0, 12).map((f, i) => h('text', { key: i, x: p.x + 10, y: p.y + 45 + i * 16, fontSize: 10.5, fill: txtColor, style: { fontFamily: 'ui-monospace, monospace' } },
            `${f.name}${f.key ? ' · ' + f.key : ''}  ${f.type}`))
        );
      });
      return h('svg', { ...svgBase(width, height) },
        h('defs', null,
          h('marker', { id: 'pa-er-arr', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' }, h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: edgeColor })),
          h('marker', { id: 'pa-er-arr-hi', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' }, h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: accent }))
        ),
        ...relEdges, ...nodes
      );
    }

    if (model.type === 'state') {
      const states = model.states.slice(0, 40);
      const depth = new Map(states.map((s) => [s.id, 0]));
      for (let it = 0; it < 12; it++) {
        for (const t of model.transitions) {
          if (t.to === '[*]') continue;
          const d = depth.get(t.from);
          if (d === undefined || !depth.has(t.to)) continue;
          if (d + 1 > depth.get(t.to)) depth.set(t.to, d + 1);
        }
      }
      const layers = new Map();
      for (const s of states) { const d = depth.get(s.id) || 0; if (!layers.has(d)) layers.set(d, []); layers.get(d).push(s); }
      const sorted = [...layers.keys()].sort((a, b) => a - b);
      const NW = 220, NH = 50, gapX = 72, gapY = 28;
      const maxRows = Math.max(1, ...sorted.map((d) => layers.get(d).length));
      const pos = new Map();
      let col = 0;
      for (const d of sorted) {
        layers.get(d).forEach((s, idx) => {
          const isDot = s.id === '[*]';
          pos.set(s.id, { x: 30 + col * (NW + gapX), y: 30 + idx * (NH + gapY), w: isDot ? 26 : NW, h: isDot ? 26 : NH });
        });
        col++;
      }
      const width = Math.max(520, 30 + col * (NW + gapX));
      const height = 60 + maxRows * (NH + gapY);
      const sel = selectedNode;
      const related = new Set();
      if (sel) { related.add(sel); for (const t of model.transitions) { if (t.from === sel) related.add(t.to); if (t.to === sel) related.add(t.from); } }
      const edges = model.transitions.map((t, i) => {
        const a = pos.get(t.from), b = pos.get(t.to);
        if (!a || !b) return null;
        const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
        const dx = Math.max(28, Math.abs(x2 - x1) * 0.4);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - 7;
        const on = !sel || t.from === sel || t.to === sel;
        return h('g', { key: 'st-' + i, style: dimStyle(on) },
          h('title', null, t.label || ''),
          h('path', { d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2 - 4} ${y2}`, fill: 'none', stroke: (sel && on) ? accent : edgeColor, strokeOpacity: (sel && on) ? 0.95 : 0.75, strokeWidth: (sel && on) ? 2.1 : 1.4, markerEnd: (sel && on) ? 'url(#pa-st-arr-hi)' : 'url(#pa-st-arr)' }),
          t.label ? h('text', { x: mx, y: my, textAnchor: 'middle', fontSize: 10.5, fill: (sel && on) ? accent : edgeColor, fontWeight: (sel && on) ? 600 : 400, style: { fontFamily: 'inherit', paintOrder: 'stroke', stroke: 'var(--dsw-alias-bg-base, #ffffff)', strokeWidth: 3, strokeJoin: 'round' } }, t.label) : null
        );
      });
      const nodes = states.map((s) => {
        const p = pos.get(s.id);
        const on = !sel || related.has(s.id);
        const isSel = s.id === sel;
        if (s.id === '[*]') {
          return h('circle', { key: 'st-' + s.id, cx: p.x + 13, cy: p.y + 13, r: 11, fill: isSel ? accent : 'var(--dsw-alias-label-primary, #1f2937)', onClick: (ev) => { ev.stopPropagation(); toggleNode(s.id); }, style: { cursor: 'pointer', ...dimStyle(on) } }, h('title', null, '起始 / 结束'));
        }
        return h('g', { key: 'st-' + s.id, onClick: (ev) => { ev.stopPropagation(); toggleNode(s.id); }, style: { cursor: 'pointer', ...dimStyle(on) } },
          h('title', null, s.label),
          h('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 22, fill: isSel ? 'color-mix(in srgb, var(--dsw-alias-link, #4176e6) 8%, var(--dsw-alias-bg-layer-1, #ffffff))' : 'var(--dsw-alias-bg-layer-1, #ffffff)', stroke: accent, strokeOpacity: isSel ? 1 : ((sel && on) ? 0.9 : 0.55), strokeWidth: isSel ? 2.4 : ((sel && on) ? 1.8 : 1.4) }),
          h('foreignObject', { x: p.x + 8, y: p.y + 5, width: p.w - 16, height: p.h - 10 },
            h('div', { xmlns: 'http://www.w3.org/1999/xhtml', style: { width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', fontFamily: 'inherit', fontSize: '11.5px', fontWeight: 600, lineHeight: '15px', color: txtColor, overflow: 'hidden', wordBreak: 'break-word' } }, s.label)
          )
        );
      });
      return h('svg', { ...svgBase(width, height) },
        h('defs', null,
          h('marker', { id: 'pa-st-arr', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' }, h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: edgeColor })),
          h('marker', { id: 'pa-st-arr-hi', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' }, h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: accent }))
        ),
        ...edges, ...nodes
      );
    }

    const layout = layoutFlowchart(model);
    const { pos, edges, subBoxes, totalW, totalH, isLR } = layout;
    const sel = selectedNode;
    const related = new Set();
    if (sel) { related.add(sel); for (const e of edges) { if (e.from === sel) related.add(e.to); if (e.to === sel) related.add(e.from); } }
    return h('svg', { ...svgBase(totalW, totalH) },
      h('defs', null,
        h('marker', { id: 'pa-mmd-arr', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' }, h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: edgeColor })),
        h('marker', { id: 'pa-mmd-arr-hi', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' }, h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: accent }))
      ),
      ...subBoxes.map((sg) => h('g', { key: sg.id },
        h('rect', { x: sg.x, y: sg.y, width: sg.w, height: sg.h, rx: 10, fill: accent, fillOpacity: 0.055, stroke: accent, strokeOpacity: 0.2, strokeDasharray: '4,3' }),
        h('text', { x: sg.x + 12, y: sg.y + 20, fontSize: 11.5, fontWeight: 600, fill: accent, style: { fontFamily: 'inherit' } }, sg.title)
      )),
      ...edges.map((e, i) => {
        const a = pos.get(e.from), b = pos.get(e.to);
        if (!a || !b) return null;
        let x1, y1, x2, y2, c1x, c1y, c2x, c2y;
        if (isLR) {
          x1 = a.x + a.w; y1 = a.y + a.h / 2; x2 = b.x - 4; y2 = b.y + b.h / 2;
          const dx = Math.max(36, Math.abs(x2 - x1) * 0.45);
          c1x = x1 + dx; c1y = y1; c2x = x2 - dx; c2y = y2;
        } else {
          x1 = a.x + a.w / 2; y1 = a.y + a.h; x2 = b.x + b.w / 2; y2 = b.y - 4;
          const dy = Math.max(30, Math.abs(y2 - y1) * 0.45);
          c1x = x1; c1y = y1 + dy; c2x = x2; c2y = y2 - dy;
        }
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - 8;
        const labelParts = String(e.label || '').split('|').map((s) => s.trim()).filter(Boolean);
        const lines = labelParts.length > 1 ? labelParts.slice(0, 2).map((s) => wrapTwo(s, 30)[0]) : wrapTwo(labelParts[0] || '', 30);
        const on = !sel || e.from === sel || e.to === sel;
        return h('g', { key: i, style: dimStyle(on) },
          h('title', null, e.label || ''),
          h('path', { d: `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`, fill: 'none', stroke: (sel && on) ? accent : edgeColor, strokeOpacity: (sel && on) ? 1 : 0.65, strokeWidth: (sel && on) ? 2.2 : 1.4, markerEnd: (sel && on) ? 'url(#pa-mmd-arr-hi)' : 'url(#pa-mmd-arr)' }),
          e.label ? h('text', { x: mx, y: my - (lines.length > 1 ? 7 : 0), textAnchor: 'middle', fontSize: 10.5, fill: (sel && on) ? accent : edgeColor, fontWeight: (sel && on) ? 600 : 400, style: { fontFamily: 'inherit', paintOrder: 'stroke', stroke: 'var(--dsw-alias-bg-base, #ffffff)', strokeWidth: 3, strokeJoin: 'round' } },
            ...lines.map((ln, li) => h('tspan', { key: li, x: mx, dy: li === 0 ? 0 : 13 }, ln))) : null
        );
      }),
      ...layout.nodes.map((n) => {
        const p = pos.get(n.id);
        const on = !sel || related.has(n.id);
        const isSel = n.id === sel;
        const parts = String(n.label).split('|').map((s) => s.trim()).filter(Boolean);
        const line1 = parts[0] || n.label;
        const line2 = parts.slice(1).join(' · ') || '';
        return h('g', { key: n.id, onClick: (ev) => { ev.stopPropagation(); toggleNode(n.id); }, style: { cursor: 'pointer', ...dimStyle(on) } },
          h('title', null, n.label),
          h('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 9, fill: isSel ? 'color-mix(in srgb, var(--dsw-alias-link, #4176e6) 8%, var(--dsw-alias-bg-layer-1, #ffffff))' : 'var(--dsw-alias-bg-layer-1, #ffffff)', stroke: accent, strokeOpacity: isSel ? 1 : ((sel && on) ? 0.9 : 0.45), strokeWidth: isSel ? 2.6 : ((sel && on) ? 1.9 : 1.3) }),
          h('foreignObject', { x: p.x + 8, y: p.y + 5, width: p.w - 16, height: p.h - 10 },
            h('div', { xmlns: 'http://www.w3.org/1999/xhtml', style: { width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: 'inherit', fontSize: '11.5px', lineHeight: '15px', color: txtColor, textAlign: 'center' } },
              h('div', { style: { width: '100%', fontWeight: 600, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-word' } }, line1),
              line2 ? h('div', { style: { width: '100%', fontSize: '10.5px', lineHeight: '13px', color: (sel && on) ? accent : edgeColor, marginTop: '2px', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-word' } }, line2) : null
            )
          )
        );
      })
    );
  })();

  const renderNodeDetail = () => {
    if (!selectedNode) return null;
    const mod = selectedModule;
    if (mod) {
      const copyModuleCtx = async () => {
        try {
          if (typeof ds.rpcCall !== 'function') throw new Error('RPC 服务未就绪');
          const res = await ds.rpcCall('moduleContext', { root: ds.root, moduleId: mod.id });
          const ok = await copyText(res?.text || '');
          if (typeof showToast === 'function') showToast(ok ? '已复制模块上下文，可直接粘贴给编码 AI' : '复制失败，请检查剪贴板权限');
        } catch (e) {
          if (typeof showToast === 'function') showToast('复制失败：' + ((e && e.message) || e));
        }
      };
      const openModulePage = (pid) => { if (typeof ds.onOpenPage === 'function') ds.onOpenPage(pid); };
      const openSourceFile = (f) => { if (typeof ds.onOpenFile === 'function') ds.onOpenFile(f, 1); };
      return h('div', { className: 'pa-mermaid-detail', role: 'complementary', 'aria-label': '节点模块详情' },
        h('div', { className: 'pa-mermaid-detail-head' },
          h('div', { className: 'pa-mermaid-detail-title' }, mod.title || mod.shortName || mod.id),
          h('button', { type: 'button', className: 'pa-btn pa-btn-ghost pa-icon-btn', title: '取消选择节点', 'aria-label': '取消选择节点', onClick: clearSelection }, '×')
        ),
        h('div', { className: 'pa-mermaid-detail-badges' },
          h('span', { className: 'pa-badge', style: { background: roleColor(mod.role) + '22', color: roleColor(mod.role) } }, mod.roleLabel || mod.role || '模块'),
          h('span', { className: 'pa-badge' }, `${mod.fileCount ?? '-'} 文件 · ${mod.loc ?? '-'} 行`),
          h('span', { className: 'pa-badge' }, `内聚度 ${Math.round((mod.cohesion || 0) * 100)}%`)
        ),
        mod.summary ? h('p', { className: 'pa-mermaid-detail-summary' }, mod.summary) : null,
        h('div', { className: 'pa-mermaid-detail-actions' },
          h('button', { type: 'button', className: 'pa-btn pa-btn-primary', onClick: () => openModulePage(`modules/${mod.id}`) }, '阅读模块 Wiki'),
          h('button', { type: 'button', className: 'pa-btn', onClick: copyModuleCtx }, '复制模块上下文给 AI')
        ),
        (mod.keyFiles || []).length ? h('div', { className: 'pa-mermaid-detail-section' },
          h('div', { className: 'pa-group-label' }, '核心文件（点击看源码）'),
          ...(mod.keyFiles || []).map((f) => h('button', { key: f, type: 'button', className: 'pa-page-item pa-mermaid-detail-file', title: '查看源码 ' + f, onClick: () => openSourceFile(f) }, f))
        ) : null,
        (mod.dependencies || []).length ? h('div', { className: 'pa-mermaid-detail-section' },
          h('div', { className: 'pa-group-label' }, `下游依赖（${mod.dependencies.length}）`),
          h('div', { className: 'pa-mermaid-detail-pills' }, ...mod.dependencies.slice(0, 16).map((id) => {
            const t = moduleLookup.byId.get(id);
            return t ? h('button', { key: id, type: 'button', className: 'pa-pill', title: '打开模块：' + (t.title || t.shortName || id), onClick: () => openModulePage(`modules/${id}`) }, t.shortName || t.title || id) : null;
          }))
        ) : null,
        (mod.dependents || []).length ? h('div', { className: 'pa-mermaid-detail-section' },
          h('div', { className: 'pa-group-label' }, `上游调用方 / 影响面（${mod.dependents.length}）`),
          h('div', { className: 'pa-mermaid-detail-pills' }, ...mod.dependents.slice(0, 16).map((id) => {
            const t = moduleLookup.byId.get(id);
            return t ? h('button', { key: id, type: 'button', className: 'pa-pill', title: '打开模块：' + (t.title || t.shortName || id), onClick: () => openModulePage(`modules/${id}`) }, t.shortName || t.title || id) : null;
          }))
        ) : null
      );
    }
    return h('div', { className: 'pa-mermaid-detail', role: 'complementary', 'aria-label': '节点详情' },
      h('div', { className: 'pa-mermaid-detail-head' },
        h('div', { className: 'pa-mermaid-detail-title' }, selectedLabel || selectedNode),
        h('button', { type: 'button', className: 'pa-btn pa-btn-ghost pa-icon-btn', title: '取消选择节点', 'aria-label': '取消选择节点', onClick: clearSelection }, '×')
      ),
      h('div', { className: 'pa-mermaid-detail-badges' }, h('span', { className: 'pa-badge' }, '图表节点')),
      neighborLabels.length ? h('div', { className: 'pa-mermaid-detail-section' },
        h('div', { className: 'pa-group-label' }, `直接相连（${neighborLabels.length}）`),
        h('div', { className: 'pa-mermaid-detail-pills' }, ...neighborLabels.slice(0, 24).map((n, i) => h('span', { key: i, className: 'pa-badge' }, n)))
      ) : null,
      h('div', { className: 'pa-mermaid-detail-hint' }, '该节点未映射到项目模块；已高亮它与直接相连的节点及连线。')
    );
  };

  const zoomBaseTools = interactive ? [
    h('button', { key: 'zoom-out', type: 'button', className: 'pa-btn pa-btn-ghost pa-mermaid-tool', title: '缩小图表', 'aria-label': '缩小图表', onClick: () => adjustZoom((z) => z - 10) }, '−'),
    h('button', { key: 'zoom-reset', type: 'button', className: 'pa-btn pa-btn-ghost pa-mermaid-tool', title: '重置为适应宽度 (100%)', 'aria-label': '重置缩放', onClick: () => adjustZoom(100) }, `${Math.round(zoom)}%`),
    h('button', { key: 'zoom-in', type: 'button', className: 'pa-btn pa-btn-ghost pa-mermaid-tool', title: '放大图表', 'aria-label': '放大图表', onClick: () => adjustZoom((z) => z + 10) }, '+'),
    h('button', { key: 'zoom-fit', type: 'button', className: 'pa-btn pa-btn-ghost pa-mermaid-tool', title: '适应容器宽度', 'aria-label': '适应容器宽度', onClick: () => adjustZoom(100) }, '适应'),
  ] : [];
  const selectionHint = interactive ? (selectedNode ? `已选：${selectedLabel}（点击空白取消）` : '点击节点可高亮该节点及其连线 · Ctrl+滚轮缩放') : '';
  const preview = previewOpen && interactive;
  const detailPanel = interactive && selectedNode ? renderNodeDetail() : null;
  const bar = h('div', { className: 'pa-mermaid-bar' },
    h('span', { className: 'pa-mermaid-title' }, diagramTitle),
    interactive ? h('span', { className: 'pa-mermaid-hint', 'aria-live': 'polite' }, selectionHint) : null,
    h('div', { className: 'pa-mermaid-tools' },
      ...zoomBaseTools,
      interactive ? h('button', { key: 'preview', type: 'button', className: 'pa-btn pa-btn-ghost pa-mermaid-tool', title: '全屏预览（可继续缩放与点击节点）', 'aria-label': '全屏预览', onClick: () => { adjustZoom(100); setPreviewOpen(true); } }, '全屏预览') : null,
      h('button', { key: 'copy', type: 'button', className: 'pa-btn pa-btn-ghost pa-mermaid-tool', onClick: copySource }, '复制源码'),
      model && model.type !== 'unsupported'
        ? h('button', { key: 'src', type: 'button', className: 'pa-btn pa-btn-ghost pa-mermaid-tool', onClick: () => { setShowSrc((v) => !v); setPreviewOpen(false); setSelectedNode(null); setZoom(100); } }, showSrc ? '查看图表' : '查看源码')
        : null
    )
  );
  return h('div', { className: 'pa-mermaid' },
    bar,
    preview
      ? h('div', { className: 'pa-mermaid-preview-mask', onMouseDown: (e) => { if (e.target === e.currentTarget) { setPreviewOpen(false); setZoom(100); } } },
          h('div', { className: 'pa-mermaid-preview', role: 'dialog', 'aria-modal': true, 'aria-label': `${diagramTitle} - 全屏预览` },
            h('div', { className: 'pa-mermaid-preview-head' },
              h('div', { style: { minWidth: 0 } },
                h('div', { style: { fontWeight: 650, fontSize: 13.5 } }, diagramTitle),
                h('div', { className: 'pa-mermaid-hint', style: { textAlign: 'left', marginLeft: 0, marginTop: 2 } }, selectionHint)
              ),
              h('div', { className: 'pa-mermaid-tools' },
                ...zoomBaseTools,
                h('button', { key: 'close', type: 'button', className: 'pa-btn', onClick: () => { setPreviewOpen(false); setZoom(100); }, title: '关闭预览 (Esc)' }, '关闭 (Esc)')
              )
            ),
            h('div', { className: 'pa-mermaid-body pa-mermaid-preview-body' },
              h('div', { ref: zoomAreaRef, className: 'pa-mermaid-canvas pa-mermaid-preview-canvas', onClick: (e) => { if (e.target === e.currentTarget) clearSelection(); } }, diagram),
              detailPanel
            )
          )
        )
      : h('div', { className: 'pa-mermaid-body' },
          h('div', { ref: zoomAreaRef, className: 'pa-mermaid-canvas', onClick: (e) => { if (e.target === e.currentTarget) clearSelection(); } }, diagram),
          detailPanel
        )
  );
}

// Error boundary for one diagram: if rendering throws, fall back to source + message instead of crashing the article.
class MermaidBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    try { console.error('kordvane mermaid render error:', error, info); } catch { /* ignore */ }
  }
  render() {
    const err = this.state.error;
    if (!err) return h(LazyMermaid, { code: this.props.code, showToast: this.props.showToast, diagramContext: this.props.diagramContext });
    return h('div', { className: 'pa-mermaid' },
      h('div', { className: 'pa-mermaid-bar' }, h('span', null, 'Mermaid 图表渲染失败（已降级为源码）')),
      h('div', { className: 'pa-mermaid-canvas' },
        h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-state-error-primary)', marginBottom: 6, whiteSpace: 'pre-wrap' } }, String((err && err.message) || err)),
        h('pre', { style: { margin: 0, whiteSpace: 'pre-wrap', fontSize: 11.5 } }, this.props.code)
      )
    );
  }
}

// Render Mermaid charts only when they enter the viewport (keeps huge pages responsive).
function LazyMermaid({ code, showToast, diagramContext }) {
  const [visible, setVisible] = useState(false);
  const holderRef = useRef(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return undefined; }
    const el = holderRef.current;
    if (!el) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((en) => en.isIntersecting)) { setVisible(true); io.disconnect(); }
    }, { rootMargin: '300px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  if (!visible) {
    return h('div', { ref: holderRef, className: 'pa-mermaid' },
      h('div', { className: 'pa-mermaid-bar' },
        h('span', null, 'Mermaid 图表（进入视口后加载）'),
        h('button', { className: 'pa-btn pa-btn-ghost', style: { padding: '1px 7px', fontSize: 11 }, onClick: () => setVisible(true) }, '立即加载')
      )
    );
  }
  return h(MermaidView, { code, showToast, diagramContext });
}

// ---------------- Inline & block Markdown rendering ----------------

const SOURCE_FILE_EXTS = new Set([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte', 'astro',
  'py', 'pyi', 'java', 'kt', 'kts', 'scala', 'groovy', 'gradle', 'go', 'rs', 'rb', 'php',
  'cs', 'fs', 'vb', 'swift', 'dart', 'm', 'mm', 'c', 'cc', 'cpp', 'cxx', 'h', 'hh', 'hpp', 'hxx',
  'sql', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd', 'html', 'htm', 'xml', 'svg',
  'css', 'scss', 'sass', 'less', 'styl', 'json', 'jsonc', 'json5', 'yaml', 'yml', 'toml',
  'ini', 'cfg', 'conf', 'properties', 'env', 'md', 'mdx', 'rst', 'txt', 'graphql', 'gql',
  'proto', 'dockerfile', 'makefile', 'cmake', 'lock', 'app', 'browserslistrc', 'code-workspace',
  'dockerignore', 'editorconfig', 'example', 'gitattributes', 'gitconfig', 'gitignore', 'node-version',
  'npmrc', 'prettierignore', 'snap', 'stylelintignore',
]);

function parseFileRef(text) {
  // supports `src/foo/bar.ts#L12`, `path/file.py#L10-L25`, `file.ts:12` and Unicode paths
  const s = String(text).trim();
  if (/^https?:\/\//i.test(s)) return null;
  const m = s.match(/^([^\n#:|<>]+?\.[A-Za-z0-9]{1,8})(?:#L(\d+)(?:-L?(\d+))?|:(\d+)(?:-(\d+))?)?$/);
  if (!m) return null;
  const ext = (m[1].split('.').pop() || '').toLowerCase();
  if (!SOURCE_FILE_EXTS.has(ext)) return null;
  return {
    file: m[1].replace(/\\/g, '/'),
    line: m[2] ? Number(m[2]) : (m[4] ? Number(m[4]) : null),
    endLine: m[3] ? Number(m[3]) : (m[5] ? Number(m[5]) : null),
  };
}

function normalizeSourcePath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

function buildSourceFileIndex(files) {
  const list = (Array.isArray(files) ? files : []).map(normalizeSourcePath).filter(Boolean);
  if (!list.length) return null;
  const suffixes = new Set();
  const baseCounts = new Map();
  for (const p of list) {
    const parts = p.toLowerCase().split('/');
    for (let i = 0; i < parts.length; i++) suffixes.add(parts.slice(i).join('/'));
    const base = parts[parts.length - 1];
    baseCounts.set(base, (baseCounts.get(base) || 0) + 1);
  }
  return { suffixes, baseCounts };
}

function isKnownSourceFile(file, index) {
  // Without a known-file index (e.g. older data), fall back to the extension allowlist.
  if (!index) return true;
  const clean = normalizeSourcePath(file).toLowerCase();
  if (!clean || clean.includes('*')) return false;
  if (index.suffixes.has(clean)) return true;
  const base = clean.split('/').pop();
  return index.baseCounts.get(base) === 1;
}

function renderInline(text, ctxObj, keyPrefix = 'i') {
  const s = String(text ?? '');
  const nodes = [];
  // Token regex: inline code | markdown link | bold | italic (non-word bounded) | strike
  const tokenRe = /(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*]+)\*\*)|(~~([^~]+)~~)|(\*([^*\n]+)\*)|(_([^_\n]+)_)/g;
  let last = 0, m, k = 0;
  const pushText = (chunk) => {
    if (!chunk) return;
    const segs = chunk.split(/<br\s*\/?>/i);
    segs.forEach((seg, idx) => {
      if (idx > 0) nodes.push(h('br', { key: `${keyPrefix}-br${k++}` }));
      if (seg) nodes.push(seg);
    });
  };
  while ((m = tokenRe.exec(s))) {
    pushText(s.slice(last, m.index));
    if (m[1]) {
      const codeText = m[2];
      const ref = parseFileRef(codeText);
      if (ref && ctxObj.onOpenFile && (!ctxObj.isSourceFileAllowed || ctxObj.isSourceFileAllowed(ref.file))) {
        nodes.push(h('button', {
          key: `${keyPrefix}-c${k++}`, className: 'pa-cite', title: `查看源码 ${ref.file}${ref.line ? ':' + ref.line : ''}`,
          onClick: () => ctxObj.onOpenFile(ref.file, ref.line, ref.endLine),
        }, codeText));
      } else {
        nodes.push(h('code', { key: `${keyPrefix}-c${k++}`, className: 'pa-code-inline' }, codeText));
      }
    } else if (m[3]) {
      const label = m[4], url = m[5];
      if (/\.md$/i.test(url) && ctxObj.onOpenPage) {
        nodes.push(h('button', { key: `${keyPrefix}-l${k++}`, className: 'pa-link', onClick: () => ctxObj.onOpenPage(url, ctxObj.currentPageId) }, label));
      } else if (/^https?:\/\//i.test(url)) {
        nodes.push(h('a', { key: `${keyPrefix}-l${k++}`, href: url, target: '_blank', rel: 'noreferrer', className: 'pa-link' }, label));
      } else {
        const ref = parseFileRef(url.replace(/^#/, ''));
        if (ref && ctxObj.onOpenFile && (!ctxObj.isSourceFileAllowed || ctxObj.isSourceFileAllowed(ref.file))) {
          nodes.push(h('button', { key: `${keyPrefix}-l${k++}`, className: 'pa-link', onClick: () => ctxObj.onOpenFile(ref.file, ref.line) }, label));
        } else nodes.push(label);
      }
    } else if (m[6]) {
      nodes.push(h('strong', { key: `${keyPrefix}-b${k++}`, style: { fontWeight: 650 } }, m[7]));
    } else if (m[8]) {
      nodes.push(h('del', { key: `${keyPrefix}-d${k++}`, style: { opacity: 0.7 } }, m[9]));
    } else if (m[10] || m[12]) {
      const inner = m[11] || m[13];
      // avoid italicizing snake_case pieces inside identifiers (handled roughly by length of neighbors)
      const before = s[m.index - 1] || '', after = s[tokenRe.lastIndex] || '';
      if (/[\w]/.test(before) || /[\w]/.test(after)) nodes.push(m[0]);
      else nodes.push(h('em', { key: `${keyPrefix}-i${k++}` }, inner));
    }
    last = tokenRe.lastIndex;
  }
  pushText(s.slice(last));
  return nodes;
}

function splitTableRow(line) {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return t.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function slugifyHeading(s) {
  return String(s || '').toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\u4e00-\u9fa5-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

function extractToc(markdown) {
  const items = [];
  const slugCounts = new Map();
  let inCode = false;
  for (const line of String(markdown || '').split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
    if (inCode) continue;
    const m = line.match(/^(#{2,3})\s+(.+)$/);
    if (m) {
      const base = 'pa-h-' + slugifyHeading(m[2].replace(/[`*]/g, ''));
      const n = (slugCounts.get(base) || 0) + 1;
      slugCounts.set(base, n);
      items.push({ level: m[1].length, text: m[2].replace(/[`*]/g, ''), id: n > 1 ? `${base}-${n}` : base });
    }
  }
  return items;
}

function MarkdownView({ markdown, onOpenFile, onOpenPage, currentPageId, articleRef, showToast, expandForFind, diagramContext }) {
  const [limit, setLimit] = useState(60);
  const [expandedTables, setExpandedTables] = useState({});
  useEffect(() => { setLimit(60); setExpandedTables({}); }, [markdown]);
  const knownSourceFiles = diagramContext?.atlas?.sourceFiles;
  const sourceFileIndex = useMemo(() => buildSourceFileIndex(knownSourceFiles), [knownSourceFiles]);
  const ctxObj = {
    onOpenFile, onOpenPage, currentPageId,
    isSourceFileAllowed: (file) => isKnownSourceFile(file, sourceFileIndex),
  };
  const slugCounts = new Map();
  const lines = String(markdown || '').split(/\r?\n/);
  const blocks = [];
  let i = 0, bi = 0;

  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { i++; continue; }

    // Skip HTML comments (page markers, steering notes)
    if (t.startsWith('<!--')) {
      while (i < lines.length && !lines[i].includes('-->')) i++;
      i++;
      continue;
    }

    // Fenced code block
    if (t.startsWith('```')) {
      const lang = t.slice(3).trim().toLowerCase();
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) { buf.push(lines[i]); i++; }
      i++; // skip closing fence
      const body = buf.join('\n');
      if (lang === 'mermaid') {
        blocks.push(h(MermaidBoundary, { key: `b${bi++}`, code: body, showToast, diagramContext }));
      } else {
        blocks.push(h('div', { key: `b${bi++}`, className: 'pa-codeblock' },
          h('div', { className: 'pa-codeblock-head' },
            h('span', null, lang || 'code'),
            h('button', {
              className: 'pa-btn pa-btn-ghost', style: { padding: '0 6px', fontSize: 11 },
              onClick: async () => {
                const ok = await copyText(body);
                if (typeof showToast === 'function') showToast(ok ? '代码已复制' : '复制失败，请手动选择代码复制');
              },
            }, '复制')
          ),
          h('pre', null, h('code', null, body))
        ));
      }
      continue;
    }

    // Heading
    const hm = line.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      const lvl = hm[1].length;
      const base = 'pa-h-' + slugifyHeading(hm[2].replace(/[`*]/g, ''));
      const cnt = (slugCounts.get(base) || 0) + 1;
      slugCounts.set(base, cnt);
      const id = cnt > 1 ? `${base}-${cnt}` : base;
      blocks.push(h('h' + lvl, { key: `b${bi++}`, id }, renderInline(hm[2], ctxObj, `h${bi}`)));
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(t)) { blocks.push(h('hr', { key: `b${bi++}` })); i++; continue; }

    // Blockquote
    if (t.startsWith('>')) {
      const q = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) { q.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
      blocks.push(h('blockquote', { key: `b${bi++}` }, ...renderInline(q.join(' '), ctxObj, `q${bi}`)));
      continue;
    }

    // Table
    if (t.startsWith('|') && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const headers = splitTableRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(splitTableRow(lines[i])); i++; }
      const tableKey = `t${bi}`;
      const ROW_LIMIT = 30;
      const tableExpanded = Boolean(expandForFind || expandedTables[tableKey]);
      const shownRows = tableExpanded ? rows : rows.slice(0, ROW_LIMIT);
      blocks.push(h('div', { key: `b${bi++}`, className: 'pa-table-wrap' },
        h('table', null,
          h('thead', null, h('tr', null, ...headers.map((hd, ci) => h('th', { key: ci }, renderInline(hd, ctxObj, `th${ci}`))))),
          h('tbody', null, ...shownRows.map((r, ri) => h('tr', { key: ri }, ...r.map((c, ci) => h('td', { key: ci }, renderInline(c, ctxObj, `td${ri}-${ci}`))))))
        ),
        !expandForFind && rows.length > ROW_LIMIT ? h('div', { style: { padding: '8px 12px', borderTop: '1px solid var(--dsw-alias-border-l1)' } },
          h('button', { className: 'pa-btn', onClick: () => setExpandedTables((s) => ({ ...s, [tableKey]: !s[tableKey] })) },
            tableExpanded ? '收起表格' : `展开全部 ${rows.length} 行（当前显示前 ${ROW_LIMIT} 行）`)
        ) : null
      ));
      continue;
    }

    // Lists (group contiguous list items preserving indent for nested display)
    if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])) {
        const rawL = lines[i];
        const indent = rawL.length - rawL.trimStart().length;
        const text = rawL.trim().replace(/^(?:[-*+]|\d+\.)\s+/, '');
        items.push({ indent: Math.min(3, Math.floor(indent / 2)), text, ordered: /^\d+\./.test(rawL.trim()) });
        i++;
      }
      // group ordered vs unordered into ul/ol simple blocks
      const children = [];
      let group = null, gIdx = 0;
      const flush = () => {
        if (!group) return;
        const Tag = group.ordered ? 'ol' : 'ul';
        children.push(h(Tag, { key: `lst${gIdx++}`, style: { paddingLeft: '20px' } }, ...group.items));
        group = null;
      };
      items.forEach((it, ii) => {
        if (!group || group.ordered !== it.ordered) { flush(); group = { ordered: it.ordered, items: [] }; }
        group.items.push(h('li', { key: ii, style: { marginLeft: it.indent * 16 } }, renderInline(it.text, ctxObj, `li${bi}-${ii}`)));
      });
      flush();
      blocks.push(h('div', { key: `b${bi++}`, className: 'pa-doc-list' }, ...children));
      continue;
    }

    // Paragraph
    const p = [line];
    i++;
    while (i < lines.length) {
      const nt = lines[i].trim();
      if (!nt || nt.startsWith('```') || /^#{1,4}\s/.test(nt) || nt.startsWith('>') || (nt.startsWith('|') && lines[i + 1] && lines[i + 1].includes('---')) || /^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i]) || /^(-{3,})$/.test(nt)) break;
      p.push(lines[i]); i++;
    }
    blocks.push(h('p', { key: `b${bi++}` }, ...renderInline(p.join(' '), ctxObj, `p${bi}`)));
  }

  const visibleBlocks = blocks.slice(0, expandForFind ? blocks.length : limit);
  return h('div', { className: 'pa-doc', ref: articleRef }, ...visibleBlocks,
    !expandForFind && blocks.length > limit ? h('div', { style: { padding: '14px 0' } },
      h('button', { className: 'pa-btn', onClick: () => setLimit((v) => v + 100) },
        `继续加载（已显示 ${Math.min(limit, blocks.length)} / ${blocks.length} 个段落）`)
    ) : null
  );
}

// ---------------- Code viewer modal ----------------

function CodeViewerModal({ target, root, rpcCall, onClose }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [copyState, setCopyState] = useState('');
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findInfo, setFindInfo] = useState({ total: 0, index: 0 });
  const scrollRef = useRef(null);
  const findInputRef = useRef(null);
  const findRangesRef = useRef([]);
  const dialogRef = useDialogA11y(onClose);

  useEffect(() => {
    let alive = true;
    setLoading(true); setErr('');
    rpcCall('source', { root, file: target.file, line: target.line, endLine: target.endLine })
      .then((d) => {
        if (!alive) return;
        setData(d); setLoading(false);
      })
      .catch((e) => { if (alive) { setErr(e.message || String(e)); setLoading(false); } });
    return () => { alive = false; };
  }, [root, target.file, target.line, target.endLine]);

  useEffect(() => {
    if (!data || !scrollRef.current) return;
    const el = scrollRef.current.querySelector('[data-focus="1"]');
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' });
  }, [data]);

  useEffect(() => {
    if (!copyState) return undefined;
    const t = setTimeout(() => setCopyState(''), 1800);
    return () => clearTimeout(t);
  }, [copyState]);

  useEffect(() => {
    setFindOpen(false); setFindQuery(''); setFindInfo({ total: 0, index: 0 });
    clearFindHighlights('pa-modal-find');
  }, [target.file]);

  useEffect(() => () => clearFindHighlights('pa-modal-find'), []);

  useEffect(() => {
    if (!findOpen || !findQuery.trim() || !data) {
      clearFindHighlights('pa-modal-find');
      findRangesRef.current = [];
      setFindInfo({ total: 0, index: 0 });
      return undefined;
    }
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (cancelled) return;
        const box = scrollRef.current;
        if (!box) return;
        const ranges = findTextRanges(box, findQuery.trim());
        findRangesRef.current = ranges;
        applyFindHighlights(ranges, ranges.length ? 0 : -1, 'pa-modal-find');
        setFindInfo({ total: ranges.length, index: 0 });
        if (ranges.length) scrollToFindRange(ranges[0]);
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(raf); };
  }, [findOpen, findQuery, data]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault(); e.stopPropagation();
        let prefill = '';
        try { const sel = window.getSelection(); prefill = (sel && sel.toString().trim()) || ''; if (prefill.length > 80) prefill = ''; } catch { /* ignore */ }
        setFindQuery((prev) => prefill || prev || target.query || '');
        setFindOpen(true);
        requestAnimationFrame(() => { const el = findInputRef.current; if (el) { el.focus(); el.select(); } });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [target.query]);

  const goFindModal = (delta) => {
    const ranges = findRangesRef.current || [];
    if (!ranges.length) return;
    const total = ranges.length;
    const cur = findInfo.index >= 0 && findInfo.index < total ? findInfo.index : 0;
    const ni = (cur + delta + total) % total;
    setFindInfo({ total, index: ni });
    applyFindHighlights(ranges, ni, 'pa-modal-find');
    scrollToFindRange(ranges[ni]);
  };

  const missingFile = Boolean(err) && /ENOENT|no such file|not found/i.test(err);
  return h('div', { className: 'pa-modal-mask', onMouseDown: (e) => { if (e.target === e.currentTarget) onClose(); } },
    h('div', { className: 'pa-modal', role: 'dialog', 'aria-modal': true, 'aria-label': '源码查看器', ref: dialogRef },
      h('div', { className: 'pa-modal-head' },
        h('div', { style: { minWidth: 0, flex: 1 } },
          h('div', { style: { fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, target.file),
          h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginTop: 2 } },
            data ? `共 ${data.totalLines} 行 · 当前显示 L${data.startLine}–L${data.endLine}${target.line ? ` · 目标位置 L${target.line}` : ''}` : '正在读取源码…')
        ),
        h('div', { style: { display: 'flex', gap: 8 } },
          h('button', {
            className: 'pa-btn',
            onClick: async () => {
              const ref = `${target.file}${target.line ? '#L' + target.line : ''}`;
              const ok = await copyText(ref);
              setCopyState(ok ? '已复制 ✓' : '复制失败');
            },
          }, copyState || '复制路径引用'),
          h('button', { className: 'pa-btn', onClick: onClose, 'data-autofocus': '1' }, '关闭 (Esc)')
        )
      ),
      findOpen ? h(FindBar, {
        inputRef: findInputRef, query: findQuery, info: findInfo,
        onChange: (v) => setFindQuery(v), onNext: () => goFindModal(1), onPrev: () => goFindModal(-1),
        onClose: () => { setFindOpen(false); setFindQuery(''); },
        placeholder: '在当前源码中查找…', className: 'pa-findbar-modal',
      }) : null,
      h('div', { className: 'pa-code-lines', ref: scrollRef },
        loading ? h('div', { style: { padding: 24, color: 'var(--dsw-alias-label-secondary)' } }, '加载中…') :
        err ? h('div', { style: { padding: 24, color: missingFile ? 'var(--dsw-alias-label-secondary)' : 'var(--dsw-alias-state-error-primary)' } },
          h('div', { style: { fontWeight: 600, marginBottom: 6, color: 'var(--dsw-alias-label-primary)' } }, missingFile ? '未找到该源码文件' : '读取源码失败'),
          h('div', { style: { lineHeight: 1.7 } }, missingFile ? `未在项目中找到 ${target.file}。它可能是文档里的标识符、占位写法，或文件已被移动/删除。` : err)
        ) :
        data ? data.lines.map((ln) => {
          const isFocus = target.line ? (ln.n >= (data.focusLine || target.line) && ln.n <= (data.focusEnd && target.endLine && (data.focusEnd - target.line) < 60 ? data.focusEnd : target.line)) : false;
          return h('div', {
            key: ln.n, className: 'pa-code-line', 'data-focus': isFocus ? '1' : undefined,
            style: isFocus ? { background: 'color-mix(in srgb, var(--dsw-alias-link, #4176e6) 14%, transparent)' } : undefined,
          },
            h('span', { className: 'pa-code-ln' }, ln.n),
            h('span', { className: 'pa-code-text' }, ...highlightTextParts(ln.text || ' ', target.query || ''))
          );
        }) : null
      )
    )
  );
}
