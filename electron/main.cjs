// MarkNote 桌面版主进程：启动本地后端，再打开窗口加载它
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');

const ROOT = path.join(__dirname, '..');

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
  return port;
}

let mainWindow = null;

// 标题栏去掉系统的边框，只保留右上角的最小化、最大化、关闭按钮
const TITLEBAR_HEIGHT = 44;
const OVERLAY_COLORS = {
  light: { color: '#fafafa', symbolColor: '#2c2c2b' },
  dark: { color: '#232428', symbolColor: '#d8dade' },
  newsprint: { color: '#efeae0', symbolColor: '#2e2a25' },
};

ipcMain.on('marknote:theme', (_event, theme) => {
  if (!mainWindow) return;
  const colors = OVERLAY_COLORS[theme] ?? OVERLAY_COLORS.light;
  mainWindow.setTitleBarOverlay({ ...colors, height: TITLEBAR_HEIGHT });
});

function createWindow(port) {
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

  const origin = 'http://127.0.0.1:' + port;
  mainWindow.loadURL(origin + '/');

  // 外部链接交给系统浏览器，不在应用窗口里打开
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(origin)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(origin)) return;
    event.preventDefault();
    shell.openExternal(url);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// 只允许一个实例：再次启动时把已有窗口提到前面
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    const port = await startServer();
    createWindow(port);
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
