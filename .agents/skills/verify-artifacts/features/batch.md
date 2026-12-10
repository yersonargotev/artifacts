# Batch

Run `pnpm verify batch`. The drive's assertions are in the script it runs; read them for the exact steps and end state.

It reaches REST only through the CLI, so MCP `artifacts_batch` is unverified by this drive (`tests/rest.test.ts` covers it). Races are covered by `tests/batch.test.ts` and the verify-batch-concurrency model.
