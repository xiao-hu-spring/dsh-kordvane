// Deep Java parser: annotations, Spring REST endpoints, service methods & calls,
// JPA entities/fields/relations, enums, scheduled/event triggers, DTO records.

function buildLineIndex(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1);
  const lineAt = (off) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= off) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
  return { starts, lineAt };
}

function matching(code, openIdx, openCh, closeCh) {
  if (openIdx < 0 || code[openIdx] !== openCh) return -1;
  let d = 0;
  for (let i = openIdx; i < code.length; i++) {
    const c = code[i];
    if (c === openCh) d++;
    else if (c === closeCh) { d--; if (d === 0) return i; }
  }
  return -1;
}

// Scan '@Name(...)' annotations in a raw source segment. Returns {name, args, start, end, line}
export function parseAnnotations(raw, lineAt, baseOffset = 0) {
  const out = [];
  let i = 0;
  const n = raw.length;
  while (i < n) {
    const c = raw[i];
    if (c === '"' || c === "'") {
      const q = c; i++;
      while (i < n) { if (raw[i] === '\\') { i += 2; continue; } if (raw[i] === q) { i++; break; } i++; }
      continue;
    }
    if (c === '@') {
      const m = raw.slice(i + 1).match(/^[A-Za-z_$][\w$.]*/);
      if (!m || /^interface\b/.test(raw.slice(i + 1))) { i++; continue; }
      const name = m[0];
      let j = i + 1 + name.length;
      while (j < n && /\s/.test(raw[j])) j++;
      let args = '';
      let end = j;
      if (raw[j] === '(') {
        let d = 0; let k = j;
        for (; k < n; k++) {
          const ch = raw[k];
          if (ch === '"' || ch === "'") {
            const q = ch; k++;
            while (k < n) { if (raw[k] === '\\') { k += 2; continue; } if (raw[k] === q) break; k++; }
            continue;
          }
          if (ch === '(') d++;
          else if (ch === ')') { d--; if (d === 0) { k++; break; } }
        }
        args = raw.slice(j + 1, Math.max(j + 1, k - 1));
        end = k;
      }
      out.push({ name, short: name.split('.').pop(), args, start: baseOffset + i, end: baseOffset + end, line: lineAt(baseOffset + i) });
      i = end;
      continue;
    }
    i++;
  }
  return out;
}

function extractStrings(s) {
  const out = [];
  const re = /"((?:\\.|[^"\\])*)"/g;
  let m;
  while ((m = re.exec(String(s || '')))) out.push(m[1].replace(/\\"/g, '"'));
  return out;
}

function normPath(p) {
  if (!p) return '/';
  let s = String(p).trim();
  if (!/^https?:/i.test(s) && !s.startsWith('/')) s = '/' + s;
  return s.replace(/\/{2,}/g, '/').replace(/(.+)\/$/, '$1');
}
function joinPath(base, sub) {
  if (!base) return normPath(sub || '/');
  if (!sub || sub === '/') return normPath(base);
  return normPath(String(base).replace(/\/$/, '') + '/' + String(sub).replace(/^\//, ''));
}

function extractMappingPaths(args) {
  if (!args || !args.trim()) return [''];
  const named = args.match(/\b(?:value|path)\s*=\s*(?:\{([^}]*)\}|("(?:\\.|[^"\\])*"))/);
  if (named) {
    const strs = extractStrings(named[0]);
    if (strs.length) return strs;
  }
  const strs = extractStrings(args);
  return strs.length ? [strs[0]] : [''];
}

function annSummary(anns) {
  let summary = '', description = '';
  for (const a of anns) {
    if (a.short === 'Operation') {
      const s = a.args.match(/summary\s*=\s*"((?:\\.|[^"\\])*)"/);
      const d = a.args.match(/description\s*=\s*"((?:\\.|[^"\\])*)"/);
      if (s) summary = s[1].replace(/\\"/g, '"');
      if (d) description = d[1].replace(/\\"/g, '"');
    } else if (a.short === 'ApiOperation') {
      const v = a.args.match(/value\s*=\s*"((?:\\.|[^"\\])*)"/) || a.args.match(/^"((?:\\.|[^"\\])*)"/);
      if (v && !summary) summary = v[1];
    }
    if (!summary && (a.short === 'Tag' || a.short === 'Schema')) {
      const d = a.args.match(/description\s*=\s*"((?:\\.|[^"\\])*)"/);
      if (d && !description) description = d[1];
    }
  }
  return { summary, description };
}

