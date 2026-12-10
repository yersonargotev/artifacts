# Panel browsing and preview

Run `pnpm verify preview`. The drive's assertions are in the script it runs; read them for the exact steps and end state. Chrome proofs: `tests/panel-detail.browser.proof.ts`, `tests/panel-read-mode.browser.proof.ts`, `tests/artifact-browser.proof.ts`, `tests/publication-network.proof.ts`.

A direct `/artifacts/:id/preview` request returns 403 by design; open the detail page. A screenshot or a raw HTML render does not prove containment, and neither does opening extracted HTML in another server.
