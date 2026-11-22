import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createAuthApp } from '../apps/auth/src/http.ts';
import { fixture } from './helpers.ts';

type App = Awaited<ReturnType<typeof fixture>>;
const cliPath = fileURLToPath(new URL('../apps/cli/src/index.ts', import.meta.url));

export async function setup(t: TestContext, options: Parameters<typeof fixture>[0] = {}) {
  const app = await fixture({ transport: 'rest', ...options });
  const directory = await mkdtemp(join(tmpdir(), 'artifacts-cli-auth-'));
  t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true }); });
  return { app, directory };
}

export function command(t: TestContext, app: App, directory: string, args: string[], extraEnvironment: NodeJS.ProcessEnv = {}, explicitServer = true) {
  const environment = { ...process.env, ARTIFACTS_SERVER: undefined, ARTIFACTS_ACCESS_TOKEN: undefined, NODE_NO_WARNINGS: '1', ...extraEnvironment };
  const child = spawn(process.execPath, ['--import', 'tsx', cliPath, ...args, ...(explicitServer ? ['--server', app.config.resource] : []), '--state-dir', directory], { env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => { stdout += text; });
  child.stderr.setEncoding('utf8').on('data', (text: string) => { stderr += text; });
  const timer = setTimeout(() => child.kill('SIGKILL'), 25_000);
  const result = new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
  });
  t.after(() => { clearTimeout(timer); if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  return {
    child, result,
    async authorizationUrl() {
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        const url = stderr.split('\n').find((line) => line.startsWith('http://') || line.startsWith('https://'));
        if (url) return new URL(url);
        if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Login exited before authorization: ${stderr}`);
        await delay(10);
      }
      throw new Error(`No authorization URL: ${stderr}`);
    },
  };
}

export async function request(url: string | URL, options: RequestInit = {}) {
  return fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
}

export async function approve(app: App, authorization: URL) {
  const response = await request(authorization, { headers: { cookie: app.cookie, accept: 'text/html', 'sec-fetch-mode': 'navigate' } });
  let callback: URL;
  if (response.status === 302 || response.status === 303) callback = new URL(response.headers.get('location')!);
  else {
    assert.equal(response.status, 200);
    const authorized = await response.json() as { url: string };
    const next = new URL(authorized.url, app.config.origin);
    if (next.pathname === '/consent') {
      const consent = await request(`${app.config.issuer}/oauth2/consent`, { method: 'POST', headers: { cookie: app.cookie, origin: app.config.origin, 'content-type': 'application/json' }, body: JSON.stringify({ accept: true, oauth_query: next.search.slice(1) }) });
      assert.equal(consent.status, 200);
      const approved = await consent.json() as { url?: string; redirect_uri?: string };
      callback = new URL(approved.url ?? approved.redirect_uri!);
    } else callback = next;
  }
  const result = await request(callback);
  assert.equal(result.status, 200);
  assert.equal(await result.text(), 'Authorization received. Return to the terminal to check the result.');
  return callback;
}

export async function signIn(t: TestContext, app: App, directory: string) {
  const login = command(t, app, directory, ['login', '--no-browser']);
  const url = await login.authorizationUrl();
  await approve(app, url);
  const result = await login.result;
  assert.equal(result.code, 0, result.stderr);
  const identity = JSON.parse(result.stdout) as { userId: string; sessionId: string; clientId: string; scopes: string[] };
  assert.equal(identity.userId, app.ownerId);
  assert.deepEqual(identity.scopes, ['openid', 'profile', 'offline_access', 'artifacts:read', 'artifacts:write', 'artifacts:publish']);
  assert.equal(identity.clientId, url.searchParams.get('client_id'));
  return { identity, url };
}

export function storedProfile(directory: string, resource: string) {
  const db = new DatabaseSync(join(directory, 'credentials.sqlite'));
  try {
    const row = db.prepare('SELECT profile FROM profiles WHERE resource = ?').get(resource)!;
    return JSON.parse(String(row.profile)) as { epoch: number; registration: { issuer: string; clientId: string }; tokens: { accessToken: string; refreshToken: string }; refreshAttempt: string | null };
  } finally { db.close(); }
}

export function interceptTokens(app: App, inspect: (body: URLSearchParams, response: Response) => Promise<Response>) {
  const handler = createAuthApp(app.db, app.config);
  app.setAuthHandler(async (incoming) => {
    const body = new URL(incoming.url).pathname.endsWith('/oauth2/token') ? new URLSearchParams(await incoming.clone().text()) : undefined;
    const response = await handler(incoming);
    return body ? inspect(body, response) : response;
  });
}

export async function shortInitialToken(body: URLSearchParams, response: Response) {
  if (body.get('grant_type') !== 'authorization_code') return response;
  assert.equal(response.status, 200);
  return Response.json({ ...await response.json() as Record<string, unknown>, expires_in: 1 });
}
