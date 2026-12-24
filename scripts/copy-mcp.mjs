import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const suffix = process.platform === 'win32' ? '.exe' : '';
// Mac 发布可能在 Intel Runner 上交叉编译，必须复制明确指定 target 的产物，不能回退到宿主架构。
const targetTriple = process.argv[2];
if (targetTriple !== undefined && targetTriple !== 'aarch64-apple-darwin') {
  console.error(`[copy-mcp] 不支持的发布目标: ${targetTriple}`);
  process.exit(1);
}
const releaseDir = path.join(root, 'src-tauri/target', targetTriple ?? '', 'release');
const source = path.join(releaseDir, 'apitools-mcp' + suffix);
const targetDir = path.join(root, 'src-tauri/binaries');
const target = path.join(targetDir, 'apitools-mcp' + suffix);

if (!fs.existsSync(source)) {
  console.error(`[copy-mcp] 未找到编译产物: ${source}`);
  process.exit(1);
}

fs.mkdirSync(targetDir, { recursive: true });
fs.copyFileSync(source, target);
if (process.platform !== 'win32') fs.chmodSync(target, 0o755);
const size = (fs.statSync(target).size / 1024 / 1024).toFixed(1);
console.log(`[copy-mcp] ${target} (${size} MB)`);
