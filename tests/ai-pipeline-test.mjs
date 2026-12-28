import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { KordvaneService } from '../lib/service.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-ai-'));
const w = (rel, text) => { const abs = path.join(root, rel); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, text); };

w('package.json', JSON.stringify({ name: 'shop-demo', version: '1.0.0', scripts: { test: 'node test.js' }, dependencies: { express: '^4.0.0' } }));
w('frontend/package.json', JSON.stringify({ name: 'shop-web', version: '1.0.0', dependencies: { vue: '^3.4.0', pinia: '^2.0.0' } }));
w('backend/build.gradle', `plugins { id 'java' }\ndependencies {\n implementation 'org.springframework.boot:spring-boot-starter-web:3.3.0'\n implementation 'org.springframework.boot:spring-boot-starter-data-jpa'\n implementation 'org.flowable:flowable-spring-boot-starter-process:8.0.0'\n runtimeOnly 'com.mysql:mysql-connector-j'\n}`);
w('backend/src/main/java/com/example/shop/order/OrderController.java', `package com.example.shop.order;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/orders")
public class OrderController {
  private final OrderService orderService;
  public OrderController(OrderService orderService) { this.orderService = orderService; }
  @Operation(summary = "查询订单详情")
  @GetMapping("/{id}")
  public OrderResponse detail(@PathVariable String id) {
    return orderService.detail(id);
  }
  @PostMapping
  public OrderResponse create(@RequestBody CreateOrderRequest request) {
    return orderService.create(request);
  }
}
`);
w('backend/src/main/java/com/example/shop/order/OrderService.java', `package com.example.shop.order;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
@Service
@Transactional(readOnly = true)
public class OrderService {
  private final OrderRepository orderRepository;
  public OrderService(OrderRepository orderRepository) { this.orderRepository = orderRepository; }
  public OrderResponse detail(String id) {
    Order order = orderRepository.findByIdAndDeletedFalse(id).orElseThrow();
    return toResponse(order);
  }
  @Transactional
  public OrderResponse create(CreateOrderRequest request) {
    Order order = new Order();
    order.setOrderNo(request.getOrderNo());
    orderRepository.save(order);
    return toResponse(order);
  }
  private OrderResponse toResponse(Order order) { return new OrderResponse(order.getId(), order.getOrderNo()); }
}
`);
w('backend/src/main/java/com/example/shop/order/OrderRepository.java', `package com.example.shop.order;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
public interface OrderRepository extends JpaRepository<Order, String> {
  Optional<Order> findByIdAndDeletedFalse(String id);
}
`);
w('backend/src/main/java/com/example/shop/order/Order.java', `package com.example.shop.order;
import jakarta.persistence.*;
@Entity
@Table(name = "shop_order")
public class Order {
  @Id
  @Column(name = "id")
  private String id;
  @Column(name = "order_no", nullable = false, length = 32)
  private String orderNo;
  @Column(name = "order_status")
  private int orderStatus;
}
`);
w('backend/src/main/java/com/example/shop/order/OrderStatus.java', `package com.example.shop.order;
public enum OrderStatus {
  DRAFT(1010, "草稿"), PAID(1020, "已支付"), COMPLETED(1090, "完成");
  private final int code; private final String label;
  OrderStatus(int code, String label) { this.code = code; this.label = label; }
}
`);
w('frontend/src/api/order.ts', `import { requestClient } from '#/api/request'
export function getOrderApi(id: string) {
  return requestClient.get<OrderResponse>(\`/orders/\${id}\`)
}
export function createOrderApi(data) {
  return requestClient.post('/orders', data)
}
`);
w('frontend/src/views/order/OrderPage.vue', `<template><div><OrderTable /></div></template>
<script setup lang="ts">
import { getOrderApi } from '@/api/order'
import OrderTable from '@/components/OrderTable.vue'
const props = defineProps<{ orderId: string }>()
const emits = defineEmits<{ ('refresh'): void }>()
</script>
`);
w('frontend/src/components/OrderTable.vue', `<template><table></table></template>\n<script setup lang="ts"></script>\n`);

