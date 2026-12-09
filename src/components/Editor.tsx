import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { RefObject } from 'react';
import Vditor from 'vditor';
import { applyFocusBlock, isBackgroundPress } from '../editor/modes';
import { countWords } from '../lib/text';
import { CODE_THEME, CONTENT_THEME } from '../types';
import type { ThemeName } from '../types';

export type EditorHandle = {
  /** 载入文档；dir 为文档所在目录，用于解析文档里的相对路径图片 */
  load: (content: string, dir: string) => void;
  getValue: () => string;
  /** 输入法是否正在组字；组字期间不落盘 */
  isComposing: () => boolean;
  setTheme: (theme: ThemeName) => void;
  /** 正文滚动容器当前的滚动位置 */
  getScroll: () => number;
  setScroll: (top: number) => void;
};

type Props = {
  outlineRef: RefObject<HTMLDivElement | null>;
  outlineOpen: boolean;
  theme: ThemeName;
  focusMode: boolean;
  onInput: (value: string) => void;
  /** 每次输入都会调用，不带内容：用来立刻标记未保存并重置自动保存计时 */
  onEdit?: () => void;
  onReady: () => void;
  /** 正文滚动时回调当前滚动位置 */
  onScroll?: (top: number) => void;
  /** 选中文字的字数；没有选中时为 0 */
  onSelection?: (chars: number) => void;
  /** 当前文档的相对路径，用来计算插入图片的相对链接 */
  docPath: string | null;
  /** 出错时的提示，例如图片上传失败 */
  onError?: (message: string) => void;
  /** 允许粘贴或拖入图片；只读窗口里传 false */
  allowUpload?: boolean;
};

type TableAction =
  | 'row-above'
  | 'row-below'
  | 'col-left'
  | 'col-right'
  | 'row-delete'
  | 'col-delete'
  | 'table-delete';

const NO_HEADINGS = '<p class="outline-empty">此文档没有标题</p>';
const OUTLINE_FOLLOW_DELAY = 120;
const SELECTION_REPORT_DELAY = 150;

/**
 * 即时渲染的 Markdown 编辑区。
 * 工具栏始终隐藏，只保留它的键盘快捷键（Ctrl+B、Ctrl+I 等）。
 */
