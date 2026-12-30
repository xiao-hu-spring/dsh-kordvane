# 项目知识指北 · 项目知识库（v0.5.15）

> **v0.5.15 DSH 默认知识上下文与 AI 检索优化**：插件现在通过 DSH 的 `systemPrompt.context` 动态上下文（`kordvane-knowledge`，`interpolate:false`）**每次模型请求默认加载当前会话所在项目的精简知识简报**（技术栈、脚本、核心模块、关键入口、工程规约、Git 索引位置与代码变更状态），只在内容变化时写入会话快照，不重复占用上下文；同时修正根目录解析以支持 DSH 的 `AssembleContext.session`（`workingDirectory.get(session)` / `session.header.cwd`）。`kordvane` 工具现在默认执行 `context`（可省略 `action`），新增 `task`（自然语言任务）、`modules` / `files` / `symbols` 范围过滤、`includeTests` / `includeImpact` / `depth`、`format:"json"` 结构化证据输出；返回结果实时检查索引是否滞后、优先返回精确符号/接口/字段与当前源码片段、附影响面和测试提示，并校验所有 `file#L` 引用、在末尾报告失效引用。

> **v0.5.14 修复入口与枢纽地图布局**：代码导航地图的「入口与枢纽地图」中，关键入口文件卡片改为文件路径独占整行（单行省略、悬停 title 可看完整路径），入口原因徽标移到下一行；高被引枢纽文件表格固定列宽，长文件路径与模块名统一省略显示并保留完整 title。修复了长路径在 flex/表格布局中被压成每行一个字符（看起来像竖排蓝条）的显示异常。

> **v0.5.13 修复 npm 发布版前端模块 ID**：`scripts/build-client.mjs` 不再硬编码 `@local/kordvane` 作为 `window.__ModuleLoader__.load` 的模块 id，改为读取 `package.json` 的 `name`。这修复了 npm 包 `dsh-kordvane` 安装后 Host 正常但侧栏客户端入口不注册的问题；同时修正了 DSH 对 npm 包 `client.js` 的模块加载。

> **v0.5.12 修复无效源码引用误识别**：Markdown 行内代码中的点号标识符（如 `rule.api`、`ApiResponse.success`、`List.of`）此前会被误判为源码文件并显示为可点击引用，点击后弹出 `ENOENT`。现在仅对受支持的源码/配置文件扩展名做候选识别，并用面板数据附带的真实项目源码文件清单校验（精确路径、路径后缀、唯一文件名，匹配规则与服务端源码读取一致）；找不到对应文件的引用恢复为普通行内代码，不再可点击或弹窗报错。若已生成的旧引用因文件被移动/删除而失效，源码查看器会显示「未找到该源码文件」的友好提示，而非原始 `ENOENT`。

> **v0.5.11 中文显示名与黑白罗盘图标**：侧栏入口、面板标题、插件元数据与同界面文案统一使用中文名「项目知识指北」；侧栏/面板图标改为随主题反转的黑白单色罗盘线框（外圈 + 向上实心北针 + 空心南针），不再使用蓝色位图。插件包图标改为 `icon.svg`（36×36，白底黑针）。内部包名、`.kordvane` 目录、RPC 通道与 `kordvane`/`kordvane_build` 工具名保持不变。

> **v0.5.10 Mermaid 节点详情面板**：Wiki 页内的 Mermaid 图（流程图/架构图、时序图、ER 图、状态图）选中节点后，右侧会显示详情面板，并在全屏预览中同样显示。若节点能映射到项目模块（支持 `focus` 当前模块、`m_` / `n_` 前缀节点 ID、模块名与短名归一化匹配），面板展示模块标题、角色、文件数/代码行数、内聚度、摘要、「阅读模块 Wiki」「复制模块上下文给 AI」按钮、可点击的核心文件、下游依赖与上游调用方/影响面（点击可打开对应模块）。未映射到模块的普通图表节点则显示节点名称、直接相连节点列表与提示。页内面板和预览面板共享同一选中状态，关闭预览后页内仍保留详情面板。

> **v0.5.9 固定使用当前模型**：移除「高级选项」中的 Provider / Model 输入与相关「可空 / 默认跟随当前模型」文案，移除构建请求中的 provider/model 覆盖参数和对应的 RPC 模型列表接口；生成固定使用 DSH 当前会话/默认选择的模型，不再允许在插件里切换模型。

