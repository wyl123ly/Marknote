import {
  BookOpen,
  FileCode,
  FileText,
  FileType,
  ListTree,
  Moon,
  MoreHorizontal,
  Newspaper,
  PanelLeft,
  Sun,
  Target,
} from 'lucide-react';
import type { ExportFormat, ThemeName } from '../types';
import { Dropdown, DropdownItem, DropdownLabel, DropdownSeparator } from './Dropdown';
import { IconButton } from './IconButton';

type Props = {
  title: string;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onReadonly: () => void;
  focusMode: boolean;
  onToggleFocus: () => void;
  outlineOpen: boolean;
  onToggleOutline: () => void;
  theme: ThemeName;
  onTheme: (theme: ThemeName) => void;
  exporting: boolean;
  onExport: (format: ExportFormat) => void;
};

const THEME_ICON: Record<ThemeName, typeof Sun> = {
  light: Sun,
  dark: Moon,
  newsprint: Newspaper,
};

/** 极简标题栏：左侧文件栏开关，中间文档名，右侧专注、主题和更多菜单 */
export function TitleBar({
  title,
  sidebarOpen,
  onToggleSidebar,
  onReadonly,
  focusMode,
  onToggleFocus,
  outlineOpen,
  onToggleOutline,
  theme,
  onTheme,
  exporting,
  onExport,
}: Props) {
  const ThemeIcon = THEME_ICON[theme];
  return (
    <header className="titlebar">
      <div className="titlebar-side">
        <IconButton
          icon={<PanelLeft size={17} strokeWidth={1.75} />}
          title="文件栏（Ctrl+\）"
          active={sidebarOpen}
          onClick={onToggleSidebar}
        />
      </div>

      <div className="titlebar-title" title={title}>
        {title || 'MarkNote'}
      </div>

      <div className="titlebar-side titlebar-side--end">
        <IconButton
          icon={<BookOpen size={17} strokeWidth={1.75} />}
          title="只读模式（在新窗口打开）"
          onClick={onReadonly}
        />
        <IconButton
          icon={<Target size={17} strokeWidth={1.75} />}
          title="专注模式（F8）"
          active={focusMode}
          onClick={onToggleFocus}
        />
        <Dropdown label={<ThemeIcon size={17} strokeWidth={1.75} />} title="主题">
          <DropdownLabel>主题</DropdownLabel>
          <DropdownItem label="浅色" checked={theme === 'light'} onSelect={() => onTheme('light')} />
          <DropdownItem label="深色" checked={theme === 'dark'} onSelect={() => onTheme('dark')} />
          <DropdownItem
            label="Newsprint"
            checked={theme === 'newsprint'}
            onSelect={() => onTheme('newsprint')}
          />
        </Dropdown>
        <Dropdown label={<MoreHorizontal size={17} strokeWidth={1.75} />} title="更多">
          <DropdownItem
            icon={<ListTree size={15} strokeWidth={1.75} />}
            label="大纲"
            shortcut="Ctrl+Shift+O"
            checked={outlineOpen}
            keepOpen
            onSelect={onToggleOutline}
          />
          <DropdownSeparator />
          <DropdownLabel>导出</DropdownLabel>
          <DropdownItem
            icon={<FileCode size={15} strokeWidth={1.75} />}
            label="HTML（自包含）"
            disabled={exporting}
            onSelect={() => onExport('html')}
          />
          <DropdownItem
            icon={<FileText size={15} strokeWidth={1.75} />}
            label="PDF"
            disabled={exporting}
            onSelect={() => onExport('pdf')}
          />
          <DropdownItem
            icon={<FileType size={15} strokeWidth={1.75} />}
            label="Word（DOCX）"
            disabled={exporting}
            onSelect={() => onExport('docx')}
          />
        </Dropdown>
      </div>
    </header>
  );
}
