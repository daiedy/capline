# Proof on other CAP projects

Step 8 of the extraction, 2026-12-10. The plugin was run from its folder on three public CAP projects that were not written with it. The rule of the step: a check that fires falsely on such a project was a choice of the source project, not a fact of the stack.

## The projects

| Project | Commit | How it differs from the source project |
|---|---|---|
| `cap-js/incidents-app` | `04503d4` (2026-10-08) | Two services, CAP plugins (attachments, audit log, change tracking), tests run by `chest`, one Fiori Elements app that declares no linter, no Prettier and no ESLint at the root |
| `SAP-samples/cap-sflight` | `91ebcae` (2026-11-11) | Handlers in TypeScript with typed models, a Java runtime beside the Node.js one, an npm workspace `app/*`, Jest with ts-jest, SQLite in development and HANA with an MTA in production, three translations and a bundle of the base language, two apps on UI5 CLI 4 |
| `SAP-samples/cloud-cap-samples`, package `bookshop` | `63034ac` (2025-08-29) | One package of a monorepo of CAP projects, `@sap/cds` 9 beside `@sap/cds-dk` 10 on the machine, a Vue page instead of a UI5 app, no test script in the package |

Dependencies were installed with `npm install --ignore-scripts`. No project was changed apart from what the pipeline wrote and the probes below, which were reverted.

## What was run

1. `capline init --dry-run`, then `capline init`.
2. The session start hook.
3. A sweep: every edit check over every tracked file, as if each file had just been edited (88, 151 and 37 files). A note on code nobody touched is either a finding about the project or a check that fires falsely.
4. The edit hook on probes: a handler, a service file, a model with an unknown type, a text bundle, a lint error.
5. The file protection: an edit of `manifest.json` and of a rule file.
6. The Stop gate: after the set-up alone, after a change of a handler, with a protected file changed by hand.
7. `capline check-docs`, `capline wiki audit`, and a reading of the generated registry.
8. Live Claude Code sessions with `/capline:init` on `incidents-app` (below).

## Checks that fired falsely

Each of these was a choice or a circumstance of the source project that the code treated as a fact.

| # | What happened | Shown by | Resolution |
|---|---|---|---|
| 1 | The hooks started every tool through `npx <tool>`. A project without Prettier or ESLint would have had one fetched from the registry and run on its files | incidents, bookshop | A tool runs only from the project's own install (`toolPath()`); session start names the tools that are absent |
| 2 | Every edit of an app file said "ui5lint is not installed, run `npm install`", in an app that never declared a linter | incidents, sflight | Three states (`appTool()`): not declared, nothing is said on an edit and session start names the app once; declared and not installed, the note; installed, the run. A tool at the root of an npm workspace counts for the apps of the workspace |
| 3 | `ui5.yaml`: an extension package "must also be listed in package.json > ui5.dependencies". UI5 CLI ignores that list since version 3; the source project itself is on version 4 | sflight | Asked only where the app declares UI5 CLI 1 or 2 |
| 4 | The environment line expected Node.js 22 and cds-dk 10 and said "Matches STACK.md" for a project whose `STACK.md` states nothing | all three | Only versions the project's `STACK.md` states are compared |
| 5 | `cds compile <file>` failed on four sound model files: the `cds` command of the machine (cds-dk 10) breaks on its own output beside a runtime of another major version | bookshop | An edited model file is compiled with the CAP runtime of the project; session start warns when the command and the runtime differ in their major version |
| 6 | The Stop gate blocked on `package-lock.json`, which `npm install` had rewritten before any session, and told the agent to revert it | sflight | Session start records the protected files that are already changed; the gates leave such a file alone until it changes again, and session start names it (`session-baseline.mjs`) |

## False statements and silent gaps

| # | What happened | Shown by | Resolution |
|---|---|---|---|
| 7 | The registry said "Handler files: none, all logic is declarative" for a project whose handlers are TypeScript. The MCP audit and the lint of a hand-over skipped `.ts` files as well | sflight | Handlers, the edit checks, the MCP rules and the hand-over lint read `.js` and `.ts`; the project's own ESLint found a planted error in the TypeScript handler. For a Java project the registry says that Java handlers are not listed |
| 8 | An app whose data source is a relative address (`processor/`) was not connected to its service in the registry | sflight | The address is compared without its leading slash |
| 9 | The first configuration named a language twice (`en, de, en, fr`) where a bundle of the base language exists | sflight | Each language once; a bundle of the base language is compared where it exists and never required |
| 10 | The wiki audit named a field twice when two services expose its entity | incidents | One finding per field |
| 11 | In a project that is one folder of a repository the gates compared paths named from the top of the repository with patterns named from the project. The protected-file check and the hand-over lint never matched, the content fingerprint of the Stop gate fell back to file names, and the gate asked for documents that had been updated | bookshop | `changedFiles()` returns the project's own files, named from its root; tested with a project below the top of a repository |
| 12 | `capline init` typed in the package folder wrote into the top of the repository. Some commands took the working directory as the project, one took the plugin folder: the release watcher kept its state there | bookshop | One answer for every command (`repoRoot()`): the folder Claude Code names, else the nearest folder that is set up, else the nearest CAP project, else the top of the checkout. The command line runs every script there |
| 13 | At a repository root without a model the install said "no .cds file yet" and `capline check-docs` called a registry that cannot exist stale | cloud-cap-samples | Both name the CAP projects below the root; without a model and a registry there is nothing to check |
| 14 | The briefing named `/backlog` without the plugin; colour codes of a test runner reached the reader of a gate's text | all three | Corrected; `relay()` strips the codes |