> **v0.5.8 高级选项浮层与图表滚轮缩放**：「高级选项」从整行展开面板改为锚定在按钮下方右侧的竖直浮层菜单（宽度 390px、可滚动），字段依次竖排（输出语言 / 最多深化模块数 / 覆盖手动修改 / 引导语），下方为操作按钮、说明、Git 自动更新、质量检测与 AI 用量信息；浮层支持点击外部或 Esc 关闭，按钮显示展开状态。Mermaid 图支持 `Ctrl + 鼠标滚轮`（macOS `⌘ + 滚轮`）缩放，范围 40%–300%，在页内图表与全屏预览中都可用；缩放仍可通过工具栏 − / + / 适应按钮操作。

> **v0.5.7 图表交互与自适应缩放**：Mermaid 图（流程图/架构图、时序图、ER 图、状态图）不再以固定像素宽度渲染导致右侧截断，而是按容器宽度自适应缩放（viewBox 等比缩放）；节点标签支持多行换行，流程图节点加宽加高，边缘标签去除 `<br/>` 原文并按行显示，长枚举标签可换行。每张图增加浮窗工具栏：`− / 100% / + / 适应 / 全屏预览`；全屏预览为独立弹层，可继续缩放、滚动与按 Esc/点击遮罩关闭（关闭后回到适应宽度）。图表支持简单交互：点击任意节点，会高亮该节点、直接相连的邻居节点及两者之间的连线，其余节点与连线淡出；再点同一节点或点击空白取消选择。时序图点击参与者、ER 图点击实体、状态图点击状态同样高亮相关消息/关系/转移。

> **v0.5.6 页内定位与查找**：点击左侧或全局搜索结果后，会在打开的 Wiki 页面中自动滚动到命中词并高亮所有匹配（当前匹配深蓝、其余浅蓝）；浮窗查找条显示 `当前 / 总数` 与 ↑/↓ 切换（支持 Enter / Shift+Enter）、Esc 关闭。`Ctrl+F`（macOS `⌘F`）会拦截浏览器默认查找并打开当前页面的查找条；若页面有选中文本则作为初始查询，否则沿用上次查询。查找期间页面会自动展开全部段落与大表格（不修改文件）。源码查看器同样支持 `Ctrl+F` 页内查找条与上下切换。全局全文搜索结果在点击结果后不再清空：查询词与结果会保留，页面标题区出现「返回搜索结果」按钮可回到原结果列表；左侧目录/正文搜索的词与结果同样保持。

> **v0.5.5 搜索补全**：左侧目录搜索框从「仅匹配目录标题」升级为「标题筛选 + 页面正文全文搜索」。输入任意正文内容（如 `AuthController.mobileLogin`、表格单元格、代码引用）后会同时显示目录标题匹配与页面正文命中：每条正文结果显示命中的页面标题、行号与高亮片段，点击即打开对应 Wiki 页面，并保留左侧搜索词与结果列表方便连续切换；按 Enter 可把当前查询带入顶部全文搜索，查看代码、接口、符号、数据模型等更全面的结果（顶部全文搜索原本覆盖模块/符号/字段/接口/模型/Wiki 正文/源码逐行）。目录搜索输入框 placeholder 同步更新为「搜索目录标题 / 页面正文…」，搜索框已关闭浏览器拼写检测。

Kordvane 为 DSH 提供可自托管的「项目深度知识库」：无需额外付费订阅，即可为代码仓库自动生成结构化知识文档、专题深挖、知识卡片与代码导航图谱，并把结构化知识提供给编码智能体。

> v0.3「语义化知识树」升级：知识库按人类阅读习惯组织为可展开的层级结构（章节 → 功能子页 → 可选的更深子机制），例如「架构总览 → 系统架构与模块协作机制 / 前后端交互 / 安全架构 / 工作流 / 数据模型」「核心业务功能 → 合同模块 / 委托单模块 / 结算模块…」「前端应用架构 → 页面与组件 / API 客户端 / 状态与路由 / UI 组件库」。侧边栏是递归可折叠的树形导航；每篇页面配 Mermaid 图与可点击的「图表来源」源码范围；静态模式也会生成语义层级与真实代码档案，AI 模式按「索引 → 规划 → 检索 → 撰写 → 校验」多阶段流程深度撰写叶子页面，父页面自动汇总子页面。

