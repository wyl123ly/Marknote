import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import HTMLtoDOCX from 'html-to-docx';
import puppeteer from 'puppeteer-core';
import type { Browser, Page } from 'puppeteer-core';
import { HttpError, MIME, ROOT, resolveInNotes } from './notes';

export type ExportFormat = 'html' | 'pdf' | 'docx';
export type ExportTheme = 'light' | 'dark' | 'newsprint';

const CONTENT_THEME: Record<ExportTheme, string> = {
  light: 'marknote-light',
  dark: 'marknote-dark',
  newsprint: 'newsprint',
};

const CODE_THEME: Record<ExportTheme, string> = {
  light: 'github',
  dark: 'github-dark',
  newsprint: 'github',
};

const PAGE_BG: Record<ExportTheme, string> = {
  light: '#ffffff',
  dark: '#1f2125',
  newsprint: '#f6f3ec',
};

const BROWSER_CANDIDATES = [
  process.env.MARKNOTE_BROWSER,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
];

const MAX_INLINE_IMAGE = 20 * 1024 * 1024;

const EXPORT_CSS = [
  'html, body { margin: 0; }',
  '.mn-export { max-width: 860px; margin: 0 auto; padding: 48px 24px 96px; }',
  '.mn-export img { max-width: 100%; }',
  '@media print {',
  '  .mn-export { max-width: none; padding: 0; }',
  '  pre, blockquote, table, img, .language-mermaid { break-inside: avoid; }',
  '  h1, h2, h3, h4 { break-after: avoid; }',
  '}',
].join('\n');

export function parseExportTheme(value: unknown): ExportTheme {
  return value === 'dark' || value === 'newsprint' ? value : 'light';
}

export function parseExportFormat(value: unknown): ExportFormat {
  if (value === 'html' || value === 'pdf' || value === 'docx') return value;
  throw new HttpError(400, '不支持的导出格式');
}

export function findBrowser(): string | null {
  for (const candidate of BROWSER_CANDIDATES) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

let browserPromise: Promise<Browser> | null = null;
let idleTimer: NodeJS.Timeout | null = null;
const IDLE_CLOSE_MS = 5 * 60 * 1000;

/** 导出结束后空闲一段时间就关掉浏览器，不长期占着进程 */
function scheduleIdleClose(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    void closeBrowser();
  }, IDLE_CLOSE_MS);
  idleTimer.unref();
}

async function getBrowser(): Promise<Browser> {
  if (browserPromise) {
    const existing = await browserPromise.catch(() => null);
    if (existing?.connected) return existing;
    browserPromise = null;
  }
  const executablePath = findBrowser();
  if (!executablePath) {
    throw new HttpError(
      503,
      '未找到可用的 Chromium 内核浏览器（Edge 或 Chrome），可用环境变量 MARKNOTE_BROWSER 指定可执行文件路径',
    );
  }
  browserPromise = puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--disable-gpu', '--font-render-hinting=none'],
  });
  return browserPromise;
}

export async function closeBrowser(): Promise<void> {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  const pending = browserPromise;
  browserPromise = null;
  if (!pending) return;
  const browser = await pending.catch(() => null);
  await browser?.close().catch(() => undefined);
}