export const Editor = forwardRef<EditorHandle, Props>(function Editor(
  {
    outlineRef,
    outlineOpen,
    theme,
    focusMode,
    onInput,
    onEdit,
    onReady,
    onScroll,
    onSelection,
    docPath,
    onError,
    allowUpload,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const vditorRef = useRef<Vditor | null>(null);
  const readyRef = useRef(false);
  const loadingRef = useRef(false);
  const outlineTimerRef = useRef<number | null>(null);
  const followTimerRef = useRef<number | null>(null);
  const selectionTimerRef = useRef<number | null>(null);
  // 最近一次按下鼠标是否落在正文之外的空白处
  const keepRef = useRef(false);
  const themeRef = useRef(theme);
  const focusRef = useRef(focusMode);
  const onInputRef = useRef(onInput);
  const onEditRef = useRef(onEdit);
  const onReadyRef = useRef(onReady);
  const onScrollRef = useRef(onScroll);
  const onSelectionRef = useRef(onSelection);
  const docPathRef = useRef(docPath);
  const onErrorRef = useRef(onError);
  const allowUploadRef = useRef(allowUpload);
  // 大纲：上次渲染时的标题签名、渲染到的容器，以及给 Vditor 用的目录缓存
  const outlineSignatureRef = useRef('');
  const outlineTargetRef = useRef<Element | null>(null);
  const tocCacheRef = useRef('');
  const fallbackTargetRef = useRef<HTMLDivElement | null>(null);
  // 光标所在表格与单元格，工具条按钮靠它们操作，不依赖当前选区
  const tableRef = useRef<HTMLTableElement | null>(null);
  const cellRef = useRef<HTMLTableCellElement | null>(null);
  const activeHeadingIdRef = useRef<string | null>(null);
  const [tableTools, setTableTools] = useState<{ top: number; left: number } | null>(null);

  themeRef.current = theme;
  focusRef.current = focusMode;
  onInputRef.current = onInput;
  onEditRef.current = onEdit;
  onReadyRef.current = onReady;
  onScrollRef.current = onScroll;
  onSelectionRef.current = onSelection;
  docPathRef.current = docPath;
  onErrorRef.current = onError;
  allowUploadRef.current = allowUpload;

  const contentElement = useCallback((): HTMLElement | null => {
    const vditor = vditorRef.current;
    if (!vditor || !readyRef.current) return null;
    const inner = vditor.vditor;
    return inner[inner.currentMode]?.element ?? null;
  }, []);

  const applyTheme = useCallback((name: ThemeName) => {
    const vditor = vditorRef.current;
    if (!vditor || !readyRef.current) return;
    vditor.setTheme(name === 'dark' ? 'dark' : 'classic', CONTENT_THEME[name], CODE_THEME[name]);
  }, []);

  /** 大纲里高亮当前所在的章节：取视口上沿以下最近的标题 */
  const updateActiveHeading = useCallback(
    (scroller?: HTMLElement | null) => {
      const target = outlineRef.current;
      const content = contentElement();
      if (!target || !content) return;
      const box = (scroller ?? content).getBoundingClientRect();
      const threshold = box.top + Math.min(140, box.height * 0.3);
      const headings = Array.from(content.querySelectorAll('h1,h2,h3,h4,h5,h6'));
      let activeId: string | null = null;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= threshold) activeId = heading.id || null;
        else break;
      }
      // 已经滚到底部时，最后一个标题就是当前章节
      const el = scroller ?? content;
      const last = headings[headings.length - 1];
      if (last && el.scrollTop + el.clientHeight >= el.scrollHeight - 4) {
        activeId = last.id || activeId;
      }
      target.querySelectorAll('span[data-target-id]').forEach((span) => {
        span.classList.toggle(
          'outline-active',
          activeId !== null && span.getAttribute('data-target-id') === activeId,
        );
      });
      // 当前章节换了就把大纲里那一行滚进视野，大纲很长时不用手动找
      if (activeId !== activeHeadingIdRef.current) {
        activeHeadingIdRef.current = activeId;
        const row = activeId
          ? (target.querySelector(
              'span[data-target-id="' + CSS.escape(activeId) + '"]',
            ) as HTMLElement | null)
          : null;
        row?.scrollIntoView({ block: 'nearest' });
      }
    },
    [contentElement, outlineRef],
  );

  const scheduleFollow = useCallback(
    (scroller?: HTMLElement | null) => {
      if (followTimerRef.current !== null) window.clearTimeout(followTimerRef.current);
      followTimerRef.current = window.setTimeout(() => {
        followTimerRef.current = null;
        updateActiveHeading(scroller);
      }, OUTLINE_FOLLOW_DELAY);
    },
    [updateActiveHeading],
  );

  const renderOutline = useCallback(() => {
    const vditor = vditorRef.current;
    if (!vditor || !readyRef.current) return;
    const inner = vditor.vditor;
    const content = inner[inner.currentMode]?.element;
    if (!content) return;
    const target = outlineRef.current;
    // 标题没变、面板也没换就不重建：重建要把全部标题重新解析一遍，既费时又会让面板闪烁
    const signature = Array.from(content.querySelectorAll('h1,h2,h3,h4,h5,h6'))
      .map((item) => item.tagName + (item.id || '') + (item.textContent || ''))
      .join('\u0001');
    if (signature === outlineSignatureRef.current && target === outlineTargetRef.current) {
      if (target) updateActiveHeading();
      return;
    }
    outlineSignatureRef.current = signature;
    outlineTargetRef.current = target;
    // 面板收起时也要更新缓存，正文里的 [ToC] 才有内容
    const renderTarget =
      target ?? (fallbackTargetRef.current ??= document.createElement('div'));
    const html = Vditor.outlineRender(content, renderTarget, inner);
    tocCacheRef.current = html;
    if (target && !html) target.innerHTML = NO_HEADINGS;
    updateActiveHeading();
  }, [outlineRef, updateActiveHeading]);

  const scheduleOutline = useCallback(() => {
    if (outlineTimerRef.current !== null) window.clearTimeout(outlineTimerRef.current);
    outlineTimerRef.current = window.setTimeout(renderOutline, 250);
  }, [renderOutline]);

  const refreshFocus = useCallback((keep = false) => {
    const vditor = vditorRef.current;
    const host = hostRef.current;
    if (vditor && host && readyRef.current) {
      applyFocusBlock(vditor.vditor, host, focusRef.current, keep);
    }
  }, []);

  const reportSelection = useCallback(() => {
    const selection = window.getSelection();
    const content = contentElement();
    if (
      !selection ||
      !content ||
      selection.isCollapsed ||
      !content.contains(selection.anchorNode)
    ) {
      onSelectionRef.current?.(0);
      return;
    }
    onSelectionRef.current?.(countWords(selection.toString()));
  }, [contentElement]);

  const scheduleSelectionReport = useCallback(() => {
    if (selectionTimerRef.current !== null) window.clearTimeout(selectionTimerRef.current);
    selectionTimerRef.current = window.setTimeout(() => {
      selectionTimerRef.current = null;
      reportSelection();
    }, SELECTION_REPORT_DELAY);
  }, [reportSelection]);

  /** 光标在表格里时，在表格上方显示工具条 */
  const updateTableTools = useCallback(() => {
    const body = hostRef.current?.parentElement ?? null;
    const content = contentElement();
    const anchor = window.getSelection()?.anchorNode ?? null;
    const element = anchor
      ? anchor.nodeType === Node.ELEMENT_NODE
        ? (anchor as HTMLElement)
        : anchor.parentElement
      : null;
    const cell = (element?.closest('td,th') as HTMLTableCellElement | null) ?? null;
    const table = (cell?.closest('table') as HTMLTableElement | null) ?? null;
    if (!cell || !table || !content || !body || !content.contains(table)) {
      if (tableRef.current !== null) {
        tableRef.current = null;
        cellRef.current = null;
        setTableTools(null);
      }
      return;
    }
    tableRef.current = table;
    cellRef.current = cell;
    const tableRect = table.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    // 上方放不下（表格贴着纸的顶部）时放到表格下方，避免盖住表头
    const above = tableRect.top - bodyRect.top - 40;
    const top =
      above >= 4
        ? Math.round(above)
        : Math.round(tableRect.bottom - bodyRect.top + 6);
    const left = Math.max(4, Math.round(tableRect.left - bodyRect.left));
    setTableTools((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
  }, [contentElement]);

  const placeCaret = useCallback(
    (target: HTMLElement | null) => {
      const content = contentElement();
      const selection = window.getSelection();
      if (!content || !selection) return;
      const range = document.createRange();
      if (target) {
        range.selectNodeContents(target);
        range.collapse(true);
      } else {
        range.selectNodeContents(content);
        range.collapse(false);
      }
      selection.removeAllRanges();
      selection.addRange(range);
    },
    [contentElement],
  );

  /**
   * 表格工具条的动作：直接在 Markdown 上增删行列，再重新渲染并把光标放回原位。
   * 不走"改 DOM 再让 Vditor 换算"的路子，因为合成的空行换算回来并不可靠。
   */
  const applyTableAction = useCallback(
    (action: TableAction) => {
      const table = tableRef.current;
      const cell = cellRef.current;
      const content = contentElement();
      const vditor = vditorRef.current;
      if (!table || !cell || !content || !vditor || !table.contains(cell)) return;

      const rowIndex = Array.from(table.rows).indexOf(cell.parentElement as HTMLTableRowElement);
      const colIndex = cell.cellIndex;
      const colCount = table.rows[0]?.cells.length ?? 0;
      const header = Array.from(table.rows[0]?.cells ?? []).map((item) => (item.textContent ?? '').trim());
      const tables = Array.from(content.querySelectorAll('table'));
      const tableIndex = tables.indexOf(table);
      if (rowIndex < 0 || colCount === 0 || tableIndex < 0) return;

      // 在 Markdown 里定位这张表：表头文字相同的那一段，前面同表头的表要跳过
      const lines = vditor.getValue().split('\n');
      const isTableLine = (line: string) => line.trim().startsWith('|');
      const cellsOf = (line: string) =>
        line
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((item) => item.trim());
      const sameHeader = (candidate: HTMLTableElement) => {
        const first = candidate.rows[0];
        return (
          !!first &&
          first.cells.length === header.length &&
          Array.from(first.cells).every((item, index) => (item.textContent ?? '').trim() === header[index])
        );
      };
      const skip = tables.slice(0, tableIndex).filter(sameHeader).length;
      let start = -1;
      let seen = 0;
      for (let i = 0; i < lines.length; i += 1) {
        if (!isTableLine(lines[i])) continue;
        const cells = cellsOf(lines[i]);
        if (cells.length !== header.length || !cells.every((item, index) => item === header[index])) continue;
        if (seen === skip) {
          start = i;
          break;
        }
        seen += 1;
      }
      if (start < 0) return;
      let end = start;
      while (end + 1 < lines.length && isTableLine(lines[end + 1])) end += 1;

      // Markdown 表格是"表头行 + 分隔行 + 数据行"，DOM 的第 0 行是表头，其余都是数据行
      const lineOfRow = (index: number) => (index === 0 ? 0 : index + 1);
      const buildRow = (count: number) => '| ' + Array.from({ length: count }, () => '  ').join(' | ') + ' |';
      let block = lines.slice(start, end + 1);
      let focusRow = rowIndex;
      let focusCol = colIndex;
      let removeTable = false;

      switch (action) {
        case 'row-above':
        case 'row-below': {
          // 表头下方要避开分隔行
          const at = action === 'row-above' ? (rowIndex === 0 ? 0 : rowIndex + 1) : rowIndex === 0 ? 2 : rowIndex + 2;
          block = [...block.slice(0, at), buildRow(colCount), ...block.slice(at)];
          focusRow = at === 0 ? 0 : at - 1;
          break;
        }
        case 'col-left':
        case 'col-right': {
          const at = action === 'col-left' ? colIndex : colIndex + 1;
          block = block.map((line, index) => {
            const cells = cellsOf(line);
            cells.splice(at, 0, index === 1 ? '---' : '  ');
            return '| ' + cells.join(' | ') + ' |';
          });
          focusCol = at;
          break;
        }
        case 'row-delete': {
          // 表头不能单独删，删掉表头等于删表
          if (rowIndex === 0 || block.length <= 2) {
            removeTable = true;
            break;
          }
          block = block.filter((_, index) => index !== lineOfRow(rowIndex));
          focusRow = Math.min(rowIndex, block.length - 2);
          break;
        }
        case 'col-delete': {
          if (colCount <= 1) {
            removeTable = true;
            break;
          }
          block = block.map((line) => {
            const cells = cellsOf(line);
            cells.splice(colIndex, 1);
            return '| ' + cells.join(' | ') + ' |';
          });
          focusCol = Math.min(colIndex, colCount - 2);
          break;
        }
        case 'table-delete': {
          removeTable = true;
          break;
        }
      }

      const nextLines = lines.slice();
      if (removeTable) nextLines.splice(start, end - start + 1);
      else nextLines.splice(start, end - start + 1, ...block);
      const nextMarkdown = nextLines.join('\n');
      vditor.setValue(nextMarkdown, false);
      // Vditor 的 setValue 不会触发输入回调，这里直接把改好的 Markdown 交给应用
      onInputRef.current(nextMarkdown);
      renderOutline();

      // 重新渲染后按位置找回表格与单元格，把光标放回去
      const restored = removeTable
        ? null
        : ((Array.from(content.querySelectorAll('table'))[tableIndex] as HTMLTableElement | undefined) ?? null);
      const restoredCell =
        restored?.rows[Math.max(focusRow, 0)]?.cells[Math.max(focusCol, 0)] ?? null;
      placeCaret(restoredCell ?? null);
      tableRef.current = restored;
      cellRef.current = restoredCell;
      // 光标放回之后再刷新明暗，否则重绘期间选区丢失会被当成"光标不在正文里"
      refreshFocus();
      updateTableTools();
    },
    [contentElement, placeCaret, refreshFocus, renderOutline, updateTableTools],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;

    const vditor = new Vditor(host, {
      mode: 'ir',
      cdn: '/vditor',
      lang: 'zh_CN',
      height: '100%',
      width: '100%',
      // 关闭 localStorage 缓存：内容以磁盘文件为准
      cache: { enable: false },
      theme: themeRef.current === 'dark' ? 'dark' : 'classic',
      // 工具栏由样式隐藏；保留这些按钮只是为了它们的键盘快捷键
      toolbar: [
        'headings',
        'bold',
        'italic',
        'strike',
        'link',
        'list',
        'ordered-list',
        'check',
        'quote',
        'code',
        'inline-code',
        'table',
        'undo',
        'redo',
      ],
      toolbarConfig: { hide: false, pin: false },
      outline: { enable: false, position: 'right' },
      // 粘贴或拖入的图片：上传到 notes/assets，再插入相对链接
      upload: {
        multiple: true,
        handler: async (files: File[]) => {
          if (!allowUploadRef.current) {
            onErrorRef.current?.('这个窗口不能插入图片');
            return null;
          }
          const vditor = vditorRef.current;
          if (!vditor) return null;
          for (const file of files) {
            const name = file.name || 'image.png';
            if (!/\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(name)) {
              onErrorRef.current?.('只能插入图片（PNG、JPG、GIF、WebP、AVIF、BMP）');
              continue;
            }
            try {
              const response = await fetch(
                '/api/upload?name=' +
                  encodeURIComponent(name) +
                  '&doc=' +
                  encodeURIComponent(docPathRef.current ?? ''),
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/octet-stream' },
                  body: file,
                },
              );
              if (!response.ok) {
                const body = (await response.json().catch(() => null)) as { error?: string } | null;
                throw new Error(body?.error ?? '上传失败');
              }
              const data = (await response.json()) as { link?: string };
              if (!data.link) throw new Error('上传失败');
              const alt = name.replace(/\.[^.]+$/, '') || '图片';
              vditor.insertValue('\n![' + alt + '](' + data.link + ')\n');
            } catch (err) {
              onErrorRef.current?.(err instanceof Error ? err.message : '上传失败');
            }
          }
          return null;
        },
      },
      preview: {
        mode: 'editor',
        maxWidth: 860,
        theme: {
          current: CONTENT_THEME[themeRef.current],
          path: '/themes',
        },
        hljs: { style: CODE_THEME[themeRef.current], lineNumber: false },
        markdown: { mark: true, sub: true, sup: true },
      },
      after() {
        if (disposed) return;
        readyRef.current = true;
        // Vditor 每次输入都会重建它内置的大纲（遍历并重新解析全部标题），我们只用右侧面板，这里改成返回缓存
        vditor.vditor.outline.render = () => tocCacheRef.current;
        applyTheme(themeRef.current);
        renderOutline();
        onReadyRef.current();
      },
      input(value) {
        // 载入文档触发的 input 不算用户修改
        if (loadingRef.current) return;
        // 这里只取内容（Vditor 已经防抖过）；每次输入的即时处理放在下面的 input 事件里
        onInputRef.current(value);
      },
    });
    vditorRef.current = vditor;

    // 点击正文之外的空白处时，光标虽然会被浏览器挪到最近的一行，但明暗保持不变
    const onPointerDown = (event: MouseEvent) => {
      const current = vditorRef.current;
      const root =
        current && readyRef.current ? current.vditor[current.vditor.currentMode]?.element : null;
      keepRef.current = root
        ? isBackgroundPress(root, event.clientX, event.clientY, event.target as Node)
        : false;
    };
    // 一次点击可能触发多次 selectionchange，所以标记保持到下一次按键、输入或点击为止
    const onSelectionChange = () => {
      refreshFocus(keepRef.current);
      scheduleSelectionReport();
      updateTableTools();
    };
    const onKeyDown = () => {
      keepRef.current = false;
    };
    // 滚动事件不冒泡，但会经过捕获阶段，所以在宿主上用捕获监听正文滚动
    const onScrollEvent = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const content = contentElement();
      if (!content || (target !== content && !content.contains(target))) return;
      scheduleFollow(target);
      updateTableTools();
      onScrollRef.current?.(target.scrollTop);
    };
    // 每次输入都立刻标记未保存并重置自动保存计时：Vditor 的 input 回调是防抖的，只靠它会让保存落在打字中途
    const onInputEvent = (event: Event) => {
      if (loadingRef.current) return;
      // 输入法组字期间的中间状态不处理，组字结束时会再触发一次
      if ((event as InputEvent).isComposing) return;
      onEditRef.current?.();
      scheduleOutline();
      keepRef.current = false;
      refreshFocus();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('selectionchange', onSelectionChange);
    host.addEventListener('input', onInputEvent, true);
    host.addEventListener('scroll', onScrollEvent, true);

    return () => {
      disposed = true;
      readyRef.current = false;
      vditorRef.current = null;
      if (outlineTimerRef.current !== null) window.clearTimeout(outlineTimerRef.current);
      if (followTimerRef.current !== null) window.clearTimeout(followTimerRef.current);
      if (selectionTimerRef.current !== null) window.clearTimeout(selectionTimerRef.current);
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('selectionchange', onSelectionChange);
      host.removeEventListener('input', onInputEvent, true);
      host.removeEventListener('scroll', onScrollEvent, true);
      try {
        vditor.destroy();
      } catch {
        // 初始化未完成就被卸载时，销毁可能失败，忽略即可
      }
    };
  }, [
    applyTheme,
    contentElement,
    refreshFocus,
    renderOutline,
    scheduleFollow,
    scheduleOutline,
    scheduleSelectionReport,
    updateTableTools,
  ]);

  useEffect(() => {
    keepRef.current = false;
    refreshFocus();
  }, [focusMode, refreshFocus]);

  // 大纲面板按需挂载：打开的那一刻补渲染一次，否则面板是空的
  useEffect(() => {
    renderOutline();
  }, [outlineOpen, renderOutline]);

  // 点击大纲：平滑滚动到标题，并在上方留一点空隙；系统开了"减少动态效果"时直接跳
  useEffect(() => {
    const outline = outlineRef.current;
    if (!outline) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      // 折叠箭头交给 Vditor 自己处理
      if (!target || target.closest('.vditor-outline__action')) return;
      const row = target.closest('span[data-target-id]');
      const id = row?.getAttribute('data-target-id');
      const content = contentElement();
      if (!id || !content) return;
      const heading = content.querySelector('#' + CSS.escape(id));
      if (!(heading instanceof HTMLElement)) return;
      event.preventDefault();
      event.stopPropagation();
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      content.scrollTo({
        top: Math.max(0, heading.offsetTop - 24),
        behavior: reduce ? 'auto' : 'smooth',
      });
    };
    outline.addEventListener('click', onClick, true);
    return () => outline.removeEventListener('click', onClick, true);
  }, [contentElement, outlineOpen]);

  useImperativeHandle(
    ref,
    () => ({
      load(content, dir) {
        const vditor = vditorRef.current;
        if (!vditor || !readyRef.current) return;
        loadingRef.current = true;
        try {
          vditor.vditor.lute.SetLinkBase('/notes/' + (dir ? dir + '/' : ''));
          vditor.setValue(content, true);
        } finally {
          loadingRef.current = false;
        }
        // 换了一篇文档，强制重建一次大纲
        outlineSignatureRef.current = '';
        renderOutline();
        keepRef.current = false;
        refreshFocus();
        onSelectionRef.current?.(0);
        tableRef.current = null;
        cellRef.current = null;
        setTableTools(null);
      },
      getValue() {
        return vditorRef.current?.getValue() ?? '';
      },
      isComposing() {
        return vditorRef.current?.vditor.ir?.composingLock === true;
      },
      setTheme(name) {
        applyTheme(name);
      },
      getScroll() {
        return contentElement()?.scrollTop ?? 0;
      },
      setScroll(top) {
        const content = contentElement();
        if (!content) return;
        // 等内容完成排版后再定位，否则滚动高度还没更新
        window.requestAnimationFrame(() => {
          content.scrollTop = top;
        });
      },
    }),
    [applyTheme, contentElement, refreshFocus, renderOutline],
  );

  return (
    <>
      <div className="editor-host" ref={hostRef} />
      {tableTools ? (
        <div
          className="table-tools"
          role="toolbar"
          aria-label="表格操作"
          style={{ top: tableTools.top, left: tableTools.left }}
          onMouseDown={(event) => event.preventDefault()}
        >
          <button type="button" title="在上方插入一行" onClick={() => applyTableAction('row-above')}>
            上方加行
          </button>
          <button type="button" title="在下方插入一行" onClick={() => applyTableAction('row-below')}>
            下方加行
          </button>
          <button type="button" title="在左侧插入一列" onClick={() => applyTableAction('col-left')}>
            左侧加列
          </button>
          <button type="button" title="在右侧插入一列" onClick={() => applyTableAction('col-right')}>
            右侧加列
          </button>
          <span className="table-tools-sep" />
          <button type="button" title="删除当前行" onClick={() => applyTableAction('row-delete')}>
            删行
          </button>
          <button type="button" title="删除当前列" onClick={() => applyTableAction('col-delete')}>
            删列
          </button>
          <button
            type="button"
            className="table-tools-danger"
            title="删除整张表"
            onClick={() => applyTableAction('table-delete')}
          >
            删表
          </button>
        </div>
      ) : null}
    </>
  );
});
