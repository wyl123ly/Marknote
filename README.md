# MarkNote

极简的 Markdown 编辑器：左边是文件，中间写作，右边是大纲。在正文里直接写 Markdown，标记会自动隐藏，光标移入时重新出现。

笔记就是磁盘上的 `.md` 文件，没有数据库，也没有账号。有两种用法：浏览器里打开的 Web 版，和 Windows 桌面版（Electron）。

![MarkNote 主界面](docs/screenshots/main.png)

## 功能

### 写作

- **即时渲染**：Vditor 的 IR 模式，标记隐藏，光标移入时重现。
- **语法支持**：代码高亮、KaTeX 公式、Mermaid 流程图、任务列表、脚注、表格、相对路径图片。
- **三套主题**：浅色、深色、Newsprint，界面与正文一起切换。
- **专注模式**（F8）：只点亮光标所在的段落，其余柔和压暗。
- **状态栏**：字数、阅读时长（按每分钟 300 字估算）、选中字数、保存状态。

### 文件

- **文件栏**（Ctrl+\\）：目录树，新建文件或文件夹、重命名、拖拽移动、删除到 `notes/.trash`。
- **自动保存**：停止输入 1 秒后保存，Ctrl+S 手动保存；切走标签页或关窗前先把未落盘的修改写回磁盘。
- **外部修改检测**：文件被别的程序改动时自动载入；本地有未保存的修改时提示冲突，可以选"载入磁盘版本"或"保留我的修改"。
- **记忆**：记住上次打开的文件，以及每篇文档的滚动位置。

### 大纲

列出全部标题，点击跳转；滚动时自动高亮当前章节。

### 图片与表格

- **粘贴或拖入图片**：图片存到 `notes/assets/`，文档里插入相对链接（文档在子目录时自动写成 `../assets/…`）。只接受 PNG、JPG、GIF、WebP、AVIF、BMP，单张不超过 16 MB；SVG 不接受。
- **表格工具条**：光标在表格里时出现，可以加行、加列、删行、删列、删表，操作之后可以用 Ctrl+Z 撤销。

| 表格工具条 | 粘贴图片 |
| --- | --- |
| ![表格工具条](docs/screenshots/table-tools.png) | ![粘贴图片](docs/screenshots/image-paste.png) |

### 导出

- **HTML**：样式和图片全部内嵌，单文件可以离线打开。
- **PDF**：由本机的 Edge 或 Chrome 渲染。
- **Word（DOCX）**：公式和图表转成图片。

HTML 与 PDF 跟随当前主题，DOCX 固定用浅色。

### 只读窗口

点右上角的书本按钮，当前文档会在一个新窗口里以只读方式打开。

- 窗口里可以调字号（12–28），标题会跟着缩放。
- 主题独立于主窗口：只读窗口切成深色，主窗口不变。
- 带大纲面板（Ctrl+\\ 开关），点击跳转，滚动时高亮当前章节。
- 笔记在主窗口里保存后，只读窗口会自动刷新。

### 打开外部的 .md 文件

笔记目录之外的 Markdown 文件也能打开，三个入口：

- 文件栏的"打开 .md 文件"按钮，弹出系统文件选择框。
- 把 .md 文件拖进窗口。
- 桌面版双击 .md 文件（要用新的安装包重新安装才会关联）。

外部文件默认在只读窗口里打开，点"授权编辑"之后才换成编辑器，修改会写回原文件。授权只对这一次打开有效：关掉窗口就作废，下次打开要重新授权。浏览器里需要 Chromium 内核才有写入权限，其他浏览器只能只读查看。

### 桌面版

无边框窗口，保留系统的最小化、最大化、关闭按钮。笔记放在"文档\\MarkNote"，首次启动时从安装包自带的示例笔记复制。安装器会把 .md 文件关联到 MarkNote，双击就在只读窗口里打开。

| 深色主题 | 桌面版窗口 |
| --- | --- |
| ![深色主题](docs/screenshots/dark.png) | ![桌面版](docs/screenshots/desktop.png) |

截图取自本地运行；文件树里的 `_demo.md` 是演示粘贴图片时临时创建的，仓库里没有这个文件。

## 快速开始

### 环境要求

- Node.js `^20.19.0 || >=22.12.0`（Vite 8 与 Electron 45 的要求；本项目在 Node 24.18.0 上开发）
- 导出 PDF 和 DOCX 需要本机装有 Chromium 内核浏览器（Edge 或 Chrome）

### 安装

```bash
git clone https://github.com/wyl123ly/Marknote.git
cd Marknote
npm install
```

### 开发

```bash
npm run dev
```

前端在 <http://localhost:5173>，后端在 <http://127.0.0.1:8787>。Vite 会把 `/api`、`/notes`、`/vditor` 代理到后端。

### 以生产方式运行

```bash
npm run build
npm start
```

后端同时托管 `dist/`，打开 <http://127.0.0.1:8787> 即可。

### 桌面版

```bash
npm run build:desktop
```

安装包是 NSIS 格式，默认输出到 `release/`。仓库目前没有发布 Release，安装包需要按上面的步骤在本地构建。

