# 项目知识指北（`dsh-kordvane` v0.5.13）

Kordvane 是一个面向 DeepSeek Harness 的本地项目知识库插件，名字取自 cord（连接线索）与 vane（风向标/指针）：为复杂代码库建立结构清晰、可检索、可交给 AI 使用的知识地图。核心能力包括：**语义化层级知识树**（章节 → 功能子页 → 子机制，递归可折叠侧边栏）、结构化领域级项目知识库、Java/TS/Vue 深度代码解析（注解、REST 接口、Service 调用、JPA 实体、枚举、真实调用链、前后端跨端映射）、每页 Mermaid 图与可点击「图表来源」、多阶段「规划 → 检索 → 撰写 → 校验」AI 深度管线、知识卡片；**全文搜索（类名/字段/接口/页面正文/源码逐行）与高亮**；**人类阅读（`wiki/`）与 AI 调用（`ai/` 精简知识包 + 预算受控 `context`）分层**；**Git 推送/拉取钩子自动触发增量更新**、**AI 内容与规划缓存复用 + Token 用量统计**、**质量检测报告**、**业务用语 → 代码标识符映射**。

## 目录结构

- `package.json` / `cordis.patch.yml`：DSH bundle 清单与插入配置（含 `dsh.client` Web 声明）。
- `index.js`：Host 入口。注册 `kordvane`、`kordvane_build` 工具、`systemPrompt` 引导段落与 `/kordvane` 鉴权 RPC 通道。
- `lib/`
  - `ignore.js`：默认忽略与 gitignore 风格匹配。
  - `java-deep.js`：Java 深度解析（注解、Spring 接口参数/权限/摘要、Service 方法体调用、实体字段/表/关系、枚举、触发器）。
  - `ts-deep.js`：TS/Vue 深度解析（requestClient/axios API 调用、前端路由、Vue 组件/props/emits、composables、枚举状态字典）。
  - `parser.js` / `scanner.js`：多语言解析整合、嵌套子项目技术栈（Gradle/pnpm workspace）、tsconfig 别名、Java 类名→文件映射、跨端接口映射。
  - `modules.js`：领域级模块划分（Java 领域包、前端 views/api/store 域、workspace 包）、角色、内聚度、循环依赖、枢纽、分层。
  - `dossier.js`：模块代码档案与真实调用链（Controller→Service→Repository/实体）。
  - `planner.js`：`wiki_plan.yaml` 解析、自动语义层级规划（章节/业务/前端）、LLM 层级大纲归一化与父子解析、模块意图匹配、证据构建、计划持久化。
  - `llm.js`：LLM 层级规划 + 叶子页深度撰写管线（档案+源码摘录上下文、图表来源要求、引用校验）。
  - `cards.js` / `writer.js`：知识卡片、深度 Wiki 渲染（接口/实体/ER/调用链/专题页/图表来源/父页章节汇总）、导航树 `buildNavigation`、`atlas.json` / `dossiers.json` / `manifest.json`（含 `nav`）落盘与增量保护、失效专题清理。
  - `diagrams.js`：按页面语义生成差异化 Mermaid（领域分层调用图、架构领域图、ER、前后端端到端时序、清洗后的调用时序），全局去重并附图表来源。
  - `aibrief.js`：AI 专用精简知识产物生成器（全局简报 `ai/context.md`、结构化索引 `ai/index.json`、逐模块 `ai/modules/<id>.md`，只保留高信号事实与 `文件#L行号` 引用）。
  - `concepts.js`：业务用语 ↔ 代码标识符索引，写入 `atlas.json`、`ai/concepts.json` 与术语表，并用于搜索查询扩展。
  - `git-hooks.js`：Git `pre-push` / `post-merge` / `post-rewrite` 钩子安装器与触发器队列读取。
  - `quality.js`：知识库质量检测（AI 覆盖、引用完整性、过短/缺图页面、缺失文件、导航引用与滞后状态），生成 `quality.json` / `quality.md`。
  - `service.js`：任务编排（扫描→分析→档案→规划→静态写入→AI 撰写）、Git 钩子队列轮询与自动 AI 增量更新、AI 页面/规划缓存、质量检测、全文检索（含业务用语扩展）、预算受控 `aiContext`、页面读写与源码定位。
- `src-client/` → `node scripts/build-client.mjs` 生成 `client.js`（单文件 `ModuleLoader` bundle，注册侧边栏 `sidebar.panellist` 与中央 `main` 面板，支持专题/模块/知识卡片/搜索/图谱）。
- `docs/ICON_PROMPT.md`：用于生成 Kordvane 徽章/插件图标的高保真生图 prompt 与导出规范。

## 本地开发与测试

```bash
node scripts/build-client.mjs          # 重新生成 client.js
node tests/run-tests.mjs               # 多语言引擎回归
node tests/host-smoke.mjs              # Host 工具/RPC/提示注入冒烟
node tests/ai-pipeline-test.mjs        # Mock LLM：规划+撰写+写回
node tests/plan-test.mjs               # wiki_plan.yaml / scope / 专题规划
node tests/features-test.mjs           # 业务用语映射、概念检索与质量检测
node tests/ai-cache-test.mjs           # AI 页面/规划缓存与 Token 用量统计
node tests/git-hooks-test.mjs          # Git 钩子安装与队列
node tests/git-poll-test.mjs           # Git 钩子触发增量更新
node tests/benchmark.mjs               # 真实项目耗时基准
```

## 安装与更新

本插件已发布为 npm 包 [`dsh-kordvane`](https://www.npmjs.com/package/dsh-kordvane)，版本 `0.5.13`。在 DSH 中让 Agent 安装该包，或通过插件管理器安装：

```text
plugin_manager({ "action": "install_bundle", "target": "dsh-kordvane@0.5.13" })
```

安装后侧栏会出现「项目知识指北」入口。升级 npm 版本后，对 `dsh-kordvane` 执行更新并重载即可。

### 本地开发与热重载

在插件目录执行 `node scripts/build-client.mjs` 重新构建客户端；修改 `index.js` / `lib/*.js` 后在开发 profile 中重载插件并刷新页面即可验证。

## 详细用法

见 [docs/DETAIL.md](docs/DETAIL.md)：静态深度档案、AI 专题管线、`wiki_plan.yaml` 干预、增量更新与手动编辑保护、工具说明与已知限制。
