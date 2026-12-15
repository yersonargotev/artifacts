# View transitions for filtering and switching projects

Researched 2026-11-28 against primary sources: the CSS View Transitions Level 1 and Level 2 drafts, MDN and its browser-compat-data, Chrome developer docs, the WebKit blog, Mozilla release notes and Bugzilla, caniuse, the Astro docs, and the Astro 7.3.8 source installed in this repository. Each claim names its source. **Sourced** means a primary source states it. **Inferred** means it follows from sourced facts but no source states it. No claim here was measured in a browser.

## Overview

Filtering inside a project (`/?project=Ecommerce&status=published`) and switching projects are both full same-origin GET navigations. Cross-document view transitions cover them. The panel opts in with one CSS rule on every page and needs no router and no change to how pages load.

```css
@view-transition {
  navigation: auto;
}
```

As of 2026-11-28 the rule works in Chrome and Edge 126+, and in Safari 18.2+ on macOS and iOS. Firefox ships it in 162, due 2026-12-08. Until then Firefox navigates normally with no animation. A reload never animates.

Astro's `<ClientRouter />` is not needed for this. It turns the panel into a client-side router and adds script and island lifecycle costs. Astro's own docs say native transitions "simply add animations" to a multi-page app.

## Browser support

| Feature | Chrome / Edge | Safari macOS / iOS | Firefox |
| --- | --- | --- | --- |
| Same-document, `document.startViewTransition()` | 111 | 18.0 | 144 |
| Cross-document, `@view-transition` with `navigation` and `types` | 126 | 18.2 | 162 |

