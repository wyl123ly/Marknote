import { formatTime } from '../lib/text';
import type { SaveState } from '../types';

type Props = {
  root: string;
  notice: string | null;
  error: string | null;
  wordCount: number;
  selectedChars: number;
  saveState: SaveState;
  lastSavedAt: number | null;
};

/** 按每分钟 300 字估算阅读时长 */
function readingTime(wordCount: number): string {
  if (wordCount <= 0) return '';
  const minutes = Math.max(1, Math.round(wordCount / 300));
  return '约 ' + minutes + ' 分钟';
}

const STATUS_TEXT: Record<SaveState, string> = {
  idle: '就绪',
  dirty: '未保存',
  saving: '保存中…',
  saved: '已保存',
  error: '保存失败',
};

/** 极简状态栏：左侧路径与提示，右侧字数与保存状态 */
export function StatusBar({
  root,
  notice,
  error,
  wordCount,
  selectedChars,
  saveState,
  lastSavedAt,
}: Props) {
  const status =
    saveState === 'saved' && lastSavedAt
      ? STATUS_TEXT.saved + ' ' + formatTime(lastSavedAt)
      : STATUS_TEXT[saveState];
  return (
    <footer className="statusbar">
      <span className="statusbar-root" title="笔记根目录">
        {root}
      </span>
      {error ? <span className="statusbar-error">{error}</span> : null}
      {notice ? <span className="statusbar-notice">{notice}</span> : null}
      <span className="statusbar-spacer" />
      {selectedChars > 0 ? (
        <span className="statusbar-sel">已选 {selectedChars} 字</span>
      ) : null}
      <span className="statusbar-words">{wordCount} 字</span>
      <span className="statusbar-read">{readingTime(wordCount)}</span>
      <span className={'statusbar-state statusbar-state--' + saveState}>{status}</span>
    </footer>
  );
}
