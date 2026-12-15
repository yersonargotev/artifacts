import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { viewTransitionGuard } from './src/view-transition-guard.ts';

const worker = process.env.ARTIFACTS_BUILD_TARGET === 'worker';
const manifest = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const workspaceEntries = Object.entries(manifest('package.json').dependencies)
  .filter(([, version]) => version.startsWith('workspace:'))
  .flatMap(([name]) => Object.keys(manifest(`node_modules/${name}/package.json`).exports).map((entry) => name + entry.slice(1)));
// The specimen page is a development tool, so only astro dev routes it and no build contains it.
const specimen = {
  name: 'artifacts-specimen',
  hooks: { 'astro:config:setup': ({ command, injectRoute }) => { if (command === 'dev') injectRoute({ pattern: '/specimen/[...path]', entrypoint: fileURLToPath(new URL('./src/specimen.ts', import.meta.url)), prerender: false }); } },
};

export default defineConfig({
  output: 'server',
  adapter: worker ? cloudflare({ configPath: '.worker/wrangler.json', imageService: 'passthrough' }) : node({ mode: 'standalone' }),
  ...(worker ? { session: false } : {}),
  integrations: [react(), specimen],
  security: {
    csp: {
      directives: ["default-src 'self'", "frame-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"],
      scriptDirective: { resources: ["'self'", { resource: "'none'", kind: 'attribute' }], hashes: [`sha256-${createHash('sha256').update(viewTransitionGuard).digest('base64')}`] },
      styleDirective: { resources: ["'self'", "'unsafe-inline'"] },
    },
  },
  server: { host: '127.0.0.1' },
  vite: {
    plugins: [tailwindcss(), ...(worker ? [{ name: 'artifacts-worker-sourcemaps', configEnvironment: (name) => name === 'ssr' ? { build: { sourcemap: true } } : undefined }] : [])],
    ssr: worker ? { noExternal: workspaceEntries } : { external: workspaceEntries },
  },
});
