/** 桌面版（Electron）通过预加载脚本暴露的接口；浏览器里没有这些接口 */

export type DesktopExternalRef = {
  id: string;
  name: string;
  path: string;
};

export type DesktopExternalFile = {
  name: string;
  path: string;
  content: string;
  mtime: number;
};

export type DesktopApi = {
  isDesktop?: boolean;
  /** 把当前窗口的主题告诉主进程，让系统窗口按钮跟着换色 */
  setTheme?: (theme: string) => void;
  /** 新开一个只读窗口：path 是笔记目录里的相对路径，ext 是外部文件的会话 id */
  openReadonly?: (params: { path?: string; ext?: string }) => Promise<boolean>;
  /** 系统文件选择框，返回外部文件的会话 */
  pickExternal?: () => Promise<DesktopExternalRef | null>;
  /** 登记一个外部文件（拖入或双击打开时用） */
  registerExternal?: (filePath: string) => Promise<DesktopExternalRef | null>;
  /** 拖入的 File 对象对应的绝对路径 */
  pathForFile?: (file: File) => string;
  externalRead?: (id: string) => Promise<DesktopExternalFile>;
  externalAuthorize?: (id: string) => Promise<boolean>;
  externalWrite?: (id: string, content: string) => Promise<{ mtime: number; bytes: number }>;
};

export function desktopApi(): DesktopApi | null {
  const api = (window as unknown as { marknoteDesktop?: DesktopApi }).marknoteDesktop;
  return api && api.isDesktop ? api : null;
}
