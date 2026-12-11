import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import pg from '../server/node_modules/pg/lib/index.js';

function command(program, args, cwd) {
  return spawn(program, args, { cwd, stdio: 'inherit' });
}

async function run(program, args, cwd) {
  const [status] = await once(command(program, args, cwd), 'exit');
  if (status !== 0) throw new Error(program + ' ' + args.join(' ') + ' failed (' + status + ')');
}

async function provisionDemo() {
  const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query('SELECT datname FROM pg_database WHERE datname = $1', ['vkusnyashka_demo']);
    if (!rows.length) await db.query('CREATE DATABASE vkusnyashka_demo');
  } finally {
    await db.end();
  }
}

async function waitForHealth(baseURL, process, label) {
  for (let i = 0; ; i++) {
    const response = await fetch(baseURL + '/api/v1/health').catch(() => undefined);
    if (response?.ok && (await response.json()).ok === true) return;
    if (i === 40 || process.exitCode !== null) throw new Error(label + ' did not start');
    await setTimeout(250);
  }
}

async function stop(process) {
  if (process.exitCode !== null || process.signalCode !== null) return;
  const stopped = once(process, 'exit');
  process.kill('SIGTERM');
  await stopped;
}

await run('node', ['contracts/sync-types.mjs', '--check'], '/workspace');
await run('npm', ['run', 'build'], '/workspace/server');
await run('npm', ['run', 'build'], '/workspace/client');
await run('npm', ['test'], '/workspace/server');
await run('npm', ['test'], '/workspace/client');
await provisionDemo();
await run('npm', ['run', 'seed:demo'], '/workspace/server');
await run('npm', ['run', 'seed:demo'], '/workspace/server');
const server = command('node', ['dist/bootstrap/main.js'], '/workspace/server');
try {
  await waitForHealth(process.env.E2E_BASE_URL, server, 'Production server');
  const catalog = await fetch(process.env.E2E_BASE_URL + '/api/v1/recipes');
  if (!catalog.ok || (await catalog.json()).total !== 13) throw new Error('Demo seed must provide exactly 13 recipes');
  const vite = command('node', ['node_modules/vite/bin/vite.js', '--strictPort', '--host', '127.0.0.1'], '/workspace/client');
  try {
    const origin = 'http://127.0.0.1:5173';
    await waitForHealth(origin, vite, 'Vite proxy');
    const entry = await fetch(origin + '/src/main.tsx');
    const dependency = (await entry.text()).match(/\/node_modules\/\.vite\/deps\/[^"'\s]+/)?.[0];
    if (!entry.ok || !dependency || !(await fetch(new URL(dependency, origin))).ok) {
      throw new Error('Vite did not serve the application entry and dependencies');
    }
    console.log('Vite serves the development client and proxies API health.');
  } finally {
    await stop(vite);
  }
  await run(process.env.PLAYWRIGHT_CHROME_PATH, ['--version'], '/workspace/client');
  await run('npm', ['run', 'test:e2e'], '/workspace/client');
} finally {
  await stop(server);
}
