// 预加载脚本：只向页面暴露两个安全的接口，不开放 Node
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('marknoteDesktop', {
  isDesktop: true,
  /** 把当前主题告诉主进程，让系统窗口控制按钮跟着换色 */
  setTheme: (theme) => ipcRenderer.send('marknote:theme', theme),
});