## 一、静态模式（零 Token）：已深入到代码内部的确定性知识

静态模式不只是文件清单，它会生成真实的**代码档案（Dossier）**并直接渲染进 Wiki：

- **Java / Spring Boot 深度解析**
  - 类/接口/record/enum 及其注解（`@RestController`、`@Service`、`@Repository`、`@Entity`、`@Configuration`、`@Scheduled`、`@EventListener`、`@Async`、`@Transactional`、`@PreAuthorize`…）
  - **REST 接口**：类级 `@RequestMapping` + 方法级 `@GetMapping/@PostMapping/.../@RequestMapping(method=...)` 合成完整路径；识别参数（`@RequestParam/@PathVariable/@RequestBody` + 必填性）、`@Operation(summary/description)` 中文业务说明、权限表达式、返回值类型。
  - **Service 方法**：参数/返回类型/行号区间/事务标记/摘要/方法体中真实调用目标（如 `CurrentUserService.requireCurrentUser`、`EntrustOrderRepository.findByIdAndDeletedFalse`、`currentUserService.requireCurrentUser` 等）。
  - **JPA 实体**：`@Table(name)` 表名、`@Column(name)` 列名、`@Id` 主键、`@ManyToOne/@OneToMany/@JoinColumn` 关联、`@Formula`、`@Transient` 等。
  - **Repository**：接口 extends 与实体、方法名（派生查询）。
  - **枚举与状态码**：枚举常量及数值（如委托单状态 `DRAFT=1010 … COMPLETED=1090`）。
  - **调用链**：从 Controller 方法体出发，按注入字段类型逐层解析到 Service → Repository/实体；每个步骤带文件与行号。
  - **触发任务**：`@Scheduled`、`@EventListener`、`@Async`、`@Cacheable` 等。
- **TypeScript / Vue 3 深度解析**
  - `requestClient` / `axios` API 调用（方法、路径、前端函数名、行号）；前端路由表；Vue SFC 使用的组件、`defineProps`/`defineEmits`、composables；枚举与 `as const` 状态字典。
  - 支持子项目独立的 `tsconfig` 别名（如 Vben 的 `#/*`、`@/*`）与 pnpm workspace 多级 glob。
- **前后端跨端映射**：前端 HTTP 调用与后端 Spring 接口按规范化路径（`${id}` / `{id}` / `/api` 前缀统一）精确匹配，生成跨端依赖边与接口"前端调用方"列。
- **领域级模块划分**
  - Java 按 `src/main/java/<basePackage>/<domain>/<subdomain>` 的领域包划分（contract、organization、external、entrust、settlement、security、workflow…），不再把整个 backend 当作一个模块。
  - 前端应用按 `views/<domain>`、`details`、`components`、`api`、`router`、`store`、`utils` 等分层域拆分，UI 库包按 workspace 包整体成模块。
  - 自动计算模块间真实 import 依赖、PageRank 枢纽文件、内聚度、模块级与文件级循环依赖（Tarjan SCC）。
