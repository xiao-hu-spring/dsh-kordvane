// Deep TypeScript/Vue extraction: frontend API calls (requestClient/axios), routes,
// Vue component usage, defineProps/defineEmits, enum/const status maps and composables.

function apiHandlerName(src, idx) {
  const head = src.slice(Math.max(0, idx - 4000), idx);
  // last exported function/const before this call
  let best = '';
  for (const m of head.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)) best = m[1];
  for (const m of head.matchAll(/export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/g)) if (m.index > (head.lastIndexOf('export function') || 0)) best = m[1];
  return best || 'inline';
}

function normApiPath(p) {
  let s = String(p || '').trim();
  if (!s) return '';
  if (/^https?:/i.test(s)) return s;
  if (!s.startsWith('/')) s = '/' + s;
  return s.replace(/\/{2,}/g, '/');
}

export function parseTsDeep(rawSrc, noComments, codeOnly, relPath, lineAt) {
  const out = { apiCalls: [], routes: [], componentsUsed: [], props: [], emits: [], enums: [], hooks: [] };
  const src = noComments || rawSrc;
  const ext = relPath.toLowerCase();

  // ---------- Frontend HTTP client calls ----------
  const clientRe = /\b(axios|requestClient|request|http|apiClient|client|api|service)\s*\.\s*(get|post|put|patch|delete|download|upload)\s*(?:<[^;{}()]*>)?\s*\(\s*['"`]([^'"`\n]+)['"`]/g;
  let m;
  while ((m = clientRe.exec(src))) {
    const recv = m[1];
    const rawPath = m[3].trim();
    if (!rawPath || rawPath.length > 200) continue;
    if (!rawPath.startsWith('/') && !rawPath.startsWith('http')) {
      // Allow relative request paths like 'entrust-orders/list' when receiver is clearly an http client
      if (!['requestClient', 'axios', 'http', 'apiClient'].includes(recv)) continue;
    }
    const methodMap = { get: 'GET', post: 'POST', put: 'PUT', patch: 'PATCH', delete: 'DELETE', download: 'GET', upload: 'POST' };
    out.apiCalls.push({
      method: methodMap[m[2]], path: normApiPath(rawPath), handler: apiHandlerName(src, m.index),
      line: lineAt(m.index), framework: recv === 'axios' ? 'Axios' : 'RequestClient', side: 'frontend', kind: 'call',
    });
  }
  // requestClient.request({ url, method }) / axios({ url, method })
  const reqObjRe = /\b(axios|requestClient)\s*(?:\.\s*request\s*)?\(\s*\{([\s\S]{0,600}?)\}\s*\)/g;
  while ((m = reqObjRe.exec(src))) {
    const body = m[2];
    const urlM = body.match(/\burl\s*:\s*['"`]([^'"`]+)['"`]/);
    if (!urlM) continue;
    const methM = body.match(/\bmethod\s*:\s*['"`](\w+)['"`]/i);
    out.apiCalls.push({
      method: (methM ? methM[1] : 'GET').toUpperCase(), path: normApiPath(urlM[1]),
      handler: apiHandlerName(src, m.index), line: lineAt(m.index), framework: 'Axios', side: 'frontend', kind: 'call',
    });
  }
  // dedupe by method+path+line
  const seenApi = new Set();
  out.apiCalls = out.apiCalls.filter((c) => { const k = `${c.method} ${c.path} ${c.line}`; if (seenApi.has(k)) return false; seenApi.add(k); return true; });

  // ---------- Frontend routes ----------
  if (/router|routes|route\.config|route-config/i.test(relPath)) {
    const routeRe = /(?:^|[\s,{])path\s*:\s*['"`]([^'"`]+)['"`]\s*,?([\s\S]{0,700}?)(?=(?:\}\s*,?\s*(?:\n|$))|$)/g;
    while ((m = routeRe.exec(src))) {
      const p = m[1];
      const body = m[2];
      const nameM = body.match(/\bname\s*:\s*['"`]([^'"`]+)['"`]/);
      const compM = body.match(/\bcomponent\s*:\s*(?:\(\)\s*=>\s*)?(?:import|\(?\s*\)?\s*=>\s*import)\s*\(\s*['"`]([^'"`]+)['"`]/);
      const titleM = body.match(/\btitle\s*:\s*['"`]([^'"`]+)['"`]/);
      if (!compM && !nameM) continue;
      out.routes.push({
        path: p, name: nameM ? nameM[1] : '', title: titleM ? titleM[1] : '', component: compM ? compM[1] : '',
        line: lineAt(m.index + m[0].search(/path\s*:/)),
      });
    }
    out.routes = out.routes.slice(0, 120);
  }

  // ---------- Vue SFC specifics ----------
  const isVue = ext.endsWith('.vue');
  if (isVue) {
    const tpl = rawSrc.match(/<template[^>]*>([\s\S]*)<\/template>/);
    if (tpl) {
      const used = new Set();
      for (const tm of tpl[1].matchAll(/<([A-Z][A-Za-z0-9]+)\b/g)) used.add(tm[1]);
      out.componentsUsed = [...used].slice(0, 60);
    }
    const propsM = rawSrc.match(/defineProps\s*<\s*\{([\s\S]{0,1200}?)\}\s*>\s*\(?/) || rawSrc.match(/defineProps\s*\(\s*\[([^\]]*)\]/);
    if (propsM) {
      const inner = propsM[1] || '';
      for (const line of inner.split(/[,;\n]/)) {
        const nm = line.trim().match(/^['"]?([A-Za-z_$][\w$]*)['"]?\s*[?]?\s*:/);
        if (nm) out.props.push(nm[1]);
      }
    }
    const emitsM = rawSrc.match(/defineEmits\s*<\s*\{([\s\S]{0,600}?)\}\s*>/);
    if (emitsM) {
      for (const em of emitsM[1].matchAll(/['"]?(\w+)['"]?\s*[?]?\s*:/g)) out.emits.push(em[1]);
    }
  }

  // ---------- Composables used ----------
  const usedHooks = new Set();
  for (const hm of src.matchAll(/\b(use[A-Z][A-Za-z0-9_]{2,})\s*\(/g)) usedHooks.add(hm[1]);
  out.hooks = [...usedHooks].slice(0, 30);

  // ---------- Enums / const status maps ----------
  const seenEnum = new Set();
  for (const em of src.matchAll(/(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)\s*\{([^}]{1,800})\}/g)) {
    const vals = [];
    for (const part of em[2].split(',')) {
      const vm = part.trim().match(/^([A-Za-z_$][\w$]*)\s*(?:=\s*(-?\d+|'[^']*'|"[^"]*"))?/);
      if (vm) vals.push({ name: vm[1], value: vm[2] ? vm[2].replace(/^['"]|['"]$/g, '') : '' });
    }
    if (vals.length && !seenEnum.has(em[1])) {
      seenEnum.add(em[1]);
      out.enums.push({ name: em[1], values: vals.slice(0, 30), line: lineAt(em.index) });
    }
  }
  for (const om of src.matchAll(/(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*\{([^{}]{2,1800}?)\}\s*(?:as\s+const|satisfies[\s\S]{0,60})?[;\n]/g)) {
    const name = om[1];
    const vals = [];
    for (const vm of om[2].matchAll(/(?:^|[,{\n])\s*([A-Z][A-Z0-9_]{1,})\s*:\s*(-?\d+|'[^']*'|"[^"]*"|true|false)/g)) {
      vals.push({ name: vm[1], value: String(vm[2]).replace(/^['"]|['"]$/g, '') });
    }
    if (vals.length >= 2 && !seenEnum.has(name)) {
      seenEnum.add(name);
      out.enums.push({ name, values: vals.slice(0, 30), line: lineAt(om.index) });
    }
  }

  return out;
}
