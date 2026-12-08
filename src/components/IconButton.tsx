import type { ReactNode } from 'react';

type Props = {
  icon: ReactNode;
  title: string;
  active?: boolean;
  onClick: () => void;
};

/** 顶栏与面板里的纯图标按钮 */
export function IconButton({ icon, title, active, onClick }: Props) {
  return (
    <button
      type="button"
      className={'icon-btn' + (active ? ' active' : '')}
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}
