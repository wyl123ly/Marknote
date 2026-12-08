export function dirOf(filePath: string): string {
  const index = filePath.lastIndexOf('/');
  return index === -1 ? '' : filePath.slice(0, index);
}

export function baseOf(filePath: string): string {
  const index = filePath.lastIndexOf('/');
  return index === -1 ? filePath : filePath.slice(index + 1);
}

/** 去掉扩展名的文件名，用于标题栏 */
export function titleOf(filePath: string): string {
  return baseOf(filePath).replace(/\.md$/i, '');
}

/** 中日韩字符逐字计数，其余按单词计数 */
export function countWords(text: string): number {
  const cjk = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff]/g;
  const cjkCount = (text.match(cjk) ?? []).length;
  const latin = text.replace(cjk, ' ').match(/[A-Za-z0-9_]+/g);
  return cjkCount + (latin ? latin.length : 0);
}

export function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('zh-CN', { hour12: false });
}
