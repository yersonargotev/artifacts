# Pages

`tests/page.browser.proof.ts` proves a page in the panel detail and the protected publication, in light and dark, at 375 and 1280 px, in Chrome and with an inert user agent: its faces load, its attached image shows, it runs no script, it has no horizontal overflow, and its text keeps a contrast of at least 4.5. It also opens the exported `index.html` offline and checks that it is the publication's document byte for byte. `pnpm test:browser` runs it, and its screenshots go under `.test-artifacts/`.
