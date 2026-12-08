import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ListTree, Moon, Newspaper, Sun } from 'lucide-react';
import { api } from '../api';
import { Dropdown, DropdownItem, DropdownLabel } from '../components/Dropdown';
import { Editor } from '../components/Editor';
import type { EditorHandle } from '../components/Editor';
import { IconButton } from '../components/IconButton';
import { OutlinePanel } from '../components/OutlinePanel';
import { useShortcuts } from '../hooks/useShortcuts';
import { desktopApi } from '../lib/desktop';
import { loadExternalDoc } from '../lib/external';
import type { ExternalDoc } from '../lib/external';
import { countWords, dirOf, formatTime, titleOf } from '../lib/text';
import type { SaveState, ThemeName } from '../types';
import {
  applyFontSize,
  buildOutline,
  preparePreview,
  renderPreview,
  updateActiveHeading,
} from './preview';

// 只读窗口的偏好单独存一份，不跟主窗口共用
const FONT_KEY = 'marknote:readonly:font-size';
const THEME_KEY = 'marknote:readonly:theme';
const OUTLINE_KEY = 'marknote:readonly:outline';

const MIN_FONT = 12;
const MAX_FONT = 28;
const DEFAULT_FONT = 16;
const AUTOSAVE_DELAY = 1000;

const THEME_ICON: Record<ThemeName, typeof Sun> = {
  light: Sun,
  dark: Moon,
  newsprint: Newspaper,
};

const STATUS_TEXT: Record<SaveState, string> = {
  idle: '就绪',
  dirty: '未保存',
  saving: '保存中…',
  saved: '已保存',
  error: '保存失败',
};

type Target = { kind: 'note'; path: string } | { kind: 'external'; id: string };

function readTarget(): Target | null {
  const query = new URLSearchParams(window.location.search);
  const ext = query.get('ext');
  if (ext) return { kind: 'external', id: ext };
  const path = query.get('path');
  if (path) return { kind: 'note', path };
  return null;
}

function readFontSize(): number {
  const raw = Number(localStorage.getItem(FONT_KEY));
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_FONT;
  return Math.min(MAX_FONT, Math.max(MIN_FONT, Math.round(raw)));
}

