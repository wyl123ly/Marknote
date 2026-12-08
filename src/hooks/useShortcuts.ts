import { useEffect, useRef } from 'react';

type Handlers = Record<string, () => void>;

/**
 * 全局快捷键。键名格式：mod 表示 Ctrl 或 Cmd，例如 mod+s、mod+/、F8。
 * 不带修饰键的字母不会注册，避免影响正常输入。
 */
export function useShortcuts(handlers: Handlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const parts: string[] = [];
      if (event.ctrlKey || event.metaKey) parts.push('mod');
      if (event.altKey) parts.push('alt');
      if (event.shiftKey) parts.push('shift');
      parts.push(event.key.length === 1 ? event.key.toLowerCase() : event.key);
      const handler = ref.current[parts.join('+')];
      if (!handler) return;
      event.preventDefault();
      handler();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
