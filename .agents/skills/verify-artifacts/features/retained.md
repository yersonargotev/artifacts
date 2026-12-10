# Exact retained artifact

`node --import tsx .agents/skills/verify-artifacts/scripts/verify-retained.ts --config CONFIG --storage-state STATE` verifies an existing saved revision without changing anything. `parseRetainedVerificationConfig` in `scripts/retained.ts` defines the configuration. Proofs: `tests/retained-verification.browser.proof.ts`, `tests/retained-browser.proof.ts`.

Give it a full independent `artifacts_read`; a compact read lacks the snapshot bytes. A connected browser-control tab supplies no Playwright context, so it allows only partial inspection: report persistence, local rendering, hosted rendering and publication separately, name the unchecked parts, and never report the complete verifier's pass.
