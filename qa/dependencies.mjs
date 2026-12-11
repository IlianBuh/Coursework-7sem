import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const projects = process.argv.slice(2).filter(argument => argument !== '--audit');
if (!projects.every(project => project === 'server' || project === 'client')) {
  throw new Error('Expected server or client');
}

for (const project of projects.length ? projects : ['server', 'client']) {
  const manifest = JSON.parse(readFileSync(project + '/package.json', 'utf8'));
  const lock = JSON.parse(readFileSync(project + '/package-lock.json', 'utf8'));
  if (lock.lockfileVersion !== 3 || manifest.name !== lock.name) {
    throw new Error(project + ': invalid package lock');
  }
  for (const kind of ['dependencies', 'devDependencies']) {
    const declared = Object.entries(manifest[kind] ?? {}).sort();
    const locked = Object.entries(lock.packages[''][kind] ?? {}).sort();
    if (JSON.stringify(declared) !== JSON.stringify(locked)) throw new Error(project + ': lockfile drift');
  }
  const lifecycle = [];
  const packages = Object.entries(lock.packages).filter(([path]) => path);
  for (const [path, entry] of packages) {
    if (!path.startsWith('node_modules/') || !/^https:\/\/registry\.npmjs\.org\//.test(entry.resolved ?? '') ||
        !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(entry.integrity ?? '') || entry.link || !entry.version) {
      throw new Error(project + ': unsupported package source or integrity for ' + path);
    }
    if (entry.hasInstallScript) lifecycle.push(path + '@' + entry.version);
  }
  console.log(project + ': ' + packages.length + ' locked registry packages, verified SHA-512 entries.');
  if (lifecycle.length) console.log('Disabled lifecycle scripts: ' + lifecycle.join(', '));

  if (process.argv.includes('--audit')) {
    for (const args of [['audit', '--audit-level=low', '--include=dev'], ['audit', 'signatures']]) {
      const { status, error } = spawnSync('npm', args, { cwd: project, stdio: 'inherit' });
      if (error || status !== 0) {
        process.exitCode = 1;
        console.error(project + ': npm ' + args.join(' ') + ' did not pass');
      }
    }
  }
}
