# Design canvases

Run `pnpm verify design`. The drive's assertions are in the script it runs; read them for the exact steps and end state. `tests/design-canvas.browser.proof.ts` covers the canvas in Chrome.

The ZIP manifest sorts files by path, so rebuild a snapshot in the saved read's `files` order to match its digest. A local pass does not prove a deployed Worker or live clients. Inert boards do not stop a board script that removes its own lock.