- **技术栈识别**：根与嵌套 `package.json`、`pnpm-workspace.yaml`、`build.gradle(.kts)`、`pom.xml`、`pyproject.toml`、`go.mod`、`Cargo.toml` 等；Spring Boot、Spring MVC、Spring Data JPA、Flowable、Flyway、Spring Security、MinIO、POI/PDFBox、MySQL、Vue/Pinia/Element Plus 等。
- **降噪**：默认忽略 `node_modules`、构建产物、`.trae/.vscode/.changeset/.tmp*`、日志、临时脚本、二进制/文档附件等，聚焦产品代码（可用 `scope` 进一步收窄）。
- **语义化层级规划（静态回退）**：自动把知识组织为章节页 + 子功能页：架构总览（系统协作/前后端交互/安全/工作流/数据模型）、核心业务功能（每个业务领域一页）、前端应用架构（页面视图/API 客户端/状态路由/UI 库）；每篇叶子专题含真实调用链或模块协作 Mermaid 图 + 「图表来源」+ 证据附录。
- **差异化图表（v0.3.1）**：按页面语义选择图型并全局去重——架构总览用领域分层依赖图；后端业务领域页优先「Controller → Service → Repository/Entity」分层调用图；数据模型页用 ER 图；前后端页用「前端 API 函数 → Controller.method → Service → Repository」端到端时序；工作流/安全等机制页用清洗后的领域时序图（参与者按类去重、过滤 ApiResponse/PageResponse 等工具噪声、调用标签带真实方法名与参数）。模块页也由“焦点 → 依赖”通用图升级为模块内类级分层调用图。面板离线渲染支持 flowchart、sequenceDiagram、erDiagram、stateDiagram-v2。
- **稳定性与性能（v0.3.2）**：面板与每个 Mermaid 图都带有 React Error Boundary——任何渲染异常都会显示错误信息与「重试/刷新」按钮，而不再整块白屏；Mermaid 图进入视口才渲染（懒加载，可点「立即加载」）；长文档首屏只渲染前 60 个段落，可点「继续加载」；大表格默认显示前 30 行，可展开全部。
- **搜索与导航修复（v0.3.3）**：全局搜索升级为独立结果面板（模块/符号/API/模型/文件），支持 ↑↓ 选择、Enter 打开首个结果、Esc 关闭、点击即跳转、实时结果计数；代码导航地图改为「后端业务领域 / 前端应用 / 支撑公共」三泳道网格布局，默认只显示核心模块（隐藏 UI 库/配置/测试，可取消勾选查看全部），自适应缩放下限 12% 并居中，保证前后端同屏可见；业务流程（面板「业务流程」视图与 `workflows.md`）为每条链路同时输出 Mermaid **执行流程图** 与 **调用时序图**。
- **全文搜索与高亮（v0.4.0）**：新增字段/property 索引（`atlas.fields`，Java 类字段与实体字段列名、TS 接口字段）；搜索覆盖模块、符号（类/方法）、**字段**、REST 接口、数据模型、**Wiki 页面正文全文**、**源码逐行全文**与文件，支持中英文标识符、多词部分命中与长中文短语分段回退；结果按相关度排序（精确/前缀/包含）并在浮层中高亮命中词，点击字段/符号/接口/代码/页面结果可直接打开源码弹窗（命中行高亮）或对应 Wiki 页面。`.kordvane.*` 旧备份目录不再进入扫描与源码检索。
- **UI 降噪（v0.4.0）**：移除搜索、目录、生成、增量、Tab、空状态等按钮/标签上的 emoji 图标，改用克制的纯文本 + 线性图形；保留必要的信息性徽标（如「AI 深度」）。
- **人类阅读 vs AI 调用分层（v0.4.0）**：`wiki/` 保留面向人类的完整叙述、长表格与图表；新增 `.kordvane/ai/` 精简知识包（`context.md` 全局简报、`index.json` 紧凑结构化索引、`modules/<id>.md` 逐模块简报），只保留职责、接口、服务签名（`文件#L行号`）、实体字段、枚举、调用链、规约等事实。`kordvane` 新增 `action:"context"`：按 `query`（类名/字段/任务关键词）与 `budget`（默认 6000 字符）精选相关模块简报 + 符号/字段/接口/正文/源码命中，严格不超预算；`overview/module/page/search` 默认返回精简版，`module`/`page` 传 `detail:"full"` 才返回完整档案/长文。
- **Kordvane 品牌（v0.5.0）**：插件名更名为 **Kordvane**。包标识、DSH 插件条目、侧边栏与面板标题、RPC 通道、工具名（`kordvane` / `kordvane_build`）、默认产物目录（`.kordvane/`）与配置名（`kordvane.yaml`）统一更新；旧 `repowiki:` 配置节与 `repowiki.yaml` 仍可兼容读取。`.kordvane.*` 备份目录不参与扫描。
- **蓝白徽章与搜索页（v0.5.1；图标已在 v0.5.11 替换）**：接入蓝白徽章 `icon.png`（512×512，透明圆角，180 KiB）并同步用于插件导出、面板顶部、空状态与侧边栏图标；搜索从固定浮层改为**面板内结果页**（标题、结果计数、命中高亮、`打开知识库页面 →`），支持 ↑↓ / Enter / Esc 与点击；所有结果（模块、Wiki 页面、字段、符号、接口、模型、源码命中、文件）点击后跳转到对应知识库页面（命中页面本身、所属模块页，或按类型回退到 API 手册 / 数据模型 / 模块地图），**不再从搜索结果直接打开源码弹窗**。服务端为字段/符号/模型/源码/文件命中补充所属 `moduleId`，保证路由准确。当前图标为黑白罗盘 `icon.svg`。
- **DSH 蓝白交互风格（v0.5.2）**：交互色不再误用 `--dsw-alias-brand-primary`（它在浅色主题为近黑、深色主题为白）；改用 DSH 原生蓝色令牌 `--dsw-alias-link`、`--dsw-alias-button-info-fill`、`--dsw-alias-button-info-hover`、`--dsw-alias-state-business-primary`。主按钮变为 DSH 蓝底白字、hover 为更亮蓝；普通按钮/输入框/Tab/目录页/搜索行/胶囊筛选/链接/引用图标在 hover、active、focus 时显示浅蓝底、蓝字与蓝描边；告警样式与变更计数徽标也改为蓝色系；图谱节点/泳道改为蓝白灰配色。语义错误红与成功绿仅用于真实状态。
- **项目打开与知识库管理（v0.5.3，界面已简化为 AI 单一入口）**：项目入口为「项目与知识库」弹窗，含「打开项目 / 导入知识库」两个页签。打开项目支持最近项目、当前工作区、手动路径，并由服务端校验目录存在与类型；无效路径在弹窗内提示且不改变当前项目、不写入本地记录；已记住的项目若被移动/删除会自动回退到默认工作区。打开已有知识库的项目直接进入阅读；没有知识库的项目会在打开后自动开始 AI 生成。导入知识库支持来源为项目根目录（含 `.kordvane/`）、`.kordvane` 目录、旧 `.project-atlas` 目录，或直接包含 `manifest.json` + `atlas.json` 的目录；导入前校验结构与 JSON 完整性，目标已有知识库时先确认，再把旧知识库自动备份为 `.kordvane.import-backup-*` 后原子替换（失败回滚），并把 `manifest.outputDir` 规范化为当前配置目录。拒绝导入到自身、来源/目标互相嵌套和无效来源。
- **交互体验打磨（v0.5.4）**：
  - 阅读：切换页面自动回到顶部；本页目录随滚动高亮当前章节，目录项自动滚入视野；侧边栏自动展开当前页所属分组并始终可见；文章头部新增可点击的面包屑路径与后退/前进按钮（支持 `Alt+←/→`，保留最近 60 页浏览历史）；重复点击当前页不再意外退出编辑。
  - 搜索：`Ctrl/⌘+K` 或 `/`（非输入状态）聚焦搜索框；搜索框新增清空按钮与快捷键提示；`↑↓` 切换结果时选中项自动滚入视野；输入过程中保留上一次结果并半透明过渡，不再每次按键闪烁「正在检索」；结果按类型区分跳转提示（打开页面 / 阅读模块 Wiki / 定位到归属模块）。
  - 编辑：`Ctrl/⌘+S` 保存、`Esc` 取消（有改动时先确认）；标题旁显示「未保存」徽标，编辑器底部显示字符数与快捷键提示；侧边栏筛选支持 `Esc`/一键清空并显示匹配页数。
  - 构建：进度条显示本次生成已用时；AI 深度撰写阶段点击取消先二次确认，避免误触丢失后续页面。
  - 反馈与空态：代码块、Mermaid 源码、源码路径引用、知识卡片、提示词模板、Wiki 路径复制的成功/失败均有提示；知识卡片加载态、无卡片、筛选无结果与加载失败分别给出引导；模块上下文/上下文包复制失败有错误提示。
  - 弹窗与无障碍：项目与知识库弹窗、源码查看器补齐初始聚焦（优先输入框/主操作）、`Tab` 焦点循环、`Esc` 关闭与关闭后焦点归还，并补充 `aria-modal`。
