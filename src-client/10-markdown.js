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
      for (const lm of t.matchAll(/-->\|([^|]*)\||-\.->\|([^|]*)\|/g)) labels.push(lm[1] || lm[2] || '');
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
  const W = 196, H = 58, GAP_MAIN = 78, GAP_CROSS = 34;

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

function MermaidView({ code, showToast }) {
  const [showSrc, setShowSrc] = useState(false);
  const copySource = async () => {
    const ok = await copyText(code);
    if (typeof showToast === 'function') showToast(ok ? '已复制 Mermaid 源码' : '复制失败，请手动选择源码复制');
  };
  const model = useMemo(() => {
    try { return parseMermaid(code); } catch { return null; }
  }, [code]);

  const body = (() => {
    if (showSrc || !model || model.type === 'unsupported') {
      return h('div', { className: 'pa-codeblock', style: { margin: 0, border: 'none' } },
        h('pre', null, h('code', null, code)));
    }
    if (model.type === 'sequence') {
      const colW = 220, boxW = 176;
      const width = Math.max(560, model.parts.length * colW + 90);
      const height = Math.max(220, 130 + model.msgs.length * 56);
      const xOf = new Map(model.parts.map((p, i) => [p.id, 45 + i * colW + boxW / 2]));
      const lineColor = 'var(--dsw-alias-border-l2, #cbd5e1)';
      const txtColor = 'var(--dsw-alias-label-primary, #1f2937)';
      const secColor = 'var(--dsw-alias-label-secondary, #64748b)';
      const accent = 'var(--dsw-alias-link, #4176e6)';
      return h('div', { className: 'pa-mermaid-canvas' },
        h('svg', { width, height, viewBox: `0 0 ${width} ${height}`, style: { display: 'block' }, role: 'img' },
          h('defs', null, h('marker', { id: 'pa-seq-arrow', viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' },
            h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: accent }))),
          ...model.parts.map((p) => {
            const x = xOf.get(p.id) - boxW / 2;
            return h('g', { key: p.id },
              h('line', { x1: x + boxW / 2, y1: 60, x2: x + boxW / 2, y2: height - 24, stroke: lineColor, strokeDasharray: '5,4' }),
              h('rect', { x, y: 18, width: boxW, height: 42, rx: 8, fill: 'var(--dsw-alias-bg-layer-1, #f8fafc)', stroke: accent, strokeOpacity: 0.5 }),
              h('foreignObject', { x: x + 6, y: 20, width: boxW - 12, height: 38 },
                h('div', { xmlns: 'http://www.w3.org/1999/xhtml', style: { fontSize: '11px', lineHeight: '17px', textAlign: 'center', color: txtColor, overflow: 'hidden', maxHeight: '34px', fontFamily: 'inherit', wordBreak: 'break-word' } }, p.label))
            );
          }),
          ...model.msgs.map((m, i) => {
            const y = 100 + i * 56;
            const x1 = xOf.get(m.from), x2 = xOf.get(m.to);
            const mid = (x1 + x2) / 2;
            return h('g', { key: i },
              x1 === x2
                ? h('path', { d: `M ${x1} ${y - 12} C ${x1 + 45} ${y - 28}, ${x1 + 45} ${y + 16}, ${x1} ${y + 6}`, fill: 'none', stroke: accent, strokeWidth: 1.5, markerEnd: 'url(#pa-seq-arrow)' })
                : h('line', { x1, y1: y, x2: x2 > x1 ? x2 - 4 : x2 + 4, y2: y, stroke: m.dashed ? secColor : accent, strokeWidth: 1.5, strokeDasharray: m.dashed ? '5,4' : undefined, markerEnd: 'url(#pa-seq-arrow)' }),
              h('text', { x: x1 === x2 ? x1 + 52 : mid, y: y - 7, textAnchor: 'middle', fontSize: 11, fill: txtColor, style: { fontFamily: 'inherit' } },
                m.label.length > 44 ? m.label.slice(0, 42) + '…' : m.label)
            );
          })
        ));
    }

    if (model.type === 'er') {
      const accent = 'var(--dsw-alias-link, #4176e6)';
      const edgeColor = 'var(--dsw-alias-label-secondary, #64748b)';
      const txtColor = 'var(--dsw-alias-label-primary, #1f2937)';
      const ents = model.entities.slice(0, 24);
      const cols = ents.length <= 4 ? 2 : 3;
      const colW = 232, gapX = 64, gapY = 26, pad = 20;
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
      const relEdges = (model.relations || []).map((r, i) => {
        const a = pos.get(r.from), b = pos.get(r.to);
        if (!a || !b) return null;
        const forward = a.x <= b.x;
        const x1 = forward ? a.x + a.w : a.x, x2 = forward ? b.x : b.x + b.w;
        const y1 = a.y + 20, y2 = b.y + 20;
        const c1x = x1 + (forward ? 34 : -34), c2x = x2 - (forward ? 34 : -34);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - 8;
        return h('g', { key: 'er-rel-' + i },
          h('path', { d: `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`, fill: 'none', stroke: edgeColor, strokeOpacity: 0.7, strokeWidth: 1.4, markerEnd: 'url(#pa-er-arr)' }),
          r.label ? h('text', { x: mx, y: my, textAnchor: 'middle', fontSize: 10, fill: edgeColor, style: { fontFamily: 'inherit' } }, r.label) : null
        );
      });
      const nodes = ents.map((e) => {
        const p = pos.get(e.name);
        return h('g', { key: 'er-' + e.name },
          h('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 8, fill: 'var(--dsw-alias-bg-layer-1, #ffffff)', stroke: 'var(--dsw-alias-border-l2, #cbd5e1)' }),
          h('rect', { x: p.x, y: p.y, width: p.w, height: 28, rx: 8, fill: accent, fillOpacity: 0.12 }),
          h('text', { x: p.x + 10, y: p.y + 19, fontSize: 12.5, fontWeight: 650, fill: accent, style: { fontFamily: 'inherit' } }, e.name),
          ...e.fields.slice(0, 12).map((f, i) => h('text', { key: i, x: p.x + 10, y: p.y + 45 + i * 16, fontSize: 10.5, fill: txtColor, style: { fontFamily: 'ui-monospace, monospace' } },
            `${f.name}${f.key ? ' · ' + f.key : ''}  ${f.type}`))
        );
      });
      return h('div', { className: 'pa-mermaid-canvas' },
        h('svg', { width, height, viewBox: `0 0 ${width} ${height}`, style: { display: 'block' }, role: 'img' },
          h('defs', null, h('marker', { id: 'pa-er-arr', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' },
            h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: edgeColor }))),
          ...relEdges, ...nodes
        )
      );
    }
    if (model.type === 'state') {
      const accent = 'var(--dsw-alias-link, #4176e6)';
      const edgeColor = 'var(--dsw-alias-label-secondary, #64748b)';
      const txtColor = 'var(--dsw-alias-label-primary, #1f2937)';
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
      const NW = 190, NH = 46, gapX = 70, gapY = 26;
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
      const edges = model.transitions.map((t, i) => {
        const a = pos.get(t.from), b = pos.get(t.to);
        if (!a || !b) return null;
        const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
        const dx = Math.max(28, Math.abs(x2 - x1) * 0.4);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - 7;
        return h('g', { key: 'st-' + i },
          h('path', { d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2 - 4} ${y2}`, fill: 'none', stroke: edgeColor, strokeOpacity: 0.75, strokeWidth: 1.4, markerEnd: 'url(#pa-st-arr)' }),
          t.label ? h('text', { x: mx, y: my, textAnchor: 'middle', fontSize: 10.5, fill: edgeColor, style: { fontFamily: 'inherit' } }, t.label.slice(0, 36)) : null
        );
      });
      const nodes = states.map((s) => {
        const p = pos.get(s.id);
        if (s.id === '[*]') {
          return h('circle', { key: 'st-' + s.id, cx: p.x + 13, cy: p.y + 13, r: 11, fill: 'var(--dsw-alias-label-primary, #1f2937)' });
        }
        return h('g', { key: 'st-' + s.id },
          h('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 22, fill: 'var(--dsw-alias-bg-layer-1, #ffffff)', stroke: accent, strokeOpacity: 0.55, strokeWidth: 1.4 }),
          h('text', { x: p.x + p.w / 2, y: p.y + p.h / 2 + 4, textAnchor: 'middle', fontSize: 11.5, fontWeight: 600, fill: txtColor, style: { fontFamily: 'inherit' } }, s.label.length > 26 ? s.label.slice(0, 24) + '…' : s.label)
        );
      });
      return h('div', { className: 'pa-mermaid-canvas' },
        h('svg', { width, height, viewBox: `0 0 ${width} ${height}`, style: { display: 'block' }, role: 'img' },
          h('defs', null, h('marker', { id: 'pa-st-arr', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' },
            h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: edgeColor }))),
          ...edges, ...nodes
        )
      );
    }

    const layout = layoutFlowchart(model);
    const { pos, edges, subBoxes, totalW, totalH, isLR } = layout;
    const accent = 'var(--dsw-alias-link, #4176e6)';
    const edgeColor = 'var(--dsw-alias-label-secondary, #64748b)';
    const txtColor = 'var(--dsw-alias-label-primary, #1f2937)';
    return h('div', { className: 'pa-mermaid-canvas' },
      h('svg', { width: totalW, height: totalH, viewBox: `0 0 ${totalW} ${totalH}`, style: { display: 'block' }, role: 'img' },
        h('defs', null, h('marker', { id: 'pa-mmd-arr', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' },
          h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: accent }))),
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
          return h('g', { key: i },
            h('path', { d: `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`, fill: 'none', stroke: edgeColor, strokeOpacity: 0.65, strokeWidth: 1.4, markerEnd: 'url(#pa-mmd-arr)' }),
            e.label ? h('text', { x: mx, y: my, textAnchor: 'middle', fontSize: 10.5, fill: edgeColor, style: { fontFamily: 'inherit' } }, e.label) : null
          );
        }),
        ...layout.nodes.map((n) => {
          const p = pos.get(n.id);
          const parts = String(n.label).split('|').map((s) => s.trim()).filter(Boolean);
          const line1 = parts[0] || n.label;
          const line2 = parts.slice(1).join(' · ') || '';
          return h('g', { key: n.id },
            h('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 9, fill: 'var(--dsw-alias-bg-layer-1, #ffffff)', stroke: accent, strokeOpacity: 0.45, strokeWidth: 1.3 }),
            h('foreignObject', { x: p.x + 8, y: p.y + 6, width: p.w - 16, height: p.h - 10 },
              h('div', { xmlns: 'http://www.w3.org/1999/xhtml', style: { fontFamily: 'inherit', fontSize: '11.5px', lineHeight: '16px', color: txtColor, textAlign: 'center' } },
                h('div', { style: { fontWeight: 600, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } }, line1),
                line2 ? h('div', { style: { fontSize: '10.5px', color: edgeColor, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', marginTop: '2px' } }, line2) : null
              )
            )
          );
        })
      ));
  })();

  return h('div', { className: 'pa-mermaid' },
    h('div', { className: 'pa-mermaid-bar' },
      h('span', null, !model || model.type === 'unsupported' ? 'Mermaid 图表源码'
        : model.type === 'sequence' ? 'Mermaid 时序图'
          : model.type === 'er' ? 'Mermaid 实体关系图（ER）'
            : model.type === 'state' ? 'Mermaid 状态图'
              : 'Mermaid 架构 / 流程图'),
      h('div', { style: { display: 'flex', gap: 6 } },
        h('button', { className: 'pa-btn pa-btn-ghost', style: { padding: '1px 7px', fontSize: 11 }, onClick: copySource }, '复制源码'),
        model && model.type !== 'unsupported'
          ? h('button', { className: 'pa-btn pa-btn-ghost', style: { padding: '1px 7px', fontSize: 11 }, onClick: () => setShowSrc((v) => !v) }, showSrc ? '查看图表' : '查看源码')
          : null
      )
    ),
    body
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
    if (!err) return h(LazyMermaid, { code: this.props.code, showToast: this.props.showToast });
    return h('div', { className: 'pa-mermaid' },
      h('div', { className: 'pa-mermaid-bar' }, h('span', null, 'Mermaid 图表渲染失败（已降级为源码）')),
      h('div', { className: 'pa-mermaid-canvas' },
        h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-state-error-primary)', marginBottom: 6, whiteSpace: 'pre-wrap' } }, String((err && err.message) || err)),
        h('pre', { style: { margin: 0, whiteSpace: 'pre-wrap', fontSize: 11.5 } }, code)
      )
    );
  }
}

// Render Mermaid charts only when they enter the viewport (keeps huge pages responsive).
function LazyMermaid({ code, showToast }) {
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
  return h(MermaidView, { code, showToast });
}

// ---------------- Inline & block Markdown rendering ----------------

function parseFileRef(text) {
  // supports `src/foo/bar.ts#L12`, `path/file.py#L10-L25`, `file.ts:12` and Unicode paths
  const s = String(text).trim();
  if (/^https?:\/\//i.test(s)) return null;
  const m = s.match(/^([^\n#:|<>]+?\.[A-Za-z0-9]{1,8})(?:#L(\d+)(?:-L?(\d+))?|:(\d+)(?:-(\d+))?)?$/);
  if (!m) return null;
  if (!/[/.\\]/.test(m[1]) && !/\.(py|go|rs|java|ts|js|tsx|jsx)$/.test(m[1])) return null;
  return {
    file: m[1].replace(/\\/g, '/'),
    line: m[2] ? Number(m[2]) : (m[4] ? Number(m[4]) : null),
    endLine: m[3] ? Number(m[3]) : (m[5] ? Number(m[5]) : null),
  };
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
      if (ref && ctxObj.onOpenFile) {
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
        if (ref && ctxObj.onOpenFile) {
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

function MarkdownView({ markdown, onOpenFile, onOpenPage, currentPageId, articleRef, showToast }) {
  const [limit, setLimit] = useState(60);
  const [expandedTables, setExpandedTables] = useState({});
  useEffect(() => { setLimit(60); setExpandedTables({}); }, [markdown]);
  const ctxObj = { onOpenFile, onOpenPage, currentPageId };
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
        blocks.push(h(MermaidBoundary, { key: `b${bi++}`, code: body, showToast }));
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
      const tableExpanded = Boolean(expandedTables[tableKey]);
      const shownRows = tableExpanded ? rows : rows.slice(0, ROW_LIMIT);
      blocks.push(h('div', { key: `b${bi++}`, className: 'pa-table-wrap' },
        h('table', null,
          h('thead', null, h('tr', null, ...headers.map((hd, ci) => h('th', { key: ci }, renderInline(hd, ctxObj, `th${ci}`))))),
          h('tbody', null, ...shownRows.map((r, ri) => h('tr', { key: ri }, ...r.map((c, ci) => h('td', { key: ci }, renderInline(c, ctxObj, `td${ri}-${ci}`))))))
        ),
        rows.length > ROW_LIMIT ? h('div', { style: { padding: '8px 12px', borderTop: '1px solid var(--dsw-alias-border-l1)' } },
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

  void articleRef;
  const visibleBlocks = blocks.slice(0, limit);
  return h('div', { className: 'pa-doc' }, ...visibleBlocks,
    blocks.length > limit ? h('div', { style: { padding: '14px 0' } },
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
  const scrollRef = useRef(null);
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
      h('div', { className: 'pa-code-lines', ref: scrollRef },
        loading ? h('div', { style: { padding: 24, color: 'var(--dsw-alias-label-secondary)' } }, '加载中…') :
        err ? h('div', { style: { padding: 24, color: 'var(--dsw-alias-state-error-primary)' } }, err) :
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
