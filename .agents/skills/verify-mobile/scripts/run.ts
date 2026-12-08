#!/usr/bin/env -S node --import tsx
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createArtifactHttpClient } from '../../../../packages/client/src/index.ts';
import { openDatabase } from '../../../../packages/db/src/index.ts';

type Instance = { api: string; view: string; viewCa?: string };
type Device = { name: string; udid: string; state: string };
type Runtime = { identifier: string; platform: string; version: string };

const root = resolve(import.meta.dirname, '../../../..');
const control = join(root, '.agents/skills/verify-artifacts/scripts/control.ts');
const flow = resolve(import.meta.dirname, '../flows/read.yaml');
const mobile = join(root, 'apps/mobile');
// One DerivedData for every run keeps the native build incremental; only the JS bundle changes between runs.
const derivedData = join(root, '.test-artifacts/verify-mobile/ios-derived-data');
const products = join(derivedData, 'Build/Products/Release-iphonesimulator');
const app = join(products, 'Artifacts.app');
const bundleId = 'com.sparkydevs.artifacts';
const simulatorName = 'Artifacts Verify';
const deviceType = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17';
const brewJava = '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home';
const documents = [
  { title: 'Verify Markdown', kind: 'markdown', text: '# Mobile markdown heading\n\nMarkdown body sentinel.' },
  { title: 'Verify HTML', kind: 'html', text: '<!doctype html><title>Verify HTML</title><style>@media(prefers-color-scheme:dark){body{background:#1e1e2e;color:#cdd6f4}}</style><h1>Mobile html heading</h1><p>HTML body sentinel.</p>' },
] as const;

