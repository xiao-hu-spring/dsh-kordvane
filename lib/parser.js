// Multi-language code fact extractor. Zero external dependencies.
// Produces line-accurate symbols, imports, endpoints, models, env refs and TODO markers.

import { parseJavaDeep } from './java-deep.js';
import { parseTsDeep } from './ts-deep.js';

const EXT_LANG = {
  ts: 'ts', tsx: 'tsx', mts: 'ts', cts: 'ts',
  js: 'js', jsx: 'jsx', mjs: 'js', cjs: 'js',
  vue: 'vue', svelte: 'svelte', astro: 'astro',
  py: 'py', pyi: 'py',
  go: 'go', rs: 'rs',
  java: 'java', kt: 'java', kts: 'java',
  cs: 'cs', c: 'cpp', h: 'cpp', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hxx: 'cpp',
  php: 'php', rb: 'rb', swift: 'swift', dart: 'dart', scala: 'scala', lua: 'lua',
  sh: 'sh', bash: 'sh', zsh: 'sh', ps1: 'ps1', bat: 'bat',
  sql: 'sql', prisma: 'prisma', proto: 'proto',
  json: 'json', jsonc: 'json', yaml: 'yaml', yml: 'yaml', toml: 'toml', ini: 'ini',
  md: 'markdown', mdx: 'markdown', rst: 'markdown',
  css: 'css', scss: 'css', less: 'css', sass: 'css',
  html: 'html', htm: 'html', xml: 'xml', graphql: 'graphql', gql: 'graphql',
  dockerfile: 'docker', tf: 'terraform', hcl: 'terraform',
};

const HASH_LANGS = new Set(['py', 'rb', 'sh', 'yaml', 'toml', 'ps1']);
const C_STYLE_LANGS = new Set(['ts', 'tsx', 'js', 'jsx', 'vue', 'svelte', 'astro', 'go', 'rs', 'java', 'cs', 'cpp', 'php', 'swift', 'dart', 'scala']);

export function langOf(filePath) {
  const base = filePath.replace(/\\/g, '/').split('/').pop().toLowerCase();
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) return 'docker';
  if (base === 'makefile' || base === 'gnumakefile') return 'make';
  const ext = base.includes('.') ? base.split('.').pop() : '';
  return EXT_LANG[ext] || 'other';
}

function buildMasks(src, lang) {
  const noComments = src.split('');
  const codeOnly = src.split('');
  const isC = C_STYLE_LANGS.has(lang);
  const isHash = HASH_LANGS.has(lang);
  const n = src.length;
  let i = 0;

  const blank = (start, end, comments) => {
    for (let k = start; k < end; k++) {
      if (src[k] === '\n' || src[k] === '\r') continue;
      if (comments || src[k] !== undefined) {
        noComments[k] = ' ';
        codeOnly[k] = ' ';
      }
    }
  };
  const blankCodeOnly = (start, end) => {
    for (let k = start; k < end; k++) {
      if (src[k] !== '\n' && src[k] !== '\r') codeOnly[k] = ' ';
    }
  };

  while (i < n) {
    const ch = src[i];
    // Python / Ruby / Shell comments and triple-quoted strings
    if (isHash) {
      if ((lang === 'py' || lang === 'rb') && (src.slice(i, i + 3) === '"""' || src.slice(i, i + 3) === "'''")) {
        const q = src.slice(i, i + 3);
        const end = src.indexOf(q, i + 3);
        const stop = end === -1 ? n : end + 3;
        blank(i, stop, false); // keep in noComments for docstring lookup, blank in codeOnly
        blankCodeOnly(i, stop);
        i = stop;
        continue;
      }
      if (ch === '#') {
        let end = src.indexOf('\n', i);
        if (end === -1) end = n;
        for (let k = i; k < end; k++) { noComments[k] = ' '; codeOnly[k] = ' '; }
        i = end;
        continue;
      }
      if (ch === '"' || ch === "'") {
        const q = ch;
        let j = i + 1;
        while (j < n && src[j] !== q && src[j] !== '\n') {
          if (src[j] === '\\') j++;
          j++;
        }
        j = Math.min(n, j + (src[j] === q ? 1 : 0));
        blankCodeOnly(i, j);
        i = j;
        continue;
      }
      i++;
      continue;
    }

    if (!isC) { i++; continue; }

    // C-style
    if (ch === '/' && src[i + 1] === '/') {
      let end = src.indexOf('\n', i);
      if (end === -1) end = n;
      for (let k = i; k < end; k++) { noComments[k] = ' '; codeOnly[k] = ' '; }
      i = end;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      let end = src.indexOf('*/', i + 2);
      end = end === -1 ? n : end + 2;
      for (let k = i; k < end; k++) { noComments[k] = ' '; codeOnly[k] = ' '; }
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch;
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === q) { j++; break; }
        if (q !== '`' && src[j] === '\n') break;
        j++;
      }
      j = Math.min(n, j);
      blankCodeOnly(i, j);
      i = j;
      continue;
    }
    i++;
  }
  return { noComments: noComments.join(''), codeOnly: codeOnly.join('') };
}

