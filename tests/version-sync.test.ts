import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(path, 'utf8');
const manifests = ['apps/cli/package.json', 'packages/client/package.json', 'packages/contracts/package.json'];
const docs = ['README.md', 'apps/cli/README.md', 'packages/client/README.md', 'packages/contracts/README.md', 'docs/npm-release.md'];
const mentions = /@yargote\/artifacts-(?:cli|client|contracts)@(\d+\.\d+\.\d+(?:-[\w.]+)?)|--expected-version (\d+\.\d+\.\d+-\S+)|share version `([^`]+)`/g;

test('the public packages and every doc that names their version carry one version', () => {
  const versions = manifests.map((path) => (JSON.parse(read(path)) as { version: string }).version);
  assert.equal(new Set(versions).size, 1, `${manifests.join(', ')} must share one version, found ${versions.join(', ')}`);
  const [version] = versions;
  const stale = docs.flatMap((path) => [...read(path).matchAll(mentions)].map((match) => [path, match[1] ?? match[2] ?? match[3]] as const)).filter(([, found]) => found !== version);
  assert.deepEqual(stale, [], `Replace these versions with ${version}`);
});
