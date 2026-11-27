# Projects

Build the panel and start a fresh run with `pnpm build && node --import tsx .agents/skills/verify-artifacts/scripts/control.ts launch --run .test-artifacts/verify-artifacts/projects-run`.

An owner files artifacts under named projects from MCP or the CLI, finds a project's artifacts, moves an artifact between projects from MCP, the CLI, or the panel, and browses projects from the panel index and read mode's project picker. A project is a label on the artifact, outside its immutable revisions. It exists while at least one artifact carries it.

## Sub-features

- `projects-create` files a new artifact with `artifacts_create` `project`. A name that matches an existing project regardless of letter case reuses its stored spelling.
- `projects-list` filters `artifacts_list`, `artifacts list --project`, and `GET /v1/artifacts?project=` by project, matched without regard to letter case.
- `projects-summary` returns each project and its artifact count from `projects_list`, `artifacts projects`, and `GET /v1/projects`.
- `projects-move` changes or clears a project with `artifacts_move`, `artifacts move ID --project NAME`, or `--no-project`. It keeps the head revision and publication.
- The rail links to `Modo lectura` for the current scope and to `Proyectos` at `/projects`. The index has exactly one active rail item. Its top bar title is Proyectos.
- `projects-index` shows real project names, artifact counts, inclusive publication counts, and the three newest title links per project. The green tally excludes pending changes. Yellow shows pending changes and gray shows unpublished artifacts. Update times come from the current head revision. Cards use recent update order.
- The index shows the unfiled card only when it has artifacts. `Asignar proyecto` opens Sin proyecto in read mode at `/?unfiled=1`, and `Abrir proyecto NAME` opens `/?project=NAME`. With no unfiled artifacts the project grid fills the width. Native project and title links work without JavaScript.
- `projects-read-mode` scopes read mode at `/` with the project picker `Proyecto: NAME. Cambiar de proyecto`. Its dialog `Elegir proyecto` lists `Todos los proyectos` and `Sin proyecto`, then each project with its count, and marks the current scope. Todos los proyectos groups rows under project headings. Inside a project the breadcrumb names the project in its stored spelling, the status tabs partition the project's artifacts and keep the scope, and a project that lost its last artifact shows `Aún no hay artefactos aquí.` and leaves the picker.
- `projects-panel` links the project from the artifact detail breadcrumb and the project chip in `Información`, both to read mode for that project. The rail marks `Modo lectura` for the artifact's project.
- `projects-panel-move` opens a `Mover 1 artefacto` dialog from the `Mover` link beside the project in the detail's `Información` card or from `Mover a proyecto` in the detail title menu. The dialog shows the current project and a `Proyecto` Combobox with matching names, other projects, and an explicit create choice. `Mover al proyecto` files the artifact and opens the destination project in read mode. `Quitar del proyecto` appears only for a filed artifact and returns to Sin proyecto in read mode. An invalid name returns 400 with an inline error.
- `projects-panel-retry` replays a resubmitted move form by its retained request ID and answers a changed resubmission with 409. The drive posts both resubmissions over HTTP. The 503 retry page after an uncertain write is covered only at module level by `tests/move-form.test.ts`.
- `projects-retry` recovers a lost CLI move with `retry`. `tests/cli-client.test.ts` covers it; the drive does not.
- `projects-empty` explains how assigning a project when creating or moving an artifact creates the project. The drive checks an empty owner and an unfiled-only owner. Moving the last member through MCP removes the project from the index and the project picker.

## How to get to it (user POV)

