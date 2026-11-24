# Faster artifact opening

Researched 2026-11-23 against this repository at `33302e8`, seven days of production Workers Observability, one Sentry issue, and primary sources (official docs and library source). Each claim names its evidence. **Measured** means a number read from telemetry or from a script in `.test-artifacts/artifact-open-perf/`. **Inferred** means derived from measured numbers and the code. **Guess** means neither has been checked.

**Status.** Option 1 shipped in #264, which cut the mobile open path from 26 exchanges to 6. Preview responses no longer send `Cross-Origin-Opener-Policy`, which removes the 2.0 s found in [Simulator measurements](#simulator-measurements). The numbers below are the baseline before both changes.

## Overview

Opening an artifact in the mobile app waits on four serial HTTP requests before the document paints. Three of them hop from one Worker to another, and every hop runs a chain of sequential Turso round trips. The server work alone adds up to about 1.8 s at the median (measured per request, summed). CPU time is under 25 ms per request (measured), so the time is spent waiting on the network and the database, not computing.

The panel opens an artifact with one iframe request (median 346 ms, measured), so it is not where the slowness comes from.

The largest costs, in order:

1. **26 sequential database exchanges** on the mobile open path (measured locally). At about 44 ms each in production (inferred), they account for roughly 1.1 s.
2. **Token introspection on every REST call.** The auth Worker's `/oauth2/introspect` takes a median of 304 ms (measured, n=1957), and `POST /v1/artifacts/:id/preview` waits for it before it starts its own transaction.
3. **The same authorization and revision read twice**, once for the preview page and once for its framed content (7 exchanges each, measured).
4. **A 5 s failure tail.** On 2026-11-24 between 01:05 and 01:07 UTC, 15 preview grants failed with 503 after 5.3 to 5.5 s (measured). Sentry `ARTIFACTS-1` puts the failure in `liveSession` inside the grant transaction, from the iOS app.

The best options, in order, are: cut the database round trips in the store's read and grant paths, run the database-heavy Workers near Turso with Smart Placement, cache introspection briefly, and stop issuing a grant for every artifact the reader shows. The ranked table is under [Improvement options](#improvement-options).

## The open path per surface

### Mobile app reader

A tap on a row calls `openReader` (`apps/mobile/app/(tabs)/index.tsx:42-45`), which shows a full-screen `Modal` with the `Reader` (`index.tsx:82`). The row uses `onPress` (`apps/mobile/src/list-row.tsx:11`), so nothing starts before the finger lifts. The reader renders only the current page's document (`apps/mobile/src/artifact-reader.tsx:210`) and keys the `DocumentView` by revision (`artifact-reader.tsx:157`), so every artifact gets a fresh WebView. The source comment explains why: Android's incognito mode clears the shared cookie jar on every mount, so a preloaded neighbour would race the current page's preview cookie (`apps/mobile/src/document-view.tsx:25`).

`DocumentView` starts in `granting` (`apps/mobile/src/reader.ts:85`). It mounts the WebView only after the grant arrives (`document-view.tsx:56`), and shows a spinner until the WebView's `onLoad` (`document-view.tsx:66`, `75-79`). The WebView is `incognito` with JavaScript off (`document-view.tsx:59-62`). On iOS, incognito gives the WebView a non-persistent data store, so nothing is cached across mounts ([react-native-webview source, RNCWebViewImpl.m](https://raw.githubusercontent.com/react-native-webview/react-native-webview/master/packages/react-native-webview/apple/RNCWebViewImpl.m)).

Request waterfall. Times are production medians of Worker wall time over seven days, read from Workers Observability (measured). Sample sizes are small (n=24 to 41) because one person uses the app.