let llmCalls = [];
const mockCtx = {
  tools: { register: () => () => {} },
  inject: () => {},
  effect: (fn) => fn(),
  get: (k) => {
    if (k === 'workingDirectory') return { defaultDirectory: root, get: () => root };
    if (k === 'llm') return {
      listProviders: async () => [{ id: 'mock', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock', model: 'mock-model', id: 'mock-model', name: 'Mock' }],
      stream: async function* (opts) {
        const prompt = opts.messages.map((m) => (m.content || []).map((c) => c.text || '').join('')).join('\n');
        llmCalls.push({ system: opts.system || '', prompt, maxTokens: opts.maxTokens });
        const isPlan = /知识架构师|语义化层级知识树|sections/.test((opts.system || '') + prompt);
        let text;
        if (isPlan) {
          text = '```json\n' + JSON.stringify({
            sections: [
              {
                title: '架构总览', goal: '系统整体架构与协作机制', hints: '章节总览', modules: ['backend-java-order', 'frontend-api'],
                children: [
                  { title: '系统架构与模块协作机制', goal: '讲清订单模块与前后端交互', hints: '包含 Mermaid 图与图表来源', modules: ['backend-java-order', 'frontend-api'] },
                  { title: '前后端交互与 API 客户端架构', goal: '梳理页面→API→后端接口链路', hints: '时序图', modules: ['frontend-api', 'frontend-views-order'] },
                ],
              },
              {
                title: '核心业务功能', goal: '按业务能力组织的功能地图', modules: ['backend-java-order'],
                children: [
                  {
                    title: '订单模块', goal: '讲清订单创建与查询的真实实现', hints: '方法级引用', modules: ['backend-java-order'],
                    children: [
                      { title: '订单状态与数据模型', goal: '订单实体与状态流转', hints: 'erDiagram', modules: ['backend-java-order'] },
                    ],
                  },
                ],
              },
            ],
          }) + '\n```';
        } else {
          text = [
            '## 核心职责与实现', '',
            '订单模块由 `OrderController`、`OrderService` 与 `Order` 实体组成，真实调用链从 `backend/src/main/java/com/example/shop/order/OrderController.java#L9` 进入 `backend/src/main/java/com/example/shop/order/OrderService.java#L12`。',
            '', '### 创建流程', '', '`POST /api/orders` 调用 `OrderService.create` (`backend/src/main/java/com/example/shop/order/OrderService.java#L17`)，写入 `shop_order` 表。', '',
            '```mermaid', 'sequenceDiagram', '  participant C as OrderController', '  participant S as OrderService', '  participant R as OrderRepository', '  C->>S: create(request)', '  S->>R: save(order)', '  R-->>S: saved', '```', '',
            '## 数据模型', '', '`Order` 实体映射 `shop_order` (`backend/src/main/java/com/example/shop/order/Order.java#L4`)，状态枚举见 `backend/src/main/java/com/example/shop/order/OrderStatus.java#L2`。', '',
            '## 扩展与注意', '', '新增字段需同时更新实体与迁移脚本。',
          ].join('\n');
        }
        const mid = Math.ceil(text.length / 3);
        for (let i = 0; i < text.length; i += mid) yield { type: 'text-delta', index: 0, text: text.slice(i, i + mid) };
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
    };
    if (k === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'mock-model' }) };
    return undefined;
  },
};
const service = new KordvaneService(mockCtx, { outputDir: '.kordvane' });
const r = await service.startBuild(root, { mode: 'ai', language: 'zh' }, null, true);
assert(r.started, 'build started');
for (let i = 0; i < 300; i++) {
  const job = service.jobs.get(path.resolve(root).toLowerCase());
  if (job && job.status !== 'running') break;
  await new Promise((res) => setTimeout(res, 100));
}
const job = service.jobs.get(path.resolve(root).toLowerCase());
console.log('job status:', job.status, 'summary:', JSON.stringify(job.summary, null, 1).slice(0, 900));
assert.equal(job.status, 'done');
assert(job.summary.static.modules >= 3, 'domain modules created');
const manifest = JSON.parse(fs.readFileSync(path.join(root, '.kordvane/manifest.json'), 'utf8'));
const topicPages = Object.entries(manifest.pages).filter(([id]) => id.startsWith('topics/'));
console.log('topics:', topicPages.map(([id, p]) => id + ' ai=' + p.aiEnhanced));
assert(topicPages.length >= 5, 'hierarchical planned topic pages created');
const planJson = JSON.parse(fs.readFileSync(path.join(root, '.kordvane/plan.json'), 'utf8'));
console.log('plan docs:', planJson.docs.map((d) => `${'  '.repeat(d.depth || 0)}${d.title} [${d.moduleIds.join(',')}]`));
assert(planJson.docs.length >= 5);
assert(planJson.llmPlanned === true, 'LLM plan persisted with llmPlanned flag');
const archSec = planJson.docs.find((d) => d.title === '架构总览');
const orderMod = planJson.docs.find((d) => d.title === '订单模块');
const orderLeaf = planJson.docs.find((d) => d.title === '订单状态与数据模型');
assert(archSec && archSec.depth === 0 && planJson.docs.some((d) => d.parentId === archSec.id), 'sections form hierarchy');
assert(orderMod && orderMod.parentId === planJson.docs.find((d) => d.title === '核心业务功能').id, 'second-level page has parentId');
assert(orderLeaf && orderLeaf.parentId === orderMod.id && orderLeaf.depth === 2, 'third-level page has parentId/depth');
// parent pages are chapter hubs; leaf pages carry AI narrative
const hubPage = topicPages.find(([id]) => id === archSec.id);
assert(hubPage && !hubPage[1].aiEnhanced, 'parent hub page is not AI-written');
const hubMd = fs.readFileSync(path.join(root, '.kordvane/wiki', hubPage[1].file), 'utf8');
assert(hubMd.includes('本章节包含以下深入子页面') && hubMd.includes('系统架构与模块协作机制'), 'parent page lists children as hub');
const leafPages = topicPages.filter(([id]) => planJson.docs.some((d) => d.id === id && !planJson.docs.some((x) => x.parentId === d.id)));
console.log('leaf topics:', leafPages.map(([id, p]) => id + ' ai=' + p.aiEnhanced));
assert(leafPages.length >= 2, 'leaf topics exist');
assert(leafPages.every(([, p]) => p.aiEnhanced && p.aiText && p.aiText.includes('OrderService')), 'AI text written to leaf topic pages');
const orderModule = Object.keys(manifest.pages).find((id) => id.includes('backend') && id.includes('order'));
console.log('order module pages:', Object.keys(manifest.pages).filter((id) => id.includes('order')));
const modulePages = Object.entries(manifest.pages).filter(([id]) => id.startsWith('modules/') && /order|frontend-api|views-order/.test(id));
console.log('module ai status:', modulePages.map(([id, p]) => id + ' ai=' + p.aiEnhanced));
assert(modulePages.some(([, p]) => p.aiEnhanced), 'at least one module deepened by AI');
const topicMd = fs.readFileSync(path.join(root, '.kordvane/wiki', leafPages[0][1].file), 'utf8');
assert(topicMd.includes('OrderService.create'), 'AI markdown injected into topic page');
assert(topicMd.includes('## 相关代码与证据'), 'evidence appendix preserved');
assert(topicMd.includes('audit') || topicMd.includes('atlas:ai:start'), 'markers present');
// navigation tree
const nav = manifest.nav;
console.log('nav roots:', nav.map((n) => `${n.pageId || 'section'}(${n.label}) children=${(n.children || []).length}`));
assert(nav[0].pageId === '01-overview', 'overview first in nav');
const navArch = nav.find((n) => n.pageId === archSec.id);
assert(navArch && navArch.children && navArch.children.length === 2, 'nav preserves section children');
const navBiz = nav.find((n) => n.label === '核心业务功能');
const navOrder = navBiz && navBiz.children.find((c) => c.label === '订单模块');
assert(navOrder && navOrder.children && navOrder.children[0].label === '订单状态与数据模型', 'nav preserves 3-level hierarchy');
const navModules = nav.find((n) => n.id === 'sec-modules');
assert(navModules && navModules.defaultCollapsed === true && navModules.children.length > 0, 'module index section collapsed with modules');
const atlasJson = JSON.parse(fs.readFileSync(path.join(root, '.kordvane/atlas.json'), 'utf8'));
assert(atlasJson.nav && atlasJson.nav.length === nav.length, 'atlas carries nav');
// check prompts grounded
assert(llmCalls.some((c) => c.prompt.includes('OrderService') && c.prompt.includes('shop_order')), 'prompts include deep dossier facts');
assert(llmCalls.some((c) => c.prompt.includes('源码摘录')), 'prompts include source excerpts');
assert(llmCalls.some((c) => /深度|源码|工程/.test(c.system) && /禁止|严禁/.test(c.system)), 'system prompt enforces depth');
// validate citation warnings for fabricated ref
assert(job.summary.ai.invalidCitations.length === 0 || Array.isArray(job.summary.ai.invalidCitations), 'citation validation returns list');
console.log('AI PIPELINE MOCK TEST PASSED; llmCalls=', llmCalls.length);
fs.rmSync(root, { recursive: true, force: true });
