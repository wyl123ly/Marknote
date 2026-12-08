import { desktopApi } from './desktop';

const MD_PATTERN = /\.(md|markdown|mdown)$/i;
const SESSION_PREFIX = 'marknote:external:';
const DB_NAME = 'marknote';
const STORE = 'external';

/** 在只读窗口里打开外部文件所需的引用 */
export type ExternalRef = { id: string; name: string };

export type ExternalDoc = {
  id: string;
  name: string;
  /** 桌面版能拿到绝对路径，浏览器里拿不到 */
  path: string | null;
  /** 能不能授权进入编辑模式 */
  canAuthorize: boolean;
  read: () => Promise<string>;
  authorize: () => Promise<boolean>;
  write: (content: string) => Promise<void>;
};

type WritableFile = { write(data: string): Promise<void>; close(): Promise<void> };

/** 文件系统访问接口的句柄（Chromium 才有，类型定义里不全，这里自己声明） */
type FileHandle = {
  kind: string;
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<WritableFile>;
  requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<string>;
};

type PickerWindow = Window & {
  showOpenFilePicker?: (options?: unknown) => Promise<FileHandle[]>;
};

type DroppedItem = DataTransferItem & {
  getAsFileSystemHandle?: () => Promise<FileHandle | null>;
};

export type DroppedSource = {
  name: string;
  file: File;
  handle: Promise<FileHandle | null> | null;
  path: string | null;
};

export function isMarkdownName(name: string): boolean {
  return MD_PATTERN.test(name);
}

function randomId(): string {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/* ---------- IndexedDB：把文件句柄交给新窗口 ---------- */

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本地存储'));
  });
}

async function idbPut(id: string, value: unknown): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('写入本地存储失败'));
      tx.onabort = () => reject(tx.error ?? new Error('写入本地存储失败'));
    });
  } finally {
    db.close();
  }
}

async function idbGet<T>(id: string): Promise<T | null> {
  const db = await openDb();
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(id);
      request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error('读取本地存储失败'));
    });
  } finally {
    db.close();
  }
}

async function idbDelete(id: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('清理本地存储失败'));
    });
  } finally {
    db.close();
  }
}

/** 清理很久以前留下的句柄：网页里分不清窗口是关闭还是刷新，所以按时间清 */
async function sweepStaleHandles(maxAgeMs = 12 * 60 * 60 * 1000): Promise<void> {
  const db = await openDb();
  try {
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).getAllKeys();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('读取本地存储失败'));
    });
    const now = Date.now();
    for (const key of keys) {
      const id = String(key);
      const record = await idbGet<StoredHandle>(id);
      if (!record || now - record.createdAt > maxAgeMs) await idbDelete(id);
    }
  } finally {
    db.close();
  }
}

/* ---------- 打开外部文件 ---------- */

/** 存进 IndexedDB 的记录：句柄加上时间，过期后由只读窗口顺手清理 */
type StoredHandle = { handle: FileHandle; createdAt: number };

async function storeHandle(handle: FileHandle): Promise<ExternalRef> {
  const id = randomId();
  const record: StoredHandle = { handle, createdAt: Date.now() };
  await idbPut(id, record);
  return { id, name: handle.name };
}

/** 没有文件系统访问接口时只能把内容存进 sessionStorage，新窗口拿到的是副本 */
async function storePlainFile(file: File): Promise<ExternalRef> {
  const id = randomId();
  const content = await file.text();
  sessionStorage.setItem(SESSION_PREFIX + id, JSON.stringify({ name: file.name, content }));
  return { id, name: file.name };
}

function pickWithInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.md,.markdown,.mdown';
    input.style.display = 'none';
    const finish = (file: File | null) => {
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => finish(null), { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

/** 应用内"打开文件"按钮 */
export async function pickExternalFile(): Promise<ExternalRef | null> {
  const desktop = desktopApi();
  if (desktop?.pickExternal) return desktop.pickExternal();
  const pickerWindow = window as PickerWindow;
  if (pickerWindow.showOpenFilePicker) {
    const handles = await pickerWindow.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: 'Markdown',
          accept: { 'text/markdown': ['.md', '.markdown', '.mdown'] },
        },
      ],
    });
    const handle = handles[0];
    return handle ? storeHandle(handle) : null;
  }
  const file = await pickWithInput();
  return file ? storePlainFile(file) : null;
}

/** 必须在 drop 事件里同步调用：事件结束后 DataTransfer 就不再可读 */
export function collectDropped(transfer: DataTransfer): DroppedSource[] {
  const desktop = desktopApi();
  const sources: DroppedSource[] = [];
  for (const item of Array.from(transfer.items)) {
    if (item.kind !== 'file') continue;
    const file = item.getAsFile();
    if (!file || !isMarkdownName(file.name)) continue;
    const withHandle = item as DroppedItem;
    // 有些环境里这个方法会同步抛错或返回被拒绝的 Promise，都当作拿不到句柄
    let handle: Promise<FileHandle | null> | null = null;
    if (withHandle.getAsFileSystemHandle) {
      try {
        handle = withHandle.getAsFileSystemHandle();
      } catch {
        handle = null;
      }
    }
    const path = desktop?.pathForFile ? desktop.pathForFile(file) : null;
    sources.push({ name: file.name, file, handle, path });
  }
  return sources;
}

export async function openDropped(sources: DroppedSource[]): Promise<ExternalRef[]> {
  const desktop = desktopApi();
  const refs: ExternalRef[] = [];
  for (const source of sources) {
    if (desktop?.registerExternal && source.path) {
      const ref = await desktop.registerExternal(source.path);
      if (ref) refs.push(ref);
      continue;
    }
    const handle = source.handle ? await source.handle.catch(() => null) : null;
    if (handle && handle.kind === 'file') {
      refs.push(await storeHandle(handle));
      continue;
    }
    refs.push(await storePlainFile(source.file));
  }
  return refs;
}

/** 只读窗口里按 id 取回外部文件 */
export async function loadExternalDoc(id: string): Promise<ExternalDoc | null> {
  const desktop = desktopApi();
  if (desktop?.externalRead && desktop.externalAuthorize && desktop.externalWrite) {
    const read = desktop.externalRead;
    const authorize = desktop.externalAuthorize;
    const write = desktop.externalWrite;
    const info = await read(id);
    return {
      id,
      name: info.name,
      path: info.path,
      canAuthorize: true,
      read: async () => (await read(id)).content,
      authorize: () => authorize(id),
      write: async (content) => {
        await write(id, content);
      },
    };
  }

  void sweepStaleHandles().catch(() => undefined);
  const record = await idbGet<StoredHandle>(id);
  const handle = record?.handle ?? null;
  if (handle && handle.kind === 'file') {
    return {
      id,
      name: handle.name,
      path: null,
      canAuthorize: true,
      read: async () => (await handle.getFile()).text(),
      authorize: async () => {
        if (!handle.requestPermission) return false;
        return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
      },
      write: async (content) => {
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
      },
    };
  }

  const raw = sessionStorage.getItem(SESSION_PREFIX + id);
  if (!raw) return null;
  const stored = JSON.parse(raw) as { name: string; content: string };
  return {
    id,
    name: stored.name,
    path: null,
    canAuthorize: false,
    read: async () => stored.content,
    authorize: async () => false,
    write: async () => {
      throw new Error('当前浏览器不支持写入本地文件');
    },
  };
}
