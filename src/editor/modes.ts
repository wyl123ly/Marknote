/** 从节点向上找到正文里的顶层块；节点不在正文里时返回 null */
function blockOf(root: HTMLElement, node: Node | null): HTMLElement | null {
  if (!node || !root.contains(node)) return null;
  let block: HTMLElement | null =
    node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement;
  while (block && block.parentElement && block.parentElement !== root) {
    block = block.parentElement;
  }
  return block && block.parentElement === root ? block : null;
}

/** 块内所有文字的矩形，每个矩形对应一行 */
function textRects(block: HTMLElement): DOMRect[] {
  const rects: DOMRect[] = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width > 0 && rect.height > 0) rects.push(rect);
    }
    node = walker.nextNode();
  }
  return rects;
}

/**
 * 这次按下鼠标是否落在空白处：页面背景、侧栏、顶栏，以及段落或标题里没有文字的地方
 * （例如一行文字右侧的空白）。只有点在文字上才算点进正文。
 */
export function isBackgroundPress(
  root: HTMLElement,
  x: number,
  y: number,
  target: Node | null,
): boolean {
  const block = blockOf(root, target);
  if (!block) return true;
  const rects = textRects(block);
  // 块里只有图片、分割线这类没有文字的内容时，按点进正文处理
  if (rects.length === 0) return false;
  // 行与行之间的缝隙也算在相邻行上，避免点在两行之间时被当成空白
  let left = Infinity;
  let right = -Infinity;
  let nearest = Infinity;
  let nearestLeft = 0;
  let nearestRight = 0;
  for (const rect of rects) {
    const pad = rect.height * 0.4;
    if (y >= rect.top - pad && y <= rect.bottom + pad) {
      left = Math.min(left, rect.left);
      right = Math.max(right, rect.right);
    }
    const distance = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
    if (distance < nearest) {
      nearest = distance;
      nearestLeft = rect.left;
      nearestRight = rect.right;
    }
  }
  // 落在所有行的上下留白里：退回垂直方向最近的一行
  if (left === Infinity) {
    left = nearestLeft;
    right = nearestRight;
  }
  return x < left - 1 || x > right + 1;
}

/**
 * 专注模式：只点亮光标所在的顶层块，其余段落柔和压暗。
 * 光标不在正文里时整页保持原样；keep 为真表示这次变化来自点击空白处，同样保持原样，
 * 这样点击页面背景不会让任何一段突然变亮或变暗。
 */
export function applyFocusBlock(
  inner: IVditor,
  host: HTMLElement,
  enabled: boolean,
  keep = false,
): void {
  if (keep) return;
  // 关闭时如果没有可清理的标记就直接返回，输入时不必每次都遍历整篇
  if (!enabled && !host.classList.contains('mn-focus')) return;
  host
    .querySelectorAll('.mn-focus-block')
    .forEach((el) => el.classList.remove('mn-focus-block'));
  const root = inner[inner.currentMode]?.element;
  const block =
    enabled && root ? blockOf(root, window.getSelection()?.anchorNode ?? null) : null;
  host.classList.toggle('mn-focus', block !== null);
  if (block) block.classList.add('mn-focus-block');
}