/** 内嵌到 <script> 里的 JSON，转义掉可能提前结束脚本的字符 */
function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 导出用的渲染页：复用 Vditor 的预览管线，保证与编辑器一致 */
export function exportPageHtml(markdown: string, dir: string, theme: ExportTheme): string {
  const payload = safeJson({
    markdown,
    linkBase: '/notes/' + (dir ? dir + '/' : ''),
    contentTheme: CONTENT_THEME[theme],
    codeTheme: CODE_THEME[theme],
    mode: theme === 'dark' ? 'dark' : 'light',
  });
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<title>MarkNote Export</title>',
    '<link rel="stylesheet" href="/vditor/dist/index.css">',
    '<style>html,body{margin:0;background:' + PAGE_BG[theme] + ';}</style>',
    '<script src="/vditor/dist/js/i18n/zh_CN.js"></script>',
    '<script src="/vditor/dist/method.min.js"></script>',
    '</head>',
    '<body>',
    '<div id="content"></div>',
    '<script>',
    'var payload = ' + payload + ';',
    '(function () {',
    '  var root = document.getElementById("content");',
    '  function settle() {',
    '    if (!root.firstElementChild) return false;',
    "    var math = root.querySelectorAll('.language-math');",
    '    for (var m = 0; m < math.length; m++) {',
    "      if (!math[m].hasAttribute('data-math')) return false;",
    '    }',
    "    var diagrams = root.querySelectorAll('.language-mermaid');",
    '    for (var d = 0; d < diagrams.length; d++) {',
    "      if (diagrams[d].getAttribute('data-processed') !== 'true') return false;",
    '    }',
    '    var images = root.querySelectorAll("img");',
    '    for (var i = 0; i < images.length; i++) {',
    '      if (!images[i].complete) return false;',
    '    }',
    '    return true;',
    '  }',
    '  Vditor.preview(root, payload.markdown, {',
    '    cdn: "/vditor",',
    '    lang: "zh_CN",',
    '    icon: "ant",',
    '    mode: payload.mode,',
    '    theme: { current: payload.contentTheme, path: "/themes" },',
    '    hljs: { style: payload.codeTheme, lineNumber: false },',
    '    markdown: { mark: true, sub: true, sup: true, linkBase: payload.linkBase },',
    '    math: { engine: "KaTeX" }',
    '  }).then(function () {',
    '    var started = Date.now();',
    '    var timer = setInterval(function () {',
    '      if (settle() || Date.now() - started > 20000) {',
    '        clearInterval(timer);',
    '        var fonts = document.fonts ? document.fonts.ready : Promise.resolve();',
    '        fonts.then(function () {',
    '          setTimeout(function () { window.__ready = true; }, 400);',
    '        });',
    '      }',
    '    }, 100);',
    '  }).catch(function (error) {',
    '    window.__error = String(error);',
    '  });',
    '})();',
    '</script>',
    '</body>',
    '</html>',
  ].join('\n');
}

async function renderDocument(rel: string, theme: ExportTheme, baseUrl: string): Promise<Page> {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 1000, height: 1400, deviceScaleFactor: 2 });
    const url = baseUrl + '/api/export-page?path=' + encodeURIComponent(rel) + '&theme=' + theme;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(
      'window.__ready === true || typeof window.__error === "string"',
      { timeout: 45000 },
    );
    const error = await page.evaluate(() => {
      const w = window as unknown as { __error?: string };
      return w.__error ?? null;
    });
    if (error) {
      throw new HttpError(500, '渲染失败：' + error);
    }
    return page;
  } catch (err) {
    await page.close().catch(() => undefined);
    throw err;
  }
}

async function inlineKatexFonts(css: string, katexDir: string): Promise<string> {
  const pattern =
    /src:url\(fonts\/([^)]+\.woff2)\) format\("woff2"\),url\(fonts\/[^)]+\) format\("woff"\),url\(fonts\/[^)]+\) format\("truetype"\)/g;
  const names = new Set<string>();
  for (const match of css.matchAll(pattern)) {
    names.add(match[1]);
  }
  const dataUrls = new Map<string, string>();
  for (const name of names) {
    const buffer = await fs.readFile(path.join(katexDir, 'fonts', name)).catch(() => null);
    if (buffer) {
      dataUrls.set(name, 'data:font/woff2;base64,' + buffer.toString('base64'));
    }
  }
  return css.replace(pattern, (whole, name: string) => {
    const dataUrl = dataUrls.get(name);
    return dataUrl ? 'src:url(' + dataUrl + ') format("woff2")' : whole;
  });
}

async function collectCss(theme: ExportTheme): Promise<string> {
  const dist = path.join(ROOT, 'node_modules', 'vditor', 'dist');
  const [base, contentTheme, code, katex] = await Promise.all([
    fs.readFile(path.join(dist, 'index.css'), 'utf8'),
    fs.readFile(path.join(ROOT, 'public', 'themes', CONTENT_THEME[theme] + '.css'), 'utf8'),
    fs.readFile(path.join(dist, 'js', 'highlight.js', 'styles', CODE_THEME[theme] + '.min.css'), 'utf8'),
    fs.readFile(path.join(dist, 'js', 'katex', 'katex.min.css'), 'utf8'),
  ]);
  const katexInlined = await inlineKatexFonts(katex, path.join(dist, 'js', 'katex'));
  return [base, contentTheme, code, katexInlined, EXPORT_CSS].join('\n');
}

/** 把笔记目录里的图片换成 data URL，让导出结果不依赖原文件 */
async function inlineImages(html: string): Promise<string> {
  const pattern = /(<img\b[^>]*?\bsrc=")([^"]+)(")/gi;
  const cache = new Map<string, string>();
  for (const match of html.matchAll(pattern)) {
    const src = match[2];
    if (src.startsWith('data:') || cache.has(src) || !src.startsWith('/notes/')) continue;
    let abs: string;
    try {
      abs = resolveInNotes(decodeURIComponent(src.slice('/notes/'.length)));
    } catch {
      continue;
    }
    const buffer = await fs.readFile(abs).catch(() => null);
    if (!buffer || buffer.length > MAX_INLINE_IMAGE) continue;
    const type = MIME[path.extname(abs).toLowerCase()] ?? 'application/octet-stream';
    cache.set(src, 'data:' + type + ';base64,' + buffer.toString('base64'));
  }
  return html.replace(pattern, (whole, pre: string, src: string, post: string) => {
    const dataUrl = cache.get(src);
    return dataUrl ? pre + dataUrl + post : whole;
  });
}

