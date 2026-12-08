---
name: verify-mobile
description: "Verify the iOS app on a simulator against a disposable Artifacts instance with Maestro: real sign-in, the reading list, the settings sheet, and text inside the reader's WebView. Use after changes to apps/mobile, mobile sign-in, the reader or its preview grant, or the publication's preview route, or when asked to prove the mobile app works."
---

# Verify mobile

`pnpm verify:mobile` builds the panel and runs `scripts/run.ts`, which proves one path end to end on an iOS simulator and cleans up even when it fails:

1. Uses the dedicated simulator `Artifacts Verify`, and creates it when it is missing. A booted `Artifacts Verify` means another run owns it, so the run stops.
2. Launches a verify-artifacts instance with `--secure-view` and `--email-code`, so sign-in has the two steps production has. The viewer serves HTTPS with a CA minted for the run, because WebKit drops the preview's `Secure` cookie over plain HTTP, even on loopback.
3. Creates a Markdown and an HTML artifact as the disposable owner.
4. Builds the Release app with that instance's `EXPO_PUBLIC_ARTIFACTS_API_URL` and `EXPO_PUBLIC_ARTIFACTS_VIEW_URL`, 20 s to 2 min once the native build is cached in `.test-artifacts/verify-mobile/ios-derived-data`. It runs `expo prebuild` first when `apps/mobile/ios` is missing.
5. Installs the app and the run's CA on the simulator, then runs [flows/read.yaml](flows/read.yaml): sign-in in the system sheet (email, then **Usar contraseña**), consent, both rows in the reading list, the settings sheet with the owner's name, the switch to Oscuro, each document's body text inside the WebView, and **Cerrar sesión** back to the sign-in screen. The HTML document styles both themes, so its `html-dark` screenshot shows whether the WebView follows the app's forced scheme. After the flow, the run checks in the instance database that sign-out revoked the app's refresh token.
6. Resets the simulator keychain, uninstalls the app, shuts the simulator down, and cleans up the instance.

The run passes when it prints `"status": "passed"` and exits 0. Evidence lives in the run directory, `.test-artifacts/verify-artifacts/mobile-<time>/`: `result.json` with step timings, `maestro/` with screenshots and a hierarchy for each failed step, `maestro.log`, and `xcodebuild.log`. Pass `--run PATH` below `.test-artifacts/verify-artifacts/` to name it.

## Requirements

Xcode with an iOS simulator runtime, Maestro on `PATH`, and Java 17 or later. The script uses `JAVA_HOME`, or Homebrew's `openjdk@17` when it is unset.

## Change the flow

- Taps inside the sign-in sheet land on stale coordinates while the keyboard animates. Move focus with the keyboard's Enter, and assert `focused: true` before typing.
- A list row is one accessibility element. Match it with a regex such as `.*Verify Markdown.*`.
- Failure screenshots can show the typed password. It belongs to the disposable owner and dies with cleanup.

Android is not covered yet: a Release APK refuses cleartext HTTP to the local auth and API, so it needs HTTPS there too, plus a build that trusts the run's CA. See [the research](../../../docs/research/maestro-mobile-verification.md).
