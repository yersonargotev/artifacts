# Agent guide

[README.md](README.md) describes the product.

- `pnpm check`, `pnpm lint` and `pnpm test` gate every change. `pnpm checks:changed` prints the further checks your diff needs.
- In a new worktree, run `pnpm prepare:worktree` first. Put scratch files and databases in `.test-artifacts/`.
- Run the local CLI as `pnpm artifacts …`; a global `artifacts` binary can be an older beta.
- `tests/contract-surfaces.test.ts` checks names only. A contract change also needs its schemas, enums and prose in `README.md`, `apps/cli/README.md`, `packages/*/README.md` and `skills/artifacts*/`.
