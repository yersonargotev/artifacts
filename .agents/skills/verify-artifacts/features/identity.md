# Identity and sessions

Run `pnpm verify identity`. The drive's assertions are in the script it runs; read them for the exact steps and end state. It revokes every session, so the run cannot drive another feature afterwards. Chrome proofs: `tests/browser.proof.ts`, `tests/sign-in-code.browser.proof.ts`, `tests/email-code.browser.proof.ts`.

Panel logout and global logout differ, so check MCP access after each. The signed-out screen cannot tell them apart.
