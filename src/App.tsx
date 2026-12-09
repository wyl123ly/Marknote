import { useCallback, useEffect, useRef } from 'react';
import type { EditorHandle } from './components/Editor';
import { EditorPane } from './components/EditorPane';
import { OutlinePanel } from './components/OutlinePanel';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { TitleBar } from './components/TitleBar';
import { useDocument } from './hooks/useDocument';
import { useExport } from './hooks/useExport';
import { usePreferences } from './hooks/usePreferences';
import { useShortcuts } from './hooks/useShortcuts';
import { collectDropped, openDropped, pickExternalFile } from './lib/external';
import { openReadonlyWindow } from './lib/readonly-window';
import { titleOf } from './lib/text';

export default function App() {
  const { prefs, update, toggle } = usePreferences();
  const editorRef = useRef<EditorHandle>(null);
  const outlineRef = useRef<HTMLDivElement>(null);

  const doc = useDocument({ editorRef });

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    editorRef.current?.setTheme(prefs.theme);
    // 桌面版：让系统的窗口控制按钮跟着主题换色
    const desktop = (window as unknown as { marknoteDesktop?: { setTheme?: (theme: string) => void } })
      .marknoteDesktop;
    desktop?.setTheme?.(prefs.theme);
  }, [prefs.theme]);

  const { exporting, exportDocument } = useExport({
    activePath: doc.activePath,
    theme: prefs.theme,
    flush: doc.flush,
    onError: doc.setError,
    onNotice: doc.setNotice,
  });

  useShortcuts({
    'mod+s': () => void doc.save(),
    'mod+\\': () => toggle('sidebarOpen'),
    'mod+shift+o': () => toggle('outlineOpen'),
    F8: () => toggle('focusMode'),
  });

  // 只读模式：把当前文档放进一个新窗口，先把没落盘的修改写回磁盘
  const openReadonly = useCallback(async () => {
    if (!doc.activePath) {
      doc.setNotice('没有打开的文档');
      return;
    }
    await doc.flush();
    if (!openReadonlyWindow({ path: doc.activePath })) {
      doc.setNotice('浏览器拦截了新窗口，请允许弹出窗口后重试');
    }
  }, [doc]);

  // 打开外部的 .md 文件：默认只读，在新窗口里
  const openExternal = useCallback(async () => {
    try {
      const ref = await pickExternalFile();
      if (!ref) return;
      if (!openReadonlyWindow({ ext: ref.id })) {
        doc.setNotice('浏览器拦截了新窗口，请允许弹出窗口后重试');
      }
    } catch (err) {
      doc.setError(err instanceof Error ? err.message : '打开文件失败');
    }
  }, [doc]);

  // 把 .md 文件拖进窗口：在只读窗口里打开；图片仍然交给编辑器
  useEffect(() => {
    const hasFiles = (transfer: DataTransfer | null) =>
      !!transfer && Array.from(transfer.types).includes('Files');
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      const transfer = event.dataTransfer;
      if (!transfer || !hasFiles(transfer)) return;
      // 必须在事件里同步取出文件，事件结束后 DataTransfer 就不读了
      const sources = collectDropped(transfer);
      if (sources.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      void (async () => {
        try {
          const refs = await openDropped(sources);
          for (const ref of refs) {
            if (!openReadonlyWindow({ ext: ref.id })) {
              doc.setNotice('浏览器拦截了新窗口，请允许弹出窗口后重试');
              break;
            }
          }
        } catch (err) {
          doc.setError(err instanceof Error ? err.message : '打开文件失败');
        }
      })();
    };
    window.addEventListener('dragover', onDragOver, true);
    window.addEventListener('drop', onDrop, true);
    return () => {
      window.removeEventListener('dragover', onDragOver, true);
      window.removeEventListener('drop', onDrop, true);
    };
  }, [doc]);

  const mainClass = [
    'main',
    prefs.sidebarOpen ? '' : 'no-sidebar',
    prefs.outlineOpen ? '' : 'no-outline',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="app">
      <TitleBar
        title={doc.activePath ? titleOf(doc.activePath) : ''}
        sidebarOpen={prefs.sidebarOpen}
        onToggleSidebar={() => toggle('sidebarOpen')}
        onReadonly={() => void openReadonly()}
        focusMode={prefs.focusMode}
        onToggleFocus={() => toggle('focusMode')}
        outlineOpen={prefs.outlineOpen}
        onToggleOutline={() => toggle('outlineOpen')}
        theme={prefs.theme}
        onTheme={(theme) => update({ theme })}
        exporting={exporting}
        onExport={(format) => void exportDocument(format)}
      />

      <div className={mainClass}>
        {prefs.sidebarOpen ? (
          <Sidebar
            nodes={doc.tree}
            activePath={doc.activePath}
            onOpen={doc.openFile}
            onOpenExternal={() => void openExternal()}
            onCreate={doc.createEntry}
            onRename={doc.renameEntry}
            onMove={doc.moveEntry}
            onRemove={doc.removeEntry}
            onRefresh={() => void doc.refreshTree()}
          />
        ) : null}

        <EditorPane
          editorRef={editorRef}
          outlineRef={outlineRef}
          outlineOpen={prefs.outlineOpen}
          theme={prefs.theme}
          focusMode={prefs.focusMode}
          onInput={doc.handleInput}
          onEdit={doc.handleEdit}
          onReady={doc.handleEditorReady}
          onScroll={doc.handleScroll}
          onSelection={doc.setSelectedChars}
          docPath={doc.activePath}
          onError={doc.setError}
          hasDocument={doc.activePath !== null}
          conflict={doc.conflict}
          onLoadDisk={doc.loadDiskVersion}
          onKeepMine={doc.keepMine}
        />

        {prefs.outlineOpen ? <OutlinePanel ref={outlineRef} /> : null}
      </div>

      <StatusBar
        root={doc.root}
        notice={doc.notice}
        error={doc.error}
        wordCount={doc.wordCount}
        selectedChars={doc.selectedChars}
        saveState={doc.saveState}
        lastSavedAt={doc.lastSavedAt}
      />
    </div>
  );
}
