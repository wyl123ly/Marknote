import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { ApiError, api } from '../api';
import type { EntryType } from '../api';
import type { EditorHandle } from '../components/Editor';
import { baseOf, countWords, dirOf } from '../lib/text';
import { contains, firstFile } from '../lib/tree';
import type { Conflict, SaveState } from '../types';
import { useTree } from './useTree';

const LAST_FILE_KEY = 'marknote:last-file';
const AUTOSAVE_DELAY = 1000;
const SCROLL_KEY = 'marknote:scroll';
const SCROLL_SAVE_DELAY = 400;
const SCROLL_KEEP = 200;
const NOTICE_CLEAR_DELAY = 4000;
const ERROR_CLEAR_DELAY = 8000;

/** 每篇文档上次离开时的滚动位置 */
function readScrollMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SCROLL_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeScroll(path: string, top: number): void {
  const map = readScrollMap();
  map[path] = Math.round(top);
  const keys = Object.keys(map);
  if (keys.length > SCROLL_KEEP) {
    for (const key of keys.slice(0, keys.length - SCROLL_KEEP)) delete map[key];
  }
  try {
    localStorage.setItem(SCROLL_KEY, JSON.stringify(map));
  } catch {
    // 存储不可用时忽略
  }
}

type Args = {
  editorRef: RefObject<EditorHandle | null>;
};