- Chrome: "Same-document view transitions are supported in Chrome from Chrome 111." "Cross-document view transitions are supported in Chrome 126 and greater." Edge shows the same versions ([Chrome, View transitions](https://developer.chrome.com/docs/web-platform/view-transitions)). Sourced.
- Chrome 126 limits cross-document transitions to main-frame navigations ([Chrome, cross-document](https://developer.chrome.com/docs/web-platform/view-transitions/cross-document)). Sourced.
- Safari: "WebKit for Safari 18.2 adds support for cross-document View Transitions with @view-transition." Safari 18.2 ships on iOS 18.2, iPadOS 18.2, and macOS 15.2, Sonoma, and Ventura ([WebKit, Safari 18.2](https://webkit.org/blog/16301/webkit-features-in-safari-18-2/)). Sourced.
- Firefox 144 (2025-10-14) supports the View Transition API "for SPAs (single-page applications)" ([MDN, Firefox 144](https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/144)). Sourced.
- Firefox 162 is in beta and "ships on December 8, 2026". Its notes say "Cross-document view transitions are now enabled by default on all channels" ([MDN, Firefox 162](https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/162), [bug 2088945](https://bugzil.la/2088945)). Sourced.
- browser-compat-data lists `@view-transition`, `navigation`, and `types` as Chrome 126, Firefox 162, and Safari 18.2, with no flags ([BCD view-transition.json](https://raw.githubusercontent.com/mdn/browser-compat-data/main/css/at-rules/view-transition.json)). Sourced.
- caniuse still marks Firefox 144 to 164 as partial for cross-document transitions ([caniuse, cross-document](https://caniuse.com/cross-document-view-transitions)). It lags the Firefox 162 release note. Same-document support is listed as Chrome 111, Safari 18.0, and Firefox 144 ([caniuse, view transitions](https://caniuse.com/view-transitions)). Sourced.

## Which navigations animate

The Level 2 draft defines `navigation: auto` this way: "The transition will be enabled if the navigation is same-origin, without cross-origin redirects, and whose NavigationType is traverse, or push or replace, with user navigation involvement not equal to `"browser UI"`." The note under it excludes "navigating via the URL address bar or clicking a bookmark, as well as any form of user or script initiated reload" ([css-view-transitions-2, navigation descriptor](https://drafts.csswg.org/css-view-transitions-2/#view-transition-navigation-descriptor)). Sourced.

The eligibility algorithm returns false when the navigation type is `reload`, when the origins differ, or when the new document came through cross-origin redirects on a new navigation. It returns true for `traverse`, and false for any other browser UI navigation ([css-view-transitions-2, check eligibility](https://drafts.csswg.org/css-view-transitions-2/#check-eligibility)). Sourced.

The same algorithm lets the browser drop the author's transition when it shows its own navigation experience, "e.g. a gesture-based transition for a back navigation" ([css-view-transitions-2, check eligibility](https://drafts.csswg.org/css-view-transitions-2/#check-eligibility)). Sourced. Safari's swipe back is that case (Inferred; Astro's router source names the Safari swipe gesture for it, `dist/transitions/router.js:377`).

What this means for the panel:

| Navigation | Animates | Why |
| --- | --- | --- |
| Click a filter link or project link | Yes | `push`, started from page content. |
| Submit a GET filter form | Yes | The draft lists "submitting a form" as a user-initiated navigation ([activation](https://drafts.csswg.org/css-view-transitions-2/#activating-cross-document-view-transition)). |
| Same path, different query string | Yes | The rule checks origin and navigation type, not path. Inferred from the algorithm. |
| `location.assign()` or `replace()` from a script | Yes | `push` or `replace` without browser UI involvement. Inferred from the algorithm. |
| Back and forward | Yes, unless the browser plays its own gesture | `traverse` always qualifies. |
| Reload, address bar, bookmark | No | Excluded by the note above. |
| Login redirect through the auth origin | No | Cross-origin redirect. |

## Constraints

- **Both pages opt in.** "Both the current and destination documents of the navigation need to be on the same origin, and opt-in to the view transition" ([MDN, Using the View Transition API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API/Using)). Sourced. Putting the rule in the shared layout covers every panel page (Inferred).
- **Timeout.** The draft lets the user agent skip a transition after "an implementation-defined duration" with a `TimeoutError` ([css-view-transitions-2](https://drafts.csswg.org/css-view-transitions-2/)). Chrome uses four seconds. A navigation that takes "more than four seconds in Chrome's case" skips the transition with a `TimeoutError` ([Chrome, cross-document](https://developer.chrome.com/docs/web-platform/view-transitions/cross-document)). Sourced. A skipped transition still navigates. Only the animation is lost (Inferred).
- **Paint holding.** Chrome 159 clears the previous page 4 s after a commit. If the new page has not been revealed by then, it skips the incoming transition and rejects `ready` with `InvalidStateError: Transition was aborted because of invalid state. Page already revealed` before `pagereveal`, so no listener receives the transition and the rejection goes unhandled (Chromium 159.0.8154.59 source, `RenderWidgetHostImpl::ClearDisplayedGraphics` and `WebFrameWidgetImpl::NotifyClearedDisplayedGraphics`). Sourced. Measured on 2026-12-14 in #343: with the CPU throttled 4× and 12 proofs in parallel, 6 % to 17 % of panel proof runs hit it. With that throttling the skip lands before the page's first script, so neither `document.activeViewTransition` nor `pagereveal` ever holds the transition. Chrome dispatches `unhandledrejection` after that script has run, so a listener there is the only place the panel can handle it (Measured).
- **Slow server.** The old page is captured at `pageswap`, which fires "before the last frame of the old page renders" ([Chrome, cross-document](https://developer.chrome.com/docs/web-platform/view-transitions/cross-document)). Sourced. While the request is in flight the old page behaves as in any normal navigation (Inferred). After the response arrives, the old snapshot stays on screen until the new page is no longer render-blocked. The draft warns that "overusing the render-blocking mechanism could make it so that the old state remains frozen for a long time" ([css-view-transitions-2, waiting for stable state](https://drafts.csswg.org/css-view-transitions-2/#waiting-for-stable-state)). Sourced.
- **Render blocking.** `<link rel="expect" href="#lead-content" blocking="render">` holds the first render of the new page until the parser reaches that element. It "means that the element should be present in the DOM, not that the content should be loaded". Chrome advises measuring Core Web Vitals before blocking render by default ([Chrome, cross-document](https://developer.chrome.com/docs/web-platform/view-transitions/cross-document)). Render-blocking `script`, `link`, and `style` elements must sit in the `head` ([MDN, Using](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API/Using)). Sourced.
- **Input during the transition.** While a document's rendering is suppressed for a transition, "all pointer hit testing must target its document element, ignoring all other elements". During the animation, captured elements "do not respond to hit-testing (as if they had pointer-events: none)" ([css-view-transitions-1](https://drafts.csswg.org/css-view-transitions-1/)). Sourced. Clicks during the animation land on the root, not on rows or buttons. Short animations keep that window small (Inferred).
- **Unique names.** "If two rendered elements have the same view-transition-name at the same time, the transition will be skipped" ([Chrome, same-document](https://developer.chrome.com/docs/web-platform/view-transitions/same-document)). Sourced. A list that names each row needs one distinct name per row, for example derived from the artifact id (Inferred).
- **Classes.** "The view-transition-class can be used to apply the same style rule to multiple named view transition pseudo-elements" ([css-view-transitions-2](https://drafts.csswg.org/css-view-transitions-2/)). Sourced. Firefox 144 lists `view-transition-class` among its supported properties ([MDN, Firefox 144](https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/144)). Sourced.
- **Types.** `@view-transition { types: slide; }` sets types on the transition for both documents ([MDN, @view-transition](https://developer.mozilla.org/en-US/docs/Web/CSS/@view-transition)). Types set from script "are not automatically carried over from the ViewTransition object on the old page", and they clear when the transition finishes ([Chrome, cross-document](https://developer.chrome.com/docs/web-platform/view-transitions/cross-document)). Sourced. A filter change and a project switch can get different types only by setting `e.viewTransition.types` in `pageswap` or `pagereveal` (Inferred).
- **pageswap and pagereveal.** Both "get fired for every same-origin cross-document navigation". The `pagereveal` listener must be registered "in a classic parser-blocking script in the `<head>`". `pageswap` exposes `e.activation`, and the new page reads `navigation.activation` for the navigation type and history entries ([Chrome, cross-document](https://developer.chrome.com/docs/web-platform/view-transitions/cross-document)). If the redirect chain has a cross-origin URL, `activation` is `null` ([MDN, Using](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API/Using)). MDN marks `navigation.activation` Baseline 2026 ([MDN, Navigation.activation](https://developer.mozilla.org/en-US/docs/Web/API/Navigation/activation)). Sourced.
- **CSP.** The CSS opt-in needs no script (Sourced, the rule above is pure CSS). The events need a classic script in the `head`. Under a strict CSP that script must be an external file or carry a nonce or hash (Inferred).
- **BFCache.** MDN's example clears `view-transition-name` after the snapshot to stop "naming conflicts resulting from the page state persisting in BFCache" ([MDN, Using](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API/Using)). Sourced. Names set in CSS do not need this. Names set from script in `pageswap` do (Inferred).
- **Reduced motion.** Chrome suggests `animation: none !important` on `::view-transition-group(*)`, `::view-transition-old(*)`, and `::view-transition-new(*)` inside `@media (prefers-reduced-motion)`, or a subtler animation, because the preference "doesn't mean the user wants no motion at all" ([Chrome, same-document](https://developer.chrome.com/docs/web-platform/view-transitions/same-document)). Sourced. The draft adds no automatic reduced-motion behavior (Inferred: neither draft's source mentions `prefers-reduced-motion`).

## Astro

- `<ClientRouter />` "intercepts page navigation". It turns "your multi-page app into a single-page app", with "benefits, like shared state across pages and persistent elements, and some drawbacks, such as needing to manually reinitialize scripts or state after navigation". Native transitions "don't alter the core functionality of a multi-page application" and "simply add animations". As browser standards evolve, the router "will increasingly become unnecessary" ([Astro, View transitions](https://docs.astro.build/en/guides/view-transitions/)). Sourced.
- In Astro 7.3.8 the router fetches the next page, then calls `document.startViewTransition()` to swap the DOM (`node_modules/astro/dist/transitions/router.js:373`). It detects support with `!!document.startViewTransition` (`router.js:5`). Sourced from the installed source.
- The router intercepts same-origin GET and POST form submissions and builds the GET URL from the form data (`node_modules/astro/components/ClientRouter.astro`, the `submit` listener). `data-astro-reload` opts a link or form out ([Astro, View transitions](https://docs.astro.build/en/guides/view-transitions/)). Sourced.
- Bundled module scripts "are only ever executed once". Inline scripts re-run only with `data-astro-rerun`. Code that must run on every navigation listens for `astro:page-load` ([Astro, View transitions](https://docs.astro.build/en/guides/view-transitions/)). Sourced.
- Islands are replaced on each navigation unless marked `transition:persist`. With it, the island keeps "its current state" and re-renders with new props. `transition:persist-props` also keeps the old props. "Not all state can be preserved in this way" ([Astro, View transitions](https://docs.astro.build/en/guides/view-transitions/)). Sourced.
- `transition:name` pairs elements across pages and "can only be used once on each page" ([Astro, View transitions](https://docs.astro.build/en/guides/view-transitions/)). Sourced. Without the router, plain `view-transition-name` in CSS or a `style` attribute does the same job (Inferred).
- The router's fallback options for browsers without `startViewTransition` are `animate` (default), `swap`, and `none` ([Astro, View transitions](https://docs.astro.build/en/guides/view-transitions/)). Its stylesheet disables its animations under `prefers-reduced-motion` (`node_modules/astro/components/viewtransitions.css:56`). Sourced.

For a panel whose pages are full navigations with `client:load` React islands, native cross-document transitions keep today's load path. The router would add a second navigation model and change when islands mount (Inferred).

## Fallback

- `@view-transition` "conforms with the forward-compatible parsing requirement of CSS" ([css-view-transitions-2](https://drafts.csswg.org/css-view-transitions-2/)). Sourced. A browser that does not know the rule drops it and navigates as before (Inferred from CSS forward-compatible parsing).
- Firefox 144 to 161 support same-document transitions but not cross-document ones ([MDN, Firefox 144](https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/144), [MDN, Firefox 162](https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/162)). Sourced. They navigate with no animation (Inferred).
- Feature detection for same-document code is `if (!document.startViewTransition) { updateDOM(); }` ([MDN, startViewTransition](https://developer.mozilla.org/en-US/docs/Web/API/Document/startViewTransition)). Sourced.

## This panel

Measured on 2026-11-28 with Chrome 158 through Playwright, against a stand-in page at `/` that differs only in its query string, carries `@view-transition { navigation: auto; }`, and holds an iframe like the reader pane. The script is `.test-artifacts/vt-proto.mjs`, which git ignores. It records `Boolean(event.viewTransition)` in `pagereveal` for each navigation.

| Navigation | Panel equivalent | Transition |
| --- | --- | --- |
| Link click, `?project=Ecommerce` to `&status=published` | `StatusTabs.astro`, `SortMenu.astro`, the picker's no-JS links | Yes |
| `location.assign` to another project | `go` in `ProjectPicker.tsx` | Yes |
| GET form submit | `SearchForm.astro` | Yes |
| Back | Back after a filter | Yes (`traverse`) |
| Reload | Reload | No |
| Server answers after 1.5 s and after 5 s | A slow Turso read | Yes in both |
| `reducedMotion: 'reduce'` | An owner with reduced motion | Yes, the browser does not skip it |

The 5 s row shows that Chrome's four-second limit does not count the wait for the server. The old page stays on screen during that wait, as on any navigation. The limit applies after the response arrives (Inferred from the measurement; the Chrome article does not say where the clock starts).

What the panel already has:

- Every filter and project change is a full GET navigation to `/` built by `readerHref` in `apps/dashboard/src/urls.ts`. Nothing uses `ClientRouter` or `startViewTransition`.
- The CSP in `apps/dashboard/astro.config.mjs` allows `'unsafe-inline'` styles, `'self'` scripts, and inline scripts whose hash it lists in `scriptDirective.hashes`. The `@view-transition` rule can live in `panel.css`. A `pageswap` or `pagereveal` listener must be a classic script, inline with its hash or bundled, not a module.
- Selecting a row, `j` and `k`, the strip, and Back inside one page are same-document swaps in `show` in `apps/dashboard/src/components/reader/reader.ts`. Cross-document transitions never touch them. They would need `document.startViewTransition` around `show`.
- `docs/decisions/catppuccin-blue.md#motion` makes the command palette and the list toggle instant because they are keyboard actions, and `tests/panel-conventions.test.ts` requires every duration and easing to come from the motion tokens and the reduced-motion rule to keep only fades. A transition must use `--dur-*` and `--ease-*` and fall back to a plain crossfade, or nothing, under `prefers-reduced-motion`.

Open questions a real-panel proof must settle:

- The reader pane's iframe starts blank in the new page. The snapshot may show an empty pane that pops in later (Guess).
- The project picker closes its popup in `go` right before `location.assign`. The old snapshot may catch the popup mid-exit (Guess).
- A `view-transition-name` on the list, the top bar, or the strip must stay unique per page, or the whole transition is skipped (Sourced above).