- **输出页面**（保存在 `<项目>/.kordvane/wiki/`，Git 可共享）：
  - `topics/*.md` 语义专题：父章节页汇总子页链接与目标，叶子页由 AI 正文（或静态自动图+代码档案）构成
  - `01-overview.md` 概览：核心业务领域表（接口/实体数）、推荐阅读路线、子项目与技术栈、脚本
  - `02-architecture.md` 架构：分层 Mermaid 图、真实模块依赖表（代表调用位置）、前后端交互表、循环依赖、枢纽
  - `modules/<id>.md` 领域/模块深挖：REST 接口表、Service 方法与调用目标、实体字段表、仓储、枚举、定时/事件、典型调用链、前端页面与 API 映射、上下游依赖、关系图、文件导览、符号清单
  - `api-reference.md` 接口手册：按模块分组，含方法/路径/处理器/摘要/参数/权限/前端调用方/源码行号；前端调用映射覆盖统计
  - `data-models.md` 数据模型：Mermaid ER 图、实体表结构、枚举与状态码、其他 ORM/Schema、类型契约
   - `workflows.md` 业务流程：真实调用链（Controller→Service→Repository）逐步引用 + Mermaid 执行流程图与时序图
  - `conventions.md` / `config-deploy.md` / `tech-debt.md` / `glossary.md` / `03-module-map.md` 等

