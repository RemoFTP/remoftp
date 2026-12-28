import { spawn } from 'node:child_process';
import net from 'node:net';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', shell: isWin, ...opts });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with ${code}`));
    });
  });
}

function waitForPort(port, host = '127.0.0.1', timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = new net.Socket();
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - start > timeoutMs) reject(new Error('Vite dev server timeout'));
        else setTimeout(attempt, 200);
      });
      socket.connect(port, host);
    };
    attempt();
  });
}

async function main() {
  await run(npmCmd, ['run', 'build:electron']);
  const vite = spawn(npmCmd, ['exec', 'vite'], { stdio: 'inherit', shell: isWin });

  const cleanup = () => {
    if (!vite.killed) vite.kill();
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  await waitForPort(5173);
  const electron = spawn(
    npmCmd,
    ['exec', 'electron', '.'],
    {
      stdio: 'inherit',
      shell: isWin,
      env: { ...process.env, VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173' },
    },
  );
  electron.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
