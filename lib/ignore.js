// Default ignore rules and lightweight .gitignore matching (posix relative paths).

export const DEFAULT_IGNORED_DIRS = new Set([
  '.git', '.hg', '.svn', '.jj', 'node_modules', 'bower_components', '.pnpm-store', '.yarn',
  'dist', 'build', 'out', 'output', '.next', '.nuxt', '.output', '.svelte-kit', '.cache',
  '.parcel-cache', '.turbo', '.vercel', '.serverless', 'coverage', '.nyc_output',
  'target', 'vendor', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache',
  '.venv', 'venv', 'virtualenv', 'Pods', '.gradle', '.idea', '.DS_Store',
  'tmp', 'temp', '.temp', 'logs', '.logs', '.terraform', '.angular',
  '.trae', '.vscode', '.commandcode', '.changeset', '.tmpclasses', '.atlas-benchmark', 'deploy-tmp',
]);

const IGNORED_FILE_RE = /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|poetry\.lock|Pipfile\.lock|Cargo\.lock|go\.sum|composer\.lock|Gemfile\.lock|\.DS_Store|Thumbs\.db)$|[.](?:png|jpe?g|gif|webp|ico|icns|svg|woff2?|ttf|eot|otf|pdf|zip|gz|tgz|tar|7z|rar|exe|dll|so|dylib|bin|wasm|sqlite3?|db|mp4|mp3|wav|ogg|webm|avi|mov|psd|ai|sketch|fig|class|jar|war|pyc|pyo|log|docx?|xlsx?|pptx?|bak|orig|tmp)$|[.]min\.(?:js|css)$|[.]map$|(?:^|\/)(?:_tmp|\.tmp)[^/]*$|(?:^|\/)(?:dbout|debug-output)\.txt$|SHA256SUMS\.txt$/i;

const SECRET_FILE_RE = /(?:^|\/)\.env(?:\..*)?$|(?:^|\/)(?:id_rsa|id_ed25519|credentials)(?:\..*)?$/i;

function escapeRegex(s) {
  return s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

export function globToRegex(pattern) {
  let pat = pattern.trim();
  if (!pat) return null;
  const anchored = pat.startsWith('/');
  if (anchored) pat = pat.slice(1);
  const dirOnly = pat.endsWith('/');
  if (dirOnly) pat = pat.slice(0, -1);
  let body = '';
  for (let i = 0; i < pat.length; i++) {
    const ch = pat[i];
    if (ch === '*') {
      if (pat[i + 1] === '*') {
        i++;
        if (pat[i + 1] === '/') { i++; body += '(?:.*/)?'; }
        else body += '.*';
      } else body += '[^/]*';
    } else if (ch === '?') body += '[^/]';
    else body += escapeRegex(ch);
  }
  const prefix = anchored ? '^' : '(?:^|/)';
  const suffix = dirOnly ? '(?:/.*)?$' : '(?:$|/)';
  try { return new RegExp(prefix + body + suffix); } catch { return null; }
}

export function parseGitignore(text) {
  const rules = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const negated = line.startsWith('!');
    if (negated) line = line.slice(1);
    const re = globToRegex(line);
    if (re) rules.push({ negated, re });
  }
  return rules;
}

export function createIgnoreFilter(rootPath, extraIgnores = [], outputDir = '.kordvane') {
  // .gitignore rules are loaded by scanner and passed in extraIgnores if needed.
  const extraRules = extraIgnores.map(globToRegex).filter(Boolean);
  const outDirNorm = String(outputDir || '.kordvane').replace(/\\/g, '/').replace(/^\.\/|\/$/g, '');

  return function shouldIgnore(relPath, isDir = false) {
    const rel = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!rel) return false;
    const parts = rel.split('/');
    for (let i = 0; i < parts.length - 1; i++) {
      if (DEFAULT_IGNORED_DIRS.has(parts[i])) return true;
      if (parts[i] === '.kordvane' || parts[i].startsWith('.kordvane.') || parts[i] === '.project-atlas' || parts[i].startsWith('.project-atlas.') || parts[i] === outDirNorm) return true;
    }
    const base = parts[parts.length - 1];
    if (isDir) {
      if (DEFAULT_IGNORED_DIRS.has(base) || base.startsWith('.tmp') || base.startsWith('_tmp') || rel === outDirNorm || base === '.kordvane' || base.startsWith('.kordvane.') || base === '.project-atlas' || base.startsWith('.project-atlas.')) return true;
      if (extraRules.some((re) => re.test(rel + '/'))) return true;
      return false;
    }
    if (DEFAULT_IGNORED_DIRS.has(base) || base.startsWith('.tmp')) return true;
    if (IGNORED_FILE_RE.test(rel)) return true;
    if (SECRET_FILE_RE.test(rel) && !/\.env\.(?:example|sample|template|dist)$/.test(rel)) return true;
    if (extraRules.some((re) => re.test(rel))) return true;
    return false;
  };
}

export function applyGitignoreRules(rules, relPath, isDir = false) {
  if (!rules || rules.length === 0) return false;
  const rel = relPath.replace(/\\/g, '/');
  let ignored = false;
  for (const r of rules) {
    if (r.re.test(isDir ? rel + '/' : rel)) ignored = !r.negated;
  }
  return ignored;
}
