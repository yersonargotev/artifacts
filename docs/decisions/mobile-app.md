# Mobile app

## Problem and decision

Owners and viewers need Artifacts on iOS and Android, from the App Store and Google Play, without maintaining two native apps. The app is the panel's read mode adapted to a phone: a reading list with the panel's status tabs, project picker and search, and a reader that renders the document inside the app and steps to the previous or next artifact. From the reader the owner shares, unshares, publishes and opens a details sheet with the revision history. Artifacts shared with the user get the same list and reader without publishing. Agents keep authoring artifacts; the app does not create or edit them. It needs a network connection, caches what was last seen and sends no push notifications.

Build one React Native app with Expo in `apps/mobile`, inside the pnpm workspace. It imports `@yargote/artifacts-client` and `@yargote/artifacts-contracts` as `workspace:*`, so a contract change fails `pnpm check` in the app in the same change.

## Considered options

The [cross-platform research](../research/mobile-cross-platform.md) compares the candidates against primary sources.

- **Kotlin Multiplatform with Compose Multiplatform** is stable on iOS and Android, but nothing in this repository generates an OpenAPI or JSON Schema document. The contracts are Zod schemas in TypeScript, so a Kotlin app needs a hand-written client and models that drift from them. It also has no official WebView and adds a second language for a one-person team.
- **Skip** (Swift on Android) is recent on Android, requires a Mac and has no cross-platform OAuth module.
- **Flutter** is mature but reuses no TypeScript.
- **Capacitor around the panel** reuses the most, but App Store guideline 4.2 rejects a repackaged website.

Expo reuses the typed client unchanged, and its hosted build service builds iOS without a local Mac.

## Authentication

The app signs in like the CLI: dynamic registration as a public native client with `token_endpoint_auth_method: none`, browser authorization with S256 PKCE and the REST `resource`, and the scopes `openid profile offline_access artifacts:read artifacts:write artifacts:publish`. Its redirect is `com.sparkydevs.artifacts:/oauth/callback`. The same reverse-domain name, from the owner's `sparkydevs.com` domain, is the iOS bundle ID and the Android package. It cannot change after the first store release. The scheme is a private-use reverse-domain scheme, which the installed Better Auth provider accepts for `application_type: native`. Dynamic registration allows this scheme by name and rejects every other non-loopback redirect, as [identity](identity.md) describes. The authorization page opens in the system authentication session, so no native identity SDK is needed. On iOS the app asks for an ephemeral session, which shares no cookie with Safari or with the previous sign-in, so signing out and in again can switch accounts. Android's Custom Tabs ignore that option and keep the sign-in server's session, so there the next sign-in continues as the same account until that session ends or the user signs out of it in the browser. Sending `prompt=login` does not help: the sign-in page continues the authorization with the original query, which still asks for a login, so the page returns to itself.

