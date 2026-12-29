# 项目知识指北 图标说明与历史生图 Prompt

> **当前图标（v0.5.11）**：已改为简化黑白罗盘线框 `icon.svg`（36×36）：黑色圆环外圈、向上实心黑色北针、向下空心南针与黑色中心点，白色表盘衬底；侧栏与面板内嵌图标使用同一几何并随 DSH 主题文字色反转。下方蓝白 Prompt 仅作为历史方案存档。

## 设计方向

- **品牌名**：Kordvane（`cord` 连接线索 + `vane` 风向标/指针）。
- **主视觉**：两股圆润的蓝色飘带在中央交织一次，构成一枚向上偏右的罗盘指针/风向标；轮廓隐约像一个现代的「K」；交汇处嵌一枚霜白/冰蓝节点，代表被连接起来的知识。
- **配色**：**蓝白为主**——冰白瓷质底 + 钴蓝 / 天蓝渐变标记，全部颜色限制在蓝白谱系；整体气质接近「现代青花瓷」：温润白瓷、清透蓝纹、克制留白，既有 DSH 的简洁精密，又足够有品牌辨识度。不要加入黑、灰、金、红、绿、紫等其它主色或额外彩色点缀；不喧闹、不霓虹、不卡通。不要复刻 DSH 的鲸鱼标志，也不要出现任何文字或第三方 Logo。
- **可用性目标**：在 24–36 px 的插件列表行内仍能读出「指针 + 节点」的轮廓；放大到 512–1024 px 仍有细腻材质与干净边缘。

> 推荐生成参数：1:1，1024×1024（或 1536×1536），最高质量，无文字；一次生成 4 张择优。主图使用完整冰白圆角方形徽章；若希望图标完全透明、由 DSH 自己绘制底托，请使用文末的「透明底变体」。

---

## 主 Prompt（复制即用 · 完整徽章）

```text
High-end app icon / plugin badge for a developer knowledge tool named "Kordvane" (render NO text, NO wordmark, NO logo). A premium porcelain-white rounded-square tile, 1:1 square 1024x1024, tile fills the canvas edge-to-edge, generous corner radius about 24%, clean crisp outer silhouette, cool porcelain white ceramic (#F8FAFF to #EDF3FF) with a barely perceptible ice-blue inner gradient, gentle natural light from the upper left, subtle micro-relief and a very soft contact shadow so it feels like a precision-machined physical object. Calm, refined modern AI developer-tool aesthetic with a contemporary blue-and-white porcelain feeling.

Centered original brand glyph occupying about 56% of the tile with generous breathing room: an elegant compass-vane mark formed by two thick, smoothly rounded ribbons that weave over-under once around a single crossing, together shaping an asymmetric four-point vane pointing up and to the right; the silhouette subtly suggests a modern letter "K" without being a typographic letter. Color palette is strictly blue and white. One ribbon is a rich cobalt blue gradient (#1E4FD8 to #2F66FF) with a soft glossy-ceramic highlight (#6FA4FF); the other is a brighter azure-to-ice-blue gradient (#5D9BFF to #9CC8FF). Where one ribbon passes under the other, leave a crisp clean negative-space gap showing the white porcelain tile, making the weave readable. At the central crossing sits one small circular frosted-white / pale ice-blue knowledge node with a fine deep-cobalt rim, subtle spherical depth and a soft inner light; it is the brightest spot and reads as a single pearl at the heart of the vane. No other accent colors.

Icon design language: precise geometric construction, optically balanced, bold simple silhouette, clean vector-like edges with tasteful 2.5D emboss and controlled soft shadows, high fidelity glazed porcelain and luminous cobalt-blue material, minimal detail. No clutter. It must remain legible when scaled down to 24–36 px. Centered composition, flat straight-on view, no perspective distortion, no cropping. Isolated on the tile; no scene, no background props, no border frame, no ribbon banner, no badge circle, no extra symbols.

Strictly avoid: any text, letters, numbers, wordmarks, watermarks; whales, books, magnifying glasses, brains, robots, chat bubbles, generic circuit-board traces, lightbulbs, gears, clouds, arrows-in-circles; black ink, dark gray graphite, gold, red, green, pink, purple, orange, rainbow gradients, extra accent colors, neon glow, glassmorphism, glossy plastic, heavy drop shadows, complex illustration, photorealistic objects, noise, grain, 3D scene, UI elements, sparkles, emoji.
```

### 负向词（若模型支持单独填写 Negative Prompt）

```text
text, letters, typography, wordmark, watermark, signature, logo, whale, book, open book, magnifying glass, brain, robot, chat bubble, circuit board, gear, light bulb, black ink, graphite, dark gray, gold, red, green, pink, purple, orange, rainbow, multicolor, extra accent colors, neon, glossy plastic, glassmorphism, heavy shadow, noise, grain, cluttered, busy, multiple icons, badge banner, circle badge, perspective tilt, crop, frame, low resolution, blurry, aliased edges, emoji, sparkle
```

---

## 备选 Prompt（透明底 · 纯标记）

如果想让 DSH 图标底托提供背景（更贴近 DSH 原生图标规范），用这一段替换主 Prompt；其余保持不变：