## 二、AI 生成（面板唯一生成方式，复用 DSH 已配置模型，无额外订阅费）

静态骨架写入后，后台多阶段流水线使用你在 DSH 中已配置的模型（当前会话模型 / 默认模型，或在高级选项里指定 provider/model）：

1. **规划（plan）**：LLM 根据模块/接口/实体/页面清单规划**语义层级知识树**（JSON `sections[].children[]`，最多 3 层，12~30 个节点，不按目录机械拆分）：顶层为架构总览 / 核心业务功能 / 前端应用架构等主题板块，每个板块下按业务能力或架构专题拆分子页，复杂领域可再深入一层（流程/状态机、数据模型、页面交互等）。父节点页面作为章节总览自动汇总子页链接与目标；AI 只为叶子页面撰写深度正文（节省 Token）。如知识库由静态模式生成，AI 生成时会优先用 LLM 重新规划并替换旧专题（旧专题文件会清理，手改过的保留）。
   - 若有 `wiki_plan.yaml` 的 `documents` 白名单，则严格按白名单生成；notes/template 注入规划与写作。
   - 已保存 `.kordvane/plan.json`；配置不变时复用（增量不重复花规划 Token）。
2. **检索/构建上下文**：每篇文档按模块收集真实代码档案（接口/方法/实体/调用链）与代表性源码摘录（Controller/Service/Entity/Repository，单篇约 15k 字符源码 + 22k 档案事实），严格控制预算。
3. **撰写（write）**：深度标准系统提示 + 每页任务提示；要求讲清业务规则与不变量、分层实现、数据模型与状态流转、事务/权限/失败路径、扩展点与易错点，至少 1 个 Mermaid 图并在每张图下列出「图表来源」（`文件#L行号` 或 `文件:起-止行`），禁止空泛模板句。
4. **校验**：检查引用文件是否存在、行号是否越界，记录到任务 `invalidCitations` 供复核。
5. **写回**：AI 正文注入对应叶子页面的 `atlas:ai:start/end` 区块；页面下方的**真实代码证据附录/精确索引表**与每张图的「图表来源」源码范围始终保留，不会被模型覆盖或编造。

页面对比：
- **专题页**（`topics/*.md`）：由 AI 规划/撰写，正文是深入叙述 + 调用链/状态机/ER 图；下方附录为自动收集的模块档案与证据。
- **模块页**（`modules/*.md`）：静态部分是精确的接口/方法/实体/调用链表格；若被 AI 深化，顶部会增加深度叙述。

### wiki_plan.yaml —— 前置干预配置

支持位置：`.kordvane/wiki_plan.yaml`、`.kordvane/kordvane.yaml`、`<项目>/kordvane.yaml`、`<项目>/kordvane/kordvane.yaml`。

```yaml
version: 1
kordvane:
  template: "architecture"          # 可选：architecture / product_requirement（作为规划提示）
  notes:                            # 注入规划与写作阶段的引导
    - text: "文档应聚焦业务流程，面向新入职工程师"
      author: "架构组"
  documents:                        # 页面白名单（提供时严格按此列表生成专题）
    - title: "订单系统"
      goal: "说明订单全生命周期"
      hints: "包含状态机与事务边界"
      # parent: "系统架构概览"
knowledgecard:
  notes:
    - text: "重点建模支付和订单"
scope:
  include:
    - "src/**"
  exclude:
    - "**/test/**"
```