function extractPermission(anns) {
  const out = [];
  for (const a of anns) {
    if (['PreAuthorize', 'PostAuthorize', 'SaCheckPermission', 'RequiresPermissions', 'HasAuthority'].includes(a.short)) {
      for (const s of extractStrings(a.args)) {
        for (const t of s.match(/[\w-]+:[\w-]+|[\w.-]+/g) || []) out.push(t);
      }
      if (!a.args.includes('"')) for (const t of a.args.match(/[\w-]+:[\w-]+|[\w.-]+/g) || []) out.push(t);
    }
  }
  return [...new Set(out)].slice(0, 8);
}

function cleanJavadoc(txt) {
  return String(txt || '')
    .replace(/\/\*+|\*+\//g, '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\*\s?/, '').trim())
    .filter((l) => l && !l.startsWith('@') && !l.includes('@author'))
    .slice(0, 2)
    .join(' ')
    .slice(0, 220);
}

function precedingJavadoc(src, beforeOffset) {
  const before = src.slice(Math.max(0, beforeOffset - 1200), beforeOffset).replace(/\s+$/, '');
  const m = before.match(/\/\*\*([\s\S]*?)\*\/\s*(?:@[\w.]+(?:\([^)]*\))?\s*)*$/);
  if (m) return cleanJavadoc(m[1]);
  return '';
}

function normalizeParam(p) {
  // remove annotations (with balanced parens) and modifiers; return type/name and annotations meta
  const data = { raw: p.trim(), annotations: [], name: '', type: '', location: 'query', required: true };
  let s = p.trim();
  const anns = parseAnnotations(s, () => 1);
  data.annotations = anns.map((a) => ({ short: a.short, args: a.args }));
  // strip annotation text from s
  let out = ''; let i = 0;
  while (i < s.length) {
    if (s[i] === '@') {
      const m = s.slice(i + 1).match(/^[A-Za-z_$][\w$.]*/);
      if (m) {
        let j = i + 1 + m[0].length;
        let k = j; while (k < s.length && /\s/.test(s[k])) k++;
        if (s[k] === '(') {
          let d = 0; let e = k;
          for (; e < s.length; e++) {
            if (s[e] === '(') d++; else if (s[e] === ')') { d--; if (d === 0) { e++; break; } }
          }
          j = e;
        }
        i = j; continue;
      }
    }
    out += s[i++];
  }
  s = out.replace(/\bfinal\s+/g, '').replace(/\s+/g, ' ').trim();
  const m = s.match(/^(.+?)\s+([A-Za-z_$][\w$]*)$/);
  if (m) { data.type = m[1].trim(); data.name = m[2]; } else { data.name = s; }
  for (const a of data.annotations) {
    if (a.short === 'PathVariable' || a.short === 'RequestAttribute') data.location = 'path';
    else if (a.short === 'RequestBody') { data.location = 'body'; data.required = true; }
    else if (a.short === 'RequestParam' || a.short === 'RequestHeader' || a.short === 'RequestPart') {
      data.location = a.short === 'RequestParam' ? 'query' : a.short === 'RequestHeader' ? 'header' : 'form';
      const req = a.args.match(/required\s*=\s*(true|false)/);
      if (req) data.required = req[1] === 'true';
    } else if (a.short === 'Pageable' || a.short === 'ModelAttribute') data.location = 'pageable';
  }
  if (/^Pageable$/.test(data.type)) data.location = 'pageable';
  if (/^HttpServletRequest$|^HttpServletResponse$/.test(data.type)) data.location = 'servlet';
  return data;
}

