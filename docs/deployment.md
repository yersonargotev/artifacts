# Deploy native Workers

## Deploy checked local bundles

Build the services from the repository root.

```sh
pnpm build:workers
pnpm deploy:worker auth --dry-run
pnpm deploy:worker mcp --dry-run
pnpm deploy:worker view --dry-run
pnpm deploy:worker panel --dry-run
```

`build:workers` accepts individual service names. It writes portable Cloudflare Build Output v0 directories under `dist/workers/<service>`. The panel uses the Astro Cloudflare adapter for this build. `pnpm build` retains the local Node adapter.

Create separate private JSON or dotenv secret files for each Worker. Include only the secrets declared by that service's `cloudflare.config.ts`. The viewer declares only `PUBLICATION_SERVICE_SECRET` and `PUBLICATION_COOKIE_SECRET`. It receives no database or authoring credentials. Keep both publication secrets at least 32 characters long.

Bootstrap the confidential clients against the selected private deployment environment before creating the service secret files.

```sh
ARTIFACTS_ENV_FILE=.env.deploy pnpm identity:bootstrap
```

The deployment environment must contain the public origins from `scripts/cloudflare.ts`, including `API_URL` and `MCP_URL`. Bootstrap preserves the owner and the IDs and secrets of existing configured clients. It sets the panel client's only redirect URI to `${DASHBOARD_URL}/auth/callback`, so a new panel origin needs only a rerun. It links the confidential introspection client to both resource identifiers, including when that client already exists. New confidential client credentials append to `.env.deploy` with mode 0600.

Deploy each checked bundle with its own secret file.

```sh
pnpm deploy:worker auth --secrets-file /absolute/private/auth.env
pnpm deploy:worker mcp --secrets-file /absolute/private/mcp.env
pnpm deploy:worker view --secrets-file /absolute/private/view.env
pnpm deploy:worker panel --secrets-file /absolute/private/panel.env
```

Auth, API, and panel serve their `scripts/cloudflare.ts` origins as Workers Custom Domains in the `sparkydevs.com` zone. Each declares `domains` with its origin's hostname, and `cf deploy` attaches it, creating the DNS record and certificate. They set `workersDev: true` because `cf deploy` turns the `workers.dev` host off when a Worker declares a domain without it. The publication declares no domain and stays on `workers.dev`, a separate site from the panel, as the [hostnames decision](decisions/hostnames.md) records. The configurations explicitly enable runtime `process.env` bindings through `nodejs_compat_populate_process_env`. The panel uses those bindings for its existing runtime and internal publication service checks. Auth and MCP also receive typed environment objects at their Worker entrypoints.

The `mcp` service key now builds and deploys the `artifacts-api` Worker. Its public REST routes use `/v1`, and its MCP endpoint uses `/mcp`. The commands and `dist/workers/mcp` output directory retain the internal service key.

The authorization Worker's CIMD transport approves only the exact Codex and Claude metadata document URLs in `apps/auth/src/metadata-worker.ts`. It never follows redirects or fetches unapproved JWKS locations. The local Node service retains the pinned DNS transport. Codex metadata returned 403 in the earlier local workerd probe. Both actual deployed CLI OAuth flows subsequently succeeded through the exact vendor transport; Claude created and published a revision and Codex updated, published, read history, and exported its original revision. The local probe result did not establish production reachability. [Execution evidence](../.audit/artifact-e2e/runtime.md) records the final observed gates.

## Migrate the API hostname

The checked-in target is `https://artifacts-api.yersonargotev.workers.dev`. Historical acceptance reports describe the previous `artifacts-mcp` address. Follow this procedure when upgrading that deployment. This migration uses a `workers.dev` hostname and requires no custom-domain DNS changes.

