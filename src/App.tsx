import { useEffect, useRef } from 'react';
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
    F8: () => toggle('focusMode'),
  });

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