- From an MCP client, pass `project` to `artifacts_create`, call `projects_list`, filter `artifacts_list` with `project`, and call `artifacts_move`.
- From a terminal, run `artifacts create --snapshot FILE --project NAME`, `artifacts projects`, `artifacts list --project NAME`, and `artifacts move ID --project NAME` or `--no-project`.
- In the panel, sign in to read mode at `/`. Choose **Proyecto** above the list, or press `g`, and pick a project such as `Beta`. Or choose **Proyectos** in the rail to open the index, then **Abrir proyecto**, a recent title, or **Asignar proyecto**. Search, publication filters, and pagination keep the selected project. Choose a row and its `Detalle` link to open the artifact, where `Información` shows the project. To move it, choose `Mover` beside the project or `Mover a proyecto` from the detail page's `Menú de TITLE` menu. Type or pick a name in `Proyecto` and choose `Mover al proyecto`, or choose `Quitar del proyecto`.
- The header search submits a normal GET to `/`. Inside a project it says `Buscar en NAME…` and keeps the hidden `project` field. Inside Sin proyecto it keeps `unfiled=1`. Search also keeps the selected publication filter and starts at the first result page. The header breadcrumb starts at `Todos los proyectos` and, inside a scope or on a detail page, links the project or Sin proyecto.

## Driving it with control.ts (HTTP MCP + source CLI + Playwright)

```sh
R=.test-artifacts/verify-artifacts/projects-run
node --import tsx .agents/skills/verify-artifacts/scripts/control.ts launch --run "$R"
node --import tsx .agents/skills/verify-artifacts/scripts/control.ts doctor --run "$R"
node --import tsx .agents/skills/verify-artifacts/scripts/control.ts drive projects --run "$R"
node --import tsx .agents/skills/verify-artifacts/scripts/control.ts cleanup --run "$R"
```

The drive first signs in with no artifacts and checks the empty index. It creates `Unfiled notes` and checks the unfiled-only index. It then creates `Alpha plan` with project `Alpha` and `Beta handoff` with project `alpha` through HTTP MCP. It runs the source CLI with the same environment as the `cli` drive. In the signed-in panel it reads the project picker through `getByRole('dialog', { name: 'Elegir proyecto', exact: true })` and the rows of `getByRole('region', { name: 'Lista de lectura', exact: true })` with the helpers in `scripts/read-mode.ts`. After the browsing checks it moves `Unfiled notes` into a new `Gamma` project from the `Mover` link in `Información` at 1440px, then removes it from its detail title menu at 390px.

Expected observations:

- `Beta handoff` is created with project `Alpha`, and `Unfiled notes` has project `null`.
- `artifacts_list` with `project: "Alpha"` returns exactly `Alpha plan` and `Beta handoff`. `projects_list` returns `[{ "name": "Alpha", "artifactCount": 2 }]`.
- `artifacts move <B> --project Beta` prints `{ "artifactId": "<B>", "project": "Beta" }`. `artifacts list --project Beta` returns only `Beta handoff`. `artifacts projects` returns `Alpha` and `Beta` with one artifact each.
- An independent MCP `artifacts_read` of `Beta handoff` shows project `Beta` and the same `headRevisionId` as before the move.
- At `/`, the picker lists `Todos los proyectos (3)` as current, `Sin proyecto (1)`, `Alpha (1)`, and `Beta (1)`. The rows sit under the `Alpha`, `Beta`, and `Sin proyecto` group headings.
- `Abrir proyecto Beta` on the index lands on `/?project=Beta`. Choosing `Beta` in the picker lists only `Beta handoff`, the `Ruta` breadcrumb links `Beta` to `/?project=Beta`, and the picker marks `Beta (1)` as current.
- The `Beta handoff` row's `Detalle` link opens the detail. Its breadcrumb links `Beta` to `/?project=Beta`, the rail marks `Modo lectura` at `/?project=Beta`, the `Información` project chip links `/?project=Beta`, and the `Información` tab lists `Proyecto` as `Beta`.
- At 390px, `/?project=Beta` lists only `Beta handoff` and the picker without horizontal page overflow.
- `Mover` in `Información` on the `Unfiled notes` detail opens a dialog. It shows `Unfiled notes`, `Sin proyecto`, an empty `Proyecto` field with suggestions `Alpha` and `Beta`, and no `Quitar del proyecto` button.
- Submitting `Mover` in the dialog with a blank name returns 400 and shows `Escribe un nombre de proyecto de 1 a 80 caracteres, sin caracteres de control.` with `aria-invalid="true"` on the field. The re-rendered form keeps the same `requestId`.
- Submitting `Gamma` lands on `/?project=Gamma` in read mode. It lists only `Unfiled notes`, and the picker adds `Gamma (1)` as current. An independent MCP `artifacts_read` of `Unfiled notes` shows project `Gamma` and its original `headRevisionId`.
- At 390px, `Menú de Unfiled notes` > `Mover a proyecto` on the detail page opens the dialog sheet with `Gamma` in the field, without horizontal overflow. `Quitar del proyecto` returns to `/?unfiled=1`, where the breadcrumb links `Sin proyecto`, the picker marks `Sin proyecto (1)` and no longer lists Gamma, and the list shows only `Unfiled notes`. MCP `artifacts_read` then shows project `null` and the same `headRevisionId`.
- Posting the retained `Gamma` form again with the session cookie returns 303 to `/?project=Gamma` from the receipt. The same `requestId` with `Delta` returns 409 with `La solicitud cambió`. MCP `artifacts_read` still shows project `null`.

