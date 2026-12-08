import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 桌面版会把服务端打包成 CommonJS，那时没有 import.meta，改用 __filename
const currentDir =
  typeof __filename === 'string'
    ? path.dirname(__filename)
    : path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(currentDir, '..');
export const NOTES_ROOT = path.resolve(ROOT, process.env.NOTES_ROOT ?? 'notes');

export const MD_EXT = new Set(['.md', '.markdown', '.mdown']);
export const IGNORED_DIRS = new Set(['node_modules', '.git']);
export const TRASH_DIR = '.trash';

export const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export type TreeNode = {
  name: string;
  path: string;
  type: 'dir' | 'file';
  children?: TreeNode[];
};

export type EntryType = 'file' | 'dir';

export function requireRel(rel: unknown): string {
  if (typeof rel !== 'string' || rel.trim() === '') {
    throw new HttpError(400, '缺少 path 参数');
  }
  return rel;
}

/** 把相对路径解析到笔记根目录内，拒绝任何越界访问 */
export function resolveInNotes(rel: string): string {
  if (rel.includes('\0')) {
    throw new HttpError(400, '非法路径');
  }
  const abs = path.resolve(NOTES_ROOT, ...rel.split('/'));
  const rootWithSep = NOTES_ROOT.endsWith(path.sep) ? NOTES_ROOT : NOTES_ROOT + path.sep;
  if (abs !== NOTES_ROOT && !abs.startsWith(rootWithSep)) {
    throw new HttpError(403, '路径越出笔记根目录');
  }
  return abs;
}

export function joinRel(parent: string, name: string): string {
  return parent ? parent + '/' + name : name;
}

const ILLEGAL_NAME = /[\\/:*?"<>|\u0000-\u001f]/;

export function assertSafeName(name: unknown): string {
  if (typeof name !== 'string') {
    throw new HttpError(400, '缺少名称');
  }
  const trimmed = name.trim();
  if (trimmed === '') {
    throw new HttpError(400, '名称不能为空');
  }
  if (trimmed.length > 200) {
    throw new HttpError(400, '名称过长');
  }
  if (ILLEGAL_NAME.test(trimmed) || trimmed.endsWith('.')) {
    throw new HttpError(400, '名称包含非法字符');
  }
  if (trimmed.startsWith('.')) {
    throw new HttpError(400, '名称不能以点开头');
  }
  return trimmed;
}

export function toHttpError(err: unknown, fallback: string): HttpError {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  if (code === 'EEXIST') return new HttpError(409, '同名文件或目录已存在');
  if (code === 'ENOENT') return new HttpError(404, '路径不存在');
  if (code === 'ENOTEMPTY') return new HttpError(409, '目录非空');
  if (code === 'EACCES' || code === 'EPERM') return new HttpError(403, '没有权限');
  if (code === 'ENAMETOOLONG') return new HttpError(400, '名称过长');
  return new HttpError(500, fallback);
}

export function dirOf(rel: string): string {
  const index = rel.lastIndexOf('/');
  return index === -1 ? '' : rel.slice(0, index);
}
