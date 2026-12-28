// End-to-end engine tests on a synthetic multi-language project.
// Run: node tests/run-tests.mjs

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { KordvaneService } from '../lib/service.js';
import { parseFile } from '../lib/parser.js';

const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'kordvane-test-'));
const root = path.join(tmpBase, 'fixture-repo');
fs.mkdirSync(root, { recursive: true });

function w(rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

w('package.json', JSON.stringify({
  name: 'atlas-fixture', version: '1.0.0', description: 'A sample commerce API and web monorepo',
  scripts: { dev: 'tsx src/server.ts', build: 'tsc -p .', test: 'vitest run' },
  workspaces: ['packages/*'],
  dependencies: { express: '^4.18.0', react: '^18.2.0', zod: '^3.22.0', '@prisma/client': '^5.0.0' },
  devDependencies: { typescript: '^5.4.0', vitest: '^1.5.0' },
}, null, 2));
w('pnpm-lock.yaml', 'lockfileVersion: 9\n');
w('pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n");
w('tsconfig.json', `{
  // path alias comment
  "compilerOptions": {
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"] },
    "strict": true,
  },
}
`);
w('.gitignore', 'node_modules/\ndist/\n');
w('.env', 'JWT_SECRET=real_super_secret_value_12345\n');
w('.env.example', 'JWT_SECRET=replace-me\nDATABASE_URL=\n');
w('README.md', '# Atlas Fixture\n\n这是一个用于测试的电商示例项目，包含用户认证、订单服务与前端组件。\n');

w('src/server.ts', `import express from 'express';
import { listUsers, createUser } from '@/services/userService';
import { orderRouter } from './routes/orderRoutes';
const app = express();
app.get('/api/users', listUsers);
app.post('/api/users', createUser);
app.use('/api/orders', orderRouter);
export default app;
`);
w('src/routes/orderRoutes.ts', `import { Router } from 'express';
import { createOrder, listOrders } from '../controllers/orderController';
export const orderRouter = Router();
orderRouter.get('/list', listOrders);
orderRouter.post('/create', createOrder);
`);
w('src/controllers/orderController.ts', `import { createOrderRecord, OrderModel } from '../models/orderModel';
// TODO: add rate limiting for order creation
export async function createOrder(req: any, res: any) {
  return createOrderRecord(req.body);
}
export function listOrders(req: any, res: any) {
  return res.json([]);
}
`);
w('src/services/userService.ts', `import { signToken } from '../utils/jwt';
import { OrderModel } from '../models/orderModel';
/** Create a new user account and issue JWT token. */
export async function createUser(name: string, password: string): Promise<string> {
  return signToken({ name, password });
}
export async function listUsers() {
  return [];
}
export class UserService {
  async findById(id: string) { return { id }; }
}
`);
w('src/services/authService.ts', `import { createUser } from './userService';
export function login(name: string) {
  return createUser(name, 'pw');
}
`);
// circular pair
w('src/services/aCycle.ts', `import { bHelper } from './bCycle';\nexport function aHelper() { return bHelper(); }\n`);
w('src/services/bCycle.ts', `import { aHelper } from './aCycle';\nexport function bHelper() { return 1; }\n`);
w('src/utils/jwt.ts', `export function signToken(payload: Record<string, unknown>) {
  const secret = process.env.JWT_SECRET;
  return secret + JSON.stringify(payload);
}
`);
w('src/models/userModel.ts', `import { z } from 'zod';
export interface User { id: string; email: string; }
export const UserSchema = z.object({ id: z.string(), email: z.string() });
`);
w('src/models/orderModel.ts', `export const OrderModel = 'orders';\nexport function createOrderRecord(data: unknown) { return data; }\n`);
w('src/server.test.ts', `import { test } from 'vitest';\ntest('ok', () => {});\n`);

w('pyapi/app.py', `from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()

class Item(BaseModel):
    name: str
    price: float

@app.get("/py/health")
def health_check():
    """Check service health."""
    return {"ok": True}
`);
w('go.mod', 'module example.com/goapi\n\ngo 1.22\n');
w('cmd/api/main.go', `package main

import "example.com/goapi/internal/handler"

func main() {
  r := router()
  r.GET("/go/ping", handler.Ping)
}
`);
w('internal/handler/ping.go', `package handler

type PingRequest struct {
  Msg string
}

func Ping() string { return "pong" }
`);

w('packages/core/package.json', JSON.stringify({ name: '@fixture/core', version: '1.0.0', main: 'src/index.ts' }));
w('packages/core/src/index.ts', `export function coreUtil(x: number): number { return x * 2; }\n`);
w('packages/web/package.json', JSON.stringify({ name: '@fixture/web', dependencies: { '@fixture/core': 'workspace:*' } }));
w('packages/web/src/components/Button.tsx', `import React from 'react';\nexport function Button({ label }: { label: string }) { return <button>{label}</button>; }\n`);

// Unit check: parser
const pf = parseFile('src/services/userService.ts', fs.readFileSync(path.join(root, 'src/services/userService.ts'), 'utf8'));
assert(pf.symbols.some((s) => s.name === 'createUser' && s.exported), 'createUser parsed and exported');
assert(pf.symbols.some((s) => s.name === 'UserService' && s.kind === 'class'), 'UserService class parsed');
assert(pf.envRefs.length === 0 || Array.isArray(pf.envRefs), 'envRefs array');

// Mock DSH ctx
const registeredTools = new Map();
const sections = [];
const mockCtx = {
  pluginConfig: {},
  tools: { register: (t) => { registeredTools.set(t.name, t); return () => registeredTools.delete(t.name); } },
  systemPrompt: { section: (s) => { sections.push(s); return () => {}; } },
  get: (k) => k === 'workingDirectory' ? { defaultDirectory: root, get: () => root } : undefined,
  inject: (deps, cb) => cb(mockCtx),
  effect: (fn) => fn(),
};

const service = new KordvaneService(mockCtx, { outputDir: '.kordvane' });
mockCtx.pluginConfig = service.config;

console.log('Running static full build...');
const res = await service.startBuild(root, { mode: 'static', language: 'zh' }, null, true);
assert.equal(res.job.status, 'done', `static build done: ${JSON.stringify(res.job)}`);

const atlasRaw = fs.readFileSync(path.join(root, '.kordvane/atlas.json'), 'utf8');
const atlas = JSON.parse(atlasRaw);
console.log(`Files: ${atlas.stats.files}, LOC: ${atlas.stats.loc}, Modules: ${atlas.modules.length}, Endpoints: ${atlas.stats.endpoints}, Models: ${atlas.stats.models}, Symbols: ${atlas.stats.symbols}`);

// Check secret leak prevention
assert(!atlasRaw.includes('real_super_secret_value_12345'), 'Real .env secret must never be indexed');
assert(atlas.envVars.some((e) => e.name === 'JWT_SECRET'), 'JWT_SECRET env name detected from code');

// Check endpoints
assert(atlas.endpoints.some((e) => e.path === '/api/users'), 'Express endpoint found');
assert(atlas.endpoints.some((e) => e.path === '/py/health'), 'FastAPI endpoint found');
assert(atlas.endpoints.some((e) => e.path === '/go/ping'), 'Go endpoint found');

// Check models
assert(atlas.models.some((m) => m.name === 'Item' || m.name === 'UserSchema'), 'Models found');

// Check tsconfig alias resolution (server.ts -> src/services/userService.ts)
const fg = atlas.fileGraph || {};
assert((fg['src/server.ts']?.d || []).includes('src/services/userService.ts'), `Alias import resolved: ${JSON.stringify(fg['src/server.ts'])}`);

// Check circular dependency detection
console.log('Detected module cycles:', atlas.cycles.length, 'file cycles:', (atlas.fileCycles || []).length);
assert((atlas.fileCycles || []).some((grp) => grp.includes('src/services/aCycle.ts') && grp.includes('src/services/bCycle.ts')) || atlas.cycles.length >= 1, 'Cycle between aCycle and bCycle detected');

// Check wiki files exist
const overviewMd = fs.readFileSync(path.join(root, '.kordvane/wiki/02-architecture.md'), 'utf8');
assert(overviewMd.includes('mermaid'), 'Architecture Mermaid diagram present');
assert(overviewMd.includes('```'), 'Code blocks present');

// Symbol lookup
const syms = service.symbolLookup(root, 'createUser', 5);
assert(syms.length >= 1 && syms[0].file === 'src/services/userService.ts', 'Symbol createUser located');

// Impact analysis
const imp = service.impactOf(root, 'src/utils/jwt.ts');
assert(imp.directDownstreamCount >= 1, 'jwt.ts has downstream dependents');

// Second run with zero changes -> 0 written pages (no git noise)
const r2 = await service.startBuild(root, { mode: 'static', incremental: true, language: 'zh' }, null, true);
assert.equal(r2.job.status, 'done');
console.log('Second run summary (expect written=0):', r2.job.summary.static);
assert.equal(r2.job.summary.static.written, 0, 'Unchanged incremental run writes zero pages');

// Manual edit protection on a module page
const targetMod = atlas.modules.find((m) => m.role !== 'root');
const pageId = `modules/${targetMod.id}`;
const pageFile = path.join(root, '.kordvane/wiki/modules', `${targetMod.id}.md`);
const originalText = fs.readFileSync(pageFile, 'utf8');
fs.writeFileSync(pageFile, originalText + '\n\n<!-- MANUAL_CUSTOM_NOTE -->\n', 'utf8');

// Modify a source file inside that module to make its module dirty
const firstFile = targetMod.files[0].path || targetMod.files[0];
fs.appendFileSync(path.join(root, firstFile), '\nexport const NEW_EXTRA_SYMBOL_XYZ = 42;\n', 'utf8');
const r3 = await service.startBuild(root, { mode: 'static', incremental: true, language: 'zh' }, null, true);
assert(r3.job.summary.static.modifiedCount >= 1 || r3.job.summary.static.incrementalChanges.modified >= 1, 'Modified file detected in incremental run');
const afterManual = fs.readFileSync(pageFile, 'utf8');
assert(afterManual.includes('MANUAL_CUSTOM_NOTE'), 'Manual edit preserved on incremental update despite module changes');
assert(r3.job.summary.static.preservedUserEdited >= 1, 'Reported preserved user edits');

// page reading & saving
const pg = await service.readPage(root, pageId);
assert(pg.userModified === true, 'readPage detects userModified');
await service.savePage(root, pageId, originalText); // restore to generated -> userModified becomes false
const pg2 = await service.readPage(root, pageId);
assert.equal(pg2.userModified, false, 'Restoring original text clears userModified');

// Agent write custom page
const wRes = await service.writeAgentPage(root, 'custom-architecture-decisions', '## ADR-001\n选择 Prisma 作为 ORM。');
const stateAfterCustom = service.getState(root);
assert(service.pagesList(stateAfterCustom.manifest).some((p) => p.id === 'custom-architecture-decisions'), 'Custom page visible in UI list');

// System prompt section
const sectionText = service.buildAiPromptSection({});
assert(sectionText.includes('kordvane'), 'System prompt section advertises kordvane tool');

console.log('ALL ENGINE TESTS PASSED! Cleaning up...');
fs.rmSync(tmpBase, { recursive: true, force: true });
