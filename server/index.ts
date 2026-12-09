import { createReadStream, existsSync, promises as fs } from 'node:fs';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { watch } from 'chokidar';
import {
  closeBrowser,
  exportDocument,
  exportFileName,
  exportPageHtml,
  parseExportFormat,
  parseExportTheme,
} from './export';
import {
  HttpError,
  IGNORED_DIRS,
  MD_EXT,
  MIME,
  NOTES_ROOT,
  ROOT,
  TRASH_DIR,
  assertSafeName,
  dirOf,
  joinRel,
  requireRel,
  resolveInNotes,
  toHttpError,
} from './notes';
import type { EntryType, TreeNode } from './notes';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';

const MAX_EXPORT_SOURCE = 16 * 1024 * 1024;

// 粘贴或拖入的图片：只接受常见位图格式，SVG 会被同源执行所以不收
const UPLOAD_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp']);
const ASSETS_DIR = 'assets';
const MAX_UPLOAD = 16 * 1024 * 1024;

const app = Fastify({ logger: true, bodyLimit: 16 * 1024 * 1024 });

// 保存请求体是纯 Markdown 文本
app.addContentTypeParser('text/markdown', { parseAs: 'string' }, (_req, body, done) => {
  done(null, body);
});

// 上传请求体是图片的原始字节
app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => {
  done(null, body);
});

async function buildTree(dir: string, rel: string): Promise<TreeNode[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const nodes: TreeNode[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const relPath = joinRel(rel, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const children = await buildTree(path.join(dir, entry.name), relPath);
      nodes.push({ name: entry.name, path: relPath, type: 'dir', children });
    } else if (entry.isFile() && MD_EXT.has(path.extname(entry.name).toLowerCase())) {
      nodes.push({ name: entry.name, path: relPath, type: 'file' });
    }
  }
  nodes.sort((a, b) =>
    a.type === b.type ? a.name.localeCompare(b.name, 'zh-CN') : a.type === 'dir' ? -1 : 1,
  );
  return nodes;
}

app.setErrorHandler((err, _req, reply) => {
  const error = err as { message?: string; statusCode?: unknown };
  const status =
    err instanceof HttpError
      ? err.status
      : typeof error.statusCode === 'number'
        ? error.statusCode
        : 500;
  reply.code(status).send({ error: error.message ?? '服务器内部错误' });
});

app.get('/api/health', async () => ({ ok: true, root: NOTES_ROOT }));

app.get('/api/tree', async () => {
  await fs.mkdir(NOTES_ROOT, { recursive: true });
  return { root: NOTES_ROOT, tree: await buildTree(NOTES_ROOT, '') };
});

app.get('/api/file', async (req) => {
  const rel = requireRel((req.query as { path?: unknown }).path);
  const abs = resolveInNotes(rel);
  const stat = await fs.stat(abs).catch(() => null);
  if (!stat?.isFile()) {
    throw new HttpError(404, '文件不存在');
  }
  const content = await fs.readFile(abs, 'utf8');
  return { path: rel, content, mtime: stat.mtimeMs };
});

app.put('/api/file', async (req) => {
  const rel = requireRel((req.query as { path?: unknown }).path);
  const abs = resolveInNotes(rel);
  if (!MD_EXT.has(path.extname(abs).toLowerCase())) {
    throw new HttpError(400, '仅支持保存 Markdown 文件');
  }
  const content = typeof req.body === 'string' ? req.body : '';
  try {
    await fs.writeFile(abs, content, 'utf8');
  } catch (err) {
    throw toHttpError(err, '保存失败');
  }
  const stat = await fs.stat(abs);
  return { ok: true, path: rel, mtime: stat.mtimeMs, bytes: stat.size };
});

// 新建文件或目录
app.post('/api/entry', async (req, reply) => {
  const body = (req.body ?? {}) as { parent?: unknown; name?: unknown; type?: unknown };
  const parent = typeof body.parent === 'string' ? body.parent : '';
  const type: EntryType = body.type === 'dir' ? 'dir' : 'file';
  let name = assertSafeName(body.name);
  if (type === 'file' && !MD_EXT.has(path.extname(name).toLowerCase())) {
    name += '.md';
  }
  const parentAbs = resolveInNotes(parent);
  const parentStat = await fs.stat(parentAbs).catch(() => null);
  if (!parentStat?.isDirectory()) {
    throw new HttpError(404, '目标目录不存在');
  }
  const rel = joinRel(parent, name);
  const abs = resolveInNotes(rel);
  try {
    if (type === 'dir') {
      await fs.mkdir(abs);
    } else {
      await fs.writeFile(abs, '', { flag: 'wx' });
    }
  } catch (err) {
    throw toHttpError(err, '创建失败');
  }
  return reply.code(201).send({ ok: true, path: rel, type });
});