```
device                    api Worker            auth Worker          panel Worker            Turso
  |                           |                      |                      |                     |
  |-- 1 POST /v1/artifacts/:id/preview (501 ms, 200s only; p90 1184 ms)    |                     |
  |                           |-- introspect ------->| (304 ms)             |                     |
  |                           |-- grant transaction: 7 exchanges -------------------------------->|
  |<-- { url: /preview?code } |                      |                      |                     |
  |                                                                                               |
  |   mount incognito WebView (cost not measured)                                                 |
  |                                                                                               |
  |-- 2 GET view /preview?code (676 ms) ------------------------------------>|                    |
  |                           view Worker --POST /internal/publication/preview/consume (439 ms)  |
  |                                                                         |-- 5 exchanges ----->|
  |<-- 303 + Set-Cookie (preview cookie)                                                          |
  |-- 3 GET view /p/:id/r/:rev (377 ms) ------------------------------------>|                    |
  |                           view Worker --POST /internal/publication/preview/read (308 ms)     |
  |                                                                         |-- 7 exchanges ----->|
  |<-- preview page: notice + <iframe src=.../content>                                            |
  |-- 4 GET view /p/:id/r/:rev/content (262 ms) ---------------------------->|                    |
  |                           view Worker --POST /internal/publication/preview/read (again)      |
  |                                                                         |-- 7 exchanges ----->|
  |<-- document HTML; onLoad fires; spinner hides                                                 |
```

Every step waits for the one before it.

1. **Grant.** `DocumentView` calls `artifacts.preview` in an effect after mount (`document-view.tsx:33-40`). REST routes it to `issuePreviewGrant` (`packages/rest/src/index.ts:192`). Before the store runs, the bearer authorizer verifies the JWT against a JWKS cached per isolate (`packages/rest/src/identity.ts:20`, `27`). Then it POSTs to the auth Worker's introspection endpoint with a 3 s deadline (`identity.ts:37-43`). The store's `grant` runs in a write transaction: `authorize` (session, then admission), `canView`, the revision check, a delete of expired grants, and the insert (`packages/artifacts/src/index.ts:156-170`, `542-554`). The grant lives at most 60 s (`index.ts:165`).
2. **Redeem.** The view Worker checks Fetch Metadata and calls the panel's internal consume route over public HTTPS with a 5 s timeout (`apps/publication/src/http.ts:58-67`, `88-102`). `consume` runs a write transaction: grant and session join, admission, `canView`, delete (`index.ts:172-182`). The view Worker decrypts every older preview cookie to prune them (`http.ts:82-87`, `100`), sets the new one, and answers 303.
3. **Preview page.** The view Worker decrypts the cookie (`http.ts:75-81`) and calls `preview/read` (`http.ts:155`). `readPreview` wraps `viewerRead` in a write transaction (`index.ts:561-565`). `viewerRead` runs the session check, admission, `canView`, the publication row, the revision row, and the publication row a second time (`index.ts:184-195`, `140-145`). The page is a notice plus an iframe (`apps/publication/src/document.ts:104-108`).
4. **Content.** The iframe's request repeats step 3's backend call in full (`http.ts:151-175`), because the Worker keeps nothing between requests.

Every response carries `cache-control: private, no-store` (`http.ts:25`). With an incognito WebView that is fresh on every mount, nothing would be reused anyway.

Other costs on this path:

- **Cold isolates.** Each Worker opens its database client lazily on the first request in an isolate, which costs two PRAGMA exchanges (`packages/db/src/index.ts:8-9`). The api and auth Workers await that before handling any request (`apps/mcp/src/worker.ts:18-25`). The auth Worker's `/health` returns without touching the database (`apps/auth/src/http-core.ts:11`), yet its median is 888 ms (measured, n=28). That points at runtime initialization on cold isolates (inferred). With one user, many requests land on a cold isolate (guess).
- **Reads inside write transactions.** `access.ts` says that libSQL opens every transaction with `BEGIN IMMEDIATE`, so a read inside one waits for the write lock, and it gives reads a non-transactional path for that reason (`packages/artifacts/src/access.ts:69-71`). `readPreview` and `readPublished` still use `transaction` (`index.ts:539`, `564`). A statement inside a transaction also never gets the read retry (`packages/db/src/exchange.ts:11`).

### Panel read mode and detail

`/read` renders the list, the selected pane, and a `<template>` holding the pane of every row on the page (`apps/dashboard/src/pages/read.astro:90`). A plain click swaps in the template without a page load (`apps/dashboard/src/components/reader/reader.ts:20-32`). Only the iframe then loads: `GET /artifacts/:id/preview?revisionId=…` (`apps/dashboard/src/components/reader/ReaderPane.astro:34`).

