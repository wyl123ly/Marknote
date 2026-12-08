export type TreeNode = {
  name: string;
  path: string;
  type: 'dir' | 'file';
  children?: TreeNode[];
};

export type EntryType = 'file' | 'dir';

export type FilePayload = {
  path: string;
  content: string;
  mtime: number;
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    let message = '请求失败（' + response.status + '）';
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // 响应不是 JSON，保留默认文案
    }
    throw new ApiError(response.status, message);
  }
  return (await response.json()) as T;
}

function jsonBody(body: unknown): RequestInit {
  return {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export const api = {
  tree: () => request<{ root: string; tree: TreeNode[] }>('/api/tree'),
  readFile: (path: string) =>
    request<FilePayload>('/api/file?path=' + encodeURIComponent(path)),
  saveFile: (path: string, content: string) =>
    request<{ ok: boolean; mtime: number; bytes: number }>(
      '/api/file?path=' + encodeURIComponent(path),
      {
        method: 'PUT',
        headers: { 'Content-Type': 'text/markdown' },
        body: content,
      },
    ),
  createEntry: (parent: string, name: string, type: EntryType) =>
    request<{ ok: boolean; path: string; type: EntryType }>('/api/entry', {
      method: 'POST',
      ...jsonBody({ parent, name, type }),
    }),
  moveEntry: (from: string, to: string) =>
    request<{ ok: boolean; path: string }>('/api/entry', {
      method: 'PATCH',
      ...jsonBody({ from, to }),
    }),
  removeEntry: (path: string) =>
    request<{ ok: boolean; path: string; trash: string }>(
      '/api/entry?path=' + encodeURIComponent(path),
      { method: 'DELETE' },
    ),
};
