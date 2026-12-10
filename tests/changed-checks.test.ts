import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { baseRef, checksFor, rules } from '../scripts/changed-checks.ts';

test('every check the change map prints is a real script or file', () => {
  const scripts = Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).scripts as Record<string, string>);
  for (const { run, when } of rules) {
    for (const [, name] of run.matchAll(/pnpm ([\w:-]+)/g)) assert(scripts.includes(name!) || ['verify'].includes(name!), `${run} names no package.json script`);
    for (const [, path] of run.matchAll(/node (\S+\.ts)/g)) assert(existsSync(path!), `${path} does not exist`);
    if (Array.isArray(when)) { assert(when.length, 'the batch check lost its covered file list'); for (const path of when) assert(existsSync(path), `${path} does not exist`); }
  }
});

test('the change map diffs uncommitted work when there is no origin/main', () => {
  assert.equal(baseRef(() => { throw new Error('fatal: Not a valid object name origin/main'); }), 'HEAD');
  assert.equal(baseRef(() => 'abc123'), 'abc123');
});

test('the change map routes known paths to their checks', () => {
  const runs = (file: string) => checksFor([file]).map(({ run }) => run.split(' ')[0] === 'pnpm' ? run.split(' ')[1] : run);
  assert(runs('packages/artifacts/src/batch.ts').some((run) => run.includes('verify-batch-concurrency')));
  assert(runs('apps/mobile/src/session.ts').includes('verify:mobile'));
  assert(runs('packages/monitoring/src/index.ts').includes('test:panel-monitoring'));
  assert(runs('apps/dashboard/src/pages/index.astro').includes('verify'));
  assert(checksFor(['packages/db/migrations/0009_x.sql']).some(({ run }) => run.includes('Migrate production')));
  assert.deepEqual(checksFor(['README.md']), []);
});