function readTheme(): ThemeName {
  const raw = localStorage.getItem(THEME_KEY);
  return raw === 'dark' || raw === 'newsprint' ? raw : 'light';
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * 只读窗口：预览一篇笔记或一个外部 .md 文件。
 * 外部文件默认只读，点"授权编辑"之后才换成编辑器，授权只对这次打开有效。
 */
export default function ReadonlyApp() {
  const target = useMemo(readTarget, []);
  const [theme, setTheme] = useState<ThemeName>(readTheme);
  const [fontSize, setFontSize] = useState<number>(readFontSize);
  const [outlineOpen, setOutlineOpen] = useState<boolean>(
    () => localStorage.getItem(OUTLINE_KEY) !== 'false',
  );
  const [doc, setDoc] = useState<{ name: string; path: string; content: string } | null>(null);
  const [canAuthorize, setCanAuthorize] = useState(false);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [wordCount, setWordCount] = useState(0);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const editorWrapRef = useRef<HTMLDivElement>(null);
  const outlineRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<EditorHandle>(null);
  const externalRef = useRef<ExternalDoc | null>(null);
  const savedRef = useRef('');
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const fontSizeRef = useRef(fontSize);
  fontSizeRef.current = fontSize;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
    desktopApi()?.setTheme?.(theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(FONT_KEY, String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    localStorage.setItem(OUTLINE_KEY, String(outlineOpen));
  }, [outlineOpen]);

  // 载入文档
  useEffect(() => {
    if (!target) {
      setError('缺少要打开的文档');
      return;
    }
    let cancelled = false;
    const apply = (name: string, path: string, content: string) => {
      if (cancelled) return;
      savedRef.current = content;
      dirtyRef.current = false;
      setDoc({ name, path, content });
      setWordCount(countWords(content));
      document.title = name + ' · MarkNote';
    };
    if (target.kind === 'note') {
      void api
        .readFile(target.path)
        .then((file) => apply(titleOf(file.path), file.path, file.content))
        .catch((err: unknown) => {
          if (!cancelled) setError(messageOf(err, '打开失败'));
        });
      return () => {
        cancelled = true;
      };
    }
    void (async () => {
      try {
        const found = await loadExternalDoc(target.id);
        if (cancelled) return;
        if (!found) {
          setError('这个文件已经失效，请重新打开');
          return;
        }
        externalRef.current = found;
        setCanAuthorize(found.canAuthorize);
        const content = await found.read();
        apply(found.name.replace(/\.(md|markdown|mdown)$/i, ''), found.path ?? found.name, content);
        if (!found.canAuthorize) setNotice('当前浏览器不支持写入本地文件，只能只读查看');
      } catch (err) {
        if (!cancelled) setError(messageOf(err, '打开失败'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [target]);

  // 笔记在主窗口里被保存时，只读窗口跟着刷新
  useEffect(() => {
    if (!target || target.kind !== 'note') return;
    const source = new EventSource('/api/events');
    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as { type?: string; path?: string };
        if (data.type !== 'change' || data.path !== target.path) return;
        void api
          .readFile(target.path)
          .then((file) => {
            savedRef.current = file.content;
            setDoc((prev) => (prev ? { ...prev, content: file.content } : prev));
            setWordCount(countWords(file.content));
          })
          .catch(() => undefined);
      } catch {
        // 忽略无法解析的消息
      }
    };
    return () => source.close();
  }, [target]);

  // 只读预览
  useEffect(() => {
    if (editing || !doc) return;
    const content = contentRef.current;
    const scroller = scrollerRef.current;
    if (!content || !scroller) return;
    let cancelled = false;
    const keep = scroller.scrollTop;
    const linkBase =
      target?.kind === 'note'
        ? '/notes/' + (dirOf(target.path) ? dirOf(target.path) + '/' : '')
        : undefined;
    void (async () => {
      try {
        await renderPreview(content, doc.content, theme, linkBase);
        if (cancelled) return;
        preparePreview(content);
        applyFontSize(content, fontSizeRef.current);
        if (outlineRef.current) {
          buildOutline(content, outlineRef.current);
          updateActiveHeading(content, scroller, outlineRef.current);
        }
        scroller.scrollTop = keep;
      } catch (err) {
        if (!cancelled) setError('渲染失败：' + messageOf(err, '未知错误'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc, editing, theme, target]);

  // 字号：预览区与编辑器都要跟着变
  useEffect(() => {
    applyFontSize(contentRef.current, fontSize);
    applyFontSize(editorWrapRef.current, fontSize);
  }, [fontSize, editing]);

  // 预览模式下的大纲：点击跳转，滚动时高亮
  useEffect(() => {
    if (editing) return;
    const content = contentRef.current;
    const scroller = scrollerRef.current;
    const outline = outlineRef.current;
    if (!content || !scroller || !outline) return;
    buildOutline(content, outline);
    updateActiveHeading(content, scroller, outline);
    const onScroll = () => updateActiveHeading(content, scroller, outline);
    const onClick = (event: MouseEvent) => {
      const row = (event.target as HTMLElement).closest('span[data-target-id]');
      const id = row?.getAttribute('data-target-id');
      if (id) document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    scroller.addEventListener('scroll', onScroll);
    outline.addEventListener('click', onClick);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      outline.removeEventListener('click', onClick);
    };
  }, [doc, editing, outlineOpen, theme]);

  // 窗口关闭时清理外部文件的会话或句柄
  useEffect(() => {
    const dispose = () => externalRef.current?.dispose();
    window.addEventListener('pagehide', dispose);
    return () => {
      window.removeEventListener('pagehide', dispose);
      dispose();
    };
  }, []);

  const save = useCallback(async () => {
    const found = externalRef.current;
    if (!found || !dirtyRef.current) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const content = editorRef.current?.getValue() ?? savedRef.current;
    setSaveState('saving');
    try {
      await found.write(content);
      savedRef.current = content;
      dirtyRef.current = false;
      setSaveState('saved');
      setLastSavedAt(Date.now());
      setError(null);
    } catch (err) {
      setSaveState('error');
      setError('保存失败：' + messageOf(err, '未知错误'));
    }
  }, []);

  const handleInput = useCallback(
    (value: string) => {
      setWordCount(countWords(value));
      if (value === savedRef.current) return;
      dirtyRef.current = true;
      setSaveState('dirty');
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void save();
      }, AUTOSAVE_DELAY);
    },
    [save],
  );

  const handleReady = useCallback(() => {
    editorRef.current?.load(savedRef.current, '');
  }, []);

  const startEditing = useCallback(async () => {
    const found = externalRef.current;
    if (!found || !found.canAuthorize) return;
    try {
      const granted = await found.authorize();
      if (!granted) {
        setNotice('没有获得写入权限，仍然是只读');
        return;
      }
      setNotice(null);
      setError(null);
      setEditing(true);
    } catch (err) {
      setError('授权失败：' + messageOf(err, '未知错误'));
    }
  }, []);

  // 编辑模式：关窗前提示，切走或关窗时把没落盘的修改写回去
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(() => {
    if (!editing) return;
    const flush = () => {
      void save();
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
    };
  }, [editing, save]);

  useShortcuts({
    'mod+s': () => {
      if (editing) void save();
    },
    'mod+\\': () => setOutlineOpen((value) => !value),
  });

  const ThemeIcon = THEME_ICON[theme];
  const status =
    saveState === 'saved' && lastSavedAt
      ? STATUS_TEXT.saved + ' ' + formatTime(lastSavedAt)
      : STATUS_TEXT[saveState];

  return (
    <div className="app readonly">
      <header className="titlebar">
        <div className="titlebar-side">
          <span className={'readonly-badge' + (editing ? ' readonly-badge--edit' : '')}>
            {editing ? '编辑中' : '只读'}
          </span>
        </div>
        <div className="titlebar-title" title={doc?.path ?? ''}>
          {doc?.name ?? 'MarkNote'}
        </div>
        <div className="titlebar-side titlebar-side--end">
          {canAuthorize && !editing ? (
            <button type="button" className="text-btn" onClick={() => void startEditing()}>
              授权编辑
            </button>
          ) : null}
          <span className="font-size">
            <button
              type="button"
              className="icon-btn"
              title="减小字号"
              aria-label="减小字号"
              onClick={() => setFontSize((value) => Math.max(MIN_FONT, value - 1))}
            >
              A-
            </button>
            <span className="font-size-value">{fontSize}</span>
            <button
              type="button"
              className="icon-btn"
              title="增大字号"
              aria-label="增大字号"
              onClick={() => setFontSize((value) => Math.min(MAX_FONT, value + 1))}
            >
              A+
            </button>
          </span>
          <IconButton
            icon={<ListTree size={17} strokeWidth={1.75} />}
            title="大纲（Ctrl+\）"
            active={outlineOpen}
            onClick={() => setOutlineOpen((value) => !value)}
          />
          <Dropdown label={<ThemeIcon size={17} strokeWidth={1.75} />} title="主题">
            <DropdownLabel>主题</DropdownLabel>
            <DropdownItem
              label="浅色"
              checked={theme === 'light'}
              onSelect={() => setTheme('light')}
            />
            <DropdownItem
              label="深色"
              checked={theme === 'dark'}
              onSelect={() => setTheme('dark')}
            />
            <DropdownItem
              label="Newsprint"
              checked={theme === 'newsprint'}
              onSelect={() => setTheme('newsprint')}
            />
          </Dropdown>
        </div>
      </header>

      <div className={'main no-sidebar' + (outlineOpen ? '' : ' no-outline')}>
        <main className="editor-pane">
          <div className="editor-body">
            {editing ? (
              <div className="readonly-editor" ref={editorWrapRef}>
                <Editor
                  ref={editorRef}
                  outlineRef={outlineRef}
                  outlineOpen={outlineOpen}
                  theme={theme}
                  focusMode={false}
                  onInput={handleInput}
                  onReady={handleReady}
                  docPath={null}
                  allowUpload={false}
                  onError={setError}
                />
              </div>
            ) : (
              <div className="readonly-preview" ref={scrollerRef}>
                <div className="readonly-content vditor-reset" ref={contentRef} />
                {!doc ? (
                  <div className="editor-empty">
                    <p>{error ?? '正在打开…'}</p>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </main>
        {outlineOpen ? <OutlinePanel ref={outlineRef} /> : null}
      </div>

      <footer className="statusbar">
        <span className="statusbar-root" title="文件位置">
          {doc?.path ?? ''}
        </span>
        {error ? <span className="statusbar-error">{error}</span> : null}
        {notice ? <span className="statusbar-notice">{notice}</span> : null}
        <span className="statusbar-spacer" />
        <span className="statusbar-words">{wordCount} 字</span>
        {editing ? (
          <span className={'statusbar-state statusbar-state--' + saveState}>{status}</span>
        ) : null}
      </footer>
    </div>
  );
}