几点说明：

- 构建脚本已经把 Electron 和 electron-builder 的下载源指向 npmmirror 镜像；要换源可以设置 `ELECTRON_MIRROR` 和 `ELECTRON_BUILDER_BINARIES_MIRROR`。
- 如果 npm 没有执行依赖的安装脚本，Electron 二进制不会自动下载，先运行 `node node_modules/electron/install.js`。
- 输出目录可以改到别处：`npx electron-builder --win --x64 --config electron-builder.yml --config.directories.output=<目录>`。

## 使用

### 快捷键

| 快捷键 | 作用 |
| --- | --- |
| Ctrl+S | 保存 |
| Ctrl+\\ | 开或关文件栏 |
| Ctrl+Shift+O | 开或关大纲 |
| F8 | 专注模式 |

标题栏左侧是文件栏，右上角是只读、专注、主题、更多（大纲与导出）。工具栏由样式隐藏，但保留了粗体、斜体、链接、撤销等按钮，所以 Ctrl+B、Ctrl+I、Ctrl+K、Ctrl+Z 这些快捷键仍然可用。

### 笔记存在哪里

- Web 版读写项目下的 `notes/`，可以用环境变量 `NOTES_ROOT` 改到别处。
- 安装后的桌面版读写"文档\\MarkNote"。
- 删除的文件移到笔记根目录的 `.trash/`，里面是带时间戳的普通文件，可以直接从磁盘恢复。
- 粘贴进来的图片在 `notes/assets/`。

### 导出

在右上角的"更多"菜单里选择格式。导出用的是本机的无头浏览器，渲染结果与编辑器里看到的一致。

## 配置

| 环境变量 | 作用 | 默认值 |
| --- | --- | --- |
| `PORT` | 后端端口 | `8787` |
| `HOST` | 后端监听地址 | `127.0.0.1` |
| `NOTES_ROOT` | 笔记目录 | 项目下的 `notes/` |
| `MARKNOTE_BROWSER` | 导出用的浏览器可执行文件 | 自动查找 Edge 或 Chrome |
| `MARKNOTE_API` | 开发时 Vite 代理指向的后端 | `http://127.0.0.1:8787` |
| `MARKNOTE_DIST` | 前端构建产物目录 | `dist/` |
| `MARKNOTE_THEMES` | 主题样式目录 | `public/themes/` |
| `MARKNOTE_VDITOR` | Vditor 运行时资源目录 | `node_modules/vditor/` |

后三个由桌面版主进程在打包后指定，平时不需要设置。

## 项目结构

```text
server/      Fastify 后端：笔记读写、图片上传、导出、文件变化推送
src/         React 前端：编辑器、文件栏、大纲、状态栏、导出、只读窗口
public/      主题样式与网页图标
electron/    桌面版主进程与预加载脚本
scripts/     开发、桌面版构建、图标生成脚本
build/       应用图标
notes/       示例笔记（应用启动后读写的就是这个目录）
docs/        截图与开发笔记
```

## 接口

后端只监听 `127.0.0.1`，所有路径都会被限制在笔记根目录内，越界的请求返回 403。

| 方法与路径 | 作用 |
| --- | --- |
| `GET /api/health` | 健康检查，返回笔记根目录 |
| `GET /api/tree` | 目录树 |
| `GET /api/file?path=` | 读取一篇笔记 |
| `PUT /api/file?path=` | 保存一篇笔记 |
| `POST /api/entry` | 新建文件或文件夹 |
| `PATCH /api/entry` | 重命名或移动 |
| `DELETE /api/entry?path=` | 移到 `.trash` |
| `POST /api/upload` | 上传粘贴或拖入的图片 |
| `GET /api/export?path=&format=&theme=` | 导出 HTML、PDF 或 DOCX |
| `GET /api/export-page` | 导出用的渲染页 |
| `GET /notes/*` | 笔记目录里的图片等静态资源 |
| `GET /api/events` | 文件变化推送（SSE） |

## 已知问题

- 冲突提示里选"保留我的修改"之后，如果恰好还有一条滞后的外部修改推送，编辑器可能载入稍旧的磁盘内容。
- 滚动位置按路径记录，文件重命名或移动之后会回到顶部。
- 大纲高亮按滚动位置计算，光标所在的章节和高亮可能不一致。
- 保存时编辑器会规范化 Markdown（空行、列表标记等），磁盘上的写法可能和输入时略有差别。
- 表头单元格里含 `|` 时，表格工具条不生效。
- 只读窗口里不显示外部文件的相对路径图片。
- 只读窗口里编辑外部文件时不做外部修改检测：文件被别的程序改动后，保存会覆盖对方的修改。
- 只在 Chromium 内核下验证过，没有做移动端适配，也没有自动化测试。

开发时整理的完整清单（含已知问题、体验改进和工程待办）见 [docs/功能清单与改进建议.md](docs/功能清单与改进建议.md)；其中提到的本地快照和回收站文件不在仓库里。

## 贡献

见 [CONTRIBUTING.md](CONTRIBUTING.md)。
