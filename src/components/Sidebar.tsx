import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, MouseEvent } from 'react';
import {
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { TreeNode } from '../api';
import { IconButton } from './IconButton';

export type EntryType = 'file' | 'dir';

type Props = {
  nodes: TreeNode[];
  activePath: string | null;
  onOpen: (path: string) => void;
  onOpenExternal: () => void;
  /** 新建并返回新建项的路径，失败返回 null */
  onCreate: (parent: string, type: EntryType) => Promise<string | null>;
  onRename: (from: string, to: string) => Promise<boolean>;
  onMove: (from: string, toDir: string) => Promise<boolean>;
  onRemove: (path: string) => Promise<boolean>;
  onRefresh: () => void;
};

type MenuState = { x: number; y: number; path: string; type: EntryType };

function baseOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? path : path.slice(index + 1);
}

function dirOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

/** 文件栏：目录树、新建、重命名、拖拽移动、右键菜单与删除确认 */
export function Sidebar({
  nodes,
  activePath,
  onOpen,
  onOpenExternal,
  onCreate,
  onRename,
  onMove,
  onRemove,
  onRefresh,
}: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const dragPathRef = useRef<string | null>(null);
  const committedRef = useRef<string | null>(null);
  const initializedRef = useRef(false);

  // 首次拿到文件树时展开顶层目录
  useEffect(() => {
    if (initializedRef.current || nodes.length === 0) return;
    initializedRef.current = true;
    const next: Record<string, boolean> = {};
    for (const node of nodes) {
      if (node.type === 'dir') next[node.path] = true;
    }
    setExpanded(next);
  }, [nodes]);

  // 点击别处或按 Esc 关闭右键菜单
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menu]);

  // 删除确认框按 Esc 取消
  useEffect(() => {
    if (!confirmRemove) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setConfirmRemove(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmRemove]);

  const startRename = useCallback((path: string) => {
    committedRef.current = null;
    setMenu(null);
    setRenaming(path);
    setRenameValue(baseOf(path));
  }, []);

  const commitRename = useCallback(() => {
    if (!renaming || committedRef.current === renaming) return;
    const name = renameValue.trim();
    if (name === '' || name === baseOf(renaming)) {
      setRenaming(null);
      return;
    }
    committedRef.current = renaming;
    const from = renaming;
    const dir = dirOf(from);
    void onRename(from, dir ? dir + '/' + name : name).finally(() => setRenaming(null));
  }, [onRename, renameValue, renaming]);

  const createAt = useCallback(
    async (parent: string, type: EntryType) => {
      setMenu(null);
      const created = await onCreate(parent, type);
      if (!created) return;
      if (parent) setExpanded((prev) => ({ ...prev, [parent]: true }));
      startRename(created);
    },
    [onCreate, startRename],
  );

  const openMenu = (event: MouseEvent, node: TreeNode) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({
      x: Math.min(event.clientX, window.innerWidth - 180),
      y: Math.min(event.clientY, window.innerHeight - 150),
      path: node.path,
      type: node.type,
    });
  };

  const startDrag = (event: DragEvent, path: string) => {
    dragPathRef.current = path;
    event.dataTransfer.setData('text/plain', path);
    event.dataTransfer.effectAllowed = 'move';
  };

  const endDrag = () => {
    dragPathRef.current = null;
    setDragOver(null);
  };

  const overFolder = (event: DragEvent, dirPath: string) => {
    if (!dragPathRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    setDragOver(dirPath);
  };

  const dropOnFolder = (event: DragEvent, dirPath: string) => {
    event.preventDefault();
    event.stopPropagation();
    const from = dragPathRef.current ?? event.dataTransfer.getData('text/plain');
    endDrag();
    if (!from || from === dirPath || dirPath.startsWith(from + '/')) return;
    void onMove(from, dirPath);
  };

  const renderItem = (node: TreeNode, depth: number) => {
    const isDir = node.type === 'dir';
    const isOpen = isDir && expanded[node.path] === true;
    const indent = 8 + depth * 14;
    return (
      <li key={node.path}>
        {renaming === node.path ? (
          <input
            className="tree-rename"
            style={{ marginLeft: indent }}
            value={renameValue}
            autoFocus
            onChange={(event) => setRenameValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitRename();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setRenaming(null);
              }
            }}
            onBlur={commitRename}
          />
        ) : (
          <button
            type="button"
            className={
              'tree-item' +
              (node.path === activePath ? ' active' : '') +
              (dragOver === node.path ? ' drag-over' : '')
            }
            style={{ paddingLeft: indent }}
            title={node.path}
            draggable
            aria-expanded={isDir ? isOpen : undefined}
            onClick={() => {
              if (isDir) {
                setExpanded((prev) => ({ ...prev, [node.path]: !isOpen }));
              } else {
                onOpen(node.path);
              }
            }}
            onContextMenu={(event) => openMenu(event, node)}
            onDragStart={(event) => startDrag(event, node.path)}
            onDragEnd={endDrag}
            onDragOver={isDir ? (event) => overFolder(event, node.path) : undefined}
            onDrop={isDir ? (event) => dropOnFolder(event, node.path) : undefined}
          >
            <ChevronRight
              size={13}
              strokeWidth={2}
              className={
                'tree-caret' + (isDir ? '' : ' tree-caret--leaf') + (isOpen ? ' tree-caret--open' : '')
              }
            />
            {isDir ? (
              isOpen ? (
                <FolderOpen size={15} strokeWidth={1.75} className="tree-icon" />
              ) : (
                <Folder size={15} strokeWidth={1.75} className="tree-icon" />
              )
            ) : (
              <FileText size={15} strokeWidth={1.75} className="tree-icon tree-icon--file" />
            )}
            <span className="tree-label">{node.name}</span>
          </button>
        )}
        {isDir && isOpen && node.children ? (
          <ul>{node.children.map((child) => renderItem(child, depth + 1))}</ul>
        ) : null}
      </li>
    );
  };

  return (
    <aside className="sidebar">
      <div className="panel-head">
        <span className="panel-title">文件</span>
        <span className="panel-actions">
          <IconButton
            icon={<FolderOpen size={15} strokeWidth={1.75} />}
            title="打开 .md 文件"
            onClick={onOpenExternal}
          />
          <IconButton
            icon={<FilePlus size={15} strokeWidth={1.75} />}
            title="新建文件"
            onClick={() => void createAt('', 'file')}
          />
          <IconButton
            icon={<FolderPlus size={15} strokeWidth={1.75} />}
            title="新建文件夹"
            onClick={() => void createAt('', 'dir')}
          />
          <IconButton
            icon={<RefreshCw size={15} strokeWidth={1.75} />}
            title="刷新"
            onClick={onRefresh}
          />
        </span>
      </div>

      <div
        className={'tree' + (dragOver === '' ? ' drag-over-root' : '')}
        onDragOver={(event) => overFolder(event, '')}
        onDrop={(event) => dropOnFolder(event, '')}
      >
        {nodes.length === 0 ? (
          <p className="tree-empty">笔记目录为空，点上方的图标新建一篇</p>
        ) : (
          <ul>{nodes.map((node) => renderItem(node, 0))}</ul>
        )}
      </div>

      {menu ? (
        <div className="context-menu menu-panel" style={{ left: menu.x, top: menu.y }} role="menu">
          {menu.type === 'dir' ? (
            <>
              <button type="button" className="menu-item" onClick={() => void createAt(menu.path, 'file')}>
                <span className="menu-item-icon">
                  <FilePlus size={14} strokeWidth={1.75} />
                </span>
                <span className="menu-item-label">新建文件</span>
              </button>
              <button type="button" className="menu-item" onClick={() => void createAt(menu.path, 'dir')}>
                <span className="menu-item-icon">
                  <FolderPlus size={14} strokeWidth={1.75} />
                </span>
                <span className="menu-item-label">新建文件夹</span>
              </button>
              <div className="menu-separator" role="separator" />
            </>
          ) : null}
          <button type="button" className="menu-item" onClick={() => startRename(menu.path)}>
            <span className="menu-item-icon">
              <Pencil size={14} strokeWidth={1.75} />
            </span>
            <span className="menu-item-label">重命名</span>
          </button>
          <button
            type="button"
            className="menu-item menu-item--danger"
            onClick={() => {
              setMenu(null);
              setConfirmRemove(menu.path);
            }}
          >
            <span className="menu-item-icon">
              <Trash2 size={14} strokeWidth={1.75} />
            </span>
            <span className="menu-item-label">删除</span>
          </button>
        </div>
      ) : null}

      {confirmRemove ? (
        <div className="modal-backdrop" onClick={() => setConfirmRemove(null)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <p className="modal-title">删除「{baseOf(confirmRemove)}」？</p>
            <p className="modal-hint">会移入笔记目录下的 .trash，可以从磁盘恢复。</p>
            <div className="modal-actions">
              <button
                type="button"
                className="text-btn"
                autoFocus
                onClick={() => setConfirmRemove(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="text-btn text-btn--danger"
                onClick={() => {
                  const path = confirmRemove;
                  setConfirmRemove(null);
                  void onRemove(path);
                }}
              >
                删除
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </aside>
  );
}
