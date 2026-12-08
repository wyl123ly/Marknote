import { useCallback, useState } from 'react';
import { baseOf } from '../lib/text';
import type { ExportFormat, ThemeName } from '../types';

type Args = {
  activePath: string | null;
  theme: ThemeName;
  /** 导出前把未落盘的修改写回磁盘 */
  flush: () => Promise<void>;
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
};

export function useExport({ activePath, theme, flush, onError, onNotice }: Args) {
  const [exporting, setExporting] = useState(false);

  const exportDocument = useCallback(
    async (format: ExportFormat) => {
      if (!activePath) {
        onError('请先打开一个文件');
        return;
      }
      setExporting(true);
      onNotice('正在导出…');
      try {
        await flush();
        const url =
          '/api/export?path=' + encodeURIComponent(activePath) + '&format=' + format + '&theme=' + theme;
        const response = await fetch(url);
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error ?? '导出失败');
        }
        const blob = await response.blob();
        const name = baseOf(activePath).replace(/\.md$/i, '') + '.' + format;
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(objectUrl);
        onNotice('已导出 ' + name);
        onError(null);
      } catch (err) {
        onNotice(null);
        onError(err instanceof Error ? err.message : '导出失败');
      } finally {
        setExporting(false);
      }
    },
    [activePath, flush, onError, onNotice, theme],
  );

  return { exporting, exportDocument };
}
