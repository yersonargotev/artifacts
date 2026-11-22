import type { AuthWorkerEnvironment } from '@artifacts/config';
import { sentryDsn, workerCompatibility, workerObservability, workerOrigins, type WorkerConfiguration } from '../../scripts/cloudflare.ts';

export default {
  worker: {
    name: 'artifacts-auth',
    ...workerCompatibility,
    entrypoint: './src/worker.ts',
    observability: workerObservability,
    domains: [new URL(workerOrigins.AUTH_URL).hostname],
    workersDev: false,
    env: {
      SENTRY_DSN: { type: 'text', value: sentryDsn },
      ALLOW_GUEST_ACCESS: { type: 'text', value: 'false' },
      EMAIL_TRANSPORT: { type: 'text', value: 'resend' },
      EMAIL_FROM: { type: 'secret' },
      RESEND_API_KEY: { type: 'secret' },
      OWNER_EMAIL: { type: 'secret' },
      AUTH_URL: { type: 'text', value: workerOrigins.AUTH_URL },
      MCP_URL: { type: 'text', value: workerOrigins.MCP_URL },
      API_URL: { type: 'text', value: workerOrigins.API_URL },
      DASHBOARD_URL: { type: 'text', value: workerOrigins.DASHBOARD_URL },
      BETTER_AUTH_SECRET: { type: 'secret' },
      DATABASE_URL: { type: 'secret' },
      DATABASE_AUTH_TOKEN: { type: 'secret' },
    },
  },
} satisfies WorkerConfiguration<AuthWorkerEnvironment>;
