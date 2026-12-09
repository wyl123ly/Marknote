import type { RefObject } from 'react';
import type { Conflict, ThemeName } from '../types';
import { Editor } from './Editor';
import type { EditorHandle } from './Editor';

type Props = {
  editorRef: RefObject<EditorHandle | null>;
  outlineRef: RefObject<HTMLDivElement | null>;
  outlineOpen: boolean;
  theme: ThemeName;
  focusMode: boolean;
  onInput: (value: string) => void;
  onEdit: () => void;
  onReady: () => void;
  hasDocument: boolean;
  conflict: Conflict | null;
  onLoadDisk: () => void;
  onKeepMine: () => void;
  onScroll?: (top: number) => void;
  onSelection?: (chars: number) => void;
  docPath: string | null;
  onError?: (message: string) => void;
};

/** 中间栏：冲突提示和编辑区 */
export function EditorPane({
  editorRef,
  outlineRef,
  outlineOpen,
  theme,
  focusMode,
  onInput,
  onEdit,
  onReady,
  hasDocument,
  conflict,
  onLoadDisk,
  onKeepMine,
  onScroll,
  onSelection,
  docPath,
  onError,
}: Props) {
  return (
    <main className="editor-pane">
      {conflict ? (
        <div className="conflict-bar" role="alert">
          <span>磁盘上的「{conflict.path}」已被外部修改，而编辑器里有未保存的修改。</span>
          <button type="button" className="text-btn" onClick={onLoadDisk}>
            载入磁盘版本
          </button>
          <button type="button" className="text-btn text-btn--primary" onClick={onKeepMine}>
            保留我的修改
          </button>
        </div>
      ) : null}
      <div className="editor-body">
        <Editor
          ref={editorRef}
          outlineRef={outlineRef}
          outlineOpen={outlineOpen}
          theme={theme}
          focusMode={focusMode}
          onInput={onInput}
          onEdit={onEdit}
          onReady={onReady}
          onScroll={onScroll}
          onSelection={onSelection}
          docPath={docPath}
          onError={onError}
        />
        {!hasDocument ? (
          <div className="editor-empty">
            <p>从左侧选择一篇文档，或新建一篇开始写作</p>
          </div>
        ) : null}
      </div>
    </main>
  );
}
