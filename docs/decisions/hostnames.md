# Hostnames

## Problem and decision

The panel, API and authorization server move from `*.yersonargotev.workers.dev` to one-level subdomains of the owner's `sparkydevs.com` zone, which Cloudflare already serves:

| Service | Host |
| --- | --- |
| Panel | `artifacts.sparkydevs.com` |
| REST and MCP | `artifacts-api.sparkydevs.com` |
| Authorization | `artifacts-auth.sparkydevs.com` |
| Publication | stays at `artifacts-view.yersonargotev.workers.dev` |

The names are one level deep because Cloudflare's universal certificate covers only `*.sparkydevs.com`.

## Publication stays on another site

`workers.dev` is on the Public Suffix List, so today every Worker host is a separate site. Under `sparkydevs.com`, the panel, authorization server and publication would become the same site. Untrusted artifact HTML would then be same-site with the authenticated panel and its SameSite cookies. `publicationConfig` only requires a distinct host, not a distinct site. The publication therefore keeps its `workers.dev` host, the way user content is served from a separate registrable domain elsewhere. Invitation links already sent by email keep working. A later move must go to a dedicated registrable domain, never to a `sparkydevs.com` subdomain.

## Cutover

The owner is the only user, so the cutover is direct, with no parallel issuers:

1. Bootstrap the new resources and the panel redirect.
2. Deploy auth, API, publication and panel.
3. Sign in to the CLI again and reconnect the MCP clients.
4. Run the smoke checks.
5. Retire the old panel, API and auth hosts.

Changing `AUTH_URL` changes the issuer, which invalidates every existing session and token.