```
browser                     panel Worker                         Turso
  |-- GET /artifacts/:id/preview (346 ms median, p90 877 ms, n=171)
  |                           middleware identity.load: session join, admission
  |                           panel.preview: authorize (session, admission), revision, links: 3 exchanges
  |<-- HTML, private, no-store
```

The middleware loads the panel identity on every request: one joined select plus an admission lookup (`apps/dashboard/src/middleware.ts:22`, `apps/dashboard/src/identity.ts:68-74`). `panel.preview` then authorizes again, which repeats the session and admission lookups (`packages/artifacts/src/panel/index.ts:212-223`). The response is `private, no-store` (`apps/dashboard/src/preview.ts:22`), and the middleware sets `no-store` on every response (`middleware.ts:25`), so moving back to an artifact downloads it again. The full detail page `/artifacts/:id` has a median of 903 ms (measured, n=9). `/read` itself has a median of 430 ms (n=97).

### Publication page

With a valid viewer cookie, `GET /a/:id` has a median of 19 ms and a p90 of 431 ms (measured, n=41). The fast median fits the request that sends a visitor without a cookie to the sign-in transaction (`http.ts:153`, `108-113`, inferred). The framed `/a/:id/r/:rev/content` has a median of 346 ms (n=7) and calls the panel's `/internal/publication/read` (median 83 ms, n=67) through `readPublished`, also inside a write transaction (`index.ts:535-540`). A first visit adds `/publication/open` on the panel, a grant, `/callback`, and a consume. That is the same shape as the mobile redeem.

## Measurements

### Production Worker wall time, last seven days

