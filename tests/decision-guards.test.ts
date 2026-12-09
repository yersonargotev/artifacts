// Rules from retired decision records that a check can hold.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const read = (path: string) => readFileSync(path, 'utf8');

test('the publication origin is on a different site than the panel, API and auth', () => {
  // Untrusted artifact HTML on a same-site host would receive the panel's SameSite cookies.
  const source = read('scripts/cloudflare.ts');
  const origin = (name: string) => new URL(source.match(new RegExp(`${name}: '([^']+)'`))![1]!).hostname;
  const site = (host: string) => host.split('.').slice(host.endsWith('.workers.dev') ? -3 : -2).join('.');
  const publication = site(origin('PUBLISH_URL'));
  for (const name of ['AUTH_URL', 'API_URL', 'DASHBOARD_URL']) assert.notEqual(site(origin(name)), publication, `${name} shares the publication's site ${publication}`);
});

test('Sentry never samples traces', () => {
  // Any tracesSampleRate, even 0, lets a client's sentry-trace header emit spans that skip beforeSend's scrubbing.
  const hits = spawnSync('git', ['grep', '-l', '-E', 'tracesSample(Rate|r)', '--', 'packages', 'apps'], { encoding: 'utf8' }).stdout.trim();
  assert.equal(hits, '', `Remove trace sampling from: ${hits}`);
});

test('every migration holds a statement and nothing runs drizzle-kit push or pull', () => {
  // Turso rejects a comment-only batch with SQL_PARSE_ERROR; push and pull would see the FTS5 shadow tables as drift.
  const directory = 'packages/db/migrations';
  for (const name of readdirSync(directory).filter((file) => file.endsWith('.sql'))) {
    assert.match(read(`${directory}/${name}`).replace(/--.*$/gm, ''), /\w+[^;]*;?/, `${name} has no statement`);
  }
  for (const manifest of ['package.json', 'packages/db/package.json']) {
    const scripts = Object.values((JSON.parse(read(manifest)) as { scripts?: Record<string, string> }).scripts ?? {});
    assert(!scripts.some((script) => /drizzle-kit (push|pull)/.test(script)), `${manifest} runs drizzle-kit push or pull`);
  }
});