修改 `wiki_plan.yaml` 后重新生成（或 AI 增量）即重新规划；`scope.include/exclude` 控制扫描范围。

## 三、使用方式

1. 插件已安装并启用后，点击 DSH 左侧边栏 **「Kordvane」** 图标。
2. 点击顶部「打开项目」选择目标项目：已有知识库会直接进入阅读；没有知识库的项目会在打开后自动开始 AI 生成（首次会消耗模型 Token）。弹窗同时提供「导入知识库」页签。
3. 生成过程先构建结构化 Wiki 骨架，再由所选模型补充模块与架构文档；进度显示在面板顶部，完成后直接进入阅读。
4. 已有知识库时，顶部「AI 增量更新 / AI 深度补强」处理变更或尚未深化的页面；「高级选项」中可设置输出语言、最多深化模块数、给 AI 的引导语、是否覆盖手动修改页面，并提供「AI 全量重建」、Git 自动更新状态与「运行质量检测」。模型固定使用 DSH 当前选择，插件内不提供模型选择。
5. 代码改动后点顶部「AI 增量更新」：只更新受影响模块页与相关专题；手动编辑过的页面会被保护（侧边栏有「改」徽标），手动内容不会被覆盖。
6. 所有产物位于 `<项目>/.kordvane/`：
   - `wiki/` Markdown（可 `git add .kordvane` 与团队共享）
   - `atlas.json` 机器索引、`dossiers.json` 完整代码档案、`plan.json` 专题计划（含 parentId/depth/order 层级）、`manifest.json` 哈希状态与 `nav` 导航树、`cards/` 知识卡片。
   - `ai/context.md`、`ai/index.json`、`ai/concepts.json`、`ai/modules/<id>.md`：面向编码 AI 的精简知识包与业务用语映射（与人类 Wiki 分离，可按需直接读取或由 `kordvane action:"context"` 使用）。
   - `quality.json` / `quality.md`：最新质量检测报告（AI 覆盖、引用完整性、过短/缺图页面、文件与导航完整性、代码滞后状态）。
7. `/knowledge` 等价操作：在对话中让 AI 调用 `kordvane_build({action:"write_page", query:"<页面id>", content:"..."})` 即可重写/补充任意专题或模块页；也可在面板直接「编辑 Markdown」。

### Git 钩子自动增量更新

当 Git 仓库生成或打开已有知识库时，Kordvane 会在 `.git/hooks/` 中幂等安装 `pre-push`、`post-merge`、`post-rewrite` 三个钩子块（尊重 `core.hooksPath`，保留用户原有钩子内容并加标记）。钩子只负责把事件写入 `.git/kordvane/queue/` 队列；DSH Host 每 2.5 秒检查队列，用上次生成记录的 `manifest.git.head` 到当前 HEAD 的 `git diff` 计算**变更文件**，自动以 AI 模式做增量更新，未变更时不触发重新生成。推送/拉取发生时 DSH 未运行也不丢事件：下次 Host 启动后会检查 DSH 工作区/已打开过的项目，或下次在面板打开该项目时消费队列。可在插件配置中设置 `gitHooks: false` 关闭自动更新。

### 质量检测

每次生成结束会自动运行质量检测，也可在「高级选项」点「运行质量检测」或在对话中调用 `kordvane({action:"quality"})`。检测项包括：AI 页面覆盖率、AI 正文中 `文件#L行号` / `文件:起始-结束` 引用是否存在且行号有效、页面是否过短/缺少 Mermaid、清单页面文件是否缺失、导航节点是否指向不存在页面、代码是否相对生成时发生 Git/文件变更、手动修改页面统计。报告写入 `.kordvane/quality.json` 与 `quality.md`，并在面板中展示分数、等级和问题明细。

### 业务用语映射与生成成本

