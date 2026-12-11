# ADR-0036: A project's own tools, its own root and its state before a session

Date: 2026-12-10. Status: accepted (step 8 of the extraction, started on the user's word on 2026-12-10; decisions 4 and 5 change what the gates block and are named in the report of the step for review).
<!-- On acceptance replace the whole Status sentence with the accepted form; never append to the proposed one. -->

## Context
The pipeline grew inside one project and was checked there. Step 8 ran it on three public CAP projects that differ from it (`docs/extraction/PROOF.md`): a JavaScript project without linters, a TypeScript and Java project in an npm workspace, and one package of a monorepo on another major version of CAP. Six checks fired on code nobody had touched, and eight places said something false or stayed silent. Each traced back to an assumption that held in the source project only: that the tools it uses are installed, that the project is the top of its repository, that the machine's `cds` command matches the project's runtime, that a working tree is clean when a session begins.

## Decision
1. **A tool is the project's or it does not run.** The hooks start Prettier, ESLint and `cds` from the project's own install (`toolPath()`: `node_modules/.bin` of the folder or of a folder above it inside the checkout; for `cds` also the PATH). Never through `npx <tool>`, which fetches a missing tool from the registry and would format or lint a project with a tool it never chose. Session start names the tools that are absent.
2. **A linter of an app is the app's choice** (amends ADR-0029 amendment F). `appTool()` answers one of three states. Not declared in the app's `package.json`: nothing runs, nothing is said on an edit, session start names the app once. Declared and not installed: the note with `npm install`. Installed: the run, from the app's own install or from the root of an npm workspace that lists the app. Any other install above the app still does not count.
3. **The model is compiled by the project's runtime.** The edit check of a `.cds` file loads the file with the `@sap/cds` of the project in a child process. The `cds` command is the machine's `@sap/cds-dk`, which fails on its own output beside a runtime of another major version. The diagram and the API documents still need the command; session start warns when its major version differs from the runtime's.
4. **What was changed before a session is not the session's write** (amends ADR-0016). At the start of a session the hook records the protected files that are already changed, with their hashes, under `.pipeline/baseline-<session>.json`. The Stop gate and the hand-over gate leave such a file alone while its content is the recorded one and count it again once it changes. A resume or a compaction keeps the record of its session; a session without a record counts every protected change. Session start names the files.
5. **One project root for every command and gate** (amends ADR-0034 decision 1). `repoRoot()`: the folder Claude Code names; from a terminal the nearest folder the pipeline is set up in, else the nearest CAP project (a `package.json` that names `@sap/cds`, or a model under `db/` or `srv/`), else the top of the checkout. `capline` runs every script in that folder and says so when it is not the working directory. `changedFiles()` returns the files of the project alone, named from its root, also where git names them from the top of a repository.
6. **One CAP project per set-up.** At a root without a model the install command, session start and `capline check-docs` name the CAP projects in the folders below instead of setting up, checking or calling stale something that cannot exist there.
7. **TypeScript is read like JavaScript.** The registry of handlers, the edit checks, the MCP rules and the lint of a hand-over cover `.js` and `.ts` under `srv/`, `test/` and an app's `webapp/`. What the pipeline says about handlers in its rules and templates is still JavaScript, and session start says that.
8. **A version is expected only where the project states it.** The environment line compares Node.js and cds-dk with the rows of the project's `STACK.md` and with nothing where it has none.
9. **`ui5.dependencies` belongs to UI5 CLI 1 and 2.** The check of `ui5.yaml` asks for the list only where the app declares such a CLI; since version 3 the CLI ignores it.
10. **The set-up skill stops for a restart.** The session that writes the files for the first time started without the pipeline's `CLAUDE.md`, rules and MCP servers; the reading of the project by the architect is the first thing of the next session.

## Alternatives
| Option | Why rejected |
|---|---|
| Keep `npx` with `--no-install` | It still resolves a tool from any folder above and from the npm cache, and prints npm's own error for a missing one |
| Install the missing linters during set-up | A dependency of the project is the project's decision; an agent may not install one |
| Keep the `cds` command for the compile check and tell the user to align the versions | The check would call a sound model broken on every edit until somebody changes the machine |
| Tell the agent to revert a protected file it finds changed | The change may be the user's own work in progress; reverting it destroys it |
| Exempt `package-lock.json` from the protected list | It hides a lockfile an agent rewrites, which is the case the protection exists for |
| The project root is always the top of the checkout | A CAP project in a folder of a repository is common; the pipeline's files and the gates would sit beside a model they cannot see |
| Serve a whole monorepo with one set-up | The registry, the wiki areas, the test command and the documents are per project; one set-up would blend several products |

## Consequences
- The source project behaves as before: it has its tools installed, sits at the top of its repository and declares its app's linters. Its own copy of the pipeline keeps the old behaviour until step 9.
- A project without Prettier or ESLint is neither formatted nor linted by the hooks. That is said at session start and is a smaller check than the source project gets, by the project's own choice.
- The record of decision 4 lives under `.pipeline/`, which an agent can write, like the MCP audit log the hand-over gate already trusts. It lowers no guard against an edit: the edit guards do not read it.
- Decision 5 reads a path argument of `capline` from the project root, not from the working directory.
- `test/other-projects.test.js` holds one test per finding; `test/fixtures/small-project.mjs` is the shared small project of the tests that write.
- Not decided here: Java handlers, a UI that is not UI5, the backlog of a repository the user does not own, the JavaScript wording of the rules (`docs/extraction/PROOF.md`, "What the proof did not change").

## Sources
- `docs/extraction/PROOF.md`.
- UI5 CLI, "Migrate to v3": "The `ui5.dependencies` package.json configuration becomes obsolete and is ignored in UI5 CLI v3."
- `docs/decisions/ADR-0016-bash-write-gate.md`, `ADR-0029-docs-toolchain.md` amendment F, `ADR-0034-pipeline-as-plugin.md`, `ADR-0035-install-command.md`.