async function buildHtml(page: Page, rel: string, theme: ExportTheme): Promise<string> {
  const content = await page.$eval('#content', (el) => el.innerHTML);
  const [css, inlined] = await Promise.all([collectCss(theme), inlineImages(content)]);
  const title = path.basename(rel, path.extname(rel));
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>' + escapeHtml(title) + '</title>',
    '<style>',
    css,
    '</style>',
    '</head>',
    '<body style="background:' + PAGE_BG[theme] + '">',
    '<div class="vditor-reset mn-export">',
    inlined,
    '</div>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

async function buildPdf(page: Page): Promise<Buffer> {
  const pdf = await page.pdf({
    format: 'A4',
    printBackground: true,
    margin: { top: '18mm', right: '16mm', bottom: '18mm', left: '16mm' },
  });
  return Buffer.from(pdf);
}

async function buildDocx(page: Page, rel: string): Promise<Buffer> {
  // 去掉复制按钮等界面元素
  await page.$$eval('#content .vditor-copy', (elements) => {
    elements.forEach((el) => el.remove());
  });

  // 公式与图表栅格化成 PNG，Word 里以图片呈现
  const handles = await page.$$('#content .katex, #content svg');
  for (const handle of handles) {
    const box = await handle.boundingBox();
    if (!box || box.width < 1 || box.height < 1) continue;
    const png = await handle.screenshot({ type: 'png', omitBackground: true });
    const dataUrl = 'data:image/png;base64,' + Buffer.from(png).toString('base64');
    await handle.evaluate(
      (el, url, width, height) => {
        const img = document.createElement('img');
        img.src = url;
        img.alt = el.getAttribute('data-math') ?? '';
        img.setAttribute('width', String(Math.round(width)));
        img.setAttribute('height', String(Math.round(height)));
        el.replaceWith(img);
      },
      dataUrl,
      box.width,
      box.height,
    );
  }

  // Word 不认外部样式表，补上关键的内联样式
  await page.$$eval('#content pre', (elements) => {
    elements.forEach((el) => {
      el.setAttribute(
        'style',
        'font-family: Consolas, Menlo, monospace; font-size: 10pt; background-color: #f6f8fa; white-space: pre-wrap; padding: 8px;',
      );
    });
  });
  await page.$$eval('#content code', (elements) => {
    elements.forEach((el) => {
      if (el.parentElement?.tagName !== 'PRE') {
        el.setAttribute('style', 'font-family: Consolas, Menlo, monospace; background-color: #f0f0f0;');
      }
    });
  });
  await page.$$eval('#content blockquote', (elements) => {
    elements.forEach((el) => {
      el.setAttribute('style', 'border-left: 3px solid #d0d7de; padding-left: 12px; color: #57606a;');
    });
  });

  const content = await page.$eval('#content', (el) => el.innerHTML);
  const inlined = await inlineImages(content);
  const title = path.basename(rel, path.extname(rel));
  const docx = await HTMLtoDOCX(
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' +
      escapeHtml(title) +
      '</title></head><body>' +
      inlined +
      '</body></html>',
    null,
    {
      title,
      margins: { top: 1134, right: 1134, bottom: 1134, left: 1134 },
      table: { row: { cantSplit: true } },
    },
  );
  if (Buffer.isBuffer(docx)) return docx;
  const arrayBuffer = await (docx as Blob).arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function exportDocument(
  rel: string,
  format: ExportFormat,
  theme: ExportTheme,
  baseUrl: string,
): Promise<Buffer> {
  const page = await renderDocument(rel, format === 'docx' ? 'light' : theme, baseUrl);
  try {
    if (format === 'html') {
      return Buffer.from(await buildHtml(page, rel, theme), 'utf8');
    }
    if (format === 'pdf') {
      return await buildPdf(page);
    }
    return await buildDocx(page, rel);
  } finally {
    await page.close().catch(() => undefined);
    scheduleIdleClose();
  }
}

export function exportFileName(rel: string, format: ExportFormat): string {
  return path.basename(rel, path.extname(rel)) + '.' + format;
}