// 重命名或移动
app.patch('/api/entry', async (req) => {
  const body = (req.body ?? {}) as { from?: unknown; to?: unknown };
  const from = requireRel(body.from);
  let to = requireRel(body.to);
  const fromAbs = resolveInNotes(from);
  let toAbs = resolveInNotes(to);
  const fromStat = await fs.stat(fromAbs).catch(() => null);
  if (!fromStat) {
    throw new HttpError(404, '源路径不存在');
  }
  if (fromStat.isFile()) {
    // 与新建保持一致：省略扩展名时自动补 .md
    const ext = path.extname(toAbs).toLowerCase();
    if (ext === '') {
      to += '.md';
      toAbs = resolveInNotes(to);
    } else if (!MD_EXT.has(ext)) {
      throw new HttpError(400, 'Markdown 文件必须以 .md 结尾');
    }
  }
  if (fromAbs === toAbs) {
    return { ok: true, path: to };
  }
  if (fromStat.isDirectory() && (toAbs + path.sep).startsWith(fromAbs + path.sep)) {
    throw new HttpError(400, '不能把目录移动到自身内部');
  }
  assertSafeName(path.basename(toAbs));
  const toParentStat = await fs.stat(path.dirname(toAbs)).catch(() => null);
  if (!toParentStat?.isDirectory()) {
    throw new HttpError(404, '目标目录不存在');
  }
  if (await fs.stat(toAbs).catch(() => null)) {
    throw new HttpError(409, '目标已存在');
  }
  try {
    await fs.rename(fromAbs, toAbs);
  } catch (err) {
    throw toHttpError(err, '移动失败');
  }
  return { ok: true, path: to };
});

// 上传图片：存到 notes/assets，返回相对当前文档的链接
app.post('/api/upload', async (req) => {
  const query = req.query as { name?: unknown; doc?: unknown };
  const rawName = typeof query.name === 'string' ? query.name : '';
  // 只取文件名部分，并去掉可能越界或非法的字符
  const cleaned = path
    .basename(rawName.replace(/\\/g, '/'))
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/^\.+/, '')
    .slice(0, 80);
  const name = assertSafeName(cleaned || 'image');
  const ext = path.extname(name).toLowerCase();
  if (!UPLOAD_EXT.has(ext)) {
    throw new HttpError(400, '仅支持 PNG、JPG、GIF、WebP、AVIF、BMP 图片');
  }
  const body = req.body;
  if (!Buffer.isBuffer(body) || body.length === 0) {
    throw new HttpError(400, '没有收到图片内容');
  }
  if (body.length > MAX_UPLOAD) {
    throw new HttpError(413, '图片过大');
  }
  const dirAbs = path.join(NOTES_ROOT, ASSETS_DIR);
  await fs.mkdir(dirAbs, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
  let fileName = stamp + '-' + name;
  let target = path.join(dirAbs, fileName);
  let counter = 2;
  while (await fs.stat(target).catch(() => null)) {
    fileName = stamp + '-' + counter + '-' + name;
    target = path.join(dirAbs, fileName);
    counter += 1;
  }
  try {
    await fs.writeFile(target, body);
  } catch (err) {
    throw toHttpError(err, '保存图片失败');
  }
  const rel = ASSETS_DIR + '/' + fileName;
  // 文档在子目录时，链接要回到笔记根目录再进 assets
  const doc = typeof query.doc === 'string' ? query.doc : '';
  const depth = doc.split('/').length - 1;
  const link = (depth > 0 ? '../'.repeat(depth) : '') + rel;
  return { ok: true, path: rel, link, bytes: body.length };
});

