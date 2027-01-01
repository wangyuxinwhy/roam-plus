# Markdown+ for Pi Roam

[English](README.md) · [安装与回退](docs/installation.md) · [架构](docs/architecture.md) · [回归测试](docs/testing.md)

在 Pi Roam 的智能体回答中浏览目录、阅读源码片段、嵌入实时 Roam Thing、听音频、查看大图。Markdown+ 只增强显示，**不改写消息**，复制与引用时保留原始 Markdown。

> **0.12.0 本机试用版。** 非官方项目。仅适配 Pi Roam 1.12.0 的 macOS 构建 202612251826。原版 Transcript 没有 `AnswerBody` 接口，必须先使用配套的本地补丁；仅加载 `plugin/` 不能运行。未发布 npm 包。

默认只安装一个插件：[Markdown+](plugin/core/README.md)（`edic.markdown`）。文件、Plotly、媒体、实时 Thing、提示块、Mermaid 和智能链接都已内置。完整制品另含可单独开关的[术语库](plugin/glossary/README.md)（`edic.glossary`）。下图为两者同时启用的效果。

![图文、音频和词典在 Pi Roam 中的显示效果](docs/preview.png)

## 怎么写

```markdown
MDX 可以在 Markdown 文档中使用 JSX。

![暮归](outputs/lake.png "远山、松林和最后一班归帆。")

<File path="outputs/door.wav" label="门开了 · 角色配音" />

[打开原件](outputs/door.wav)
```

- **术语库（可选）**：直接写词条或别名。悬停或点按虚线词条查看释义。在「＋ → 术语库」中管理词条与反馈，已有回答的标记也会随之更新。使用最近可见的一份词库，不合并。
- **图片**：标题和说明都可省略。进入视口才请求预览，超过 16 MiB 需要手动点按。点图片可全屏、缩放、拖动。
- **音频**：`File` 自动显示播放器，点播放时才加载。旧消息里的 `AudioPlayer` 仍可用。标题里的 ` · ` 分隔主副标题；倍速、循环、音量、打开和下载在右侧的「•••」里。

图片和音频要独立成段，前后留空行。只打开原件时，使用普通文件链接。示例中的文件需要实际存在于当前对话工作目录下。句中本地文件、列表中的媒体和代码等保持原生 Markdown 行为。支持哪些格式取决于扩展名和浏览器解码能力，不嵌入外部地址或 SVG。

## GitHub 风格提示块（Callout）

```markdown
> [!TIP]
> 点击 **Fit to width** 可以看清整张图。
```

支持 `NOTE`、`TIP`、`IMPORTANT`、`WARNING` 和 `CAUTION`。标记独占顶层引用的第一行，正文每行以 `>` 开头。相邻提示块之间留一个空行。生成中的引用和未安装 Markdown+ 时都保留普通引用样式。复制、引用仍是原始 Markdown。

## 阅读 Mermaid 图表

使用标准 `mermaid` 围栏代码块。默认按正文宽度展示，点图全屏缩放、拖动平移。悬停或键盘聚焦时右上角出现「⋯」（触屏常显）。宽图可在菜单中选 **Actual size** 按原始尺寸横向滚动，点 **Fit to width** 恢复。在「⋯」中复制源码、下载 SVG 或 PNG。保留原生绘图和布局方向，不新增标签，不请求远程渲染服务。

## 直接在回答中阅读文件

```markdown
<File path="src/app.ts" lines="12-26" />

<File path="README.md" />

<Directory path="src" depth="2" />
```

`File` 按扩展名选择已安装的 Pi Files 查看器。`view="source"` 显示源码，`lines="12-26"` 只显示第 12 到 26 行并保留原行号。复制按钮只复制当前片段。文件修改后行号可能错位。

