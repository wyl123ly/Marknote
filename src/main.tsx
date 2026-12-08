import { createRoot } from 'react-dom/client';
import 'vditor/dist/index.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/panels.css';
import './styles/editor.css';
import './styles/readonly.css';
import App from './App';
import ReadonlyApp from './readonly/ReadonlyApp';

// 桌面版（Electron）里给根元素加个类：标题栏可拖动窗口，并给系统窗口按钮让位
if ((window as unknown as { marknoteDesktop?: { isDesktop?: boolean } }).marknoteDesktop?.isDesktop) {
  document.documentElement.classList.add('is-desktop');
}

// 不启用 StrictMode：Vditor 的异步初始化与双次挂载不兼容
const container = document.getElementById('root');
if (!container) {
  throw new Error('缺少 #root 容器');
}
// 只读窗口是同一个前端里的另一套界面：地址里带 readonly=1 就渲染它
const readonly = new URLSearchParams(window.location.search).get('readonly') === '1';
createRoot(container).render(readonly ? <ReadonlyApp /> : <App />);
