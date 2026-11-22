import assert from 'node:assert/strict';
import { test } from 'node:test';
import { panelWranglerConfig, services, workerOutputConfig } from '../scripts/build-workers.ts';
import { workerOrigins } from '../scripts/cloudflare.ts';

test('every Worker deploys with Workers Observability sampling every invocation', () => {
  assert.deepEqual(Object.keys(services), ['auth', 'mcp', 'panel', 'view']);
  for (const name of ['auth', 'mcp', 'panel', 'view'] as const) {
    const { worker } = services[name];
    assert.deepEqual(workerOutputConfig(name, worker).observability, { enabled: true, headSamplingRate: 1 }, `${worker.name} worker.config.json enables observability for every invocation`);
  }
  assert.deepEqual(panelWranglerConfig(services.panel.worker, 'worker.ts').observability, { enabled: true, head_sampling_rate: 1 }, 'the panel wrangler.json enables observability for every invocation');
});

test('auth, API, and panel publish their origin as a custom domain and keep workers.dev, and the publication declares no domain', () => {
  for (const [name, origin] of [['auth', workerOrigins.AUTH_URL], ['mcp', workerOrigins.API_URL], ['panel', workerOrigins.DASHBOARD_URL]] as const) {
    const config = workerOutputConfig(name, services[name].worker);
    assert.deepEqual(config.domains, [new URL(origin).hostname], `${config.name} worker.config.json attaches its origin's hostname`);
    assert.equal(config.workersDev, true, `${config.name} keeps its workers.dev host until retirement`);
  }
  const view = workerOutputConfig('view', services.view.worker);
  assert.equal('domains' in view, false, 'the publication stays on its workers.dev host');
  assert.equal(new URL(workerOrigins.PUBLISH_URL).hostname.endsWith('.workers.dev'), true, 'the publication is a separate site from the panel');
});