1. Review the private deployment environment. Set `API_URL=https://artifacts-api.yersonargotev.workers.dev` and `MCP_URL=https://artifacts-api.yersonargotev.workers.dev/mcp`. Keep the existing database, owner identity, and confidential client credentials. `API_URL` must be an origin, and `MCP_URL` must be that same origin followed by `/mcp`.
2. Run `ARTIFACTS_ENV_FILE=.env.deploy pnpm identity:bootstrap` against that reviewed environment. This seeds both resources and links the existing introspection client to both. Repeat runs preserve the client ID and secret. Complete this before the new Worker receives authenticated requests. Do not pass owner bootstrap credentials to CI.
3. Build and inspect the bundles with `pnpm build:workers` and each service's `deploy:worker --dry-run` command above. `API_URL` is a public text binding in auth, API, and panel configuration. It does not belong in the runtime secret JSON.
4. After deployment is authorized, deploy auth, `mcp`, view, and panel in that order using the checked bundles and existing per-service secret files. The `mcp` deployment creates `artifacts-api`; it does not rename or retire the previous Worker.
5. Run the release's read-only smoke checks. They require exact origin metadata, exact `/mcp` metadata, and HTTP 401 for anonymous MCP and REST requests. Also verify native CLI login and the actual MCP clients against the new address. A passing `/health` response alone does not establish OAuth compatibility.
6. Set `ARTIFACTS_SERVER` to the new API origin and run `artifacts login`. Reconnect MCP clients to the new `/mcp` URL and complete their OAuth login. Credentials and retained operation files remain bound to their original resource. Do not rewrite old operation files or redirect bearer requests to the new hostname.
7. Keep the previous Worker until its retirement is deliberate. Keeping that Worker alone does not establish continued authorization at the old address. Verify old-client support separately if it is needed during cutover. Preserve the prior checked bundles and auth bindings for rollback.

The two metadata documents must identify different resources.

```sh
curl --fail-with-body https://artifacts-api.yersonargotev.workers.dev/.well-known/oauth-protected-resource
curl --fail-with-body https://artifacts-api.yersonargotev.workers.dev/.well-known/oauth-protected-resource/mcp
```

The first document's `resource` must equal the API origin. The second must equal the same origin with `/mcp`. REST tokens target the origin, and MCP tokens target `/mcp`. Both use the same account issuer and artifact store.

For an existing local `.env`, add `API_URL=http://127.0.0.1:4101`, keep `MCP_URL=http://127.0.0.1:4101/mcp`, rerun `pnpm identity:bootstrap`, and restart the services. Set local `ARTIFACTS_SERVER` to the API origin and sign in again. Omitting `API_URL` preserves the previous REST resource and routes under `/mcp/v1`.

## Configure GitHub production releases