```text
A single original compact symbol for a developer knowledge tool called "Kordvane" (render NO text, NO wordmark, NO logo), transparent background, 1:1 square 1024x1024. Centered mark occupying about 62% of the canvas with generous even padding: two thick smoothly rounded blue ribbon strokes that weave over-under once to form a sleek asymmetric four-point compass vane pointing up-right; its silhouette subtly suggests a modern "K". Color palette strictly blue and white: one ribbon in a rich cobalt gradient (#1E4FD8 to #2F66FF, highlight #6FA4FF), the other in azure-to-ice-blue (#5D9BFF to #9CC8FF). At the central crossing, one small circular frosted-white node with a fine deep-cobalt outline and restrained depth so it stays visible on both light and dark backgrounds. Clean over-under negative-space gaps, optically balanced, bold enough to read at 24 px, crisp anti-aliased vector-like edges, soft internal shading, no tile, no porcelain background, no outer shadow, no neon glow, no scene, no extra symbols. Strictly no text, no letters, no black ink, no graphite, no extra colors, no whale, no book, no magnifier, no brain, no circuit board, no watermark.
```

> 说明：按 DSH 插件图标规范，透明底标记最终建议导出为 36×36 viewBox 的 SVG（或小尺寸 PNG），由 Plugin Manager 负责底托与显示尺寸；完整蓝白圆角徽章也可以直接作为 PNG/WebP 图标使用。

---

## 中文版 Prompt（供中文生图模型）

```text
为开发者知识工具「Kordvane」设计一枚高端应用图标/插件徽章（画面中不要出现任何文字、字母、Logo、水印）。画面是一块占据整个画布的方形圆角瓷白徽章，1:1，1024×1024，圆角半径约 24%，边缘干净利落，冰白瓷质底色（#F8FAFF 到 #EDF3FF），带极轻微的冰蓝内渐变、左上方柔和自然光、细腻的微浮雕和极轻的接触阴影，像精密打磨的蓝白瓷器物件；整体气质克制、现代、安静，符合现代 AI 开发者工具的高端审美，呈现当代青花瓷般的蓝白质感。

徽章中央是原创品牌标记，约占画面 56%，四周留出充足留白：两条粗壮、圆润的蓝色飘带在中央上下交织一次，组成一枚向上偏右的极简四向罗盘指针/风向标，轮廓隐约像一个现代的字母「K」但本身不是文字。配色严格限制在蓝白谱系：一条飘带为浓郁的钴蓝渐变（#1E4FD8 到 #2F66FF），带柔和的瓷器釉面高光 #6FA4FF；另一条为更明亮的天蓝到冰蓝渐变（#5D9BFF 到 #9CC8FF）。两股飘带交叠处留出清晰利落的负空间缝隙，露出底下的白瓷，让上下穿插关系一眼可读。正中央的交汇处嵌一枚小巧的圆形霜白/浅冰蓝知识节点，带一圈细致的深钴蓝边缘和微妙球面深度，像整枚风向标中心的一颗明珠，是画面最亮的位置。整张图只使用蓝白两种主色，不加入其它点缀色。

设计语言：精密几何构造、光学平衡、简洁有力的轮廓、干净接近矢量感的边缘，搭配恰到好处的 2.5D 浮雕和克制柔和的阴影；高质感釉面白瓷与通透钴蓝材质、细节极简、不杂乱；缩到 24–36 像素仍清晰可辨；正面居中、无透视变形、无裁切、无场景背景、无边框、无飘带横幅、无额外符号。

严格避免：任何文字、字母、数字、品牌字标、水印；鲸鱼、书本、放大镜、大脑、机器人、聊天气泡、电路板走线、灯泡、齿轮、云朵、圆圈箭头；黑色墨水、深灰石墨、金、红、绿、粉、紫、橙、彩虹渐变、多种额外点缀色、霓虹发光、玻璃拟态、塑料高光、厚重阴影、复杂插画、写实物体、噪点颗粒、3D 场景、界面控件、星光闪点、表情符号。
```

---

## 导出与接入插件

当前插件使用 `icon.svg`（36×36，黑白罗盘线框，小于 256 KiB 上限）；`package.json` 的 `icon`、`exports["./icon"]` 与 `files` 均已指向 `icon.svg`，面板顶部、空状态与侧边栏图标使用同一几何的内嵌 SVG。后续如要替换：

1. 选定方案后导出 1024×1024 原图；插件市场行内图标建议再缩放导出 512×512 或 256×256 的 PNG/WebP，并压缩到 256 KiB 以内（透明底版本优先考虑用矢量工具描成 SVG）。
2. 把最终文件放到插件目录 `D:\project\kordvane\` 下，覆盖 `icon.svg`（或换成新文件名）。
3. 如果改了文件名，需要同步修改 `package.json` 的 `icon`、`exports["./icon"]` 与 `files`（当前均指向 `icon.svg`）；然后通知我或自行热重载：
   - `plugin_manager set_plugin({ target: "include:kordvane", enabled: true })`
4. 记得同时检查浅色/深色主题、实际列表行尺寸（24–36 px）与放大后的边缘质量。旧占位图 `icon.svg` 已移除。