function splitTopLevel(str, sep = ',') {
  const out = []; let cur = ''; let d = 0; let a = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '"' || c === "'") { const q = c; cur += c; i++; while (i < str.length) { cur += str[i]; if (str[i] === '\\') { i++; cur += str[i] || ''; i++; continue; } if (str[i] === q) break; i++; } continue; }
    if (c === '(' || c === '<' || c === '{' || c === '[') { a++; if (c === '(') d++; }
    else if (c === ')' || c === '>' || c === '}' || c === ']') { a--; if (c === ')') d--; }
    if (c === sep && d === 0 && a <= 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

function stripAnnotations(codeNoAnn) {
  // code without annotations/modifiers helpers
  return codeNoAnn.replace(/^\s+|\s+$/g, '');
}

function parseTypeHeader(codeOnly, afterName, beforeBrace) {
  const header = codeOnly.slice(afterName, beforeBrace);
  const m = header.match(/^\s*(?:<[^>]*>)?\s*(?:\(([\s\S]*?)\))?\s*(?:extends\s+([\w$.,\s<>?\[\]]+?))?\s*(?:implements\s+([\w$.,\s<>?\[\]]+?))?\s*$/);
  let recordParams = '';
  if (m && m[1] !== undefined) recordParams = m[1];
  const ext = m && m[2] ? m[2].trim() : '';
  const impl = m && m[3] ? m[3].trim() : '';
  const cleanList = (s) => s ? s.split(',').map((x) => x.replace(/<.*>/, '').trim()).filter(Boolean) : [];
  return { recordParams, extends: cleanList(ext).join(','), implements: cleanList(impl).join(',') };
}

export function parseJavaDeep(src, relPath, noComments, codeOnly) {
  const { lineAt } = buildLineIndex(src);
  const result = { package: '', imports: [], types: [], endpoints: [], symbols: [], models: [], enums: [] };
  const pkgM = noComments.match(/^\s*package\s+([\w.]+)\s*;/m);
  if (pkgM) result.package = pkgM[1];
  for (const m of noComments.matchAll(/^\s*import\s+(static\s+)?([\w*$.]+)\s*;/gm)) {
    result.imports.push({ source: m[2], line: lineAt(m.index), names: [m[2].split('.').pop()], isStatic: Boolean(m[1]) });
  }

  // depth per char for codeOnly
  const depth = new Int32Array(codeOnly.length + 1);
  let d = 0;
  for (let i = 0; i < codeOnly.length; i++) {
    depth[i] = d;
    const c = codeOnly[i];
    if (c === '{') d++;
    else if (c === '}') d = Math.max(0, d - 1);
  }
  depth[codeOnly.length] = d;

  function prevBoundary(idx, targetDepth) {
    for (let i = idx - 1; i >= 0; i--) {
      if (depth[i] === targetDepth && (codeOnly[i] === ';' || codeOnly[i] === '{' || codeOnly[i] === '}')) return i;
      if (depth[i] < targetDepth) return i;
    }
    return -1;
  }

  const declRe = /\b(class|interface|record|enum|@interface)\s+([A-Za-z_$][\w$]*)/g;
  let m;
  while ((m = declRe.exec(codeOnly))) {
    const keywordIdx = m.index;
    const kw = m[1];
    const name = m[2];
    // skip if immediately preceded by dot (Foo.class) or identifier chars (e.g. myclass)
    const pb = keywordIdx - 1;
    if (pb >= 0 && (codeOnly[pb] === '.' || /[\w$]/.test(codeOnly[pb]))) continue;
    // skip keyword used as method/var names (next non-space after name must be one of { ( < extends implements , ; etc.)
    let nextNonSpace = m.index + m[0].length; while (nextNonSpace < codeOnly.length && /\s/.test(codeOnly[nextNonSpace])) nextNonSpace++;
    const nextCh = codeOnly[nextNonSpace] || '';
    if (!['{', '(', '<', 'e', 'i', 's'].includes(nextCh) && !/^(?:extends|implements)\b/.test(codeOnly.slice(nextNonSpace))) continue;
    let ob = codeOnly.indexOf('{', m.index + m[0].length);
    const semi = codeOnly.indexOf(';', m.index + m[0].length);
    if (ob < 0 || (semi >= 0 && semi < ob)) continue;
    const headerCheck = codeOnly.slice(m.index + m[0].length, ob);
    // allow generics/params/extends; reject assignments or method bodies by checking pure header chars & semicolon
    if (/[;]/.test(headerCheck.replace(/<[^>]*>/g, '').replace(/\([^)]*\)/g, ''))) continue;
    const close = matching(codeOnly, ob, '{', '}');
    if (close < 0) continue;
    const declDepth = depth[keywordIdx];
    if (declDepth > 6) continue;
    const bnd = prevBoundary(keywordIdx, declDepth);
    const annRaw = noComments.slice(Math.max(0, bnd + 1), keywordIdx);
    const anns = parseAnnotations(annRaw, lineAt, Math.max(0, bnd + 1));
    // restrict to annotations after the last non-annotation token in annRaw (e.g. previous member may end right before boundary)
    const annNames = new Set(anns.map((a) => a.short));
    const startOff = anns.length ? anns[0].start : keywordIdx;
    const startLine = lineAt(startOff);
    const doc = precedingJavadoc(src, bnd + 1) || '';
    const hdr = parseTypeHeader(codeOnly, m.index + m[0].length, ob);
    const type = {
      name, kind: kw === '@interface' ? 'annotation' : kw, parent: null, package: result.package,
      annotations: [...annNames], extends: hdr.extends, implements: hdr.implements,
      line: startLine, nameLine: lineAt(keywordIdx), endLine: lineAt(close), doc,
      fields: [], methods: [], table: '', recordParams: hdr.recordParams,
    };
    for (const a of anns) {
      if (a.short === 'Table') { const v = a.args.match(/name\s*=\s*"([^"]+)"/); if (v) type.table = v[1]; }
      if (a.short === 'RequestMapping') type.requestMappingPaths = extractMappingPaths(a.args);
    }
    const info = annSummary(anns);
    if (info.summary) type.summary = info.summary;
    if (info.description) type.description = info.description;

    // record components
    if (kw === 'record' && hdr.recordParams) {
      for (const cp of splitTopLevel(hdr.recordParams)) {
        const np = normalizeParam(cp);
        if (np.name) type.fields.push({ name: np.name, type: np.type, annotations: [], column: '', id: false, relation: '', component: true, line: startLine });
      }
    }

    // enum constants
    let scanStart = ob + 1;
    let enumValues = [];
    if (kw === 'enum') {
      // find first ';' at body depth
      let semiIdx = -1;
      for (let i = ob + 1; i < close; i++) {
        if (depth[i] === declDepth + 1 && codeOnly[i] === ';') { semiIdx = i; break; }
      }
      const constEnd = semiIdx >= 0 ? semiIdx : close;
      const constRawNoComments = noComments.slice(ob + 1, constEnd);
      for (const cm of constRawNoComments.matchAll(/(?:^|,)\s*([A-Z][A-Z0-9_]*)\s*(?:\(([^)]*)\))?/g)) {
        let val = '';
        if (cm[2]) {
          const arg = cm[2].trim();
          if (/^(-?\d+|"[^"]*"|'[^']*')$/.test(arg)) val = arg.replace(/^["']|["']$/g, '');
        }
        enumValues.push({ name: cm[1], value: val });
      }
      type.enumValues = enumValues;
      result.enums.push({ name, values: enumValues, file: relPath, line: startLine });
      scanStart = semiIdx >= 0 ? semiIdx + 1 : close;
    }

    if (kw !== 'annotation' && kw !== 'enum') {
      scanMembers(type, codeOnly, noComments, ob + 1, close, declDepth, anns, result, relPath, lineAt);
    } else if (kw === 'enum') {
      // enums can still have methods/fields after constants
      if (scanStart < close) scanMembers(type, codeOnly, noComments, scanStart, close, declDepth, null, result, relPath, lineAt);
    } else if (kw === 'interface') {
      // already scanned in non-enum branch
    }
    result.types.push(type);
  }

  // resolve parent types & inherited public methods maybe
  for (const t of result.types) {
    let parent = null;
    for (const p of result.types) {
      if (p === t) continue;
      if (p.line <= t.line && p.endLine >= t.endLine && (p.endLine - p.line) > (t.endLine - t.line)) {
        if (!parent || (p.endLine - p.line) < (parent.endLine - parent.line)) parent = p;
      }
    }
    if (parent) { t.parent = parent.name; t.parentFqn = parent.parent ? `${parent.parent}.${parent.name}` : parent.name; }
  }

  // build endpoints for Spring controllers
  for (const t of result.types) {
    if (!t.annotations.includes('RestController') && !t.annotations.includes('Controller')) continue;
    const basePaths = t.requestMappingPaths && t.requestMappingPaths.length ? t.requestMappingPaths : [''];
    const typeTag = t.summary || t.doc || '';
    for (const meth of t.methods) {
      if (!meth.mapping) continue;
      const map = meth.mapping;
      const httpMethods = map.methods && map.methods.length ? map.methods : ['ANY'];
      for (const base of basePaths) {
        for (const sub of map.paths.length ? map.paths : ['']) {
          for (const hm of httpMethods) {
            result.endpoints.push({
              method: hm, path: joinPath(base, sub), handler: meth.name, controller: t.name,
              file: relPath, line: map.line, framework: 'Spring',
              summary: meth.summary || map.summary || typeTag || '',
              description: meth.description || map.description || '',
              params: meth.params.filter((p) => p.location !== 'servlet' && p.location !== 'pageable').map((p) => ({ name: p.name, in: p.location, required: p.required, type: p.type })),
              returns: meth.returns || '',
              permission: meth.permission && meth.permission.length ? meth.permission : undefined,
              transactional: meth.transactional || undefined,
            });
          }
        }
      }
    }
  }

  // Build symbol list
  for (const t of result.types) {
    const kind = t.kind === 'interface' ? 'interface' : t.kind === 'enum' ? 'enum' : t.kind === 'record' ? 'record' : 'class';
    const tName = t.parent ? `${t.parent}.${t.name}` : t.name;
    result.symbols.push({
      name: t.name, kind, parent: t.parent || undefined, line: t.nameLine, endLine: t.endLine,
      signature: `${t.kind} ${t.name}${t.extends ? ' extends ' + t.extends : ''}${t.implements ? ' implements ' + t.implements : ''}`.slice(0, 180),
      exported: t.annotations.length > 0 || /^public\b/.test(cleanFirstLine(src, lineAt(t.nameLine)) || '') || !t.parent,
      doc: t.summary || t.doc || t.description || '',
    });
    for (const meth of t.methods) {
      if (!meth.name) continue;
      result.symbols.push({
        name: meth.name, kind: 'method', parent: t.name, line: meth.line, endLine: meth.endLine,
        signature: meth.signature.slice(0, 180), exported: meth.modifiers?.includes('public') || !meth.modifiers?.length,
        doc: meth.summary || meth.doc || '',
      });
    }
    if (t.annotations.includes('Entity') || t.table) {
      result.models.push({
        name: t.name, kind: 'entity', table: t.table || '', line: t.nameLine, framework: 'JPA',
        fields: t.fields.filter((f) => !f.static).map((f) => `${f.column || f.name}: ${f.type}${f.id ? ' (PK)' : ''}${f.relation ? ` -> ${f.relation}` : ''}`).slice(0, 60),
        columns: t.fields.filter((f) => !f.static).map((f) => ({ name: f.name, column: f.column || f.name, type: f.type, id: Boolean(f.id), relation: f.relation || '', line: f.line })),
      });
    }
  }

  return result;
}