function findMatchingBrace(codeOnly, openIdx) {
  if (openIdx < 0 || codeOnly[openIdx] !== '{') return -1;
  let depth = 0;
  for (let i = openIdx; i < codeOnly.length; i++) {
    const c = codeOnly[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function cleanDoc(text) {
  return String(text || '')
    .replace(/\/\*+|\*+\//g, '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\*\s?/, '').trim())
    .filter((l) => l && !l.startsWith('@') && !l.startsWith('{'))
    .slice(0, 2)
    .join(' ')
    .slice(0, 180);
}

function precedingDoc(src, startOffset, lang) {
  const before = src.slice(Math.max(0, startOffset - 900), startOffset);
  if (lang === 'py') {
    // handled after colon for python docstrings
    const dec = before.match(/(?:@[\w.]+(?:\([^\n]*\))?\s*\n\s*)+$/);
    if (dec) return '';
  }
  const m = before.match(/\/\*\*([\s\S]*?)\*\/\s*(?:@[\w.]+(?:\([^)]*\))?\s*\n?\s*)*$/);
  if (m) return cleanDoc(m[1]);
  // line comment block directly above (Go style)
  const lines = before.split('\n');
  lines.pop();
  const commentLines = [];
  for (let i = lines.length - 1; i >= 0 && i >= lines.length - 8; i--) {
    const t = lines[i].trim();
    if (t.startsWith('//')) commentLines.unshift(t.replace(/^\/\/\s?/, ''));
    else if (t.startsWith('#') && lang === 'py') break;
    else if (t === '' || t.startsWith('@')) continue;
    else break;
  }
  return commentLines.join(' ').trim().slice(0, 180);
}

function extractObjectKeys(src, openBraceIdx, max = 24) {
  if (openBraceIdx < 0) return [];
  // find matching brace on raw string lightly (schema objects rarely nest braces in strings)
  let depth = 0, end = src.length;
  for (let i = openBraceIdx; i < src.length && i < openBraceIdx + 30000; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  const body = src.slice(openBraceIdx + 1, end);
  const keys = [];
  const re = /^\s*(?:\/\/[^\n]*\n\s*)*['"]?([A-Za-z_$][\w$-]*)['"]?\s*[?:!]?\s*:/gm;
  let m;
  while ((m = re.exec(body)) && keys.length < max) {
    if (!keys.includes(m[1])) keys.push(m[1]);
  }
  return keys;
}

function normalizeRoute(p) {
  if (!p) return '/';
  let s = p.trim();
  if (!s.startsWith('/') && !s.startsWith('http')) s = '/' + s;
  return s.replace(/\/{2,}/g, '/');
}

function joinRoute(a, b) {
  if (!a) return normalizeRoute(b || '/');
  if (!b || b === '/') return normalizeRoute(a);
  return normalizeRoute(a + '/' + b);
}

export function parseFile(filePath, src) {
  const path = filePath.replace(/\\/g, '/');
  const lang = langOf(path);
  const lines = src ? src.split(/\r?\n/).length : 0;
  const lineStarts = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) lineStarts.push(i + 1);
  const lineAt = (off) => {
    let lo = 0, hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= off) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
  const lineStartOffset = (ln) => lineStarts[Math.max(0, Math.min(lineStarts.length - 1, ln - 1))];

  if (lang === 'json' || lang === 'yaml' || lang === 'toml' || lang === 'markdown' || lang === 'css' || lang === 'html') {
    return { path, lang, lines, bytes: Buffer.byteLength(src), imports: [], exports: [], symbols: [], endpoints: [], models: [], envRefs: [], todos: [] };
  }

  const { noComments, codeOnly } = buildMasks(src, lang);
  const symbols = [];
  const imports = [];
  const endpoints = [];
  const models = [];
  const exportSet = new Set();
  const seenSymbol = new Set();

  const pushSymbol = (sym) => {
    const key = `${sym.kind}:${sym.parent || ''}:${sym.name}:${sym.line}`;
    if (seenSymbol.has(key)) return;
    if (symbols.length >= 500) return;
    seenSymbol.add(key);
    symbols.push(sym);
  };
  const spanOf = (startOff, braceSearchOff = startOff) => {
    const startLine = lineAt(startOff);
    if (lang === 'py' || lang === 'rb' || lang === 'sh') {
      const ls = lineStartOffset(startLine);
      const firstNl = src.indexOf('\n', ls);
      const firstText = src.slice(ls, firstNl < 0 ? src.length : firstNl);
      const indent = firstText.match(/^\s*/)[0].length;
      let endLine = startLine;
      const rest = src.slice(firstNl < 0 ? src.length : firstNl + 1);
      const restLines = rest.split('\n');
      for (let i = 0; i < restLines.length; i++) {
        const t = restLines[i].trim();
        if (!t || t.startsWith('#')) continue;
        const ind = restLines[i].length - restLines[i].trimStart().length;
        if (ind <= indent) break;
        endLine = startLine + 1 + i;
      }
      return { startLine, endLine };
    }
    const open = codeOnly.indexOf('{', braceSearchOff);
    if (open >= 0 && open - startOff < 600) {
      const close = findMatchingBrace(codeOnly, open);
      if (close > open) return { startLine, endLine: lineAt(close) };
    }
    const semi = codeOnly.indexOf(';', braceSearchOff);
    if (semi >= 0 && semi - startOff < 300) return { startLine, endLine: lineAt(semi) };
    return { startLine, endLine: startLine };
  };

  // ---------------- Imports ----------------
  if (['ts', 'tsx', 'js', 'jsx', 'vue', 'svelte', 'astro'].includes(lang)) {
    const impRe = /\b(?:import|export)\s+(?:([\s\S]{0,180}?)\s+from\s+)?['"]([^'"\n]+)['"]|(?:require|import)\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g;
    let m;
    while ((m = impRe.exec(noComments)) && imports.length < 200) {
      const source = m[2] || m[3];
      if (!source || source.startsWith('data:')) continue;
      const spec = m[1] ? m[1].replace(/\btype\b/, '').trim() : '';
      let names = [];
      const br = spec.match(/\{([^}]+)\}/);
      if (br) names = br[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
      else if (spec && !spec.startsWith('*') && !spec.includes('{')) {
        const first = spec.split(',')[0].trim();
        if (/^[$\w]+$/.test(first)) names = [first];
      }
      imports.push({ source, line: lineAt(m.index), names: names.slice(0, 20) });
    }
  } else if (lang === 'py') {
    const re = /^\s*(?:from\s+([\w.]+)\s+import\s+([^\n#]+)|import\s+([^\n#]+))/gm;
    let m;
    while ((m = re.exec(noComments)) && imports.length < 200) {
      if (m[1]) {
        const names = m[2].replace(/[()]/g, '').split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter((s) => s && s !== '*');
        imports.push({ source: m[1], line: lineAt(m.index), names: names.slice(0, 20) });
      } else if (m[3]) {
        for (const part of m[3].split(',')) {
          const mod = part.trim().split(/\s+as\s+/)[0];
          if (mod) imports.push({ source: mod, line: lineAt(m.index), names: [] });
        }
      }
    }
  } else if (lang === 'go') {
    const re = /\bimport\s+(?:\(([\s\S]*?)\)|(?:[\w.]\w*\s+)?"([^"]+)")/g;
    let m;
    while ((m = re.exec(noComments)) && imports.length < 200) {
      if (m[2]) imports.push({ source: m[2], line: lineAt(m.index), names: [] });
      else if (m[1]) {
        const inner = m[1];
        const sre = /"([^"]+)"/g;
        let sm;
        while ((sm = sre.exec(inner))) imports.push({ source: sm[1], line: lineAt(m.index + sm.index), names: [] });
      }
    }
  } else if (lang === 'rs') {
    const re = /\b(?:pub\s+)?use\s+([^;\n]+);|^\s*mod\s+(\w+)\s*;/gm;
    let m;
    while ((m = re.exec(noComments)) && imports.length < 200) {
      imports.push({ source: m[1] || m[2], line: lineAt(m.index), names: [] });
    }
  } else if (lang === 'java' || lang === 'cs') {
    const re = /^\s*import\s+(?:static\s+)?([\w.:]+)\s*;/gm;
    let m;
    while ((m = re.exec(noComments)) && imports.length < 200) {
      imports.push({ source: m[1], line: lineAt(m.index), names: [m[1].split('.').pop()] });
    }
  } else if (lang === 'cpp') {
    const re = /^\s*#\s*include\s*"([^"]+)"/gm;
    let m;
    while ((m = re.exec(noComments)) && imports.length < 200) imports.push({ source: m[1], line: lineAt(m.index), names: [] });
  } else if (lang === 'php') {
    const re = /^\s*(?:use|require|require_once|include)\s*\(?\s*['"]?([\w\\/.-]+)['"]?/gm;
    let m;
    while ((m = re.exec(noComments)) && imports.length < 200) imports.push({ source: m[1], line: lineAt(m.index), names: [] });
  }

  // ---------------- JS / TS Symbols ----------------
  if (['ts', 'tsx', 'js', 'jsx', 'vue', 'svelte', 'astro'].includes(lang)) {
    let m;
    const fnRe = /(?:export\s+(default\s+)?\s*)?(?:async\s+)?function\s*(\*?\s*[$\w]+)\s*\(/g;
    while ((m = fnRe.exec(noComments))) {
      const name = m[2].replace(/^\*\s*/, '');
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      const looksComp = /^[A-Z][A-Za-z0-9]+$/.test(name) && !/^[A-Z0-9]+$/.test(name) && (/\.(tsx|jsx)$/.test(path) || src.includes('React.createElement') || /\bReact\b/.test(src));
      pushSymbol({ name, kind: looksComp ? 'component' : 'function', line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: !!m[1] || isExportedName(src, name), doc: precedingDoc(src, m.index, lang) });
    }
    const clsRe = /(?:export\s+(default\s+)?\s*)?(?:abstract\s+)?class\s+([$\w]+)(?:\s+extends\s+([$\w.]+))?/g;
    while ((m = clsRe.exec(noComments))) {
      const name = m[2];
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      if (m[1] || isExportedName(src, name)) exportSet.add(name);
      pushSymbol({ name, kind: 'class', line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: true, extends: m[3] || undefined, doc: precedingDoc(src, m.index, lang) });
      // methods within class range
      const endOff = lineStartOffset(sp.endLine + 1);
      const body = noComments.slice(m.index, endOff);
      const mre = /^\s{2,}(?:public\s+|private\s+|protected\s+|static\s+|async\s+|readonly\s+|override\s+)*(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\(([^)\n]{0,160})\)\s*(?::\s*[^{;\n]+)?\s*\{/gm;
      let mm;
      while ((mm = mre.exec(body))) {
        if (['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'constructor'].includes(mm[1])) continue;
        const absOff = m.index + mm.index;
        const mline = lineAt(absOff);
        const msp = spanOf(absOff);
        pushSymbol({ name: mm[1], kind: 'method', parent: name, line: mline, endLine: msp.endLine, signature: cleanSig(src, lineStartOffset(mline)), exported: false, doc: precedingDoc(src, absOff, lang) });
      }
    }
    const intRe = /(?:export\s+)?interface\s+([$\w]+)(?:\s+extends\s+([^{]+))?\s*\{/g;
    while ((m = intRe.exec(noComments))) {
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      const body = src.slice(lineStartOffset(line), lineStartOffset(sp.endLine + 1));
      const fields = [...body.matchAll(/^\s*(?:readonly\s+)?['"]?([A-Za-z_$][\w$-]*)['"]?\s*[?]?\s*:/gm)].map((x) => x[1]).slice(0, 16);
      if (m[1] || isExportedName(src, m[1])) exportSet.add(m[1]);
      pushSymbol({ name: m[1], kind: 'interface', line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: true, extends: m[2] ? m[2].trim().slice(0, 80) : undefined, fields, doc: precedingDoc(src, m.index, lang) });
    }
    const typeRe = /(?:export\s+)?type\s+([$\w]+)\s*(?:<[^>\n]{0,120}>)?\s*=/g;
    while ((m = typeRe.exec(noComments))) {
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      exportSet.add(m[1]);
      pushSymbol({ name: m[1], kind: 'type', line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: true, doc: precedingDoc(src, m.index, lang) });
    }
    const enumRe = /(?:export\s+)?(?:const\s+)?enum\s+([$\w]+)\s*\{/g;
    while ((m = enumRe.exec(noComments))) {
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      exportSet.add(m[1]);
      pushSymbol({ name: m[1], kind: 'enum', line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: true, doc: precedingDoc(src, m.index, lang) });
    }
    const constRe = /(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=\n]{1,90})?=\s*(?:async\s*)?(\([^)\n]{0,160}\)\s*(?::[^=\n]{0,50})?=>|[$\w]+\s*=>)/g;
    while ((m = constRe.exec(noComments))) {
      const name = m[1];
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      const isComp = /^[A-Z]/.test(name) && !/^[A-Z0-9_]+$/.test(name) && (/\.(tsx|jsx)$/.test(path) || src.includes('React.createElement') || /\bfrom ['"]react['"]/.test(src) || /<[A-Za-z]/.test(codeOnly.slice(0, 20000)));
      const isHook = /^use[A-Z0-9]/.test(name);
      const exported = isExportedName(src, name);
      if (exported) exportSet.add(name);
      pushSymbol({ name, kind: isComp ? 'component' : isHook ? 'hook' : 'function', line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported, doc: precedingDoc(src, m.index, lang) });
    }
    // export { a, b as c }
    const expList = /\bexport\s*\{([^}]+)\}/g;
    while ((m = expList.exec(noComments))) {
      for (const part of m[1].split(',')) {
        const seg = part.trim().split(/\s+as\s+/);
        const nm = (seg[1] || seg[0] || '').trim();
        if (nm && nm !== 'type' && /^[$\w]+$/.test(nm)) exportSet.add(nm);
      }
    }
    // re-exported names & default export identifier
    const mdef = noComments.match(/\bexport\s+default\s+([A-Za-z_$][\w$]*)\s*;?/);
    if (mdef) exportSet.add(mdef[1]);
  }

  // ---------------- Python Symbols ----------------
  if (lang === 'py') {
    let m;
    const defRe = /^([ \t]*)(async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)\n]{0,200})\)\s*(?:->\s*([^:\n]+))?\s*:/gm;
    const classes = [];
    const clsRe = /^([ \t]*)class\s+([A-Za-z_]\w*)\s*(?:\(([^)\n]*)\))?\s*:/gm;
    while ((m = clsRe.exec(noComments))) {
      const sp = spanOf(m.index);
      const bases = (m[3] || '').split(',').map((s) => s.trim()).filter(Boolean);
      const line = lineAt(m.index);
      const ls = lineStartOffset(line);
      const col = src.slice(ls, src.indexOf(':', ls) + 1);
      const docMatch = src.slice(ls).match(/:\s*(?:"""([\s\S]{0,300})"""|'''([\s\S]{0,300})''')/);
      const doc = docMatch ? cleanDoc(docMatch[1] || docMatch[2] || '') : precedingDoc(src, m.index, lang);
      void col;
      const isModel = bases.some((b) => /BaseModel|Model$|Base$/.test(b)) || doc.includes('__tablename__') || /__tablename__/.test(src.slice(lineStartOffset(line), lineStartOffset(sp.endLine + 1)));
      if (isModel) {
        const body = src.slice(lineStartOffset(line), lineStartOffset(sp.endLine + 1));
        const fields = [...body.matchAll(/^\s+([a-zA-Z_]\w*)\s*:\s*([^=\n]+)/gm)].map((x) => `${x[1]}: ${x[2].trim().slice(0, 40)}`).slice(0, 20);
        models.push({ name: m[2], kind: bases.join(', ') || 'model', line, fields, framework: bases.includes('BaseModel') ? 'Pydantic' : 'ORM' });
      }
      classes.push({ name: m[2], indent: m[1].length, startLine: line, endLine: sp.endLine });
      pushSymbol({ name: m[2], kind: 'class', line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: !m[2].startsWith('_'), extends: bases.join(', ') || undefined, doc });
      if (!m[2].startsWith('_')) exportSet.add(m[2]);
    }
    while ((m = defRe.exec(noComments))) {
      const indent = m[1].replace(/\t/g, '  ').length;
      const name = m[3];
      const line = lineAt(m.index);
      let parent;
      for (const c of classes) {
        if (c.indent < indent && line >= c.startLine && line <= c.endLine) {
          if (!parent || c.indent > parent.indent) parent = c;
        }
      }
      const sp = spanOf(m.index);
      pushSymbol({ name, kind: indent > 0 ? 'method' : 'function', parent: parent ? parent.name : undefined, line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: indent === 0 && !name.startsWith('_'), doc: pyDoc(m.index, src, lineStartOffset(line), sp.endLine) });
      if (indent === 0 && !name.startsWith('_')) exportSet.add(name);
    }
    const constRe = /^([A-Z][A-Z0-9_]{2,})\s*(?::[^=\n]+)?=/gm;
    while ((m = constRe.exec(noComments))) {
      pushSymbol({ name: m[1], kind: 'const', line: lineAt(m.index), endLine: lineAt(m.index), signature: cleanSig(src, m.index), exported: true, doc: '' });
      exportSet.add(m[1]);
    }
  }

  // ---------------- Go Symbols ----------------
  if (lang === 'go') {
    let m;
    const fnRe = /^func\s+(?:\(\s*[\w.]*\s*\*?([A-Za-z_]\w*)\s*\)\s*)?([A-Za-z_]\w*)\s*\(/gm;
    while ((m = fnRe.exec(noComments))) {
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      pushSymbol({ name: m[2], kind: m[1] ? 'method' : 'function', parent: m[1] || undefined, line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: /^[A-Z]/.test(m[2]), doc: precedingDoc(src, m.index, lang) });
      if (/^[A-Z]/.test(m[2])) exportSet.add(m[2]);
    }
    const typeRe = /^type\s+([A-Za-z_]\w*)\s+(struct|interface)\b/gm;
    while ((m = typeRe.exec(noComments))) {
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      pushSymbol({ name: m[1], kind: m[2] === 'struct' ? 'model' : 'interface', line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: /^[A-Z]/.test(m[1]), fields: m[2] === 'struct' ? extractGoStructFields(src, line, sp.endLine) : [], doc: precedingDoc(src, m.index, lang) });
      if (m[2] === 'struct') models.push({ name: m[1], kind: 'struct', line, fields: extractGoStructFields(src, line, sp.endLine), framework: 'Go' });
      if (/^[A-Z]/.test(m[1])) exportSet.add(m[1]);
    }
  }

  // ---------------- Rust Symbols ----------------
  if (lang === 'rs') {
    let m;
    const re = /^([ \t]*)(pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|struct|enum|trait|mod)\s+([A-Za-z_]\w*)/gm;
    while ((m = re.exec(noComments))) {
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      const kindMap = { fn: 'function', struct: 'model', enum: 'enum', trait: 'interface', mod: 'module' };
      pushSymbol({ name: m[4], kind: kindMap[m[3]], line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: !!m[2], doc: precedingDoc(src, m.index, lang) });
      if (m[2]) exportSet.add(m[4]);
      if (m[3] === 'struct') models.push({ name: m[4], kind: 'struct', line, fields: [], framework: 'Rust' });
    }
  }

  // ---------------- Java (deep) ----------------
  let javaInfo = null;
  let tsInfo = null;
  if (lang === 'java') {
    const jd = parseJavaDeep(src, path, noComments, codeOnly);
    javaInfo = {
      package: jd.package,
      imports: jd.imports,
      types: jd.types.map((t) => ({
        name: t.name, kind: t.kind, parent: t.parent, annotations: t.annotations,
        extends: t.extends, implements: t.implements, line: t.nameLine, endLine: t.endLine,
        doc: t.doc || '', summary: t.summary || '', description: t.description || '', table: t.table || '',
        enumValues: t.enumValues || null,
        fields: t.fields.map((f) => ({ name: f.name, type: f.type, column: f.column || '', id: Boolean(f.id), relation: f.relation || '', static: Boolean(f.static), line: f.line })),
        methods: t.methods.map((mm) => ({
          name: mm.name, returns: mm.returns, params: mm.params.map((p) => ({ name: p.name, type: p.type, location: p.location, required: p.required })),
          line: mm.line, endLine: mm.endLine, signature: mm.signature, annotations: mm.annotations, doc: mm.doc || '',
          summary: mm.summary || '', description: mm.description || '', transactional: Boolean(mm.transactional),
          permission: mm.permission || undefined, triggers: mm.triggers || undefined, calls: mm.calls || [], mapping: mm.mapping || undefined,
        })),
      })),
    };
    for (const s of jd.symbols) {
      if (s.kind !== 'method' || s.exported) pushSymbol(s);
      exportSet.add(s.parent ? `${s.parent}.${s.name}` : s.name);
      if (s.kind !== 'method') exportSet.add(s.name);
    }
    for (const ep of jd.endpoints) if (!endpoints.some((e) => e.path === ep.path && e.method === ep.method && e.handler === ep.handler && e.line === ep.line)) endpoints.push(ep);
    for (const mo of jd.models) if (!models.some((x) => x.name === mo.name && x.line === mo.line)) models.push(mo);
  } else if (lang === 'cs') {
    let m;
    const clsRe = /\b(class|interface|record|enum)\s+([A-Za-z_]\w*)(?:\s+(?:extends|inherits)\s+([$\w.]+))?/g;
    const classes = [];
    while ((m = clsRe.exec(noComments))) {
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      const kind = m[1] === 'record' ? 'model' : m[1] === 'enum' ? 'enum' : m[1];
      classes.push({ name: m[2], start: m.index, endOff: lineStartOffset(sp.endLine + 1) });
      pushSymbol({ name: m[2], kind, line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: true, extends: m[3] || undefined, doc: precedingDoc(src, m.index, lang) });
      exportSet.add(m[2]);
      if (kind === 'model' || m[1] === 'class') {
        if (/Entity|Table|Model|Document/.test(precedingDoc(src, m.index, lang)) || src.slice(Math.max(0, m.index - 300), m.index).includes('@Entity')) {
          const body = src.slice(lineStartOffset(line), lineStartOffset(sp.endLine + 1));
          const fields = [...body.matchAll(/(?:private|public|protected)\s+([\w<>\[\],.]+)\s+(\w+)\s*[;=]/g)].map((x) => `${x[2]}: ${x[1]}`).slice(0, 20);
          if (fields.length) models.push({ name: m[2], kind: 'entity', line, fields, framework: lang === 'cs' ? '.NET' : 'JPA' });
        }
      }
    }
    const methRe = /^\s+(?:public|protected|private|internal|static|final|async|virtual|override|suspend|\s)+([A-Za-z_]\w*)\s*\(([^)\n]{0,180})\)\s*(?:throws\s+[\w.,\s]+)?\s*\{/gm;
    while ((m = methRe.exec(noComments))) {
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      const cls = [...classes].reverse().find((c) => m.index > c.start && line <= lineAt(c.endOff));
      pushSymbol({ name: m[1], kind: 'method', parent: cls ? cls.name : undefined, line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: true, doc: precedingDoc(src, m.index, lang) });
      // Spring / ASP.NET endpoints from annotations above
      const pre = src.slice(Math.max(0, lineStartOffset(line) - 600), lineStartOffset(line));
      const spring = [...pre.matchAll(/@(GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|RequestMapping)\s*(?:\(([^)]*)\))?/g)];
      if (spring.length) {
        const last = spring[spring.length - 1];
        const verb = ({ GetMapping: 'GET', PostMapping: 'POST', PutMapping: 'PUT', DeleteMapping: 'DELETE', PatchMapping: 'PATCH' })[last[1]] || 'ANY';
        const sub = (last[2] || '').match(/['"]([^'"]+)['"]/)?.[1] || '';
        // class-level @RequestMapping above class decl
        const clsPre = cls ? src.slice(Math.max(0, lineStartOffset(Math.max(1, lineAt(cls.start) - 15))), cls.start) : '';
        const clsMap = clsPre.match(/@RequestMapping\s*\(\s*(?:value\s*=\s*)?["']([^"']+)["']/);
        const annPos = pre.lastIndexOf('@' + last[1]);
        const epLine = annPos >= 0 ? lineAt(Math.max(0, lineStartOffset(line) - 600 + annPos)) : line;
        endpoints.push({ method: verb, path: joinRoute(clsMap ? clsMap[1] : '', sub), handler: m[1], line: Math.max(1, epLine), framework: lang === 'cs' ? 'ASP.NET' : 'Spring' });
      }
      const net = [...pre.matchAll(/\[(HttpGet|HttpPost|HttpPut|HttpDelete|HttpPatch)\s*(?:\(\s*"([^"]*)"\s*\))?\]/g)];
      if (net.length) {
        const last = net[net.length - 1];
        endpoints.push({ method: last[1].replace('Http', '').toUpperCase(), path: normalizeRoute(last[2] || '/'), handler: m[1], line, framework: 'ASP.NET' });
      }
    }
  }

  // ---------------- C++ ----------------
  if (lang === 'cpp') {
    let m;
    const re = /^([ \t]*)(?:template\s*<[^>]*>\s*)?(class|struct|enum(?:\s+class)?)\s+([A-Za-z_]\w*)/gm;
    while ((m = re.exec(noComments))) {
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      pushSymbol({ name: m[3], kind: m[2].startsWith('enum') ? 'enum' : m[2], line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: true, doc: precedingDoc(src, m.index, lang) });
      exportSet.add(m[3]);
    }
    const fre = /^([A-Za-z_][\w:<>,\s\*&]*?)\s+([A-Za-z_]\w*)\s*\(([^;\n{}]{0,160})\)\s*(?:const\s*)?\{/gm;
    while ((m = fre.exec(noComments))) {
      if (['if', 'for', 'while', 'switch', 'catch'].includes(m[2])) continue;
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      pushSymbol({ name: m[2], kind: 'function', line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: true, doc: '' });
      exportSet.add(m[2]);
    }
  }

  // ---------------- Ruby / PHP / Swift ----------------
  if (lang === 'rb' || lang === 'php' || lang === 'swift') {
    let m;
    const re = lang === 'rb' ? /^\s*(class|module|def)\s+([A-Za-z_:][\w?!]*)/gm : /\b(class|interface|trait|struct|enum|protocol|func|function)\s+([A-Za-z_]\w*)/g;
    while ((m = re.exec(noComments))) {
      const line = lineAt(m.index);
      const sp = spanOf(m.index);
      const kind = m[1] === 'def' || m[1] === 'func' || m[1] === 'function' ? 'function' : m[1];
      pushSymbol({ name: m[2], kind, line, endLine: sp.endLine, signature: cleanSig(src, lineStartOffset(line)), exported: true, doc: '' });
      exportSet.add(m[2]);
    }
  }

  // ---------------- Models (cross-language specific) ----------------
  if (lang === 'prisma') {
    const re = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
    let m;
    while ((m = re.exec(src))) {
      const fields = m[2].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && !l.startsWith('@@')).map((l) => l.split(/\s+/).slice(0, 2).join(' ')).slice(0, 24);
      const line = lineAt(m.index);
      models.push({ name: m[1], kind: 'model', line, fields, framework: 'Prisma' });
      pushSymbol({ name: m[1], kind: 'model', line, endLine: lineAt(m.index + m[0].length), signature: `model ${m[1]}`, exported: true, fields, doc: '' });
      exportSet.add(m[1]);
    }
  }
  if (lang === 'sql') {
    const re = /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`\[]?([\w.]+)["`\]]?\s*\(([\s\S]*?)\);/gi;
    let m;
    while ((m = re.exec(src))) {
      const fields = m[2].split('\n').map((l) => l.trim().replace(/,$/, '')).filter((l) => l && !/^(PRIMARY|FOREIGN|UNIQUE|INDEX|KEY|CONSTRAINT)\b/i.test(l)).slice(0, 24).map((l) => l.slice(0, 60));
      models.push({ name: m[1], kind: 'table', line: lineAt(m.index), fields, framework: 'SQL' });
    }
  }
  if (['ts', 'tsx', 'js', 'jsx', 'vue'].includes(lang)) {
    // Mongoose Schema
    let m;
    const mre = /(?:const|let)\s+(\w+)\s*=\s*new\s+(?:[\w.]*mongoose\.)?Schema\s*\(\s*\{/g;
    while ((m = mre.exec(noComments))) {
      const ob = src.indexOf('{', m.index);
      const fields = extractObjectKeys(src, ob).map((k) => `${k}`);
      models.push({ name: m[1], kind: 'schema', line: lineAt(m.index), fields, framework: 'Mongoose' });
    }
    const mm = noComments.matchAll(/\.model\s*\(\s*['"]([\w]+)['"]/g);
    for (const x of mm) {
      if (!models.some((mo) => mo.name === x[1])) {
        const line = lineAt(x.index);
        models.push({ name: x[1], kind: 'model', line, fields: [], framework: 'Mongoose' });
      }
    }
    // Zod schemas
    const zre = /(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:[\w.]*z|zod)\.object\s*\(\s*\{/g;
    while ((m = zre.exec(noComments))) {
      const fields = extractObjectKeys(src, src.indexOf('{', m.index));
      models.push({ name: m[1], kind: 'schema', line: lineAt(m.index), fields, framework: 'Zod' });
    }
  }

  // ---------------- API Endpoints ----------------
  if (['ts', 'tsx', 'js', 'jsx', 'vue'].includes(lang)) {
    let m;
    // app/router.get('/path', handler)
    const rre = /\b(app|router|server|api|fastify|hono|route|e|r)\.(get|post|put|patch|delete|options|head|all)\s*\(\s*['"`]([^'"`]+)['"`]/gi;
    while ((m = rre.exec(noComments))) {
      const rawPath = m[3];
      if (!rawPath.startsWith('/') && m[1].toLowerCase() !== 'router') continue;
      if (rawPath.length > 180) continue;
      const line = lineAt(m.index);
      const after = noComments.slice(m.index, m.index + 400);
      const hmatch = after.match(/,\s*(?:async\s*)?([A-Za-z_$][\w$]*)\s*[,(]/) || after.match(/,\s*(?:async\s*)?(\([^)]*\)\s*=>)/);
      endpoints.push({ method: m[2].toUpperCase(), path: normalizeRoute(rawPath), handler: hmatch ? hmatch[1].slice(0, 40) : 'inline handler', line, framework: m[1] === 'fastify' ? 'Fastify' : m[1] === 'hono' ? 'Hono' : 'Router' });
    }
    // Fastify / Nest route({ method: 'GET', url: '/x' })
    const objRoute = /method\s*:\s*['"`](GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)['"`]\s*,\s*(?:url|path)\s*:\s*['"`]([^'"`]+)['"`]/gi;
    while ((m = objRoute.exec(noComments))) {
      endpoints.push({ method: m[1].toUpperCase(), path: normalizeRoute(m[2]), handler: 'route handler', line: lineAt(m.index), framework: 'HTTP' });
    }
    // NestJS method decorators
    const nre = /@(Get|Post|Put|Patch|Delete|Options|Head)\s*\(\s*['"`]?([^'")`]*?)['"`]?\s*\)\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(/g;
    const ctrlRe = /@Controller\s*\(\s*['"`]?([^'")`]*?)['"`]?\s*\)/g;
    const controllers = [];
    let cm;
    while ((cm = ctrlRe.exec(noComments))) {
      const clsIdx = noComments.indexOf('class ', cm.index);
      const ob = clsIdx >= 0 ? codeOnly.indexOf('{', clsIdx) : -1;
      const close = ob >= 0 ? findMatchingBrace(codeOnly, ob) : noComments.length;
      controllers.push({ prefix: cm[1] || '', start: cm.index, end: close > 0 ? close : noComments.length });
    }
    while ((m = nre.exec(noComments))) {
      const ctrl = controllers.find((c) => m.index > c.start && m.index < c.end);
      endpoints.push({ method: m[1].toUpperCase(), path: joinRoute(ctrl ? ctrl.prefix : '', m[2] || ''), handler: m[3], line: lineAt(m.index), framework: 'NestJS' });
    }
    // Next.js App Router handlers in route.ts / route.js
    if (/(?:^|\/)app\/(?:.*\/)?route\.(?:ts|tsx|js|mjs)$/.test(path)) {
      const hRe = /\bexport\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g;
      // compute route path from file segments
      const appIdx = path.split('/').lastIndexOf('app');
      const segs = path.split('/').slice(appIdx + 1).slice(0, -1)
        .filter((s) => !/^\(.*\)$/.test(s) && s !== '@children')
        .map((s) => s.replace(/^\[\.\.\.(\w+)\]$/, ':*$1').replace(/^\[(\w+)\]$/, ':$1'));
      const routePath = '/' + segs.join('/');
      let hm;
      while ((hm = hRe.exec(noComments))) {
        endpoints.push({ method: hm[1], path: normalizeRoute(routePath), handler: hm[1], line: lineAt(hm.index), framework: 'Next.js' });
      }
    }
    tsInfo = parseTsDeep(src, noComments, codeOnly, path, lineAt);
  } else if (lang === 'py') {
    // Flask / FastAPI / Django routers decorators: look at lines immediately above def
    const dre = /((?:^\s*@[^\n]+\n)+)[ \t]*(?:async\s+)?def\s+([A-Za-z_]\w*)/gm;
    let m;
    while ((m = dre.exec(noComments))) {
      const decs = [...m[1].matchAll(/@([\w.]+)\s*\(\s*['"]([^'"]+)['"]\s*(?:,\s*methods\s*=\s*\[([^\]]+)\])?/g)];
      for (const d of decs) {
        const last = d[1].split('.').pop().toLowerCase();
        if (!['get', 'post', 'put', 'patch', 'delete', 'route', 'api_route'].includes(last)) continue;
        let methods = [];
        if (['get', 'post', 'put', 'patch', 'delete'].includes(last)) methods = [last.toUpperCase()];
        else if (d[3]) methods = [...d[3].matchAll(/['"]([A-Z]+)['"]/g)].map((x) => x[1]);
        if (!methods.length) methods = ['ANY'];
        for (const method of methods) {
          endpoints.push({ method, path: normalizeRoute(d[2]), handler: m[2], line: lineAt(m.index + m[1].lastIndexOf(d[0])), framework: 'Python Web' });
        }
      }
    }
    // Django urls.py path('...', view)
    if (/urls\.py$/.test(path)) {
      const u = /\b(?:path|re_path)\s*\(\s*r?['"]([^'"]*)['"]\s*,\s*([\w.]+)/g;
      let um;
      while ((um = u.exec(noComments))) endpoints.push({ method: 'ANY', path: normalizeRoute(um[1]), handler: um[2], line: lineAt(um.index), framework: 'Django' });
    }
  } else if (lang === 'go') {
    const gre = /\.\s*(GET|POST|PUT|PATCH|DELETE|HandleFunc|Handle)\s*\(\s*"([^"]+)"/g;
    let m;
    while ((m = gre.exec(noComments))) {
      const method = m[1] === 'HandleFunc' || m[1] === 'Handle' ? 'ANY' : m[1];
      endpoints.push({ method, path: normalizeRoute(m[2]), handler: 'handler', line: lineAt(m.index), framework: 'Go HTTP' });
    }
  } else if (lang === 'rb' || lang === 'php') {
    const rre = /\b(?:Route::)?(get|post|put|patch|delete)\s*\(?\s*['"]([^'"]+)['"]/gi;
    let m;
    while ((m = rre.exec(noComments))) endpoints.push({ method: m[1].toUpperCase(), path: normalizeRoute(m[2]), handler: 'handler', line: lineAt(m.index), framework: 'Web Route' });
  }

  // ---------------- Environment variable references ----------------
  const envMap = new Map();
  const ere = /\b(?:process\.env|import\.meta\.env)\.([A-Z][A-Z0-9_]{1,64})\b|process\.env\[['"]([A-Z][A-Z0-9_]+)['"]\]|os\.(?:getenv|environ\.get)\(\s*['"]([A-Z][A-Z0-9_]+)['"]|os\.environ\[['"]([A-Z][A-Z0-9_]+)['"]\]|(?:getenv|env)\(\s*['"]([A-Z][A-Z0-9_]{2,64})['"]\s*\)/g;
  let em;
  while ((em = ere.exec(noComments))) {
    const name = em[1] || em[2] || em[3] || em[4] || em[5];
    if (name && !envMap.has(name)) envMap.set(name, lineAt(em.index));
  }
  if (lang === 'docker') {
    for (const m of src.matchAll(/^\s*ENV\s+([A-Z][A-Z0-9_]+)\s*=/gm)) if (!envMap.has(m[1])) envMap.set(m[1], lineAt(m.index));
  }
  const envRefs = [...envMap.entries()].slice(0, 80).map(([name, line]) => ({ name, line }));

  // ---------------- TODO / FIXME ----------------
  const todos = [];
  // scan raw lines for comments containing markers (simple, catches all comment styles)
  const rawLines = src.split(/\r?\n/);
  for (let i = 0; i < rawLines.length && todos.length < 40; i++) {
    const t = rawLines[i];
    if (!/\/\/|#|\/\*|\*|<!--/.test(t)) continue;
    const mm = t.match(/\b(TODO|FIXME|HACK|XXX)\b[:：]?\s*([^\n]{0,120})/);
    if (mm) todos.push({ tag: mm[1], text: mm[2].replace(/\*\/|-->/g, '').trim(), line: i + 1 });
  }

  return {
    path,
    lang,
    lines,
    bytes: Buffer.byteLength(src),
    imports,
    exports: [...exportSet].slice(0, 200),
    symbols: symbols.sort((a, b) => a.line - b.line).slice(0, 500),
    endpoints: endpoints.slice(0, 150),
    models: models.slice(0, 80),
    envRefs,
    todos,
    ts: tsInfo,
    java: javaInfo,
  };
}

function isExportedName(src, name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\bexport\\s+(?:default\\s+)?(?:async\\s+)?(?:function|class|const|let|var|interface|type|enum)\\s+${esc}\\b`).test(src)
    || new RegExp(`\\bexport\\s*\\{[^}]*\\b${esc}\\b[^}]*\\}`).test(src);
}

function cleanSig(lineTextOrSrc, lineStartOffset = 0) {
  const s = String(lineTextOrSrc || '');
  const start = typeof lineStartOffset === 'number' && lineStartOffset > 0 && lineStartOffset < s.length ? lineStartOffset : 0;
  const rest = start ? s.slice(start) : s;
  const end = rest.indexOf('\n');
  const line = end >= 0 ? rest.slice(0, end) : rest;
  return line.trim().replace(/\s+/g, ' ').slice(0, 180);
}

function pyDoc(idx, src, lineOffset, endLine) {
  void idx; void endLine;
  const next = src.slice(lineOffset, lineOffset + 1500).split('\n').slice(1, 8);
  for (const l of next) {
    const t = l.trim();
    if (!t || t.startsWith('#')) continue;
    if (t.startsWith('"""') || t.startsWith("'''")) {
      const inner = t.replace(/^["']{3}/, '').replace(/["']{3}.*$/, '');
      return inner.trim().slice(0, 180);
    }
    return '';
  }
  return '';
}

function extractGoStructFields(src, startLine, endLine) {
  const lines = src.split(/\r?\n/).slice(startLine, endLine);
  return lines.map((l) => l.trim()).filter((l) => /^[A-Z]\w*\s+\S+/.test(l)).map((l) => l.replace(/`[^`]*`/g, '').trim()).slice(0, 20);
}
