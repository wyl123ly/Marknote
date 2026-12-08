// MarkNote 桌面版主进程：启动本地后端，再打开窗口加载它
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const { randomUUID } = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const MD_EXT = new Set(['.md', '.markdown', '.mdown']);

// 标题栏去掉系统的边框，只保留右上角的最小化、最大化、关闭按钮
const TITLEBAR_HEIGHT = 44;
const OVERLAY_COLORS = {
  light: { color: '#fafafa', symbolColor: '#2c2c2b' },
  dark: { color: '#232428', symbolColor: '#d8dade' },
  newsprint: { color: '#efeae0', symbolColor: '#2e2a25' },
};

let mainWindow = null;
let serverOrigin = null;
/** 用了系统窗口按钮（titleBarOverlay）的窗口，主题变化时要同步按钮颜色 */
const overlayWindows = new Set();
/** 只读窗口 */
const readonlyWindows = new Set();
/** 外部文件会话：id -> { path, authorized }。授权只对这次打开有效 */
const externalSessions = new Map();
/** 应用就绪之前收到的文件（macOS 的 open-file 事件） */
const pendingFiles = [];

/** 找一个空闲端口 */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** 笔记目录：打包后放在"文档\MarkNote"，首次启动时用自带的示例笔记初始化 */
function prepareNotesDir() {
  if (process.env.NOTES_ROOT) return process.env.NOTES_ROOT;
  if (!app.isPackaged) return path.join(ROOT, 'notes');
  const dir = path.join(app.getPath('documents'), 'MarkNote');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    const sample = path.join(process.resourcesPath, 'assets', 'notes-sample');
    if (fs.existsSync(sample)) fs.cpSync(sample, dir, { recursive: true });
  }
  return dir;
}

/** 轮询后端直到可用 */
function waitForServer(port, attempts) {
  return new Promise((resolve, reject) => {
    const tryOnce = (left) => {
      const request = http.get('http://127.0.0.1:' + port + '/api/health', (response) => {
        response.resume();
        if (response.statusCode === 200) resolve();
        else if (left > 0) setTimeout(() => tryOnce(left - 1), 200);
        else reject(new Error('后端没有就绪'));
      });
      request.on('error', () => {
        if (left > 0) setTimeout(() => tryOnce(left - 1), 200);
        else reject(new Error('后端没有就绪'));
      });
    };
    tryOnce(attempts);
  });
}

async function startServer() {
  const port = await freePort();
  // 后端在模块加载时读取这些环境变量，所以必须先设好再引入
  process.env.PORT = String(port);
  process.env.HOST = '127.0.0.1';
  process.env.NOTES_ROOT = prepareNotesDir();
  if (app.isPackaged) {
    const assets = path.join(process.resourcesPath, 'assets');
    process.env.MARKNOTE_DIST = path.join(assets, 'dist');
    process.env.MARKNOTE_THEMES = path.join(assets, 'themes');
    process.env.MARKNOTE_VDITOR = path.join(assets, 'vditor');
  } else {
    process.env.MARKNOTE_DIST = path.join(ROOT, 'dist');
    process.env.MARKNOTE_THEMES = path.join(ROOT, 'public', 'themes');
    process.env.MARKNOTE_VDITOR = path.join(ROOT, 'node_modules', 'vditor');
  }
  require('./server.cjs');
  await waitForServer(port, 60);
  serverOrigin = 'http://127.0.0.1:' + port;
  return port;
}

/** 外部链接交给系统浏览器，不在应用窗口里打开 */
function attachLinkHandlers(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(serverOrigin)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(serverOrigin)) return;
    event.preventDefault();
    shell.openExternal(url);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 760,
    minHeight: 480,
    title: 'MarkNote',
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...OVERLAY_COLORS.light, height: TITLEBAR_HEIGHT },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  overlayWindows.add(mainWindow);
  mainWindow.loadURL(serverOrigin + '/');
  attachLinkHandlers(mainWindow);

  mainWindow.on('closed', () => {
    overlayWindows.delete(mainWindow);
    mainWindow = null;
  });
}