Admission stays unchanged. Only `OWNER_EMAIL`, or an address with a current share when the server allows guests, can sign in. A guest gets only the read scopes, as [sharing](sharing.md#guest-scopes) describes. The 7-day refresh token lifetime also stays; it is revisited with real use. Google sign-in is a separate later change: it admits only already-admitted addresses, disables implicit sign-up and links to the existing user when Google reports the same verified email.

## Reading inside the app

The first release opened the publication page in an in-app browser tab. The owner found that too basic: reading is the app's main job, so the document renders inside the app, as it does in the panel's read mode. This replaces the earlier rejection of a WebView.

The app's WebView loads documents only from the publication origin, so the origin, sandbox, policy and connection allowlist that isolate untrusted HTML in a browser also isolate it in the app. The app holds a bearer token, not a panel cookie, so REST issues a preview grant: a single-use code that lives about a minute and names one revision the caller may read. The WebView opens the publication origin with that code, and the publication Worker redeems it like the publication grant it already redeems and keeps a session cookie inside the WebView. The owner reads the head revision, published or not. A user the artifact is shared with reads only the published revision, because a share grants access to the publication.

iOS gets the script-free rendering, the same rule the panel applies to Safari, because the iOS WebView uses the same engine. The Worker reads that from the WebView's User-Agent, as it does for a browser, and the preview page then puts the panel's "Vista sin interactividad" notice above an HTML document, for the owner and for a user the artifact is shared with alike. The app draws no label of its own, because only the Worker knows which rendering it served, and a shared user's row does not say the artifact's kind. The Android WebView gets the same script-free rendering and notice until a device proves that it enforces the connection allowlist. The Worker admits a redeem only when `Sec-Fetch-Site` is `none`, which the app's WebView sends for the load it starts, or `same-origin`. It refuses a redeem that a link on another site starts (`cross-site` or `same-site`), and one without the header, because an engine without Fetch Metadata cannot tell such a link apart. The app supports no engine without it: iOS 16.4, the app's minimum, is the first WebKit that sends it. So whoever opens an unredeemed link from another app within its 60 seconds gets the issuer's preview cookie for that one revision. The content still runs in the publication's sandbox. Documents load only online; without a connection the reader says so and offers a retry, while the list keeps its cache.

The WebView loads only the publication origin and refuses other schemes, so untrusted content cannot launch other apps. On iOS a tapped http(s) link in a Markdown artifact opens in an in-app browser tab, which shares nothing with the reader. A link inside an HTML artifact does nothing, because its sandboxed frame may not navigate the top frame and the page's `frame-src 'self'` stops it from loading another site. Android's WebView event says neither which frame moves nor why, so the Android reader refuses every move off the publication origin; no Android device has run the reader yet. The reader keeps one WebView at a time with incognito storage. On iOS that gives each WebView its own store, which dies with it, so a preview cookie does not outlive the reader or the session. On Android incognito instead clears the app's shared cookie jar when a WebView mounts, so the last preview cookie stays after the reader closes or the owner signs out, until the next reader opens or the cookie expires. It expires an hour after the redeem, or sooner when the session that issued it ends first. Compartir opens the share flow, not a system share of the link, because a publication opens only for the people it is shared with.

The reading list needs the panel's library query, with search, status filter, per-status counts and per-project counts. REST gains a library route that serves it; the artifact list route stays unchanged for the CLI and MCP.

**Rejected.** Keeping the in-app browser tab leaves the app without a reader. Loading the publication URL in the WebView reads only published revisions and asks for one more sign-in. Rendering artifact HTML from a bearer content endpoint on the app's own origin would need a second isolation design.

## Settings

The avatar in the tabs header opens a native bottom sheet with Account, Appearance and About. It is an expo-router form sheet that fits its contents. The avatar shows the user's initials once the name is known, and the person symbol until then, as on a first launch offline.

Account shows the name and "Cerrar sesión". The name comes from the authorization server's userinfo endpoint with the app's access token, whose audience includes that endpoint, so REST needs no change. The name lives in the last-seen cache, so sign-out clears it. Sign-out revokes the refresh token at the authorization server, as the CLI's logout does, but does not wait for the answer: an offline sign-out still ends the session on the device, and the token then lives until it expires. Access tokens already issued stay valid until they expire.

Appearance offers Sistema, Claro and Oscuro, and Sistema is the default. The choice belongs to the device and survives sign-out. The app applies it with React Native's `Appearance.setColorScheme` before its first render, so no frame shows the other scheme. The reader follows it too. The publication sets no theme, and a document that supports both themes follows `prefers-color-scheme`, which the iOS WebView takes from the app's forced scheme. A document with one mode only stays as it is. Rendered Markdown has a light and a Grafito dark style and follows the scheme too. The stack sets the status bar style from the scheme, because the screens' automatic style reads it once and misses a scheme forced later. Whether the Android WebView follows the app's forced scheme is unproven until a device runs it.

About shows the app version and opens the web panel in an in-app browser tab. Offline data, text size and parity with the panel's settings are out of scope.

## Consequences

The panel, API and authorization server already serve from `sparkydevs.com`, as the [hostnames decision](hostnames.md) records, so the app ships no `workers.dev` URL for them. The publication origin stays on `workers.dev`, because that decision keeps untrusted HTML off the panel's site.


REST gains a shared-with-me route that exposes the store's `listSharedWithMe`; without it a viewer sees nothing. A spike proved on an iOS simulator development build that login against production returns to the app, that the client and Zod run on Hermes, and that the artifact list loads. It also read an artifact with a base64 gzip file through `artifacts.read` and decoded it with the Buffer polyfill. `pnpm verify:mobile` ([verify-mobile](../../.agents/skills/verify-mobile/SKILL.md)) proves sign-in, the reading list, and the reader on an iOS simulator with Maestro.