Read with `pnpm exec cf o11y telemetry query`, grouped by `$workers.event.path`, with the queries in [Read Worker invocations](../deployment.md#read-worker-invocations).

| Worker | Path | n | median ms | p90 ms | median CPU ms |
| --- | --- | --- | --- | --- | --- |
| api | `POST /v1/artifacts/:id/preview` (status 200) | 26 | 501 | 1184 | 16 (all statuses) |
| api | `POST /v1/artifacts/:id/preview` (all statuses) | 41 | 655 | 5428 | 16 |
| api | `GET /v1/artifacts/:id` | 1578 | 610 | 1113 | 14 |
| auth | `/api/auth/oauth2/introspect` | 1957 | 304 | 440 | not read |
| auth | `/health` (no database work) | 28 | 888 | 1185 | not read |
| view | `/preview` | 24 | 676 | 1191 | 15 |
| view | `/p/:id/r/:rev` | 24 | 377 | 581 | 7 |
| view | `/p/:id/r/:rev/content` | 24 | 262 | 388 | 8 |
| panel | `/internal/publication/preview/consume` | 24 | 439 | 884 | 81 |
| panel | `/internal/publication/preview/read` | 48 | 308 | 494 | 22 |
| panel | `/artifacts/:id/preview` | 171 | 346 | 877 | 21 |
| panel | `/read` | 97 | 430 | 1221 | 53 |

What limits these numbers:

- They are server wall times. They leave out the device's network round trips, TLS setup to two origins (`artifacts-api.sparkydevs.com` and `artifacts-view.yersonargotev.workers.dev`), WebView creation, and rendering.
- The 1.8 s total adds medians of different requests. It estimates one open; it was not measured end to end.
- CPU time is a few percent of wall time on every path, so the requests wait on I/O.
- The samples are small and come from one user, so the medians mix warm and cold isolates.

### Database exchanges per step, counted locally

`.test-artifacts/artifact-open-perf/count.ts` runs the real store against a scratch SQLite file and counts each libSQL call. Every awaited statement inside a transaction is one HTTP exchange to Turso, and `BEGIN` rides with the first statement (`@libsql/client` 0.18.0, `lib-esm/hrana.js`). Run it with `node --import tsx .test-artifacts/artifact-open-perf/count.ts`.

| Step | Request | Exchanges |
| --- | --- | --- |
| `issuePreviewGrant` | 1 | 7 (6 statements + COMMIT) |
| `consumePreviewGrant` | 2 | 5 |
| `readPreview` | 3 | 7 |
| `readPreview` | 4 | 7 |
| **Mobile open, store only** | | **26** |
| `panel.preview` (panel iframe) | | 3 |
| `panel.library` (`/read`) | | 5 |
| `panel.artifact` (detail) | | 6 |

These counts leave out the identity middleware, Better Auth's introspection queries, and cold-start PRAGMAs. Local wall time is about 1 ms per step, so SQL execution cost is negligible. The production cost is the network distance per exchange.

**Cost per exchange, inferred.** `preview/read` takes 308 ms for 7 exchanges, about 44 ms each. The grant fits the same figure: 304 ms of introspection plus 7 × 44 ms is about 612 ms, against 655 ms measured for all statuses. The Turso region and the Workers' colo were not checked, so whether 44 ms is distance or per-exchange overhead is open.

### The 5 s tail

Between 01:05:55 and 01:07:26 UTC on 2026-11-24, 15 `POST /v1/artifacts/:id/preview` requests returned 503. Thirteen took 5.26 to 5.52 s and two took 3.0 to 3.1 s (measured, events view). Sentry `ARTIFACTS-1`, last seen at the same second, reports a failed `select … from "session"` in `liveSession` from the iOS app on that route. That is the grant transaction's first statement. The 5 s cluster matches the single 5 s attempt that writes and transaction statements get (`packages/db/src/index-worker.ts:6`, `30`). The 3 s pair matches the introspection and JWKS deadline (`identity.ts:20`, `41`). Two `/api/auth/jwks` requests took 5.0 and 5.1 s at 01:07 and Sentry `ARTIFACTS-6` is a JWKS timeout. The likely cause is a Turso stall (inferred), but the cause was not confirmed. In that window, opening an artifact meant a spinner for 5 s and then an error.

## Improvement options

Impact is the expected saving per open at the median, unless stated. It comes from the measurements above and is inferred unless marked guess.

| # | Option | Surfaces | Expected impact | Cost | Risk |
| --- | --- | --- | --- | --- | --- |
| 1 | Cut exchanges in `viewerRead`, `grant`, and `consume`. Read outside a write transaction, drop the duplicate publication select, and send independent reads as one `client.batch` or one joined query. Do the same for `readPublished`. | mobile, publication | 26 exchanges down to about 6–8 on the mobile path, so roughly 0.8 s. It also stops reads from taking the write lock. | Medium. Store code plus `tests/preview.test.ts` and `docs/state-machines.md`. | Low to medium. Authorization must stay equivalent. A batch holds all-or-nothing semantics ([Turso TS reference](https://docs.turso.tech/sdk/ts/reference)). |
| 2 | Smart Placement for `artifacts-api`, `artifacts-panel`, and `artifacts-auth`. | all | Cloudflare's example cuts a query round trip from 20–30 ms to 1–3 ms ([Placement](https://developers.cloudflare.com/workers/configuration/placement/index.md)). Applied to 26+ exchanges, up to about 1 s, less after option 1. | Low. `WorkerConfiguration` has no `placement` field yet (`scripts/cloudflare.ts:22`), and `cf deploy` support is unverified. | Low and reversible. Each request gains one hop from the edge to the placed Worker. Check the `cf-placement` response header. |
| 3 | Cache a positive introspection result per token in the isolate for a short TTL, such as 30 s. | mobile, CLI, MCP | About 300 ms off the grant and off every other REST call. | Low. `identity.ts`. | A revoked token keeps working until the TTL ends. This needs the user's decision. |
| 4 | Stop asking for a grant and a redeem for every artifact. Let one preview cookie cover any revision the session may read for its lifetime, so later opens go straight to `/p/:id/r/:rev`. | mobile | About 1.1 s off every open after the first in a reader session: the 501 ms grant plus the 676 ms redeem. | Medium. Store, view Worker, `DocumentView` state machine, and the decision record. | Changes the security design in `docs/decisions/mobile-app.md` ("names one revision"). iOS incognito drops the cookie on each mount, so this also needs option 6. This needs the user's decision. |
| 5 | Serve the preview page and its content from one backend read. For example, the view Worker could keep the read for a few seconds in isolate memory, keyed by session, artifact, and revision, so the content request reuses it. | mobile, publication | About 260 ms per open (request 4's backend call), when the same isolate serves both requests. The hit rate is a guess. | Low to medium. | Access revoked in that window is honoured a few seconds late. `srcdoc` would remove the request but changes the frame's isolation, so leave it out. |
| 6 | Keep one WebView mounted across reader pages and navigate it, instead of remounting per artifact. | mobile | Saves WebView creation and reuses the connection and the WebContent process. Android documents that the first WebView startup blocks the UI thread ([WebViewCompat](https://developer.android.com/reference/androidx/webkit/WebViewCompat)). The size is a guess until a device measures it. | Medium. The pager renders a document per page today (`artifact-reader.tsx:70-96`). | Android incognito clears the shared jar on mount (`document-view.tsx:25`). One long-lived WebView avoids the race, but its cookies outlive pages within a reader session. |
| 7 | Get the grant earlier. Request it in `openReader` instead of after the modal mounts, and prefetch grants for the neighbours (index ±1) when a swipe settles. Use each within its 60 s. | mobile | On swipes, hides the 501 ms grant (and with option 6, the WebView setup). On the first open, saves only the modal-mount delay (guess, tens of ms). | Low to medium. `DocumentView` would accept a pre-issued grant, and `nextDocument` gains one event. | Unused grants cost a write each. The 60 s lifetime bounds them (`index.ts:165`). |
| 8 | Mark a revision's content as cacheable: `Cache-Control: private, max-age=…, immutable` on `/p/:id/r/:rev/content` and on the panel's `/artifacts/:id/preview?revisionId=…`, which revisions never change ([RFC 8246](https://www.rfc-editor.org/rfc/rfc8246.txt)). | panel, mobile with option 6 | Revisiting an artifact in panel read mode becomes instant. Mobile gains nothing while each WebView is incognito and fresh. | Low. | Content stays in the browser cache after an unshare or a sign-out until `max-age` ends. This needs the user's decision. |
| 9 | Skip the 303. `/preview` renders the page directly after it sets the cookie. | mobile | One device round trip (guess, 50–150 ms on mobile networks). | Low. | The code stays in the WebView's URL. It is single-use, so a reload shows the expired-link page. |
| 10 | Call the panel from the view Worker through a service binding instead of public `fetch` (`http.ts:60`). | mobile, publication | Small. It removes public routing and TLS on three hops per open (guess, 10–50 ms each). | Low to medium. The config type has no bindings yet. | Low. |
| 11 | Find and fix the cause of the 5 s grant failures. | mobile | Removes the worst case, a 5 s spinner followed by an error. | Unknown until diagnosed. | None. |

### Recommended order

1. **Measure on a device first** (see [open questions](#open-questions)). It is cheap, and it decides whether options 6 and 9 matter.
2. **Options 1 and 2.** Together they remove most of the measured server time. Neither changes what anyone can read.
3. **Option 3, 4, 5, or 8,** if the user accepts the revocation window it brings.
4. **Option 7,** for swipes, once the per-open cost is smaller.

## Simulator measurements

Measured on 2026-11-23 on an iPhone 17 simulator running iOS 27.2. The app was a debug development build against production, started with `EXPO_PUBLIC_OPEN_TIMING=1`. Maestro drove the taps. The flows live in `.test-artifacts/artifact-open-perf/maestro/` and the raw data in `baseline-sim.json`. The clock starts at the tap or swipe and stops at the WebView's `onLoad`.

| Open | n | Grant returned p50 / p90 | WebView starts p50 / p90 | Loaded p50 / p90 |
| --- | --- | --- | --- | --- |
| First open of an artifact | 5 | 861 / 1776 ms | 1346 / 2279 ms | 7094 / 7617 ms |
| Reopen of an artifact seen before | 15 | 769 / 863 ms | 1261 / 1367 ms | 6336 / 6690 ms |
| Swipe to the next artifact | 8 | 681 / 744 ms | 1189 / 1255 ms | 6454 / 6651 ms |

No open failed. Reopening is no faster than a first open, because nothing is cached.

**Where the time inside the WebView goes.** The WebView part takes about 5.1 s, and content size does not explain it. A 25 KB artifact without fonts took 4.8 s, and 200 to 240 KB artifacts took 4.8 to 5.5 s. `curl` from the same Mac fetches the redeem, the page and the content in about 1.7 s. A local server that answers the same 303, page and iframe with no latency separated the rest:

| Local server variant | WebView time, 4 opens each |
| --- | --- |
| `Cross-Origin-Opener-Policy: same-origin` on the 303 and the page | 3673, 3664, 3670, 3742 ms |
| COOP on the 303 only | 3887, 3824, 3498, 3698 ms |
| COOP on the page only | 3562, 3570, 3622, 3670 ms |
| No COOP | 1610, 1613, 1720, 1610 ms |

So COOP on any top-level response costs about 2.0 s per open in the simulator. The likely cause is WebKit swapping to a new web content process for a COOP response, but that is inferred, not traced. The other 1.6 s is the WebView's own floor with no network. Dropping `incognito` changed nothing, and neither did removing `onShouldStartLoadWithRequest`.

**What this changes.** For a reopen at 6.3 s, the split is about 0.8 s for the grant, 0.5 s to mount the WebView, 1.7 s for the three WebView requests, 2.0 s for COOP and 1.4 s for the WebView floor. COOP is the largest single cost, and options 1 and 2 do not touch it. COOP is a recorded security decision (`docs/decisions/artifacts.md`, `docs/decisions/catppuccin-blue.md`) for publication documents opened in a browser. A preview in the app's WebView has no opener. A real phone starts processes faster than the simulator, so the 2.0 s needs a device check before anyone relies on it.

## Decisions

The user settled these on 2026-11-23.

- **Surface.** The slow open is in the mobile app. Each open is slow, not only the first.
- **Loaded means content visible.** The clock stops when the reader shows the artifact's document, not when the reader screen appears.
- **Targets.** Under 300 ms to reopen an artifact already seen, and under 1 s cold on a good network. Both are measured on a development build against production.
- **Data and storage.** Prefetching the next and previous artifacts and keeping immutable revision content on the device are acceptable.
- **Revocation window.** An unshare or a sign-out may take up to 60 s to take effect.
- **Preview grant.** A grant keeps naming one revision for now. Option 4 waits.
- **Order.** Option 1 first, then option 2, then a device measurement before options 3 to 9.

## Open questions

These need a decision from the user or a measurement on a real device.

- **Device timing.** Nothing has measured how long a tap takes to reach `onLoad` on a phone, or how that time divides between the grant, WebView creation, the redirect, the page, and the content. Safari Web Inspector on a development build, or timestamps logged at each `DocumentEvent`, would give the split. The split decides options 6, 7, and 9.
- **Turso region and Worker colo.** `turso db show artifacts` and a `cf-ray` header from a phone would show whether 44 ms per exchange is distance. Distance makes option 2 large. Overhead makes option 1 the only lever.
- **Revocation window.** Options 3, 4, 5, and 8 trade how fast an unshare or sign-out takes effect for speed. The user decides the acceptable window: none, seconds, or one minute.
- **Preview cookie scope.** Option 4 changes "a grant names one revision" in `docs/decisions/mobile-app.md`. This is a security decision.
- **The 5 s failures.** The cause of the 01:05 UTC burst is unconfirmed. Turso's status for that window and the Sentry trace on `ARTIFACTS-1` would tell whether Turso stalled or the transactions contended.
- **Publication origin.** The view Worker stays on `workers.dev` (`docs/decisions/mobile-app.md`). The Cache API docs say that cache operations work on custom domains and don't say whether they work on `workers.dev` ([Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/index.md)). Any edge-cache option should start by moving the origin to a custom domain.

## Technique notes from primary sources

### react-native-webview

- `cacheEnabled` defaults to true. `cacheMode` is Android only, with `LOAD_DEFAULT`, `LOAD_CACHE_ELSE_NETWORK`, `LOAD_NO_CACHE`, and `LOAD_CACHE_ONLY`. `incognito` "does not store any data within the lifetime of the WebView" ([Reference](https://raw.githubusercontent.com/react-native-webview/react-native-webview/master/docs/Reference.md)).
- `useSharedProcessPool` defaults to true on iOS, and one `WKProcessPool` singleton serves every WebView in the app ([WebViewTypes.ts](https://raw.githubusercontent.com/react-native-webview/react-native-webview/master/packages/react-native-webview/src/WebViewTypes.ts), [RNCWKProcessPoolManager.m](https://raw.githubusercontent.com/react-native-webview/react-native-webview/master/packages/react-native-webview/apple/RNCWKProcessPoolManager.m)).
- `injectedJavaScriptBeforeContentLoaded` runs at document start and `injectedJavaScript` at document end ([Reference](https://raw.githubusercontent.com/react-native-webview/react-native-webview/master/docs/Reference.md), [Guide](https://raw.githubusercontent.com/react-native-webview/react-native-webview/master/docs/Guide.md)). The reader runs no JavaScript, so neither applies.
- The library documents no way to preload a WebView or reuse a mounted one for a new URL. Option 6 means changing `source` on one mounted instance.

### Native WebView startup

- Apple: a `WKProcessPool` "represents a single process that WebKit uses to manage web content." Apple gives no figure for the cost of creating the first web view ([WKProcessPool](https://developer.apple.com/documentation/webkit/wkprocesspool)).
- Android: "WebView startup is a time-consuming process… the first call to new WebView() can take longer… The Android UI thread remains blocked till the startup completes." `WebViewCompat.startUpWebView` starts it early ([WebViewCompat](https://developer.android.com/reference/androidx/webkit/WebViewCompat)). `Profile.prefetchUrlAsync` is experimental, HTTPS only, and meant to run before any WebView of the profile exists ([Profile](https://developer.android.com/reference/androidx/webkit/Profile)). react-native-webview exposes neither.

### Navigation and data prefetch

- Expo Router's `<Link prefetch>` renders the target screen off-screen ([Expo Router navigation](https://raw.githubusercontent.com/expo/expo/main/docs/pages/router/basics/navigation.mdx)). React Navigation 7's `navigation.preload` mounts a screen in the background ([navigation object](https://raw.githubusercontent.com/react-navigation/react-navigation.github.io/main/versioned_docs/version-7.x/navigation-object.md)). The reader is a `Modal` inside the tab screen, not a route, so neither applies without moving it to a route.
- The app uses no query library. `useRead` with a last-seen cache in AsyncStorage serves the lists (`apps/mobile/src/use-read.ts:8-38`, `apps/mobile/src/cache.ts`). The reader already opens on a copy of the loaded rows (`apps/mobile/src/reader.ts:32-35`), so the header needs no fetch. Only the document waits. TanStack Query's `initialData` and prefetch patterns ([prefetching](https://raw.githubusercontent.com/TanStack/query/main/docs/framework/react/guides/prefetching.md), [initial data](https://raw.githubusercontent.com/TanStack/query/main/docs/framework/react/guides/initial-query-data.md)) would not remove any request on this path.

### Cloudflare Workers

- Smart Placement (`"placement": {"mode": "smart"}`) runs a Worker near the backend it calls most. It only applies to fetch handlers, its analysis can take 15 minutes, and the `cf-placement` header reports the outcome ([Placement](https://developers.cloudflare.com/workers/configuration/placement/index.md)).
- The Cache API stores entries only in the data center that wrote them. It never caches a response with `Set-Cookie` unless the header is removed or marked `private=Set-Cookie`, and `cache.put` rejects a response whose `Cache-Control` forbids caching ([Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/index.md)).

### Turso and libSQL

- `client.batch([...], "write")` runs several statements in one implicit transaction and one request. Interactive transactions send each step as a separate call ([Turso TS reference](https://docs.turso.tech/sdk/ts/reference)). The client source confirms that `BEGIN` rides with the first statement and each later statement is its own exchange (`node_modules/@libsql/client` 0.18.0, `lib-esm/hrana.js`).
- Embedded replicas read from a local file and need a filesystem, so Workers can't use them ([embedded replicas](https://docs.turso.tech/features/embedded-replicas/introduction)).

### HTTP

- `immutable` tells a cache that a fresh response never needs revalidation, for example `Cache-Control: max-age=31536000, immutable` ([RFC 8246](https://www.rfc-editor.org/rfc/rfc8246.txt)).
- `preconnect` opens a connection to an origin early ([HTML link types](https://html.spec.whatwg.org/#linkTypes)). The reader's WebView loads JavaScript-free pages from one origin, so preconnect would help only a WebView that is already mounted.