- `atlas.concepts` 和 `ai/concepts.json` 保存「业务用语 → 类/方法/组件/接口」映射，`glossary.md` 新增「业务用语 → 代码标识符」对照表；`search` / `context` 会用映射扩展查询（例如「委托单」会提升 `EntrustOrderService` 等符号和所属模块的排序）。
- AI 页面正文按「系统提示 + 完整任务提示 + 模型 + maxTokens」签名缓存：构建、增量更新或重新打开项目时，如果某页提示签名和模型未变且已有 AI 正文，则跳过该页模型调用，并在任务摘要/完成提示中显示缓存复用数量。
- 专题规划在 `plan.json` 配置签名不变时复用，不重复消耗规划 Token；「AI 全量重建」会显式绕过页面缓存重新生成，并继续消耗模型 Token。
- 模型调用会累积 `usage` 区块中的 Token 统计并写入任务摘要；可通过 `kordvane_build` 状态或面板任务摘要查看。
- 「高级选项」会根据当前变更、尚未 AI 深化的核心页面与上次平均用量，给出下次 AI 更新的预计页数、Token 与耗时参考（仅为估算，实际受模型与缓存命中影响）。

## 四、给编码智能体的工具

- **`kordvane`**
  - `context`（AI 首选）：按 `query` 与 `budget`（默认 6000 字符）返回预算受控的精简上下文——相关模块简报（职责/接口/服务签名/实体字段/枚举/调用链）+ 符号/字段/接口命中 + Wiki 正文与源码片段，附 `文件#L行号`；无 `query` 返回全局精简简报（`ai/context.md`）。超出预算时优先保留高价值事实并提示用 module/page/symbol 深入。
  - `overview`：精简项目速览与模块地图（前 20 模块），首次对陌生项目调用会自动建立索引。
  - `module`：默认返回紧凑模块简报（接口、服务方法签名、实体字段、枚举、调用链、前端映射，带行号）；传 `detail:"full"` 返回完整深度档案与文件清单。
  - `page`：读 Wiki 页面 Markdown，支持 `topics/*`、`modules/*`、`api-reference` 等；默认截断到约 12k 字符，传 `detail:"full"` 取全文（上限 45000 字符）。
  - `search`：全文检索类名/方法/字段/接口/模型/Wiki 正文/源码逐行，返回 `file#line` 与片段，并用业务用语映射扩展查询；`symbol` / `impact` / `api` / `models` / `cards` / `changes` / `quality`。
- **`kordvane_build`**
  - `build` / `update` / `status` / `write_page` / `cancel`；`mode: "static" | "ai"`。
  - 系统提示会指导 AI：先 `kordvane({action:"context", query:"任务关键词", budget:6000})` 取精简上下文，再按需 `module`（brief）/ `symbol` / `impact` / `page`（按需 full）；人类完整阅读走面板/`wiki/`，避免把长页整篇塞给模型。

## 五、隐私与安全

- **不读取真实 `.env`、私钥等密钥文件内容**；仅从代码中的环境变量引用与 `.env.example` 提取变量名。
- 静态模式完全本地运行；AI 模式仅通过 DSH 自身的 LLM 通道请求你选定的模型。
- 仅写入目标项目的 `.kordvane/` 目录，不修改业务源码。

## 六、已知限制

- Java 解析为轻量语法级解析（非完整编译器/AST）：覆盖常见 Spring/JPA/Flowable 注解与模式；复杂的泛型、动态代理、反射、XML/注解混合配置与运行时生成的调用无法完全静态推导，相关结论需结合源码复核。Kotlin 支持较基础。
- 前端支持 Vue/TS 常见模式；动态路由拼接、运行时注入的接口路径可能无法匹配后端；未匹配项会在 API 页列出供人工确认。
- 静态模式不会编造业务意图：没有足够 Javadoc/`@Operation` 的业务含义，需要 AI 模式结合源码摘录做解释性总结。
- AI 生成质量取决于所选模型与提示预算；`invalidCitations` 仅为语法级引用校验，重要修改前请点击行号核对源码。
- AI 精简上下文是检索/摘要式压缩（默认 6000 字符预算），不会包含所有细节；需要完整业务规则、所有接口或长表时请用 `module/page detail:"full"` 或直接读对应源码/Wiki。本轮搜索与上下文已用真实 pohang 项目验证，但 AI 深度管线测试仍使用 Mock LLM，未用真实模型重新生成。
- 超大仓库（>10,000 文件）会截断扫描；可用 `scope.include/exclude` 或配置 `maxFiles` 收窄范围。
