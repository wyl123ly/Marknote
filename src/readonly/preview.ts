import Vditor from 'vditor';
import { CODE_THEME, CONTENT_THEME } from '../types';
import type { ThemeName } from '../types';

const NO_HEADINGS = '<p class="outline-empty">此文档没有标题</p>';

/** 把 Markdown 渲染成只读的 HTML：复用 Vditor 的预览管线，与编辑器里的效果一致 */
export async function renderPreview(
  element: HTMLDivElement,
  markdown: string,
  theme: ThemeName,
  linkBase?: string,
): Promise<void> {
  await Vditor.preview(element, markdown, {
    cdn: '/vditor',
    lang: 'zh_CN',
    icon: 'ant',
    anchor: 0,
    mode: theme === 'dark' ? 'dark' : 'light',
    theme: { current: CONTENT_THEME[theme], path: '/themes' },
    hljs: { style: CODE_THEME[theme], lineNumber: false },
    markdown: { mark: true, sub: true, sup: true, ...(linkBase ? { linkBase } : {}) },
    math: { engine: 'KaTeX' },
  });
}

/** 外部链接在新窗口打开，不把只读窗口导航走 */
export function preparePreview(element: HTMLElement): void {
  element.querySelectorAll('a[href]').forEach((link) => {
    const href = link.getAttribute('href') ?? '';
    if (!/^https?:\/\//i.test(href)) return;
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener noreferrer');
  });
}

/** 主题样式挂在 .vditor-reset 上，标题用 em，所以改它的字号就能整体缩放 */
export function applyFontSize(root: HTMLElement | null, size: number): void {
  if (!root) return;
  const targets: HTMLElement[] = [];
  if (root.matches('.vditor-reset')) targets.push(root);
  root.querySelectorAll<HTMLElement>('.vditor-reset').forEach((item) => targets.push(item));
  for (const item of targets) item.style.fontSize = size + 'px';
}

/** 按标题层级生成大纲，结构与编辑器渲染出来的一致，可以共用样式 */
export function buildOutline(content: HTMLElement, target: HTMLElement): void {
  const headings = Array.from(content.querySelectorAll('h1,h2,h3,h4,h5,h6'));
  if (headings.length === 0) {
    target.innerHTML = NO_HEADINGS;
    return;
  }
  headings.forEach((heading, index) => {
    if (!heading.id) heading.id = 'mn-outline-' + index;
  });
  const root = document.createElement('ul');
  const stack: Array<{ level: number; list: HTMLUListElement }> = [{ level: 0, list: root }];
  for (const heading of headings) {
    const level = Number(heading.tagName.slice(1));
    while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
    const item = document.createElement('li');
    const row = document.createElement('span');
    row.setAttribute('data-target-id', heading.id);
    const text = document.createElement('span');
    text.textContent = heading.textContent ?? '';
    row.appendChild(text);
    item.appendChild(row);
    const children = document.createElement('ul');
    item.appendChild(children);
    stack[stack.length - 1].list.appendChild(item);
    stack.push({ level, list: children });
  }
  target.replaceChildren(root);
}

/** 大纲里高亮当前所在的章节：取滚动容器上沿以下最近的标题 */
export function updateActiveHeading(
  content: HTMLElement,
  scroller: HTMLElement,
  target: HTMLElement,
): void {
  const box = scroller.getBoundingClientRect();
  const threshold = box.top + Math.min(140, box.height * 0.3);
  const headings = Array.from(content.querySelectorAll('h1,h2,h3,h4,h5,h6'));
  let activeId: string | null = null;
  for (const heading of headings) {
    if (heading.getBoundingClientRect().top <= threshold) activeId = heading.id || null;
    else break;
  }
  const last = headings[headings.length - 1];
  if (last && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) {
    activeId = last.id || activeId;
  }
  target.querySelectorAll('span[data-target-id]').forEach((row) => {
    row.classList.toggle(
      'outline-active',
      activeId !== null && row.getAttribute('data-target-id') === activeId,
    );
  });
}