// 删除：移入笔记根目录下的 .trash，可恢复
app.delete('/api/entry', async (req) => {
  const rel = requireRel((req.query as { path?: unknown }).path);
  const abs = resolveInNotes(rel);
  if (abs === NOTES_ROOT) {
    throw new HttpError(400, '不能删除笔记根目录');
  }
  const stat = await fs.stat(abs).catch(() => null);
  if (!stat) {
    throw new HttpError(404, '路径不存在');
  }
  const trashAbs = path.join(NOTES_ROOT, TRASH_DIR);
  await fs.mkdir(trashAbs, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = path.basename(abs);
  let target = path.join(trashAbs, stamp + '__' + base);
  let counter = 2;
  while (await fs.stat(target).catch(() => null)) {
    target = path.join(trashAbs, stamp + '__' + counter + '__' + base);
    counter += 1;
  }
  try {
    await fs.rename(abs, target);
  } catch (err) {
    throw toHttpError(err, '删除失败');
  }
  const trashRel = path.relative(NOTES_ROOT, target).split(path.sep).join('/');
  return { ok: true, path: rel, trash: trashRel };
});

// 导出用的渲染页（由无头浏览器打开）
app.get('/api/export-page', async (req, reply) => {
  const query = req.query as { path?: unknown; theme?: unknown };
  const rel = requireRel(query.path);
  const abs = resolveInNotes(rel);
  const stat = await fs.stat(abs).catch(() => null);
  if (!stat?.isFile()) {
    throw new HttpError(404, '文件不存在');
  }
  const markdown = await fs.readFile(abs, 'utf8');
  const html = exportPageHtml(markdown, dirOf(rel), parseExportTheme(query.theme));
  return reply.type('text/html; charset=utf-8').send(html);
});

// 导出：html（自包含）、pdf、docx
app.get('/api/export', async (req, reply) => {
  const query = req.query as { path?: unknown; format?: unknown; theme?: unknown; inline?: unknown };
  const rel = requireRel(query.path);
  const format = parseExportFormat(query.format);
  const theme = parseExportTheme(query.theme);
  const abs = resolveInNotes(rel);
  const stat = await fs.stat(abs).catch(() => null);
  if (!stat?.isFile()) {
    throw new HttpError(404, '文件不存在');
  }
  if (stat.size > MAX_EXPORT_SOURCE) {
    throw new HttpError(413, '文件过大，无法导出');
  }
  let buffer: Buffer;
  try {
    buffer = await exportDocument(rel, format, theme, 'http://127.0.0.1:' + PORT);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(500, '导出失败：' + (err instanceof Error ? err.message : String(err)));
  }
  const type =
    format === 'html'
      ? 'text/html; charset=utf-8'
      : format === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const filename = exportFileName(rel, format);
  reply.header('Content-Type', type);
  reply.header(
    'Content-Disposition',
    (query.inline === '1' ? 'inline' : 'attachment') +
      '; filename="export.' +
      format +
      '"; filename*=UTF-8\'\'' +
      encodeURIComponent(filename),
  );
  reply.header('Content-Length', buffer.length);
  return reply.send(buffer);
});

// 笔记目录内的静态资源（图片等），供编辑器用相对路径引用
app.get('/notes/*', async (req, reply) => {
  const rel = requireRel((req.params as { '*': string })['*']);
  const abs = resolveInNotes(rel);
  const stat = await fs.stat(abs).catch(() => null);
  if (!stat?.isFile()) {
    throw new HttpError(404, '资源不存在');
  }
  if (stat.size > 32 * 1024 * 1024) {
    throw new HttpError(413, '资源过大');
  }
  const type = MIME[path.extname(abs).toLowerCase()] ?? 'application/octet-stream';
  return reply.type(type).send(createReadStream(abs));
});

// 外部修改推送（SSE）
const clients = new Set<ServerResponse>();

function broadcast(payload: unknown): void {
  const data = 'data: ' + JSON.stringify(payload) + '\n\n';
  for (const client of clients) {
    client.write(data);
  }
}

app.get('/api/events', (req, reply) => {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('data: ' + JSON.stringify({ type: 'ready' }) + '\n\n');
  clients.add(res);
  const ping = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);
  req.raw.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
  });
});

const watcher = watch(NOTES_ROOT, {
  ignoreInitial: true,
  awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 100 },
  ignored: (target) => {
    const rel = path.relative(NOTES_ROOT, target);
    if (!rel || rel === '') return false;
    return rel.split(path.sep).some((segment) => segment.startsWith('.') || IGNORED_DIRS.has(segment));
  },
});

const pendingChanges = new Map<string, NodeJS.Timeout>();
watcher.on('all', (_event, target) => {
  const rel = path.relative(NOTES_ROOT, target).split(path.sep).join('/');
  if (!rel || rel.split('/').some((segment) => segment.startsWith('.'))) return;
  const existing = pendingChanges.get(rel);
  if (existing) clearTimeout(existing);
  pendingChanges.set(
    rel,
    setTimeout(() => {
      pendingChanges.delete(rel);
      // 带上修改时间：页面据此认出自己刚保存的那次变更，不用再回读一遍
      void fs
        .stat(target)
        .then((stat) => broadcast({ type: 'change', path: rel, mtime: stat.mtimeMs }))
        .catch(() => broadcast({ type: 'change', path: rel }));
    }, 150),
  );
});

// 静态资源目录：桌面版打包后由主进程通过环境变量指定
const distDir = process.env.MARKNOTE_DIST ?? path.join(ROOT, 'dist');
const themesDir = process.env.MARKNOTE_THEMES ?? path.join(ROOT, 'public', 'themes');
const vditorDir = process.env.MARKNOTE_VDITOR ?? path.join(ROOT, 'node_modules', 'vditor');

// 关闭服务时回收无头浏览器进程
app.addHook('onClose', async () => {
  await closeBrowser();
  await watcher.close();
});

// 启动放在函数里：桌面版要把这个文件打包成 CommonJS，而顶层 await 不能出现在 CommonJS 里
async function start(): Promise<void> {
  // Vditor 运行时资源自托管，不依赖公网 CDN
  await app.register(fastifyStatic, {
    root: vditorDir,
    prefix: '/vditor/',
    decorateReply: false,
    index: false,
  });

  // 内容主题：开发模式下也由后端直接提供，导出页才能取到
  await app.register(fastifyStatic, {
    root: themesDir,
    prefix: '/themes/',
    decorateReply: false,
    index: false,
  });

  // 生产模式：直接托管前端构建产物
  if (existsSync(distDir)) {
    await app.register(fastifyStatic, {
      root: distDir,
      prefix: '/',
      decorateReply: false,
    });
  }

  await app.listen({ port: PORT, host: HOST });
}

void start();
