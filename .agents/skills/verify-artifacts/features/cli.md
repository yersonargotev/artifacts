# Standalone CLI over REST

Run `pnpm verify cli`. The drive's assertions are in the script it runs; read them for the exact steps and end state.

It runs the source CLI with an access token in the environment, so login and consent are unproven here; `pnpm test:rest-cli:browser` covers them. `pnpm test:cli-first-use` proves the packed tarball.
