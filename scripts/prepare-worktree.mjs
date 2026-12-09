// Prepares a linked git worktree: reuses the main checkout's verified native libsql build, checks it, and installs dependencies.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: 'inherit' });
const main = dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim());
const target = join(root, '.native/libsql');
const source = join(main, '.native/libsql');
if (!existsSync(join(target, 'provenance.json'))) {
  if (!existsSync(join(source, 'provenance.json'))) throw new Error(`No native build in ${source}. Run pnpm prepare:native in the main checkout first.`);
  cpSync(source, target, { recursive: true });
}
run(process.execPath, ['scripts/prepare-native.mjs', '--check']);
run('pnpm', ['install', '--frozen-lockfile']);
