import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { Check } from 'lucide-react';

const CloseContext = createContext<(restoreFocus?: boolean) => void>(() => undefined);

type DropdownProps = {
  label: ReactNode;
  title: string;
  active?: boolean;
  children: ReactNode;
};

/** 顶栏下拉菜单：点击外部或按 Esc 关闭，方向键在菜单项之间移动 */
export function Dropdown({ label, title, active, children }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback((restoreFocus?: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const items = useCallback((): HTMLButtonElement[] => {
    const panel = rootRef.current?.querySelector('.menu-panel');
    return panel
      ? Array.from(panel.querySelectorAll<HTMLButtonElement>('.menu-item:not(:disabled)'))
      : [];
  }, []);

  const focusItem = useCallback(
    (index: number) => {
      const list = items();
      if (list.length === 0) return;
      const target = index < 0 ? list[list.length - 1] : list[index % list.length];
      target?.focus();
    },
    [items],
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      close(true);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [close, open]);

  /** 菜单未打开时按上下键会打开并聚焦首项或末项；打开后方向键、Home、End 在菜单项之间移动 */
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const key = event.key;
    if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return;
    event.preventDefault();
    if (!open) {
      if (key === 'Home' || key === 'End') return;
      setOpen(true);
      window.setTimeout(() => focusItem(key === 'ArrowDown' ? 0 : -1), 0);
      return;
    }
    const list = items();
    if (list.length === 0) return;
    const current = list.indexOf(document.activeElement as HTMLButtonElement);
    let next = 0;
    if (key === 'Home') next = 0;
    else if (key === 'End') next = list.length - 1;
    else if (key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % list.length;
    else next = current <= 0 ? list.length - 1 : current - 1;
    list[next]?.focus();
  };

  return (
    <div className="dropdown" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className={'icon-btn' + (active ? ' active' : '')}
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {label}
      </button>
      {open ? (
        <div className="menu-panel" role="menu">
          <CloseContext.Provider value={close}>{children}</CloseContext.Provider>
        </div>
      ) : null}
    </div>
  );
}

type ItemProps = {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  /** 传入后显示为勾选项 */
  checked?: boolean;
  disabled?: boolean;
  /** 勾选项保持菜单打开，方便连续切换 */
  keepOpen?: boolean;
  onSelect?: () => void;
};

export function DropdownItem({
  label,
  icon,
  shortcut,
  checked,
  disabled,
  keepOpen,
  onSelect,
}: ItemProps) {
  const close = useContext(CloseContext);
  const mark =
    checked === undefined ? (
      icon ? <span className="menu-item-icon">{icon}</span> : null
    ) : (
      <span className="menu-item-icon">
        <Check size={14} strokeWidth={2} className={checked ? '' : 'menu-item-icon--hidden'} />
      </span>
    );
  return (
    <button
      type="button"
      role="menuitem"
      className="menu-item"
      disabled={disabled}
      aria-checked={checked}
      onClick={() => {
        onSelect?.();
        if (!keepOpen) close(true);
      }}
    >
      {mark}
      <span className="menu-item-label">{label}</span>
      {shortcut ? <span className="menu-item-shortcut">{shortcut}</span> : null}
    </button>
  );
}

export function DropdownSeparator() {
  return <div className="menu-separator" role="separator" />;
}

export function DropdownLabel({ children }: { children: ReactNode }) {
  return <div className="menu-label">{children}</div>;
}
