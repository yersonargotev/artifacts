# Shared publication viewers

Run `pnpm verify sharing`. The drive's assertions are in the script it runs; read them for the exact steps and end state. It needs guests, which `pnpm verify` enables. Chrome proofs: `tests/panel-share.browser.proof.ts`, `tests/invitations.browser.proof.ts`, `tests/artifact-browser.proof.ts`.

It never calls the CLI `share`, `shares` or `unshare` commands; `tests/cli-client.test.ts` covers them.
