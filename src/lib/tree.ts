import type { TreeNode } from '../api';

/** 首次启动优先打开 README，其次是根目录下的第一个文件，最后逐层往下找 */
export function firstFile(nodes: TreeNode[]): string | null {
  const readme = nodes.find((node) => node.type === 'file' && /^readme\.md$/i.test(node.name));
  if (readme) return readme.path;
  const topLevel = nodes.find((node) => node.type === 'file');
  if (topLevel) return topLevel.path;
  for (const node of nodes) {
    const nested = node.children ? firstFile(node.children) : null;
    if (nested) return nested;
  }
  return null;
}

export function contains(nodes: TreeNode[], path: string): boolean {
  return nodes.some((node) => node.path === path || (node.children ? contains(node.children, path) : false));
}
