import { forwardRef } from 'react';

/** 大纲面板：内容由编辑器渲染到 ref 指向的容器里 */
export const OutlinePanel = forwardRef<HTMLDivElement>(function OutlinePanel(_props, ref) {
  return (
    <aside className="outline">
      <div className="panel-head">
        <span className="panel-title">大纲</span>
      </div>
      <div className="outline-body" ref={ref} />
    </aside>
  );
});
