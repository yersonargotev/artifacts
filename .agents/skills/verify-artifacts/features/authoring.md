# Authoring and publication selection

Run `pnpm verify authoring`. The drive's assertions are in the script it runs; read them for the exact steps and end state.

It drives real HTTP MCP create, update, history and publish. Store setters and fixture setup are not authoring proof. The local helper does not prove live Claude Code or Codex clients. A retry with a changed argument, a stale publication version and competing writers are not covered here.