## Findings about the projects, not about the pipeline

- sflight: four keys (`GoGreen`, `GreenFee`, `TreesPlanted`, `Sustainability`) are in the base bundle of `_i18n` and in none of its three translations. The note is right; whether translations must be complete is the project's choice (`checks.i18n`).
- The wiki audit lists the constrained fields without a rule page: 1 in incidents, 20 in sflight, 5 in bookshop. For a project that takes the pipeline over this is its documentation debt, written feature by feature.
- The Stop gate ran each project's own test command: `chest` in incidents (61 tests in 7 suites) and Jest in sflight (12 tests), both green. Before the typed models of sflight were generated the run was red and the gate printed the project's own error.

## After the fixes

The sweep leaves one kind of note on the three projects, the stale mark of the registry, and on sflight the bundle note above. `capline check-docs` is fresh on all three. The registry lists 2 handlers in incidents, 13 in the TypeScript file of sflight and 7 in bookshop, and connects every UI5 data source to its service.

## What the proof did not change

- **Java handlers** are not read: no edit check, no MCP rule, no row in the registry. Session start and the registry say so.
- **TypeScript**: the hooks read it, the rules, the templates and the agents' instructions still describe JavaScript handlers (`docs/extraction/AUDIT.md`, group D).
- **A monorepo** is served one CAP project at a time. Where the tests of a package run from the workspace root, the project names the command in `test.command`.
- **A UI that is not UI5** (the Vue page of bookshop) is outside the UI agents and rules; the registry lists no application for it.
- **The backlog** reads the GitHub issues of the `origin` remote with the pipeline's own label names. In a clone of somebody else's repository that is their issue list.
- **The header of a generated registry file** still names `scripts/gen-registry.mjs`, a path that exists in no project.
- **A whole feature run** (`/capline:feature`) on a project that is not the source project.
- **The source project** has the falsely firing checks 1 to 6 in its own copy of the pipeline until it switches to the plugin (step 9).

## Live sessions

Claude Code 2.1.341 without its interface (`claude -p`), the plugin loaded with `--plugin-dir`, the project's own settings and MCP servers, model Sonnet 5.5, on `incidents-app`.

| Session | What ran | Result | Cost |
|---|---|---|---|
| A | `/capline:init` on a clean clone | The plan was shown, the files written, the registry generated. The skill stopped with the request to restart, as it must after a first write. The Stop gate let the session end | 0.09 USD, 3 turns |
| B | `/capline:init` in a new session, with the MCP servers | The plan showed every file as current and the skill waited for the go-ahead. After it the architect read the project in under five minutes: proposed pattern rows, tasks the code solves in two ways, ten observations about the project. Its five writes under `docs/architecture/` were refused by Claude Code itself, because the test clone lay under `~/.claude/`; the agent did not go around the refusal through the shell, and its report with the drafts was kept under `.pipeline/logs/` | 0.10 and 0.95 USD |
| C | The same in a folder outside `~/.claude/` | The architect wrote the five documents, 22 KB: 32 pattern rows, each with a file of the project as its example and `proposed` as its decision, and seven open questions (`proof/incidents-app-PATTERNS.md`). `capline check-docs` and the Stop gate pass on the result. The session itself ended on a network error after the writes, before its closing text | 0.86 USD |

What the sessions showed about the plugin:

- **The hooks run from the plugin in a real session:** session start, the prompt marker, the file protection for edits and for shell commands, the read gate, the edit checks, the turn budget, the MCP audit, the start and the stop of a subagent, the Stop gate.
- **The agent works under its plugin name.** The MCP audit holds the architect's queries to `cds-mcp` and `fiori-mcp` and its seven edits as `capline:architect`; its memory went to `.claude/agent-memory/capline-architect/`.
- **A first set-up needs two sessions.** The session that writes `CLAUDE.md`, the rules and `.mcp.json` started without them. The skill now stops and asks for a restart (found before session A, by reading how Claude Code loads these files).
- **Not exercised:** the hand-over gate. A session without the interface has no `SubagentHandback` tool, and the agent ended with plain text. The open point of ADR-0034 stays open.
- **Seen and not changed:** the architect noted that the project has no lint script, so the `npm run lint` its instructions name cannot run there: one of the choices of the source project that is still in the prompts.