/** 文档状态：当前文件、载入与保存、文件操作、外部修改与冲突 */
export function useDocument({ editorRef }: Args) {
  const [error, setError] = useState<string | null>(null);
  const reportError = useCallback((message: string) => setError(message), []);
  const { tree, root, refresh, scheduleRefresh } = useTree(reportError);

  const [activePath, setActivePath] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [wordCount, setWordCount] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [selectedChars, setSelectedChars] = useState(0);

  const activePathRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  // 最近一次读盘或写盘拿到的修改时间：用来认出自己刚写的那次变更推送
  const lastSavedMtimeRef = useRef(0);
  // 输入次数，以及 Vditor 最近一次序列化好的内容：没再输入时保存直接用它，省掉一次整篇序列化
  const editCountRef = useRef(0);
  const lastValueRef = useRef<{ value: string; edits: number } | null>(null);
  const editorReadyRef = useRef(false);
  const pendingRef = useRef<{ content: string; dir: string } | null>(null);
  // 最近一次落盘或载入的 Markdown，用于判断输入回调是否带来了真实修改
  const savedContentRef = useRef('');
  const conflictRef = useRef<Conflict | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const pendingScrollRef = useRef<{ path: string; top: number } | null>(null);
  const pendingRestoreRef = useRef<number | null>(null);
  // 载入文档期间忽略滚动事件：Vditor 会先把滚动位置归零，那不是用户滚的
  const suppressScrollUntilRef = useRef(0);

  useEffect(() => {
    activePathRef.current = activePath;
  }, [activePath]);

  useEffect(() => {
    conflictRef.current = conflict;
  }, [conflict]);

  const loadIntoEditor = useCallback((content: string, dir: string) => {
    if (!editorReadyRef.current) {
      pendingRef.current = { content, dir };
      return;
    }
    editorRef.current?.load(content, dir);
  }, [editorRef]);

  const handleEditorReady = useCallback(() => {
    editorReadyRef.current = true;
    const pending = pendingRef.current;
    if (pending) {
      pendingRef.current = null;
      editorRef.current?.load(pending.content, pending.dir);
    }
    if (pendingRestoreRef.current !== null) {
      editorRef.current?.setScroll(pendingRestoreRef.current);
      pendingRestoreRef.current = null;
    }
  }, [editorRef]);

  const save = useCallback(async () => {
    const path = activePathRef.current;
    const editor = editorRef.current;
    // 有外部修改冲突时，等用户决定后再写盘
    if (!path || !editor || conflictRef.current) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    // 输入法组字期间不落盘，否则磁盘上会留下还没上屏的拼音；等一会儿再试
    if (editor.isComposing()) {
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void save();
      }, AUTOSAVE_DELAY);
      return;
    }
    // 没有再输入的话，直接用 Vditor 上次序列化好的内容（它和 getValue 走的是同一条路）
    const cached = lastValueRef.current;
    const content =
      cached && cached.edits === editCountRef.current ? cached.value : editor.getValue();
    lastValueRef.current = null;
    const previous = savedContentRef.current;
    // 先记下即将落盘的内容，避免保存期间收到自己的变更推送时误判为冲突
    savedContentRef.current = content;
    setSaveState('saving');
    try {
      const result = await api.saveFile(path, content);
      lastSavedMtimeRef.current = result.mtime;
      if (activePathRef.current !== path) return;
      setSaveState('saved');
      setLastSavedAt(Date.now());
      setError(null);
    } catch (err) {
      savedContentRef.current = previous;
      if (activePathRef.current !== path) return;
      setSaveState('error');
      setError(err instanceof Error ? err.message : '保存失败');
    }
  }, [editorRef]);

  const openFile = useCallback(
    async (path: string) => {
      if (path === activePathRef.current) return;
      try {
        // 切换前把未落盘的修改写回当前文件
        if (saveTimerRef.current !== null) {
          await save();
        }
        const { content, mtime } = await api.readFile(path);
        // 同步更新 ref：载入期间产生的滚动事件要用新路径记录
        activePathRef.current = path;
        setActivePath(path);
        suppressScrollUntilRef.current = Date.now() + 600;
        savedContentRef.current = content;
        lastSavedMtimeRef.current = mtime;
        lastValueRef.current = null;
        loadIntoEditor(content, dirOf(path));
        // 没有记录时回到顶部，否则会沿用上一篇文档的滚动位置
        const savedScroll = readScrollMap()[path];
        const top = typeof savedScroll === 'number' ? savedScroll : 0;
        if (editorReadyRef.current) editorRef.current?.setScroll(top);
        else pendingRestoreRef.current = top;
        setWordCount(countWords(content));
        setSaveState('saved');
        setLastSavedAt(mtime);
        setError(null);
        setNotice(null);
        setConflict(null);
        localStorage.setItem(LAST_FILE_KEY, path);
      } catch (err) {
        setError(err instanceof Error ? err.message : '打开文件失败');
      }
    },
    [loadIntoEditor, save],
  );

  /** 标记为未保存并重新计时自动保存 */
  const markDirty = useCallback(() => {
    if (!activePathRef.current) return;
    setSaveState('dirty');
    if (conflictRef.current) return;
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void save();
    }, AUTOSAVE_DELAY);
  }, [save]);

  /** 每次输入都会调用（不带内容），保证连续打字时不会在打字中途触发保存 */
  const handleEdit = useCallback(() => {
    editCountRef.current += 1;
    markDirty();
  }, [markDirty]);

  const handleInput = useCallback(
    (value: string) => {
      if (!activePathRef.current) return;
      setWordCount(countWords(value));
      // 记下 Vditor 刚序列化好的内容，保存时可能直接复用
      lastValueRef.current = { value, edits: editCountRef.current };
      // 普通输入已经由 handleEdit 标记并计时；这里只处理表格操作这类直接给出新内容的情况，
      // 计时器已经在跑就不必再重置，否则保存会被推迟到 Vditor 的防抖回调之后
      if (value !== savedContentRef.current && saveTimerRef.current === null) markDirty();
    },
    [markDirty],
  );

  // 启动：读取文件树，并打开上次编辑的文件
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const nodes = await refresh();
      if (cancelled || !nodes) return;
      const remembered = localStorage.getItem(LAST_FILE_KEY);
      const target = remembered && contains(nodes, remembered) ? remembered : firstFile(nodes);
      if (target) await openFile(target);
    })();
    return () => {
      cancelled = true;
    };
  }, [openFile, refresh]);

  const createEntry = useCallback(
    async (parent: string, type: EntryType): Promise<string | null> => {
      const base = type === 'dir' ? '新建文件夹' : '未命名';
      for (let i = 1; i <= 50; i += 1) {
        const name = i === 1 ? base : base + ' ' + i;
        try {
          const { path } = await api.createEntry(parent, name, type);
          await refresh();
          if (type === 'file') await openFile(path);
          return path;
        } catch (err) {
          if (err instanceof ApiError && err.status === 409) continue;
          setError(err instanceof Error ? err.message : '创建失败');
          return null;
        }
      }
      setError('同名项过多，请先手动重命名');
      return null;
    },
    [openFile, refresh],
  );

  const renameEntry = useCallback(
    async (from: string, to: string): Promise<boolean> => {
      try {
        if (saveTimerRef.current !== null) await save();
        // 服务端可能自动补上扩展名，以它返回的路径为准
        const { path: moved } = await api.moveEntry(from, to);
        const active = activePathRef.current;
        let nextActive: string | null = null;
        if (active === from) nextActive = moved;
        else if (active && active.startsWith(from + '/')) nextActive = moved + active.slice(from.length);
        if (nextActive) {
          activePathRef.current = nextActive;
          suppressScrollUntilRef.current = Date.now() + 600;
          setActivePath(nextActive);
          localStorage.setItem(LAST_FILE_KEY, nextActive);
          // 目录变了，重新载入以更新相对路径资源与上传位置
          const { content } = await api.readFile(nextActive);
          savedContentRef.current = content;
          editorRef.current?.load(content, dirOf(nextActive));
        }
        await refresh();
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : '重命名失败');
        return false;
      }
    },
    [editorRef, refresh, save],
  );

  const moveEntry = useCallback(
    async (from: string, toDir: string): Promise<boolean> => {
      const to = toDir ? toDir + '/' + baseOf(from) : baseOf(from);
      if (to === from) return true;
      return renameEntry(from, to);
    },
    [renameEntry],
  );

  const removeEntry = useCallback(
    async (path: string): Promise<boolean> => {
      try {
        if (saveTimerRef.current !== null) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        const { trash } = await api.removeEntry(path);
        const active = activePathRef.current;
        if (active && (active === path || active.startsWith(path + '/'))) {
          activePathRef.current = null;
          setActivePath(null);
          savedContentRef.current = '';
          editorRef.current?.load('', '');
          setSaveState('idle');
          setWordCount(0);
          setConflict(null);
          localStorage.removeItem(LAST_FILE_KEY);
        }
        await refresh();
        setNotice('已移入回收站：' + trash);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : '删除失败');
        return false;
      }
    },
    [editorRef, refresh],
  );

  // 外部修改：刷新文件树；当前文件被改动时按是否有未保存修改决定载入还是提示冲突
  const handleExternalChange = useCallback(
    async (changedPath: string, mtime?: number) => {
      const path = activePathRef.current;
      // 自己刚写盘的那次推送不用回读，文件树也不会变
      if (path && changedPath === path && mtime !== undefined && mtime === lastSavedMtimeRef.current) {
        return;
      }
      scheduleRefresh();
      if (!path || changedPath !== path) return;
      try {
        const file = await api.readFile(path);
        lastSavedMtimeRef.current = file.mtime;
        const content = file.content;
        if (content === savedContentRef.current) return;
        const current = editorRef.current?.getValue() ?? '';
        if (current === savedContentRef.current) {
          savedContentRef.current = content;
          if (content !== current) {
            editorRef.current?.load(content, dirOf(path));
            setWordCount(countWords(content));
          }
          setSaveState('saved');
          setLastSavedAt(Date.now());
          setNotice('已载入磁盘上的最新内容');
        } else {
          // 暂停自动保存，避免覆盖磁盘上的外部修改
          if (saveTimerRef.current !== null) {
            window.clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
          }
          setSaveState('dirty');
          setConflict({ path, diskContent: content });
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setNotice('当前文件已被外部删除，继续保存会重新创建它');
        }
      }
    },
    [editorRef, scheduleRefresh],
  );

  useEffect(() => {
    const source = new EventSource('/api/events');
    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as { type?: string; path?: string; mtime?: number };
        if (data.type === 'change' && typeof data.path === 'string') {
          void handleExternalChange(data.path, data.mtime);
        }
      } catch {
        // 忽略无法解析的消息
      }
    };
    return () => source.close();
  }, [handleExternalChange]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (saveState === 'dirty') {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveState]);

  const loadDiskVersion = useCallback(() => {
    if (!conflict) return;
    conflictRef.current = null;
    savedContentRef.current = conflict.diskContent;
    editorRef.current?.load(conflict.diskContent, dirOf(conflict.path));
    setWordCount(countWords(conflict.diskContent));
    setSaveState('saved');
    setLastSavedAt(Date.now());
    setConflict(null);
  }, [conflict, editorRef]);

  const keepMine = useCallback(() => {
    conflictRef.current = null;
    setConflict(null);
    void save();
  }, [save]);

  /** 导出前调用：把待保存的修改写回磁盘 */
  const flush = useCallback(async () => {
    if (saveTimerRef.current !== null) await save();
  }, [save]);

  const flushScroll = useCallback(() => {
    const pending = pendingScrollRef.current;
    pendingScrollRef.current = null;
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
    if (pending) writeScroll(pending.path, pending.top);
  }, []);

  const handleScroll = useCallback(
    (top: number) => {
      const path = activePathRef.current;
      if (!path) return;
      if (Date.now() < suppressScrollUntilRef.current) return;
      pendingScrollRef.current = { path, top };
      if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = window.setTimeout(() => {
        scrollTimerRef.current = null;
        flushScroll();
      }, SCROLL_SAVE_DELAY);
    },
    [flushScroll],
  );

  // 切走标签页或关闭窗口前，把还没落盘的修改和滚动位置写下来
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      void flush();
      flushScroll();
    };
    const onPageHide = () => {
      void flush();
      flushScroll();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flush, flushScroll]);

  // 提示与错误自动消失，不一直占着状态栏
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_CLEAR_DELAY);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(null), ERROR_CLEAR_DELAY);
    return () => window.clearTimeout(timer);
  }, [error]);

  return {
    tree,
    root,
    refreshTree: refresh,
    activePath,
    selectedChars,
    setSelectedChars,
    handleScroll,
    saveState,
    lastSavedAt,
    wordCount,
    error,
    notice,
    conflict,
    setError,
    setNotice,
    openFile,
    handleInput,
    handleEdit,
    handleEditorReady,
    save,
    flush,
    createEntry,
    renameEntry,
    moveEntry,
    removeEntry,
    loadDiskVersion,
    keepMine,
  };
}
