// 生成应用图标：build/icon.ico（多尺寸）、build/icon.png，以及网页用的 public/favicon.png
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const candidates = [
  process.env.MARKNOTE_BROWSER,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];
const executablePath = candidates.find((item) => item && existsSync(item));
if (!executablePath) throw new Error('未找到可用的 Chromium 内核浏览器');

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ['--disable-gpu'],
});

try {
  const page = await browser.newPage();
  const sizes = [...ICO_SIZES, 512, 1024];
  const images = await page.evaluate((list) => {
    // 蓝底圆角方块 + 白色 M + 一根文本光标
    const draw = (size) => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const s = size;

      const radius = s * 0.225;
      const background = ctx.createLinearGradient(0, 0, 0, s);
      background.addColorStop(0, '#4f8cf5');
      background.addColorStop(1, '#2f6fde');
      ctx.fillStyle = background;
      ctx.beginPath();
      ctx.moveTo(radius, 0);
      ctx.arcTo(s, 0, s, s, radius);
      ctx.arcTo(s, s, 0, s, radius);
      ctx.arcTo(0, s, 0, 0, radius);
      ctx.arcTo(0, 0, s, 0, radius);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#ffffff';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // M
      ctx.lineWidth = s * 0.115;
      const left = s * 0.24;
      const right = s * 0.59;
      const top = s * 0.33;
      const bottom = s * 0.7;
      ctx.beginPath();
      ctx.moveTo(left, bottom);
      ctx.lineTo(left, top);
      ctx.lineTo((left + right) / 2, s * 0.55);
      ctx.lineTo(right, top);
      ctx.lineTo(right, bottom);
      ctx.stroke();

      // 文本光标
      ctx.lineWidth = s * 0.055;
      ctx.beginPath();
      ctx.moveTo(s * 0.745, s * 0.3);
      ctx.lineTo(s * 0.745, s * 0.73);
      ctx.stroke();

      return canvas.toDataURL('image/png');
    };
    return list.map((size) => ({ size, dataUrl: draw(size) }));
  }, sizes);

  const bufferOf = (dataUrl) => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  const bySize = new Map(images.map((item) => [item.size, bufferOf(item.dataUrl)]));

  mkdirSync('build', { recursive: true });
  writeFileSync(path.join('build', 'icon.png'), bySize.get(1024));
  writeFileSync(path.join('public', 'favicon.png'), bySize.get(64));

  // .ico：文件头 + 每个尺寸的目录项 + 各尺寸的 PNG 数据
  const entries = ICO_SIZES.map((size) => ({ size, data: bySize.get(size) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const directory = Buffer.alloc(entries.length * 16);
  let offset = 6 + directory.length;
  entries.forEach((entry, index) => {
    const at = index * 16;
    const dimension = entry.size >= 256 ? 0 : entry.size;
    directory.writeUInt8(dimension, at);
    directory.writeUInt8(dimension, at + 1);
    directory.writeUInt8(0, at + 2);
    directory.writeUInt8(0, at + 3);
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(entry.data.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += entry.data.length;
  });
  writeFileSync(
    path.join('build', 'icon.ico'),
    Buffer.concat([header, directory, ...entries.map((entry) => entry.data)]),
  );

  console.log('已生成 build/icon.ico、build/icon.png、public/favicon.png');
} finally {
  await browser.close();
}
