# Pages

`tests/page.browser.proof.ts` proves a page in the panel detail and the protected publication, in light and dark, at 375 and 1280 px, in Chrome and with an inert user agent: its faces load, its attached image shows, it runs no script, it has no horizontal overflow, and its text keeps a contrast of at least 4.5. It also opens the exported `index.html` offline and checks that it is the publication's document byte for byte. `pnpm test:browser` runs it, and its screenshots go under `.test-artifacts/`.

`tests/page-specimen.browser.proof.ts` renders the specimen page, which uses every component, in each direction and theme at 375 and 1280 px. It checks that the page has no horizontal overflow, runs no script, keeps text contrast of at least 4.5, names every chart for screen readers, and opens an expandable row without a script, and that a built panel does not serve `/specimen`. CI uploads its screenshots from `.test-artifacts/page-specimen/`.
