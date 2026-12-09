# Mobile cross-platform options for Artifacts

Researched 2026-11-22 against primary sources (official docs, release notes, repositories). Each claim cites the page it came from. Version numbers and dates were read on that day and will go stale.

## Question

The team is effectively one TypeScript developer. The stack is an Astro panel, a Cloudflare Workers backend, and a pnpm monorepo that includes the typed client `@yargote/artifacts-client`. Which cross-platform approaches could produce iOS and Android apps from one codebase? The apps need to:

- list and browse HTML documents with revision history
- render published artifacts, which are full HTML pages with embedded fonts, in a sandbox
- share by email
- sign in with OAuth 2.1 (authorization code with PKCE) against the project's own auth server

For each option, this note compares maturity on each platform, code reuse with the TypeScript backend, OAuth PKCE libraries, WebView rendering of untrusted HTML, build and CI needs, and the learning curve for a TypeScript developer.

Facts from this repository that bear on code reuse: `packages/client` depends only on `@yargote/artifacts-contracts` (workspace) and `zod` 4.6.5, and it ships TypeScript source (`"exports": { ".": "./src/index.ts" }`). `packages/contracts` depends only on `zod`. Both declare `"engines": { "node": ">=24" }` (see `packages/client/package.json` and `packages/contracts/package.json`).

## Summary table

| | Kotlin Multiplatform + Compose Multiplatform | Skip (Swift/SwiftUI to Android) | React Native + Expo | Flutter | Capacitor / web wrapper |
| --- | --- | --- | --- | --- | --- |
| iOS status | Compose Multiplatform for iOS is Stable. Latest release 1.12.2, 1.13.0-rc01 in progress | Native SwiftUI on iOS | Stable. Expo SDK 58 ships React Native 0.88 | Stable. Flutter 3.50 | Stable. Capacitor 8.6.2, 9.0.0-rc.0 in progress |
| Android status | Stable | Skip Fuse compiles Swift with the official Swift SDK for Android (Swift 6.3+). The UI is generated Jetpack Compose | Stable. New Architecture only | Stable | Stable |
| Language | Kotlin | Swift | TypeScript | Dart | TypeScript (the existing web stack) |
| Reuse of the TS client and contracts | None. Rewrite in Kotlin (Ktor plus kotlinx.serialization) | None. Rewrite in Swift | Direct: pnpm workspace import. Expo supports pnpm monorepos | None. Rewrite in Dart | Direct. Could reuse panel UI code too |
| OAuth PKCE | AppAuth through CocoaPods or cinterop, or the community kotlin-multiplatform-oidc library | AppAuth-iOS on iOS. Android needs a bridge or a Skip module (not verified) | expo-auth-session (PKCE S256 by default) or react-native-app-auth (AppAuth) | flutter_appauth (AppAuth) | @capacitor/browser plus a plugin (not verified in depth) |
| WebView for untrusted HTML | No official component. Use UIKitView with WKWebView, Android WebView, or the community compose-webview-multiplatform | SkipWeb (documented for Skip Lite) | react-native-webview, included in Expo | webview_flutter (official) | The app is itself a WebView. Artifacts would go in iframes or a second WebView |
| Needs a Mac for iOS | Yes, Xcode is required to run iOS | Yes: "macOS 15+ development machine" | No for builds: EAS Build runs iOS builds on hosted macOS | Yes, Xcode | Yes, Xcode, unless a cloud build service is used |
| App Store 4.2 risk | Low | Low | Low | Low | Highest. The guideline targets "repackaged website" apps |
| Learning curve for a TS developer | High (Kotlin, Gradle, Kotlin/Native interop, Xcode) | High (Swift, SwiftUI, Xcode, Android Studio, bridging) | Lowest among the native-UI options (React and TS) | Medium–high (Dart, widget model) | Lowest |

## Cross-cutting facts

These facts hold for every option, so they don't separate the options.

