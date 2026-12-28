import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const isWin = process.platform === 'win32';
const tscBin = path.join(process.cwd(), 'node_modules', '.bin', isWin ? 'tsc.cmd' : 'tsc');

const buildRes = spawnSync(tscBin, ['-p', 'tsconfig.test.json'], { stdio: 'inherit', shell: isWin });
if (buildRes.status !== 0) {
  process.exit(buildRes.status ?? 1);
}

const outDir = path.join(process.cwd(), '.test-tmp', 'tests');
const files = fs
  .readdirSync(outDir)
  .filter((f) => f.endsWith('.test.js'))
  .map((f) => path.join(outDir, f));

if (files.length === 0) {
  console.error('No test files compiled.');
  process.exit(1);
}

const testRes = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
fs.rmSync(path.join(process.cwd(), '.test-tmp'), { recursive: true, force: true });
process.exit(testRes.status ?? 1);
