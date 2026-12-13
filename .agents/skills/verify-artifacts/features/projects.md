# Projects

Run `pnpm verify projects`. The drive's assertions are in the script it runs; read them for the exact steps and end state. Chrome proofs: `tests/panel-move.browser.proof.ts`, `tests/panel-dialog.browser.proof.ts`, `tests/panel-read-mode.browser.proof.ts`.

Open the Información tab by keyboard: pointer clicks below the preview iframe are intercepted. With JavaScript, Enter in Proyecto marks the highlighted project and a second Enter moves; a blank search still lists every project. Without JavaScript, Enter submits the first button, so Quitar must stay after Mover.
