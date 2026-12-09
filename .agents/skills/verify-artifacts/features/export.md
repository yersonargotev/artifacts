# Historical export

Run `pnpm verify export`. The drive's assertions are in the script it runs; read them for the exact steps and end state. `tests/artifact-browser.proof.ts` covers export in Chrome.

The detail menu item proves the selected revision only, not the history row's download link. Compare decoded ZIP bytes, not base64 or file names.
