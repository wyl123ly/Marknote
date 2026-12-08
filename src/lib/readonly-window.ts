import { desktopApi } from './desktop';

export type ReadonlyTarget = { path?: string; ext?: string };

/** 新开一个只读窗口；返回 false 表示被浏览器拦截了 */
export function openReadonlyWindow(target: ReadonlyTarget): boolean {
  const desktop = desktopApi();
  if (desktop?.openReadonly) {
    void desktop.openReadonly(target);
    return true;
  }
  const query = new URLSearchParams({ readonly: '1' });
  if (target.path) query.set('path', target.path);
  if (target.ext) query.set('ext', target.ext);
  // 不加 noopener：新窗口需要拿到 sessionStorage 的副本
  const win = window.open('/?' + query.toString(), '_blank', 'popup=yes,width=920,height=760');
  return win !== null;
}
