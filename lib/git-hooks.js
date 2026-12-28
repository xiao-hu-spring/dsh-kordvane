// Git hook integration: install small shell triggers for push/pull events and
// read the per-repository queue consumed by the Kordvane host watcher.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const KORDVANE_HOOK_START = '# >>> kordvane git hooks >>>';
export const KORDVANE_HOOK_END = '# <<< kordvane git hooks <<<';
export const KORDVANE_HOOK_EVENTS = ['pre-push', 'post-merge', 'post-rewrite'];

function git(root, args, timeout = 4000) {
  try {
    return execFileSync('git', ['-C', root, ...args], {
      timeout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch { return ''; }
}

export function isGitRepository(rootInput) {
  const root = path.resolve(rootInput);
  return git(root, ['rev-parse', '--is-inside-work-tree']) === 'true';
}

export function gitHead(rootInput) {
  const root = path.resolve(rootInput);
  return git(root, ['rev-parse', 'HEAD']) || '';
}

export function gitChangedFiles(rootInput, from, to) {
  const root = path.resolve(rootInput);
  if (!from || !to) return null;
  if (from === to) return [];
  try {
    const out = execFileSync('git', ['-C', root, 'diff', '--name-only', '--no-renames', '-z', `${from}..${to}`, '--'], {
      timeout: 10000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    });
    return [...new Set(out.split('\0').filter(Boolean).map((p) => p.replace(/\\/g, '/')))];
  } catch { return null; }
}

export function gitHooksDir(rootInput) {
  const root = path.resolve(rootInput);
  if (!isGitRepository(root)) return null;
  const configured = git(root, ['config', '--get', 'core.hooksPath']);
  if (configured) return path.isAbsolute(configured) ? configured : path.resolve(root, configured);
  const resolved = git(root, ['rev-parse', '--git-path', 'hooks']);
  if (!resolved) return null;
  return path.isAbsolute(resolved) ? resolved : path.resolve(root, resolved);
}

export function gitQueueDir(rootInput) {
  const root = path.resolve(rootInput);
  if (!isGitRepository(root)) return null;
  const resolved = git(root, ['rev-parse', '--git-path', 'kordvane/queue']);
  if (!resolved) return null;
  return path.isAbsolute(resolved) ? resolved : path.resolve(root, resolved);
}

function hookBlock(event) {
  return [
    KORDVANE_HOOK_START,
    `# Kordvane: queue a local trigger after ${event}; the DSH host watcher consumes it.`,
    'kordvane_trigger() {',
    '  kq_dir=$(git rev-parse --git-path kordvane/queue 2>/dev/null) || return 0',
    '  mkdir -p "$kq_dir" 2>/dev/null || return 0',
    '  kq_head=$(git rev-parse HEAD 2>/dev/null || echo none)',
    '  kq_file="$kq_dir/$(date +%s)-$$-$1"',
    '  printf \'{"event":"%s","head":"%s","time":%s}\\n\' "$1" "$kq_head" "$(date +%s)" > "$kq_file" 2>/dev/null || true',
    '}',
    `kordvane_trigger ${event}`,
    KORDVANE_HOOK_END,
  ].join('\n');
}

function hasKordvaneBlock(text) {
  return text.includes(KORDVANE_HOOK_START) && text.includes(KORDVANE_HOOK_END);
}

function replaceBlock(text, block) {
  const start = text.indexOf(KORDVANE_HOOK_START);
  const endAt = text.indexOf(KORDVANE_HOOK_END, start);
  if (start !== -1 && endAt !== -1) {
    return text.slice(0, start) + block + text.slice(endAt + KORDVANE_HOOK_END.length);
  }
  return null;
}

function addBlock(text, block, event) {
  if (hasKordvaneBlock(text)) {
    const replaced = replaceBlock(text, block);
    if (replaced !== null) return replaced;
  }
  if (!text) return `#!/bin/sh\n${block}\n`;
  // Keep the existing contents intact; place our block after the shebang so it
  // executes before any earlier exit in the project's own hook.
  if (text.startsWith('#!')) {
    const nl = text.indexOf('\n');
    if (nl === -1) return `${text}\n${block}\n`;
    return `${text.slice(0, nl + 1)}${block}\n${text.slice(nl + 1)}`;
  }
  return `${block}\n${text}`;
}

export function installGitHooks(rootInput) {
  const root = path.resolve(rootInput);
  const hooksDir = gitHooksDir(root);
  if (!hooksDir) {
    return { supported: false, installed: false, hooksDir: null, hooks: [], preservedExisting: false };
  }
  fs.mkdirSync(hooksDir, { recursive: true });
  const hooks = [];
  let preservedExisting = false;
  for (const event of KORDVANE_HOOK_EVENTS) {
    const file = path.join(hooksDir, event);
    let existing = '';
    try { existing = fs.readFileSync(file, 'utf8'); } catch { /* new hook */ }
    if (existing.trim() && !hasKordvaneBlock(existing)) preservedExisting = true;
    const next = addBlock(existing, hookBlock(event), event);
    const changed = next !== existing;
    if (changed) fs.writeFileSync(file, next, 'utf8');
    try { fs.chmodSync(file, 0o755); } catch { /* Windows / readonly */ }
    hooks.push({ event, file, installed: hasKordvaneBlock(next), changed, preservedExisting: Boolean(existing.trim() && !existing.includes(KORDVANE_HOOK_START)) });
  }
  return { supported: true, installed: hooks.every((h) => h.installed), hooksDir, hooks, preservedExisting };
}

export function gitHookStatus(rootInput) {
  const root = path.resolve(rootInput);
  const hooksDir = gitHooksDir(root);
  if (!hooksDir) {
    return { supported: false, installed: false, hooksDir: null, hooks: [] };
  }
  const hooks = KORDVANE_HOOK_EVENTS.map((event) => {
    const file = path.join(hooksDir, event);
    let installed = false;
    try { installed = hasKordvaneBlock(fs.readFileSync(file, 'utf8')); } catch { /* missing */ }
    return { event, file, installed };
  });
  return { supported: true, installed: hooks.every((h) => h.installed), hooksDir, hooks };
}

export function readGitQueue(rootInput) {
  const dir = gitQueueDir(rootInput);
  if (!dir || !fs.existsSync(dir)) return { dir, events: [], files: [] };
  let names = [];
  try { names = fs.readdirSync(dir).sort(); } catch { return { dir, events: [], files: [] }; }
  const events = [];
  const files = [];
  for (const name of names) {
    const file = path.join(dir, name);
    let raw = '';
    try { raw = fs.readFileSync(file, 'utf8').trim(); } catch { continue; }
    if (!raw) continue;
    try {
      const data = JSON.parse(raw);
      events.push({
        file, event: String(data.event || ''), head: data.head ? String(data.head) : '',
        time: Number(data.time) || 0,
      });
      files.push(file);
    } catch { /* ignore malformed trigger */ }
  }
  events.sort((a, b) => a.time - b.time || a.file.localeCompare(b.file));
  return { dir, events, files };
}

export function clearGitQueue(rootInput, files = null) {
  const dir = gitQueueDir(rootInput);
  if (!dir || !fs.existsSync(dir)) return 0;
  let removed = 0;
  const targets = files || fs.readdirSync(dir).map((name) => path.join(dir, name));
  for (const file of targets) {
    try {
      if (!path.resolve(file).startsWith(path.resolve(dir) + path.sep)) continue;
      fs.unlinkSync(file);
      removed++;
    } catch { /* already consumed */ }
  }
  return removed;
}

// Used by tests and by callers that want to enqueue a local trigger directly.
export function enqueueGitTrigger(rootInput, event = 'manual', head = '') {
  const root = path.resolve(rootInput);
  const dir = gitQueueDir(root);
  if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}-${process.pid}-${event}`);
  fs.writeFileSync(file, `${JSON.stringify({ event, head: head || gitHead(root), time: Math.floor(Date.now() / 1000) })}\n`, 'utf8');
  return file;
}