After the move flow, the drive creates a five-artifact `Release review` project through HTTP MCP. One artifact has a current publication, one has pending changes, and three have no publication. The source CLI creates another artifact with an 80-character unbroken project name and a 256-character unbroken title. Every index card count is compared with source CLI project lists. The drive checks real recent title IDs, the tally summary and segment counts, one active index navigation item, effects, and mobile stacking. A separate context disables JavaScript and follows project, detail, and unfiled links.

Read mode at `/?project=release+review` names `Release review` in the breadcrumb and lists exactly its five artifact IDs with `Todos (5)` current. `Publicados (1)`, `Pendientes (1)`, and `Sin publicar (3)` each keep `project=Release review` and list only rows in that state. At 390px the 80-character project lists its one 256-character title without horizontal overflow. `/?unfiled=1` shows `Todos (1)` and `Unfiled notes`. The CLI then assigns every unfiled artifact to Alpha, and an MCP move removes Beta after its last artifact. Independent MCP reads verify unchanged head and publication pointers. `/?project=Beta` then shows `Aún no hay artefactos aquí.`, and the picker no longer lists Beta.

Add `--record-video` to `drive projects` to record a separate 30-second browser walkthrough of the index, a project opened in read mode through its native link, and Sin proyecto opened through Asignar proyecto. The actual page recording stays in `<run>/projects/video/`.

Evidence under `<run>/projects/` includes `actions.jsonl` with every MCP request, CLI argv, exit code, stdout, and stderr without the token. It also contains `projects-read-desktop`, `projects-beta-desktop`, `projects-detail-desktop`, `projects-beta-mobile`, `projects-move-desktop`, `projects-move-invalid-desktop`, `projects-gamma-desktop`, `projects-move-mobile`, and `projects-removed-mobile` screenshots with their `.aria.yml` snapshots, `trace.zip`, and `result.json`. Index evidence adds `projects-empty-1440`, `projects-unfiled-only-1440`, `projects-index-1440`, `projects-index-390`, `projects-open-project-1440`, `projects-tally-1440`, `projects-effects-1440`, `projects-no-unfiled-1440`, and `projects-vanished-1440`. Read mode scope evidence adds `project-read-1440`, `project-status-1440`, `project-390`, `unfiled-1440`, and `vanished-1440`. The cohesive drive implementation is `scripts/projects.ts`, called by `scripts/control.ts`.

## Gotchas