function cleanFirstLine(src, lineNo) {
  const arr = String(src).split(/\r?\n/);
  return arr[lineNo - 1] || '';
}

function scanMembers(type, codeOnly, noComments, bodyStart, bodyEnd, declDepth, classAnns, result, relPath, lineAt) {
  const bodyCode = codeOnly.slice(bodyStart, bodyEnd);
  const bodyRaw = noComments.slice(bodyStart, bodyEnd);
  const bodyDepth = (idx) => {
    // depth relative to body start; compute lazily per char with cache
    let d = 0;
    for (let i = 0; i < idx; i++) { if (bodyCode[i] === '{') d++; else if (bodyCode[i] === '}') d--; }
    return d;
  };
  const cache = new Map();
  const depthAt = (idx) => {
    if (cache.has(idx)) return cache.get(idx);
    let d = 0;
    for (let i = 0; i < idx; i++) { const c = bodyCode[i]; if (c === '{') d++; else if (c === '}') d--; }
    cache.set(idx, d);
    return d;
  };

  let pos = 0;
  const n = bodyCode.length;
  while (pos < n) {
    // find start of next member (non-space)
    while (pos < n && /\s/.test(bodyCode[pos])) pos++;
    if (pos >= n) break;
    if (bodyCode[pos] === ';' || bodyCode[pos] === '}') { pos++; continue; }
    const memberStart = pos;
    // skip nested type declarations (handled separately)
    const rest = bodyCode.slice(pos);
    const typeDecl = rest.match(/^(?:(?:@[\w.]+(?:\([^)]*\))?\s*)*(?:public|protected|private|static|final|abstract|sealed|non-sealed|strictfp|\s)*)?(class|interface|record|enum|@interface)\s+[A-Za-z_$][\w$]*/);
    if (typeDecl) {
      const ob = bodyCode.indexOf('{', pos + typeDecl[0].length);
      if (ob >= 0) { const cl = matching(bodyCode, ob, '{', '}'); pos = cl >= 0 ? cl + 1 : n; continue; }
    }
    // scan member
    let i = pos;
    let paren = 0;
    let sawEq = false;
    let hit = '';
    let braceIdx = -1;
    for (; i < n; i++) {
      const c = bodyCode[i];
      if (c === '(') { paren++; continue; }
      if (c === ')') { paren--; continue; }
      if (paren > 0) continue;
      if (c === '=' && bodyCode[i + 1] !== '>') sawEq = true;
      if (c === ';') { hit = ';'; break; }
      if (c === '{') {
        const cl = matching(bodyCode, i, '{', '}');
        if (cl < 0) { i = n; break; }
        if (sawEq) {
          // array/object initializer for a field: skip block and keep scanning
          i = cl; continue;
        }
        hit = '{'; braceIdx = i; break;
      }
    }
    if (!hit) break;
    const endIdx = hit === ';' ? i : braceIdx;
    const declCode = bodyCode.slice(memberStart, endIdx);
    const declRaw = bodyRaw.slice(memberStart, Math.min(bodyRaw.length, endIdx));
    const anns = parseAnnotations(declRaw, lineAt, bodyStart + memberStart);
    const memberEnd = hit === ';' ? i + 1 : (matching(bodyCode, braceIdx, '{', '}') + 1 || n);
    pos = memberEnd > pos ? memberEnd : i + 1;
    if (!declCode.trim()) continue;

    // remove annotation blocks from declCode for signature parse (codeOnly strings are blanked so annotations have empty args)
    let declNoAnn = '';
    {
      let k = 0;
      while (k < declCode.length) {
        if (declCode[k] === '@') {
          const mm = declCode.slice(k + 1).match(/^[A-Za-z_$][\w$.]*/);
          if (mm) {
            let j = k + 1 + mm[0].length;
            let t = j; while (t < declCode.length && /\s/.test(declCode[t])) t++;
            if (declCode[t] === '(') {
              let dd = 0; let e = t;
              for (; e < declCode.length; e++) { if (declCode[e] === '(') dd++; else if (declCode[e] === ')') { dd--; if (dd === 0) { e++; break; } } }
              j = e;
            }
            k = j; continue;
          }
        }
        declNoAnn += declCode[k++];
      }
    }
    const mods = [];
    let sig = declNoAnn.trim();
    const modRe = /^(public|protected|private|static|final|abstract|synchronized|native|default|strictfp|transient|volatile)\b\s*/;
    let mm2;
    while ((mm2 = sig.match(modRe))) { mods.push(mm2[1]); sig = sig.slice(mm2[0].length).trim(); }
    // skip leading generic method type params <T>
    if (sig.startsWith('<')) {
      let dd = 0; let k = 0;
      for (; k < sig.length; k++) { if (sig[k] === '<') dd++; else if (sig[k] === '>') { dd--; if (dd === 0) { k++; break; } } }
      sig = sig.slice(k).trim();
    }

    if (hit === '{') {
      // method / constructor / initializer block
      const pIdx = sig.indexOf('(');
      if (pIdx < 0) continue; // initializer block or weird; skip
      // find matching ')' of signature
      let dd = 0; let pEnd = -1;
      for (let k = pIdx; k < sig.length; k++) {
        if (sig[k] === '(') dd++;
        else if (sig[k] === ')') { dd--; if (dd === 0) { pEnd = k; break; } }
      }
      if (pEnd < 0) continue;
      const head = sig.slice(0, pIdx).trim();
      const nameM = head.match(/([A-Za-z_$][\w$]*)\s*$/);
      if (!nameM) continue;
      const methName = nameM[1];
      const beforeName = head.slice(0, nameM.index).trim();
      const isCtor = !beforeName || beforeName === type.name;
      if (['if', 'for', 'while', 'switch', 'catch', 'synchronized', 'try'].includes(methName)) continue;
      const paramsRaw = sig.slice(pIdx + 1, pEnd);
      const params = paramsRaw.trim() ? splitTopLevel(paramsRaw).map(normalizeParam) : [];
      const returns = isCtor ? type.name : beforeName.replace(/^<[^>]+>\s*/, '').trim();
      const rawDecl = declRaw; // annotations text
      const line = lineAt(bodyStart + memberStart + (rawDecl.match(/^\s*/)?.[0].length || 0));
      const meth = {
        name: methName, isConstructor: isCtor, returns, params, modifiers: mods,
        line, endLine: lineAt(bodyStart + Math.max(braceIdx, memberEnd - 1)), signature: sig.replace(/\s+/g, ' ').slice(0, 200),
        annotations: anns.map((a) => a.short), doc: '', summary: '', description: '',
        transactional: anns.some((a) => a.short === 'Transactional'),
      };
      const info = annSummary(anns);
      meth.summary = info.summary; meth.description = info.description;
      meth.doc = precedingJavadocRaw(noComments, bodyStart + memberStart);
      // maps
      for (const a of anns) {
        const mapName = a.short;
        if (['GetMapping', 'PostMapping', 'PutMapping', 'DeleteMapping', 'PatchMapping', 'RequestMapping'].includes(mapName)) {
          let methods = [];
          const toHttp = { GetMapping: 'GET', PostMapping: 'POST', PutMapping: 'PUT', DeleteMapping: 'DELETE', PatchMapping: 'PATCH' };
          if (toHttp[mapName]) methods = [toHttp[mapName]];
          else {
            for (const rm of a.args.matchAll(/RequestMethod\.(\w+)/g)) methods.push(rm[1]);
            const single = a.args.match(/method\s*=\s*(?:RequestMethod\.)?['"]?(\w+)/);
            if (!methods.length && single && ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'TRACE'].includes(single[1].toUpperCase())) methods = [single[1].toUpperCase()];
          }
          meth.mapping = { paths: extractMappingPaths(a.args), methods, line: a.line, summary: info.summary, description: info.description };
          break;
        }
      }
      meth.permission = extractPermission(anns);
      const trig = anns.filter((a) => ['Scheduled', 'EventListener', 'TransactionalEventListener', 'Async', 'KafkaListener', 'RabbitListener', 'Cacheable', 'CacheEvict'].includes(a.short));
      if (trig.length) meth.triggers = trig.map((a) => ({ type: a.short, args: a.args.slice(0, 160) }));
      // body calls
      const body = bodyCode.slice(braceIdx + 1, bodyEnd).slice(0, matching(bodyCode, braceIdx, '{', '}') - braceIdx - 1);
      const calls = new Set();
      for (const cm of body.matchAll(/([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
        const recv = cm[1], fn = cm[2];
        if (['System', 'String', 'Objects', 'Math', 'List', 'Map', 'Set', 'Arrays', 'Collections', 'Optional', 'Stream', 'Assert', 'log', 'logger'].includes(recv) && fn !== 'of') continue;
        calls.add(`${recv}.${fn}`);
      }
      for (const cm of body.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) {
        const fn = cm[1];
        if (['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'throw', 'super', 'this', 'assert', 'synchronized'].includes(fn)) continue;
        calls.add(fn);
      }
      if (calls.size) meth.calls = [...calls].slice(0, 40);
      if (!isCtor) type.methods.push(meth);
      continue;
    }

    // hit === ';' -> field or abstract method
    let fieldAssignBeforeParen = false;
    if (hit === ';') {
      const fp = sig.indexOf('(');
      const fe = sig.indexOf('=');
      if (fp >= 0 && fe >= 0 && fe < fp) fieldAssignBeforeParen = true;
    }
    if (hit === ';' && sig.includes('(') && !fieldAssignBeforeParen) {
      // abstract/interface method declaration
      const pIdx = sig.indexOf('(');
      let dd2 = 0, pEnd = -1;
      for (let k = pIdx; k < sig.length; k++) { if (sig[k] === '(') dd2++; else if (sig[k] === ')') { dd2--; if (dd2 === 0) { pEnd = k; break; } } }
      if (pEnd > 0) {
        const head = sig.slice(0, pIdx).trim();
        const nameM = head.match(/([A-Za-z_$][\w$]*)\s*$/);
        if (nameM) {
          const paramsRaw = sig.slice(pIdx + 1, pEnd);
          const returns = head.slice(0, nameM.index).trim().replace(/^<[^>]+>\s*/, '');
          const meth = {
            name: nameM[1], isConstructor: false, returns, params: paramsRaw.trim() ? splitTopLevel(paramsRaw).map(normalizeParam) : [],
            modifiers: mods, line: lineAt(bodyStart + memberStart), endLine: lineAt(bodyStart + i), signature: sig.replace(/\s+/g, ' ').slice(0, 200),
            annotations: anns.map((a) => a.short), doc: precedingJavadocRaw(noComments, bodyStart + memberStart), summary: '', description: '', abstract: type.kind === 'interface',
          };
          const info = annSummary(anns); meth.summary = info.summary; meth.description = info.description;
          meth.permission = extractPermission(anns);
          type.methods.push(meth);
          continue;
        }
      }
    }

    // field
    if (hit === ';') {
      // skip static final constants? keep with static flag
      const fieldM = sig.match(/^(.+?)\s+([A-Za-z_$][\w$]*)\s*(?:=\s*[\s\S]*)?$/);
      if (!fieldM) continue;
      const fType = fieldM[1].trim().replace(/\s+/g, ' ');
      const fName = fieldM[2];
      if (fType.includes('(') || ['return', 'import', 'package'].includes(fType)) continue;
      const fAnns = anns.map((a) => ({ short: a.short, args: a.args }));
      const field = {
        name: fName, type: fType, annotations: fAnns.map((a) => a.short), static: mods.includes('static'), final: mods.includes('final'),
        line: lineAt(bodyStart + memberStart), column: '', id: false, relation: '',
      };
      for (const a of fAnns) {
        if (a.short === 'Column' || a.short === 'JoinColumn') {
          const nm = a.args.match(/name\s*=\s*"([^"]+)"/);
          if (nm) field.column = nm[1];
        }
        if (a.short === 'Id' || a.short === 'EmbeddedId') field.id = true;
        if (['ManyToOne', 'OneToMany', 'OneToOne', 'ManyToMany', 'JoinColumn'].includes(a.short)) {
          const tgt = fType.match(/<(?:\s*)?([\w.$]+)/) || fType.match(/([A-Z][\w$]*)/);
          if (tgt) field.relation = tgt[1];
          if (!field.column) field.column = '';
        }
        if (a.short === 'Formula') field.formula = true;
        if (a.short === 'Transient') field.transient = true;
      }
      if (!field.column && fName) field.column = fName;
      type.fields.push(field);
    }
  }
  void classAnns; void result; void relPath; void bodyDepth;
}

function precedingJavadocRaw(noComments, offset) {
  const before = noComments.slice(Math.max(0, offset - 600), offset);
  const m = before.match(/\/\*\*([\s\S]*?)\*\/\s*$/);
  return m ? cleanJavadoc(m[1]) : '';
}
