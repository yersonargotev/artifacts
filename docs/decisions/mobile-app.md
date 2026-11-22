# Mobile app

## Problem and decision

Owners and viewers need Artifacts on iOS and Android, from the App Store and Google Play, without maintaining two native apps. The app reads and manages artifacts: library, shared with me, search, detail with revision history, share, unshare and publish. Agents keep authoring artifacts; the app does not create or edit them. It needs a network connection, caches what was last seen and sends no push notifications.

Build one React Native app with Expo in `apps/mobile`, inside the pnpm workspace. It imports `@yargote/artifacts-client` and `@yargote/artifacts-contracts` as `workspace:*`, so a contract change fails `pnpm check` in the app in the same change.

## Considered options

The [cross-platform research](../research/mobile-cross-platform.md) compares the candidates against primary sources.

- **Kotlin Multiplatform with Compose Multiplatform** is stable on iOS and Android, but nothing in this repository generates an OpenAPI or JSON Schema document. The contracts are Zod schemas in TypeScript, so a Kotlin app needs a hand-written client and models that drift from them. It also has no official WebView and adds a second language for a one-person team.
- **Skip** (Swift on Android) is recent on Android, requires a Mac and has no cross-platform OAuth module.
- **Flutter** is mature but reuses no TypeScript.
- **Capacitor around the panel** reuses the most, but App Store guideline 4.2 rejects a repackaged website.

Expo reuses the typed client unchanged, and its hosted build service builds iOS without a local Mac.

## Authentication

The app signs in like the CLI: dynamic registration as a public native client with `token_endpoint_auth_method: none`, browser authorization with S256 PKCE and the REST `resource`, and the scopes `openid profile offline_access artifacts:read artifacts:write artifacts:publish`. Its redirect is `com.sparkydevs.artifacts:/oauth/callback`. The same reverse-domain name, from the owner's `sparkydevs.com` domain, is the iOS bundle ID and the Android package. It cannot change after the first store release. The scheme is a private-use reverse-domain scheme, which the installed Better Auth provider accepts for `application_type: native`. This needs no server change. The authorization page opens in the system authentication session, so no native identity SDK is needed.

Admission stays unchanged. Only `OWNER_EMAIL`, an address with a current share, or an artifact owner can sign in. The 7-day refresh token lifetime also stays; it is revisited with real use. Google sign-in is a separate later change: it admits only already-admitted addresses, disables implicit sign-up and links to the existing user when Google reports the same verified email.

## Publication view

The app opens the publication page in an in-app browser tab (SFSafariViewController, Custom Tabs). The publication origin, sandbox and connection allowlist keep isolating untrusted HTML, and the server does not change. That tab keeps its own cookies, so the first publication opened asks for one more sign-in, whose panel session lasts 30 days. iOS gets the script-free rendering, as Safari does today. Rendering artifact HTML in the app's own WebView would need a bearer content endpoint and a second isolation design, so it is rejected for now.

## Consequences

The panel, API and authorization server already serve from `sparkydevs.com`, as the [hostnames decision](hostnames.md) records, so the app never ships with `workers.dev` URLs.


REST gains a shared-with-me route that exposes the store's `listSharedWithMe`; without it a viewer sees nothing. A spike proved on an iOS simulator development build that login against production returns to the app, that the client and Zod run on Hermes, and that the artifact list loads. It also read an artifact with a base64 gzip file through `artifacts.read` and decoded it with the Buffer polyfill. Mobile end-to-end tests come after the first release; until then a development build is verified by hand.