const argument = (name: string) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined;
const run = resolve(root, argument('--run') ?? `.test-artifacts/verify-artifacts/mobile-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const execute = promisify(execFile);

/** Runs a command; with a log, keeps its whole output there and puts the tail in the error. */
async function sh(file: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; log?: string } = {}) {
  try {
    const result = await execute(file, args, { cwd: options.cwd ?? root, env: options.env ?? process.env, maxBuffer: 256 * 1024 * 1024 });
    if (options.log) await appendFile(options.log, result.stdout + result.stderr);
    return result.stdout;
  } catch (error) {
    const failed = error as { code?: unknown; stdout?: string; stderr?: string };
    if (failed.code === 'ENOENT') throw new Error(`${file} is not on PATH`, { cause: error });
    const output = `${failed.stdout ?? ''}${failed.stderr ?? ''}`;
    if (options.log) await appendFile(options.log, output);
    throw new Error(`${file} ${args.slice(0, 3).join(' ')} failed${options.log ? `; see ${options.log}` : ''}\n${output.trimEnd().split('\n').slice(-30).join('\n')}`, { cause: error });
  }
}

/** The run owns a dedicated simulator, so another session's expo run:ios cannot replace the app mid-flow. */
async function simulator() {
  const { devices } = JSON.parse(await sh('xcrun', ['simctl', 'list', '-j', 'devices', 'available'])) as { devices: Record<string, Device[]> };
  const found = Object.values(devices).flat().find((device) => device.name === simulatorName);
  if (found) {
    assert.equal(found.state, 'Shutdown', `${simulatorName} is ${found.state}. Another verify-mobile run may own it; when none does, run xcrun simctl shutdown ${found.udid}.`);
    return found.udid;
  }
  const { runtimes } = JSON.parse(await sh('xcrun', ['simctl', 'list', '-j', 'runtimes', 'available'])) as { runtimes: Runtime[] };
  const runtime = runtimes.filter((candidate) => candidate.platform === 'iOS').sort((left, right) => left.version.localeCompare(right.version, undefined, { numeric: true }) || right.identifier.length - left.identifier.length).at(-1);
  assert(runtime, 'No iOS simulator runtime is installed. Add one in Xcode > Settings > Components.');
  return (await sh('xcrun', ['simctl', 'create', simulatorName, deviceType, runtime.identifier])).trim();
}

async function seed(instance: Instance) {
  const credentials = JSON.parse(await readFile(join(run, 'runtime', 'credentials.json'), 'utf8')) as { restAccessToken: string; password: string };
  const client = createArtifactHttpClient({ resource: instance.api, accessToken: async () => credentials.restAccessToken });
  for (const { title, kind, text } of documents) await client.create({ requestId: randomUUID(), snapshot: { metadata: { title, description: '' }, content: { kind, text }, files: [] } });
  return credentials.password;
}

/** Each instance has new ports, so each run bundles the app with its origins. */
async function build(instance: Instance) {
  if (!existsSync(join(mobile, 'ios'))) await sh('pnpm', ['exec', 'expo', 'prebuild', '--platform', 'ios'], { cwd: mobile, log: join(run, 'prebuild.log') });
  // Xcode keeps the old bundle when only EXPO_PUBLIC_* values change.
  await rm(join(app, 'main.jsbundle'), { force: true });
  await sh('xcodebuild', ['-workspace', 'Artifacts.xcworkspace', '-scheme', 'Artifacts', '-configuration', 'Release', '-sdk', 'iphonesimulator', '-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', derivedData, 'build'], { cwd: join(mobile, 'ios'), env: { ...process.env, EXPO_PUBLIC_ARTIFACTS_API_URL: instance.api, EXPO_PUBLIC_ARTIFACTS_VIEW_URL: instance.view }, log: join(run, 'xcodebuild.log') });
  const bundle = await readFile(join(products, 'main.jsbundle'), 'utf8');
  assert(bundle.includes(instance.api) && bundle.includes(instance.view), `The JS bundle lacks ${instance.api} or ${instance.view}; inspect ${join(run, 'xcodebuild.log')}`);
}

/** The app revokes its refresh token after it leaves the session, so the server may record it a moment after the sign-in screen shows. */
async function signedOutOnServer() {
  const { databaseUrl } = JSON.parse(await readFile(join(run, 'runtime', 'email-code.json'), 'utf8')) as { databaseUrl: string };
  const { client } = await openDatabase({ url: databaseUrl });
  try {
    const count = async () => (await client.execute("select count(*) as total, count(t.revoked) as revoked from oauth_refresh_token t join oauth_client c on c.client_id = t.client_id where c.name = 'Artifacts mobile' and t.rotated_at is null")).rows[0]!;
    let tokens = await count();
    for (let attempt = 0; attempt < 50 && tokens.revoked !== tokens.total; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      tokens = await count();
    }
    assert(Number(tokens.total) > 0, 'The app signed in without a refresh token');
    assert.equal(tokens.revoked, tokens.total, 'Sign-out leaves the app refresh token live on the server');
  } finally { client.close(); }
}

const timings: Record<string, number> = {};
async function step<T>(name: string, action: () => Promise<T>) {
  const started = Date.now();
  try { return await action(); } finally { timings[name] = Math.round((Date.now() - started) / 1000); }
}

const java = process.env.JAVA_HOME ?? brewJava;
let udid: string | undefined;
let launched = false;
let failure: unknown;
try {
  assert(existsSync(join(java, 'bin/java')), `Maestro needs Java 17 or later. Set JAVA_HOME, or run brew install openjdk@17.`);
  udid = await step('simulator', simulator);
  await step('launch', () => sh(process.execPath, ['--import', 'tsx', control, 'launch', '--secure-view', '--email-code', '--run', run]));
  launched = true;
  const instance = JSON.parse(await readFile(join(run, 'instance.json'), 'utf8')) as Instance;
  assert(instance.viewCa, 'The instance has no viewCa; control.ts launch --secure-view did not serve HTTPS');
  const password = await step('seed', () => seed(instance));
  await step('build', () => build(instance));
  const device = udid;
  await step('install', async () => {
    await sh('xcrun', ['simctl', 'boot', device]);
    await sh('xcrun', ['simctl', 'bootstatus', device]);
    await sh('xcrun', ['simctl', 'keychain', device, 'add-root-cert', instance.viewCa!]);
    await sh('xcrun', ['simctl', 'install', device, app]);
  });
  // Maestro passes MAESTRO_* variables to the flow, which keeps the password out of the process list.
  await step('flow', () => sh('maestro', ['--device', device, 'test', flow, '--test-output-dir', join(run, 'maestro')], { env: { ...process.env, JAVA_HOME: java, MAESTRO_PASSWORD: password }, log: join(run, 'maestro.log') }));
  await step('revocation', signedOutOnServer);
} catch (error) {
  failure = error;
} finally {
  if (udid) for (const command of [['keychain', udid, 'reset'], ['uninstall', udid, bundleId], ['shutdown', udid]]) await sh('xcrun', ['simctl', ...command]).catch(() => undefined);
  if (launched) await sh(process.execPath, ['--import', 'tsx', control, 'cleanup', '--run', run]).catch((error: unknown) => { failure ??= error; });
}
const result = { status: failure ? 'failed' : 'passed', run, simulator: udid, timings, ...(failure ? { error: failure instanceof Error ? failure.message : String(failure) } : {}) };
if (existsSync(run)) await writeFile(join(run, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
if (failure) process.exitCode = 1;