1. [Create a Cloudflare API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) for the production account. Grant `Account Workers Scripts Edit` and `Account Account Settings Read`. The account read permission supports release preflight. Each release also attaches the custom domains through `PUT /accounts/{account_id}/workers/domains/records`, for which Cloudflare's API reference lists Workers Scripts Write as sufficient. This has not been verified with the production token. `cf deploy` attaches domains after it deploys the new version. If the attach fails, that Worker already runs the new version on its `workers.dev` host, `cf deploy` exits non-zero, and the release stops before the next Worker.
2. Create the GitHub environment `production`. Restrict its deployment branches to `main` with a custom branch policy. The workflow separately requires a push to `main` and three successful validation jobs.
3. Add the environment variable `CLOUDFLARE_ACCOUNT_ID` with the intended account ID.
4. Add the environment secret `CLOUDFLARE_API_TOKEN`. [GitHub's environment secret instructions](https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions#creating-secrets-for-an-environment) cover the UI and CLI. The CLI prompts for the value without placing it in a command argument.

```sh
gh secret set --env production CLOUDFLARE_API_TOKEN
```

5. Prepare a private JSON object with the complete runtime binding union defined in the [CI/CD runtime secret contract](ci-cd.md#runtime-secret-contract). Use the existing production values and confidential clients. Do not pass an owner password or bootstrap credentials to CI. Auth, MCP, and panel receive the OWNER_EMAIL admission address.
6. Add that object as the environment secret `ARTIFACTS_RUNTIME_SECRETS`. Keep the input file outside the repository.

```sh
gh secret set --env production ARTIFACTS_RUNTIME_SECRETS < /absolute/private/runtime.json
```

7. Merge the checked changes into `main`. Production downloads that run's checked Worker artifact, preflights all services, deploys them in order, and performs read-only HTTP smoke checks.

The [CI/CD release contract](ci-cd.md) describes artifact integrity, current-main skips, retries, partial-release behavior, and production migrations. Manual workflow dispatch runs validation without deploying production.

## Production operations

Production runs four Workers on one Cloudflare account and stores its data in the Turso database `artifacts`.

| Service | Worker | Origin |
| --- | --- | --- |
| REST and MCP | `artifacts-api` | `https://artifacts-api.sparkydevs.com` |
| Authorization | `artifacts-auth` | `https://artifacts-auth.sparkydevs.com` |
| Panel | `artifacts-panel` | `https://artifacts.sparkydevs.com` |
| Publication | `artifacts-view` | `https://artifacts-view.yersonargotev.workers.dev` |

`scripts/cloudflare.ts` holds the origins, and each service's `cloudflare.config.ts` holds its Worker name and custom domain. Auth, API, and panel also keep their `workers.dev` hosts until the [retirement step](#retire-the-old-hosts) turns them off.

### Use the cf CLI

The repository deploys with the Cloudflare `cf` CLI from its dev dependencies. Run it as `pnpm exec cf`. Wrangler is not installed.

Account commands need `CLOUDFLARE_ACCOUNT_ID`. Without it, `cf accounts subscriptions get` lists only the zone's Cloudflare Free Plan and omits the account's Workers plan. `cf accounts list` prints the account ID.

```sh
export CLOUDFLARE_ACCOUNT_ID=<account id>
pnpm exec cf accounts subscriptions get
```

- `cf accounts subscriptions get` lists the account's plans. Production needs `Workers Paid` in that list.
- `cf o11y telemetry query` reads Workers Observability, including CPU time per invocation. Run `cf o11y telemetry query --help` for its options. [Read Worker invocations](#read-worker-invocations) shows a query per service.
- `cf workers delete NAME --force` deletes a Worker and all its versions, for example a throwaway spike Worker. Never run it on a production Worker.

For another task, run `cf cli search "<task>"` once and then `<command> --help`. Nested `--help` output starts with a notice that asks agents to search instead.

### Read Worker invocations

The four Workers send every invocation to Workers Observability. `workerObservability` in `scripts/cloudflare.ts` sets `enabled` and a head sampling rate of 1, and `tests/worker-config.test.ts` fails when a Worker config drops it. The build writes it as `headSamplingRate` in `worker.config.json`, because `cf deploy --prebuilt` rejects the snake-case key there.

Filter by `$workers.scriptName` to read one service. This query returns the invocation count and p99 wall time per path of the panel over the last 24 hours. Replace `artifacts-panel` with another Worker name from the table above.

```sh
now=$(date +%s000)
pnpm exec cf o11y telemetry query --body "$(cat <<EOF
{"queryId": "invocations-by-path", "view": "calculations", "chartType": "aggregate",
 "timeframe": {"from": $((now - 86400000)), "to": $now},
 "parameters": {
   "filters": [{"key": "\$workers.scriptName", "operation": "eq", "type": "string", "value": "artifacts-panel"}],
   "calculations": [{"operator": "count"}, {"operator": "p99", "key": "\$workers.wallTimeMs", "keyType": "number"}],
   "groupBys": [{"type": "string", "value": "\$workers.event.path"}]}}
EOF
)"
```

Use `"view": "events"` with the same filter to list single invocations, each with its `$workers.wallTimeMs` and `$workers.outcome`. `cf o11y telemetry keys` lists every other field.

### Read errors in Sentry

The four Workers send unexpected errors to the `artifacts` project in the Sentry organization `sparkydevs`. Each event has a `service` tag with the Worker name. `SENTRY_DSN` is a text binding in each `cloudflare.config.ts`, set from `sentryDsn` in `scripts/cloudflare.ts`. Without it, the Worker skips Sentry. Read the issues with the Sentry CLI.

```sh
sentry issue list sparkydevs/artifacts
```

The [error monitoring decision](decisions/error-monitoring.md) describes what each event keeps and what it removes.

### Keep the account on Workers Paid

Every measured batch command needs more than 10 ms of CPU, which is the Workers Free limit per invocation. On Free, Cloudflare fails all requests with `exceededCpu` after a short burst. Workers Paid allows up to 5 minutes of CPU per request. The [batch commands decision](decisions/wiki-pages.md#batch-commands) records the measurement.

### Rebuild the search index after a search change

A deploy that changes how the store extracts search text does not rewrite existing index rows. After that release, rebuild the index from a checkout of the released `main`, because the script uses the local store's extraction rule:

```sh
export DATABASE_URL=$(turso db show artifacts --url)
export DATABASE_AUTH_TOKEN=$(turso db tokens create artifacts --expiration 1d)
pnpm search:reindex
unset DATABASE_URL DATABASE_AUTH_TOKEN
```

`search:reindex` rewrites each artifact's row from its head revision in a separate transaction, so a rerun is safe. It prints the number of artifacts it indexed. The `unset` keeps later commands in the same shell off production. Schema migrations run before the merge instead, as described in [Migrate the production database before merge](ci-cd.md#migrate-the-production-database-before-merge).

## Enable Resend delivery

The production configurations select Resend for sign-in codes and invitations. Auth, MCP, and panel require `EMAIL_FROM` and `RESEND_API_KEY`. Auth, MCP, and panel also require `OWNER_EMAIL`. The viewer receives no email bindings. Cloudflare account credentials remain separate deployment inputs.

Before the first Resend deployment, apply the reviewed `0004_sweet_the_anarchist.sql` migration to the intended database. It adds an owner budget with no recipient or artifact data. CI does not run migrations. Deploy in the order auth, MCP, view, panel.

Configure the sender in your Resend account with this procedure:

1. Select the Free plan in the intended account and check its current restrictions on [Resend pricing](https://resend.com/pricing). The advertised allowance is 3,000 emails per month and 100 per day. Sign-in codes and invitations share that account allowance. Artifacts' application limits do not guarantee provider capacity. HTTP 429 can indicate a daily, monthly, or rate limit.
2. Add a sending subdomain under `sparkydevs.com` in the Resend dashboard. `mail.sparkydevs.com` is a proposed example, not a configured or verified hostname. Use the exact subdomain you choose in the account. Resend [recommends sending subdomains](https://resend.com/docs/dashboard/domains/introduction) to isolate sending reputation.
3. Copy the exact record names, types, priorities, and values that Resend gives your account into the authoritative DNS service. Preserve the existing SpaceMail MX records and SPF record at the root `sparkydevs.com`. Keep receiving disabled in Resend. Add the account-provided verification and sending records at their specified subdomain names. If a proposed record conflicts with SpaceMail, resolve the name or subdomain choice before changing DNS. Do not copy example DKIM keys or invent SPF values.
4. Inspect each account-provided record with `dig` using its exact name and type. Compare the full response with the Resend dashboard. Ask Resend to verify the sending domain and retain the DNS responses and verified dashboard state as operator evidence. No DNS values or verified domain state are supplied by this repository.
5. Create a [Resend API key](https://resend.com/docs/dashboard/api-keys/introduction) with sending permission. Restrict the key to the verified sending domain where available. Save it in your secret manager when Resend displays it, because the dashboard shows the secret only at creation.
6. Choose a bare sender address on that verified subdomain for `EMAIL_FROM`. Do not use a display-name form. Set `RESEND_API_KEY` and `EMAIL_FROM` in the private runtime secret files for auth, MCP, and panel. Set `OWNER_EMAIL` for auth, MCP, and panel. For GitHub releases, update the exact runtime binding union in `ARTIFACTS_RUNTIME_SECRETS` as described in the [CI/CD runtime secret contract](ci-cd.md#runtime-secret-contract). Remove the obsolete Cloudflare email token and the runtime copy of the Cloudflare account ID. Keep the separate deployment account ID and deployment API token.
7. After deployment is separately authorized, verify one sign-in code and one disposable invitation with controlled recipients. Record provider acceptance separately from inbox delivery. A successful API response does not establish delivery.

The sender makes one bounded request and does not retry provider failures. Resend quota rejection preserves the uniform sign-in response and the committed invitation receipt. Replaying a share receipt does not attempt another email. Account readiness, sender verification, DNS changes, deployment, and production delivery remain unverified by local tests.

## Verify a disposable deployed share

Production verification and DNS acceptance remain blocked until the operator deploys and supplies the two private browser states and domain records. Use a dedicated disposable publication and verified guest pair. The verifier refuses existing access and conditional creation prevents it from adopting a concurrent grant.

Create a private JSON configuration with `authOrigin`, `panelOrigin`, `publicationOrigin`, expected `ownerId`, distinct `guestId`, normalized `guestEmail`, `artifactId`, selected published `revisionId`, `sha256`, `publicationVersion`, `disposable: true`, and `evidenceDirectory`. Supply independently verified values. Both states must contain live central and panel sessions for those exact identities. Make the state files private with mode 0600.

```sh
node --import tsx scripts/verify-deployed-sharing.ts \
  --config /absolute/private/sharing.json \
  --owner-state /absolute/private/owner.json \
  --guest-state /absolute/private/guest.json
```

The script validates identities and publication markers before mutations. It captures one request and the exact returned share ID, opens the publication as the guest, revokes that ID, and requires 403 on the next request with the established viewer cookie. An uncertain creation retries the identical request. Cleanup never substitutes a share ID from a later listing. Evidence includes private creation receipts, `deployed.png`, `revoked.png`, and `result.json`. Do not publish browser states or raw authentication traces.

Invitations reserve one budget unit atomically with the share and its receipt. The bounded send attempt begins after commit. A crash before sending can lose the message; failures and crashes do not refund the budget. Exact request replay never sends again, and `requested` is not a delivery confirmation. A revoke after the final invitation lookup cannot retract a message that has already started.

## Worker database recovery

Worker builds select a database entrypoint that retains each HTTP exchange with `waitUntil` and bounds it at five seconds. The deadline includes the complete response body. A stalled exchange rejects instead of leaving the shared runtime initialization pending. Failed database or auth-provider initialization closes its client, and the next request can initialize a new runtime.

The current auth startup performs four exchanges when bootstrap has already provisioned both resources. A retried read stays within its exchange's five seconds, so four five-second budgets still fit within twenty seconds, below [Cloudflare's thirty-second retention allowance](https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil) after the initiating request ends. This is a bound for the current startup sequence, not an overall deadline for arbitrary application requests. Review that bound when adding startup queries. Node and native database callers keep their existing transport behavior.

The Worker entrypoint also turns off the client's limit of 20 concurrent operations. Each Worker shares one client across requests, and the limiter frees a slot in a continuation of the request that took it. When a browser cancels that request, workerd drops the continuation and the slot never comes back. Once 20 slots leak, every later query waits forever. Fast j/k presses in the reader cancel one preview request per press. Cloudflare still caps simultaneous connections per request, and the five-second deadline still bounds each exchange.

An exchange is a read when it carries no baton, so it belongs to no interactive transaction, and each of its statements starts with `SELECT`. `isRetryableRead` in `packages/db/src/exchange.ts` decides it. A read times out after two seconds and is sent once more with three seconds. A short Turso pause then costs the page about two seconds instead of an error. Every other exchange, including a write, a `client.batch` call (libSQL wraps it in `BEGIN`), a PRAGMA, a CTE, and any exchange inside a transaction, gets one five-second attempt. Only the transport's own deadline triggers the retry. An HTTP error or the caller's abort does not. The policy does not extend the three-second JWKS or introspection deadlines. A timed-out mutation may have committed remotely. Recover it with the existing retained request ID and exact arguments rather than preparing another mutation.

Each retry writes one `console.warn` object with `message` `Database read retried after a timeout`, the Worker name as `service`, `attempt` 2, the read's total `durationMs`, and `recovered`. It holds no SQL, arguments, or database URL. The build sets `service` from the Worker name. To count retries, run the query in [Read Worker invocations](#read-worker-invocations) with `"view": "events"` and add a filter on `message` equal to that text.

Run `node --import tsx --test tests/database-worker.test.ts` to exercise actual workerd recovery after stalled headers, stalled bodies, and OAuth resource initialization. The same tests check that exchanges and their retries outlive their initiating invocation, permit healthy reads afterward, and keep serving after clients cancel many in-flight requests. They also check that a stalled read recovers on its retry while a stalled write, mixed batch, or transaction statement is sent once.

## Local native database correction

The workspace keeps `@libsql/client` 0.18.0 unchanged and selects a prepared `libsql` 0.5.29 package through ordinary pnpm resolution. The pinned native source patch resets the original statement when an operation fails. It covers failed transaction controls and warmed failed reads without changing Config, encryption, persisted data, SQL execution, journal mode, or application retries.

Run `node scripts/prepare-native.mjs` before `pnpm install --frozen-lockfile`. The [native preparation guide](../native/libsql/README.md) lists the pinned inputs, tool requirements, target limits, and cache validation. Run `node --import tsx --test tests/libsql-control.test.ts tests/libsql-read.test.ts` for both strict native regressions. The earlier SDK transaction-control patch is obsolete and removed.

The portable package distribution retains its upstream registry graph and known native statement-retention limitation. The optional private native-fixed distribution carries the corrected host-specific graph. Active-transaction client close and replica runtime recovery remain outside the demonstrated correction.

Build the optional private server profile with `pnpm build:packages:native`. Its separate inventory is `dist/packages-native-fixed/manifest.json`. Install all required tarballs from that inventory together with `npm install --ignore-scripts`. Native tarball names identify the host target, and the DB package rejects a different OS or CPU. Linux output records its build-host glibc version and has no claim of compatibility with older untested libc versions. Use the portable profile when a fixed build for the deployment host is unavailable, with its inherited limitation explicitly retained.

`pnpm test:packages:native` builds both profiles, verifies the bundled dependency bytes, and installs them in external projects with scripts disabled. It exercises both SDK entrypoints, failed-read recovery through another process, encrypted-file compatibility in both directions, and the actual installed auth and REST invitation gates. The original portable graph is a negative recovery control, not a repaired profile. The native profile remains private, and `release:npm:check` and `release:npm:publish` reject its inventory before registry access.

## Restrict access to the owner

`OWNER_EMAIL` is required even when email delivery is disabled. Auth, MCP, and panel default to `ALLOW_GUEST_ACCESS=false`. Keep the same value on all three services. The flag is server configuration and requires a service restart or Worker configuration update.

Set `ALLOW_GUEST_ACCESS=true` on all three services to admit the current guest population. A guest must have a current email share or own an artifact. An existing account alone does not qualify. Normal per-artifact sharing and verified-email checks still apply. Invalid flag values fail startup.

Closing the flag suspends other accounts at session and token use. Previously issued browser sessions, publication cookies, authorization codes, access tokens, and refresh tokens do not bypass the policy. Changing the flag does not delete accounts, sessions, shares, or token records. Normal expiry, explicit sign-out, single-use code consumption, and revocation still apply. Reopening the flag rechecks current admission. The owner retains password, email-code, CLI, and MCP access.

Authentication rate limits are explicitly enabled. Atomic database counters are shared across runtimes. Node trusts the socket address, and the Worker trusts `cf-connecting-ip`. Client-supplied forwarding headers cannot select a new bucket. Addresses in one IPv6 /64 share a bucket. Email-code quotas remain separate, and live introspection is exempt from the general request quota.
