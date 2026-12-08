// 预加载脚本：只向页面暴露一组受限的接口，不开放 Node
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('marknoteDesktop', {
  isDesktop: true,
  /** 把当前窗口的主题告诉主进程，让系统窗口控制按钮跟着换色 */
  setTheme: (theme) => ipcRenderer.send('marknote:theme', theme),
  /** 新开一个只读窗口：path 是笔记目录里的相对路径，ext 是外部文件的会话 id */
  openReadonly: (params) => ipcRenderer.invoke('marknote:open-readonly', params),
  /** 系统文件选择框，返回外部文件的会话 */
  pickExternal: () => ipcRenderer.invoke('marknote:external-pick'),
  /** 登记拖入窗口的外部文件 */
  registerExternal: (filePath) => ipcRenderer.invoke('marknote:external-register', filePath),
  /** 拖入的 File 对象对应的绝对路径 */
  pathForFile: (file) => webUtils.getPathForFile(file),
  /** 读取、授权、写入外部文件；会话在窗口关闭时作废 */
  externalRead: (id) => ipcRenderer.invoke('marknote:external-read', id),
  externalAuthorize: (id) => ipcRenderer.invoke('marknote:external-authorize', id),
  externalWrite: (id, content) => ipcRenderer.invoke('marknote:external-write', id, content),
});
