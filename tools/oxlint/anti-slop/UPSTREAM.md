Vendored from https://github.com/dmmulroy/anti-slop at commit `13909c9e07590f5a85d93c62712259fe14a883f7` (MIT, see `LICENSE`).

Only `no-chained-type-assertions`, `no-reflect-get`, and `no-reflect-apply` are kept, with the shared helpers they import. `index.ts` registers those three rules and `no-buffer-or-crypto-subtle`, which this project wrote and which `oxlint.config.ts` applies only to `packages/contracts/src` and `packages/client/src`. The files are ours to maintain.