/** 只读窗口：path 是笔记目录里的相对路径，ext 是外部文件的会话 id */
function createReadonlyWindow(params) {
  const query = new URLSearchParams({ readonly: '1' });
  let sessionId = null;
  if (params && typeof params.path === 'string' && params.path !== '') {
    query.set('path', params.path);
  } else if (params && typeof params.ext === 'string' && params.ext !== '') {
    sessionId = params.ext;
    query.set('ext', params.ext);
  }

  const win = new BrowserWindow({
    width: 920,
    height: 760,
    minWidth: 520,
    minHeight: 360,
    title: 'MarkNote',
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...OVERLAY_COLORS.light, height: TITLEBAR_HEIGHT },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  readonlyWindows.add(win);
  overlayWindows.add(win);
  win.on('closed', () => {
    readonlyWindows.delete(win);
    overlayWindows.delete(win);
    // 授权只管这一次打开：窗口关掉，会话就作废
    if (sessionId) externalSessions.delete(sessionId);
  });
  win.loadURL(serverOrigin + '/?' + query.toString());
  attachLinkHandlers(win);
  return win;
}

/* ---------- 外部文件 ---------- */

/** 登记一个笔记目录之外的 Markdown 文件，返回会话；不是 .md 或不是文件就返回 null */
function registerExternal(filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return null;
  if (!MD_EXT.has(path.extname(filePath).toLowerCase())) return null;
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;
  const id = randomUUID();
  externalSessions.set(id, { path: filePath, authorized: false });
  return { id, name: path.basename(filePath), path: filePath };
}

function sessionOf(id) {
  const session = typeof id === 'string' ? externalSessions.get(id) : null;
  if (!session) throw new Error('这个文件已经失效，请重新打开');
  return session;
}

function openExternalWindow(filePath) {
  const ref = registerExternal(filePath);
  if (!ref) return null;
  return createReadonlyWindow({ ext: ref.id });
}

/** 命令行里的 .md 文件：双击关联的文件时由系统传进来 */
function mdFileFromArgv(argv) {
  for (const arg of argv.slice(1)) {
    if (typeof arg !== 'string' || arg.startsWith('-')) continue;
    if (!MD_EXT.has(path.extname(arg).toLowerCase())) continue;
    try {
      if (fs.statSync(arg).isFile()) return path.resolve(arg);
    } catch {
      // 不存在或读不了，跳过
    }
  }
  return null;
}

ipcMain.on('marknote:theme', (event, theme) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  // 每个窗口各自同步自己的系统窗口按钮颜色
  if (!win || win.isDestroyed() || !overlayWindows.has(win)) return;
  const colors = OVERLAY_COLORS[theme] ?? OVERLAY_COLORS.light;
  win.setTitleBarOverlay({ ...colors, height: TITLEBAR_HEIGHT });
});

ipcMain.handle('marknote:open-readonly', (event, params) => {
  if (!BrowserWindow.fromWebContents(event.sender)) return false;
  createReadonlyWindow(params && typeof params === 'object' ? params : {});
  return true;
});

ipcMain.handle('marknote:external-pick', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const options = {
    title: '打开 Markdown 文件',
    properties: ['openFile'],
    filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'mdown'] }],
  };
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || result.filePaths.length === 0) return null;
  return registerExternal(result.filePaths[0]);
});

ipcMain.handle('marknote:external-register', (_event, filePath) => registerExternal(filePath));

ipcMain.handle('marknote:external-read', async (_event, id) => {
  const session = sessionOf(id);
  const stat = await fs.promises.stat(session.path);
  const content = await fs.promises.readFile(session.path, 'utf8');
  return { name: path.basename(session.path), path: session.path, content, mtime: stat.mtimeMs };
});

ipcMain.handle('marknote:external-authorize', (_event, id) => {
  sessionOf(id).authorized = true;
  return true;
});

ipcMain.handle('marknote:external-write', async (_event, id, content) => {
  const session = sessionOf(id);
  if (!session.authorized) throw new Error('还没有授权编辑');
  if (typeof content !== 'string') throw new Error('内容无效');
  await fs.promises.writeFile(session.path, content, 'utf8');
  const stat = await fs.promises.stat(session.path);
  return { mtime: stat.mtimeMs, bytes: stat.size };
});

// macOS：双击关联的文件时走这里，可能早于应用就绪
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (serverOrigin) openExternalWindow(filePath);
  else pendingFiles.push(filePath);
});

// 只允许一个实例：再次启动时把已有窗口提到前面，或者为新的 .md 文件开只读窗口
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const file = mdFileFromArgv(commandLine);
    if (file) {
      openExternalWindow(file);
      return;
    }
    if (!mainWindow) {
      createWindow();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    await startServer();
    const initial = mdFileFromArgv(process.argv);
    if (initial) openExternalWindow(initial);
    for (const file of pendingFiles) openExternalWindow(file);
    pendingFiles.length = 0;
    // 文件打不开时至少留一个主窗口，否则应用会空转
    if (!mainWindow && readonlyWindows.size === 0) createWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