- The drive opens the `Información` tab by keyboard and waits for `#information`. The tab uses GET navigation and preserves the selected revision. Controls below the preview iframe use Enter because pointer clicks can be intercepted by the frame.
- The panel compares a `?project=` value with the owner's projects regardless of letter case and shows the stored spelling. A hand-typed `?project=beta` therefore marks `Beta` as the picker's current scope.
- Project names in URLs are encoded by `URLSearchParams`, so a space appears as `+`.
- The `Proyecto` field has a `list` attribute, so its ARIA role is `combobox`, not `textbox`. The drive finds it with `getByLabel('Proyecto', { exact: true })`.
- Pressing Enter in `Proyecto` submits the first button, `Mover al proyecto`. Keep `Quitar del proyecto` after it, or Enter would remove the project.
- The drive uses the source CLI with a bearer token, like the `cli` drive. Packaged CLI behavior and interactive login remain covered by the package and first-use proofs.

## Atomic panel movement

The native GET and POST route is `/move`. GET accepts repeated `artifactId` query parameters, although the panel's own triggers name one artifact. POST accepts one to 25 repeated hidden `artifactId` fields, one request ID, an optional project field for removal, and one intent. The parser limits the encoded body to 4096 bytes and rejects malformed UTF-8, percent escapes, unknown fields, and duplicate singleton fields. Mover remains the first submit intent.

A complete result redirects with 303 to the canonical project or `/?unfiled=1`. A partial result returns 200, lists unavailable submitted IDs, and links to the historical destination. Invalid names return 400 with the same fields and request ID. Conflicts return 409 and a fresh-form link. Unconfirmed commands return 503 with a dedicated same-action retry form. Non-domain failures in optional title or workspace reads preserve every non-redirect POST outcome. GET and authorization failures still require their normal error response.

The legacy `/artifacts/<id>/move` route returns 308 for GET and POST. The projects drive uses the canonical route and checks removal in Sin proyecto. Dedicated batch browser coverage must keep the legacy method-preserving POST and command-kind conflict checks.

The accepted live database fault is a disposable SQLite trigger on receipt insertion, scoped to the run's owner and request ID. It proves rollback after the project update, an absent receipt, retained retry fields, and convergence after trigger removal. It does not prove transport loss, an ambiguous commit, or an actual connection close. Rejected optional reads remain separate orchestration tests.

Run the dedicated move proof with `pnpm build && node --import tsx tests/panel-move.browser.proof.ts`. It also runs in `pnpm test:browser`. Set `PANEL_MOVE_EVIDENCE` to a fresh evidence directory when retaining a named run. It creates artifacts through HTTP MCP, moves an artifact from its detail page's `Mover` control, moves and removes through native forms with JavaScript disabled, compares CLI projects/list with MCP projects/read, and records desktop and 390px screenshots with the CLI and MCP readbacks as JSON.

## Progressive move dialog

`MoveForm` server-renders the native project input and datalist. Without JavaScript, the detail header's fallback link and the `Mover` link in `Información` reach `/move`. The POST and 303 contract stays the same. Hydration preserves a draft entered before scripts finish loading.

With JavaScript, the dialog captures one valid move trigger and creates a fresh request ID. It reads selected IDs through the same native form controls. It submits exactly one `project` field from the current draft and one submitter intent. Choosing an existing project writes its canonical spelling. Typing `pag` highlights `Checkout · pagos` and offers `Crear proyecto «pag»`. Search ignores accents, while the create rule uses persisted case folding after project-name normalization.

Typing then pressing Enter submits that name. Arrow navigation and Enter choose an existing or explicit create option. The next Enter or **Mover** submits. The first Escape closes an open list. Escape with the list closed and **Cancelar** close the dialog. A direct link receives focus again. A menu action returns focus to its persistent menu button because the activated link unmounts.

Run `pnpm build && node --import tsx tests/panel-dialog.browser.proof.ts`. Set `PANEL_DIALOG_EVIDENCE` to a fresh private directory. The proof records actual desktop and 390px captures, one- and three-artifact moves, CLI and HTTP MCP readbacks, focus return, native fallback entries, draft preservation across delayed hydration, removal, and retained verification after dialog use. It records the browser and panel process IDs before shutdown and verifies cleanup.
