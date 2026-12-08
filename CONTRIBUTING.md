# 贡献指南

## 开始

```bash
git clone https://github.com/wyl123ly/Marknote.git
cd Marknote
npm install
npm run dev
```

前端在 <http://localhost:5173>，后端在 <http://127.0.0.1:8787>。

## 提交之前

```bash
npm run typecheck
npm run build
```

两条命令都要通过。项目没有自动化测试，界面上的改动需要在 Chromium 内核浏览器里手动过一遍；导出、表格工具条、图片粘贴这三处改动后最好都点一次。

## 代码约定

- TypeScript 开启 `strict`。项目没有配置 linter 和格式化工具，请沿用现有风格：两空格缩进、单引号、语句结尾带分号。
- 前端是 React 19 加 Vite，后端是 Fastify，编辑器内核是 Vditor 4.0.1（IR 模式，工具栏隐藏）。
- 笔记只落在 `notes/` 下的真实文件里，不要引入数据库、账号或云端存储。
- 后端只监听 `127.0.0.1`；新增接口时要保持路径不能越出笔记根目录。

## 提交

- 提交信息用中文，一行说清做了什么。
- 不要提交 `node_modules/`、`dist/`、`release/`、安装包和临时截图，`.gitignore` 已经排除。

## 报告问题

请附上 Node 版本、运行方式（Web 版还是桌面版）、复现步骤，以及浏览器控制台里的报错。
