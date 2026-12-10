# Permanent panel deletion

`tests/artifact-deletion.browser.proof.ts` proves deletion with its own disposable fixture; `pnpm test:browser` runs it.

It proves local Chrome behavior only. It does not prove deployment, or erasure of SQLite free pages, WAL files or backups.