`Directory` 按需展开，点击文件在目录下方预览。`depth` 可选，限制可展开的层数，不会预读整棵树。用 `.` 表示当前工作目录。详见[参数与限制](plugin/core/README.md#文件和目录)。

![隔离环境实测：源码片段、Markdown 预览与目录](docs/workspace.png)

点击面板标题收起或展开，拖动底边或用上下键调整高度，双击恢复初始高度。`height` 只指定起始值，调整只影响这一处显示。图片和音频保留自己的紧凑布局。

**文件是实时引用，不是附件。** 读取受当前阅读者的 Pi Files 权限约束。替换文件后，旧消息再次加载可能看到新版本；删除后可能无法访问。详见[安全与隐私](SECURITY.md)。

## 用同一个文件看图或看源码

将 Plotly Figure 保存成工作目录里的 JSON 文件（[示例数据](docs/example.plotly.json)），在回答中独立成段引用：

```markdown
<File path="chart.json" view="plotly" />
```

修改文件即可更新图表，无需创建 Thing。缩放、平移、悬停和切换图例都不写回文件。用标题栏切换源码，或用 `view="source"` 直接显示 JSON。`File` 和 `Directory` 自动识别 `*.plotly.json`，不猜测普通 JSON 的用途。若希望原生 Files 侧栏也默认看图，可以将同样的 JSON 存成 `chart.plotly`。[支持范围](plugin/core/README.md#plotly-图表)

## 引用 Roam Thing

下面两种写法任选一种，独立成段，把 `ID` 换成实际的 Thing ID：

```markdown
[打开图表](thing://ID)

<Thing id="ID" height="480" />
```

第一种只打开原件。第二种在正文中嵌入 Thing 自己的原生视图，收起时保留已挂载的视图，打开原件的入口在「⋯」中。默认由 Roam 选择视图，也可通过 `view` 指定完整的 View ID。无需为每个 Kind 新写渲染器。详见 [实时 Thing](plugin/core/README.md#实时-thing)。

**这是实时引用，不是快照。** 当前阅读者的权限决定能否查看和操作。即使是历史回答，也会显示最新内容；在视图里编辑会修改原件。需要保留生成报告时的状态，请改用静态导出。

## 阅读增强与显式组件

普通 Markdown 链接仍是链接。内置的 GitHub 和飞书适配器为链接附加图标和悬浮信息，保留原文和跳转目标。想要独立卡片时才写标签：

```markdown
详见[这个 PR](https://github.com/owner/repo/pull/42)。

<LinkCard url="https://github.com/owner/repo/pull/42" label="评审变更" />
```

![隔离浏览器实测：行内链接、裸 URL 和显式卡片，使用模拟标题](docs/smart-links.png)

**默认不使用本机登录态获取远端标题。** 可选的[标题查询](docs/smart-links.md)需要为特定 Pi 所有者绑定 CLI 和允许范围。解析成功后，裸 URL 可以显示资源标题。旧版借用图片语法的音频和 Thing 仍可阅读，不需要迁移历史消息。

## 本地试用

先阅读[安装与回退](docs/installation.md)。原默认 8 项合为 1 项，原完整 9 项合为 2 项。旧的七个单项插件 ID 不再声明。**仅当原八项全部启用、没有外部插件依赖被撤销的 ID，也没有开关或策略冲突时，才试用这次切换。** 部分启用、分层禁用或依赖旧 ID 的环境不能自动迁移，须先解决冲突，否则保留原版。不要顺便启用术语库或 CLI 标题查询。

在 `markdown-plus/` 下运行以下命令只做验证，不给正在运行的服务打补丁：

```sh
node runtime.mjs test
./test.sh
```

完整测试有[环境要求](docs/testing.md)，使用临时实例。验证通过不代表服务已安装补丁。

实际安装由服务器所有者手动操作，影响该服务器上的所有用户：

1. 用 `node runtime.mjs status` 确认版本与磁盘状态。先备份匹配的应用、运行时 Transcript 源文件和需要保留的业务数据。任何校验失败都应停止。
2. 若磁盘和正在运行的服务都已使用 `AnswerBody + scope`，跳到第 4 步。否则在维护窗口内确保没有并行更新，关闭已有的 MD+ 插件，执行 `node runtime.mjs apply`，确认显示 `AnswerBody + scope`。工具只修改已解包的运行时副本。
3. **手动重启 Pi Roam 服务**，再次检查磁盘状态。仅点插件管理页面的 Apply 不能替代这次重启。
4. 从已验证的固定提交构建仓库外的[独立制品](docs/installation.md#4-build-and-install-one-folder-source)。默认只含 Markdown+，需要保留术语库时选择完整制品。保留原制品、配置和数据备份。只切换目标来源，安装新制品的 `source/`；不要直接安装开发树、并装同名来源或就地覆盖在用目录。核对实际来源、插件启停、权限和聊天行为。
5. 试用失败时切回原制品并复核，重装不能恢复数据。如需恢复原版宿主，先移除插件源或依次停用术语库（如有）和 Markdown+，在原构建仍可用时运行 `node runtime.mjs undo`，确认 `stock`，再手动重启并复查。更新宿主前也应先回退，不要禁用安全更新或把旧补丁强行套到新版本。

## 参与开发

[仓库根清单](../package.json)只发现 Markdown+；[模块清单](plugin/package.json)还声明术语库。`plugin/core/` 下的七个内置功能目录属于实现代码，不是安装入口。开发者可阅读[两个补丁](patches/)、[插件架构](docs/architecture.md)和[扩展指南](docs/extending.md)。只有预先安装的可信插件能注册渲染组件；回答里的文本不能自行注册或执行组件。

[MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [参与开发](CONTRIBUTING.md)
