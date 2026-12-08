// 桌面版构建：把后端打包成单文件，再用 electron-builder 生成 Windows 安装包
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

await build({
  entryPoints: ['server/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: 'electron/server.cjs',
  logLevel: 'info',
});

// Node 不允许直接 spawn .cmd，所以用 shell 方式调用
const result = spawnSync('npx electron-builder --win --x64 --config electron-builder.yml', {
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    // 构建工具（NSIS 等）默认从 GitHub 下载，这里走国内镜像
    ELECTRON_BUILDER_BINARIES_MIRROR:
      process.env.ELECTRON_BUILDER_BINARIES_MIRROR ?? 'https://npmmirror.com/mirrors/electron-builder-binaries/',
    ELECTRON_MIRROR: process.env.ELECTRON_MIRROR ?? 'https://npmmirror.com/mirrors/electron/',
  },
});

if (result.error) {
  console.error('启动 electron-builder 失败：', result.error.message);
}
process.exit(result.status ?? 1);
