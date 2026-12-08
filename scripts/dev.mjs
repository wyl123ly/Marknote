import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Windows 下直接 spawn .cmd 会被 Node 拒绝，统一走 shell
const commands = ['npx tsx watch server/index.ts', 'npx vite'];
const children = commands.map((command) =>
  spawn(command, { cwd: root, stdio: 'inherit', shell: true }),
);

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) child.kill();
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
for (const child of children) {
  child.on('exit', (code) => shutdown(code ?? 0));
}