- **Every option renders HTML with the same platform engines.** react-native-webview uses WebKit on iOS and Chromium on Android ([react-native-webview Reference](https://github.com/react-native-webview/react-native-webview/blob/master/docs/Reference.md)). webview_flutter uses WKWebView on iOS and the system WebView on Android ([pub.dev](https://pub.dev/packages/webview_flutter)). SkipWeb is "Backed by `WKWebView` on iOS and `android.webkit.WebView` on Android" ([SkipWeb](https://skip.dev/docs/modules/skip-web/)). Compose Multiplatform embeds `WKWebView` through `UIKitView` ([Kotlin docs](https://kotlinlang.org/docs/multiplatform/compose-uikit-integration.html)). Isolating artifacts therefore comes down to WebView configuration (JavaScript, origin, bridge exposure, navigation policy), and that configuration is similar in every option.
- **Apple requires WebKit for web browsing.** Guideline 2.5.6: "Apps that browse the web must use the appropriate WebKit framework and WebKit JavaScript" ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)).
- **Android WebView defaults.** JavaScript is off by default: "Tells the WebView to enable JavaScript execution. The default is false." `setAllowFileAccess` defaults to false when targeting API 30 (R) and above ([WebSettings](https://developer.android.com/reference/android/webkit/WebSettings)). Wrappers can change these defaults. react-native-webview, for example, defaults `javaScriptEnabled` to true ([Reference](https://github.com/react-native-webview/react-native-webview/blob/master/docs/Reference.md)).
- **iOS JavaScript toggle.** `WKWebpagePreferences.allowsContentJavaScript` exists for this ([Apple docs](https://developer.apple.com/documentation/webkit/wkwebpagepreferences/allowscontentjavascript)). The page body did not render for the fetch tool, so its exact wording and default are not verified here.
- **OAuth in native apps should use the system browser, not an embedded WebView.** AppAuth "does not support embedded user-agents (web-views)" and uses in-app browser tabs, following RFC 8252 ([appauth.io](https://appauth.io/)). AppAuth-iOS: "Authentication is performed using `ASWebAuthenticationSession`" ([AppAuth-iOS](https://github.com/openid/AppAuth-iOS)). AppAuth-iOS 3.0.0 was the last version published to CocoaPods, and future releases ship through SwiftPM and Carthage (same source).
- **Embedding HTML is allowed with conditions.** Guideline 4.7 allows "HTML5 and JavaScript mini apps," and 4.7.2 says the app "may not extend or expose native platform APIs or technologies to the software without prior permission from Apple" ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)). Any JavaScript bridge exposed to artifact pages is relevant here.

## Kotlin Multiplatform + Compose Multiplatform

**Maturity**
- Kotlin Multiplatform lists Android and iOS as Stable. Compose Multiplatform lists Android, iOS, and Desktop as Stable and web (Wasm) as Beta. Stable means "you can use it even in the most conservative of scenarios" ([Stability of supported platforms](https://kotlinlang.org/docs/multiplatform/supported-platforms.html)).
- The FAQ says: "The Android, iOS, and desktop targets of Compose Multiplatform are Stable. You can use them in production" ([FAQ](https://kotlinlang.org/docs/multiplatform/faq.html)).
- The latest stable release is 1.12.2 (15 Oct), and 1.13.0-rc01 came out on 18 Nov. Recent iOS notes include a crash fix when a TextField loses focus behind a Dialog (1.12.2), and removal of a per-frame full-screen CPU bitmap plus a `flush()` reentrancy crash fix (1.13.0-rc01) ([releases](https://github.com/JetBrains/compose-multiplatform/releases)).
- 1.12 improved lazy-list scrolling on iOS and updated Skia to milestone 150 ([What's new in 1.12](https://kotlinlang.org/docs/multiplatform/whats-new-compose-112.html)).

**Code reuse with TypeScript.** None of the TypeScript code is reused. The client and contracts would be rewritten in Kotlin. Networking uses the Ktor client: the `Darwin` engine "targets Darwin-based operating systems, such as macOS, iOS," and Android has the `Android`, `OkHttp`, and `CIO` engines ([Ktor engines](https://ktor.io/docs/client-engines.html)). Ktor Bearer auth runs `refreshTokens {}` automatically on a 401, retries the request, and runs only one refresh for concurrent 401s ([Ktor bearer auth](https://ktor.io/docs/client-bearer-auth.html)). Ktor has no browser-based authorization-code or PKCE flow ([Ktor client auth](https://ktor.io/docs/client-auth.html)).

**OAuth PKCE**
- AppAuth (Objective-C) can be used from Kotlin through CocoaPods (`pod("AppAuth")`) or cinterop. "Pure Swift dependencies are not yet supported" ([iOS dependencies](https://kotlinlang.org/docs/multiplatform/multiplatform-ios-dependencies.html)). Because AppAuth-iOS has stopped publishing to CocoaPods after 3.0.0 ([AppAuth-iOS](https://github.com/openid/AppAuth-iOS)), the CocoaPods route may fall behind.
- Community alternative: kotlin-multiplatform-oidc. It uses ASWebAuthenticationSession on iOS and Custom Tabs on Android (both listed as stable), supports PKCE S256, and its compatibility table reaches 0.18.x with Kotlin 2.3.0 and Ktor 3.3 ([repo](https://github.com/kalinjul/kotlin-multiplatform-oidc)).

**WebView**
- Compose Multiplatform has no official WebView composable. The documented pattern wraps `WKWebView` in `UIKitView`, with a `WKNavigationDelegateProtocol` object kept with `remember` ([UIKit integration](https://kotlinlang.org/docs/multiplatform/compose-uikit-integration.html)).
- 1.10 added experimental `placedAsOverlay` and intrinsic sizing for UIKit interop views ([What's new in 1.10](https://kotlinlang.org/docs/multiplatform/whats-new-compose-110.html)).
- Community option: compose-webview-multiplatform 2.0.3 (released 30 Aug) supports Android, iOS, and Desktop. It offers `loadHtml` and HTML-file states, a JS bridge (`window.kmpJsBridge`), and a `RequestInterceptor` on Android and iOS. The repo shows 120 open issues ([repo](https://github.com/KevinnZou/compose-webview-multiplatform), [releases](https://github.com/KevinnZou/compose-webview-multiplatform/releases)).

**Build and CI.** "If you want to write iOS-specific code and run an iOS application on a simulator or real device, use a Mac with a macOS." Shared code can be written on any OS ([FAQ](https://kotlinlang.org/docs/multiplatform/faq.html)). CI needs a macOS runner for iOS. GitHub-hosted runners are available for macOS ([GitHub runners](https://docs.github.com/en/actions/concepts/runners/github-hosted-runners)). That page does not cover pricing.

**Learning curve.** The developer would need to learn Kotlin, Gradle, Compose, Kotlin/Native interop with Objective-C, and Xcode signing, and the networking layer would sit in a second language beside the TS backend.

**Fit for this team.** The UI stack is mature and production-grade on both platforms. The cost is a full rewrite of the client and contracts in a new language and toolchain, with no reuse of the TS packages.

## Skip (Swift/SwiftUI to Android) and the Swift SDK for Android

**Maturity**
- "Skip lets you write one app in Swift and SwiftUI and ship it natively on both iOS and Android." On Android, Skip produces Jetpack Compose ([Skip docs](https://skip.dev/docs/)). Skip became "completely free and open source" on 21 Jan 2026 with Skip 1.7. It is funded by sponsorship ([blog](https://skip.dev/blog/skip-is-free/)).
- Modes ([Lite and Fuse](https://skip.dev/docs/modes/)):
  - Fuse compiles Swift natively for Android and is "the mode we recommend for most apps." It adds about 60 MB to the bundle, needs bridging to call Kotlin, makes Android debugging harder, and builds slower.
  - Lite transpiles Swift to Kotlin. It supports a subset of Swift and has fewer libraries.
  - If `skip.yml` sets no mode, Lite is the default.
- The Swift SDK for Android: "Swift 6.3 includes the first official release of the Swift SDK for Android," moving "from nightly previews to an official release." Swift Java and JNI Core cover interop with Kotlin and Java ([Swift 6.3 release](https://www.swift.org/blog/swift-6.3-released/)).
  - The getting-started guide, now alongside Swift 6.4.3, requires a macOS or Linux host, an open-source toolchain (not Xcode's), and NDK LTS 30. It does not mention any UI framework ([getting started](https://www.swift.org/documentation/articles/swift-sdk-for-android-getting-started.html)).
  - The Swift Android workgroup's goal is to "add and maintain Android as an officially supported platform for the Swift language" ([workgroup](https://www.swift.org/android-workgroup/)).
  - The UI layer on Android comes from Skip, not from swift.org.

**Code reuse with TypeScript.** None. The client and contracts would be rewritten in Swift.

**OAuth PKCE.** On iOS, AppAuth-iOS uses ASWebAuthenticationSession ([AppAuth-iOS](https://github.com/openid/AppAuth-iOS)). On Android, Kotlin APIs such as AppAuth-Android are called from `#if SKIP` blocks. In Fuse, `#if os(Android)` code "cannot call Kotlin or Java APIs," and types must be bridged ([platform customization](https://skip.dev/docs/platformcustomization/)). This note did not confirm a ready-made cross-platform Skip OAuth module.

**WebView.** SkipWeb's `WebView` supports `WebEngineConfiguration`, `WebViewNavigator`, `evaluateJavaScript`, and `shouldOverrideUrlLoading` for routing links such as `mailto:`. Its docs describe it "for Skip Lite transpiled Swift." The page lists `skip-fuse-ui` as a dependency only "when `SKIP_BRIDGE` is enabled," so Fuse support is implied but not stated ([SkipWeb](https://skip.dev/docs/modules/skip-web/)).

**Build and CI.** "Skip requires a macOS 15+ development machine," plus Xcode, Android Studio, and Homebrew ([getting started](https://skip.dev/docs/gettingstarted/)). Both platforms build on macOS.

**Learning curve.** Swift, SwiftUI, Xcode, Android Studio and Gradle, and the bridging model between Swift and Kotlin.

**Fit for this team.** Skip produces a native SwiftUI app on iOS. Android support through Fuse has been official at the toolchain level only since March 2026. Nothing from the TS packages is reused, and a Mac is mandatory.

## React Native with Expo

**Maturity**
- The latest Expo SDK is 58.0.0, which targets React Native 0.88. "Each Expo SDK release targets a single React Native version" ([Expo SDK reference](https://docs.expo.dev/versions/latest/)).
- SDK 58 (15 Oct 2026) upgrades React Native from 0.86 to 0.88, is built for iOS 27, and adds Expo Modules 2.0 (beta) and prebuilt Android native libraries ([SDK 58 changelog](https://expo.dev/changelog/sdk-58)). SDK 57 came out on 30 Jun 2026 ([changelog](https://expo.dev/changelog)).
- SDK 56 raised the minimum iOS to 16.4 and the minimum Xcode to 26.4 ([SDK 56](https://expo.dev/changelog/sdk-56)).
- New Architecture: React Native 0.82 was "the first React Native that runs entirely on the New Architecture," and 0.84 (Feb 2026) removed Legacy Architecture components and made Hermes V1 the default ([React Native blog](https://reactnative.dev/blog)).
- React Native supports "the latest 3 minor series." 0.88.x is Active ([releases](https://reactnative.dev/docs/releases)).

**Code reuse with TypeScript**
- Expo supports pnpm workspaces and configures Metro automatically. Isolated installs are supported from SDK 54, and `nodeLinker: hoisted` is the fallback. Duplicate React Native versions are not supported ([monorepos](https://docs.expo.dev/guides/monorepos/)).
- `@yargote/artifacts-client` and `@yargote/artifacts-contracts` are pure TS with only `zod` as an external dependency (see the Question section), so in principle they can be imported directly. The runtime is Hermes, not Node 24. SDK 56 made `expo/fetch` the global `fetch` ([SDK 56](https://expo.dev/changelog/sdk-56)). This note did not verify that the client and zod 4.6.5 run on Hermes. See Open uncertainties.

**OAuth PKCE**
- expo-auth-session sets `usePKCE` to true and `codeChallengeMethod` to `S256` by default ("You should never use `Plain`"). It provides `useAutoDiscovery(issuer)`, `exchangeCodeAsync`, and `refreshAsync` ([AuthSession](https://docs.expo.dev/versions/latest/sdk/auth-session/)). The PKCE verifier is passed as `extraParams.code_verifier`. Expo Go can't test OAuth redirects, so a development build is required ([Expo auth guide](https://docs.expo.dev/guides/authentication/)).
- Under the hood, `openAuthSessionAsync` uses `ASWebAuthenticationSession` on iOS and Chrome Custom Tabs on Android ([WebBrowser](https://docs.expo.dev/versions/latest/sdk/webbrowser/)).
- Alternative: react-native-app-auth is a "React native bridge for AppAuth-iOS and AppAuth-Android," supports PKCE, is actively maintained by Nearform, and supports "Expo SDK 57+ with development builds" ([repo](https://github.com/FormidableLabs/react-native-app-auth)).

**WebView**
- react-native-webview is included in Expo and Expo Go, with recommended version 14.0.1 ([Expo WebView](https://docs.expo.dev/versions/latest/sdk/webview/)).
- Relevant props ([Reference](https://github.com/react-native-webview/react-native-webview/blob/master/docs/Reference.md)):
  - `originWhitelist`: an HTML string source requires `['*']`.
  - `baseUrl` sets the CORS origin.
  - `javaScriptEnabled` defaults to true.
  - `onShouldStartLoadWithRequest` is not called on the first load on Android.
  - `incognito`, `mixedContentMode`, and `allowFileAccess` (default false).
  - `setSupportMultipleWindows`: setting it to false "can expose the application to this vulnerability."
  - `webviewDebuggingEnabled` defaults to false.
  - Setting `onMessage` injects `window.ReactNativeWebView.postMessage` into the page. Leave it unset for untrusted artifacts.

**Build and CI.** "iOS builds run on macOS runners hosted in Expo's macOS cloud" ([EAS Build](https://docs.expo.dev/build/introduction/)). The current images are `macos-tahoe-26.6` with Xcode 27.x ([infrastructure](https://docs.expo.dev/build-reference/infrastructure/)). The free plan allows "up to 15 Android and 15 iOS builds." Paid plans start at $19/month ([pricing](https://expo.dev/pricing)). App Store distribution needs the Apple Developer Program ($99) ([EAS setup](https://docs.expo.dev/build/setup/)). The iOS Simulator still requires a Mac (see the Kotlin FAQ above for Apple's rule), but builds and submission don't.

**Learning curve.** The language (TS), the package manager (pnpm), and the React model carry over. New material is React Native primitives instead of the DOM, Expo Router, native configuration, and signing.

**Fit for this team.** This is the only native-UI option that reuses the existing TS client and contracts, and it is the only one that can build iOS without a local Mac. Hermes compatibility of the shared packages is the main thing to prove.

## Flutter

- **Maturity:** Flutter 3.50 is the latest stable release (11 Nov 2026) ([What's new](https://docs.flutter.dev/release/whats-new)). Impeller is the "only supported" renderer on iOS and is on by default on Android API 29+, with an OpenGL fallback ([Impeller](https://docs.flutter.dev/perf/impeller)).
- **Code reuse with TypeScript:** None. The client would be rewritten in Dart.
- **OAuth PKCE:** flutter_appauth 13.0.0 is "an abstraction around the Android and iOS AppAuth SDKs" and supports PKCE through AppAuth. Its publisher, dexterx.dev, is verified on pub.dev ([pub.dev](https://pub.dev/packages/flutter_appauth)).
- **WebView:** webview_flutter 4.14.1 is published by flutter.dev and supports Android SDK 24+ and iOS 13+. It provides `setJavaScriptMode` and a `NavigationDelegate` whose `onNavigationRequest` can return `NavigationDecision.prevent` ([pub.dev](https://pub.dev/packages/webview_flutter)).
- **Build and CI:** iOS setup requires Xcode on a Mac ([iOS setup](https://docs.flutter.dev/platform-integration/ios/setup)).
- **Learning curve:** Dart and the widget model.
- **Fit for this team:** Flutter is mature on both platforms, but the developer would learn a third language and reuse no TS code.

## Capacitor / PWA wrapper of the panel

- **Maturity:** Capacitor v8 is Active (released 8 Dec 2025). It requires Xcode 26.0, iOS 15.0, and Android API 24 ([support policy](https://capacitorjs.com/docs/main/reference/support-policy)). The latest stable is 8.6.2 and the latest prerelease is 9.0.0-rc.0, both 12 Nov 2026 ([releases](https://github.com/ionic-team/capacitor/releases)).
- **Code reuse:** Capacitor offers the most reuse. The panel's web code and the TS client run as they are in the WebView.
- **OAuth:** `@capacitor/browser` uses SFSafariViewController on iOS ([Browser](https://capacitorjs.com/docs/apis/browser)). The InAppBrowser `openInSystemBrowser` uses "SafariViewController for iOS and Custom Tabs for Android" ([InAppBrowser](https://capacitorjs.com/docs/apis/inappbrowser)). Neither page mentions ASWebAuthenticationSession. Matching AppAuth's behavior on iOS would need a community plugin, which this note did not research.
- **WebView:** The app shell is itself a WebView, so untrusted artifact HTML would be nested in iframes inside the app's own origin, or in a separate native WebView through a plugin.
- **App Store risk:** Guideline 4.2: "Your app should include features, content, and UI that elevate it beyond a repackaged website. If your app is not particularly useful, unique, or 'app-like,' it doesn't belong on the App Store." 4.2.2 excludes apps that are primarily "web clippings, content aggregators, or a collection of links" ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)). A wrapper of the existing panel is the case this guideline describes, so native features would need to justify the app.
- **Build and CI:** Xcode is required. The Mac must have Xcode 26.0 or later (support policy above).
- **Fit for this team:** This is the fastest path to a shipped binary, but it carries the highest App Store review risk, and a nested web sandbox is weaker than a dedicated native WebView.

## Open uncertainties

1. **Hermes compatibility of the shared TS packages.** `zod` 4.6.5 and the client have not been run on Hermes V1. The `engines: node >=24` field is metadata, but any Node-only API used by the client would break. A spike would settle this.
2. **Sandboxing approach for artifacts.** These sources don't decide between loading the published artifact by URL from its own publication origin and loading an HTML string with a `baseUrl`. The first keeps origin isolation from the app. With the second, the app chooses the origin. The embedded-font and CSP behavior of each was not tested.
3. **Apple WebKit pages.** The fetch tool could not read the bodies of Apple's `WKWebpagePreferences` and `ASWebAuthenticationSession` pages. Statements about them come from AppAuth and Expo docs, not Apple.
4. **SkipWeb under Skip Fuse.** It is not explicitly documented. A cross-platform OAuth module for Skip was not found.
5. **Dates on some pages.** Some pages show day and month only: Compose Multiplatform 1.12.2 (15 Oct) and compose-webview-multiplatform 2.0.3 (30 Aug). The years were inferred.
6. **React Native 0.88 release date.** The releases page says 2026-10-15 and the blog index says 19 Oct 2026.
7. **CI pricing.** GitHub macOS runner pricing and minute multipliers were not checked, and neither was the EAS free-plan reset period.
8. **App Store review outcomes.** Guideline 4.2 sets no numeric threshold. Outcomes for a Capacitor wrapper depend on reviewer judgment, which primary sources can't predict.
