import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { TreeNode } from '../api';

const REFRESH_DELAY = 300;

/** 文件树：立即刷新与防抖刷新（外部修改事件会连续到来） */
export function useTree(reportError: (message: string) => void) {
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [root, setRoot] = useState('');
  const timerRef = useRef<number | null>(null);

  const refresh = useCallback(async (): Promise<TreeNode[] | null> => {
    try {
      const { root: notesRoot, tree: nodes } = await api.tree();
      setRoot(notesRoot);
      setTree(nodes);
      return nodes;
    } catch (err) {
      reportError(err instanceof Error ? err.message : '读取文件树失败');
      return null;
    }
  }, [reportError]);

  const scheduleRefresh = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void refresh();
    }, REFRESH_DELAY);
  }, [refresh]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  return { tree, root, refresh, scheduleRefresh };
}
