# capline

An agentic delivery pipeline for SAP CAP and Fiori projects, packaged as a Claude Code plugin.

**Status: the plugin works from its own folder, sets itself up in a project with `capline init`, and has run on three public CAP projects it was not written for (`docs/extraction/PROOF.md`). Its hooks and commands no longer assume the project it grew in; its prompts still carry choices of that project, and the project itself has not switched to the plugin yet.** The steps are listed below.

## What the pipeline does

- A feature goes from a wish to merged code through fixed phases: plan, backend, UI, verification in a browser, review, documentation. A gate closes each phase.
- Each phase belongs to a role agent: architect, UX designer, backend and UI developers, testers, UI verifier, reviewer, documentation keeper.
- Hooks check instead of trusting: linters after every edit, protected files, the documentation the framework's MCP servers must be asked for, a green test run before a session ends.
- The project documents itself: a registry generated from the model and the manifests, a business-rules wiki with a link graph and lookup commands, a pattern catalogue with one approved way per task, the cost of every feature.

The plugin is tied to this stack on purpose. It is meant to attach to an existing CAP project and take over the patterns that project already has, or to start a new project from its defaults.

## Where it comes from

The pipeline grew inside [daiedy/Test_CAP](https://github.com/daiedy/Test_CAP), a small CAP and Fiori Elements application used as its testbed. This repository starts with a fresh history from commit `ea7ed81` of that repository. The earlier history, the application and the records of the features built with the pipeline stay there.

## Layout

| Path | Content |
|---|---|
| `.claude-plugin/marketplace.json` | The marketplace with one plugin |
| `plugins/capline/` | The plugin |
| `plugins/capline/agents/`, `skills/` | 11 role agents and 13 skills |
| `plugins/capline/hooks/hooks.json` | The hook wiring |
| `plugins/capline/scripts/` | Hook scripts, their libraries and the tools behind the command |
| `plugins/capline/bin/` | `capline`, the command line of the pipeline, and `capline-hook`, which starts a hook with Node.js |
| `plugins/capline/templates/` | Reference files for new code and for the feature documents |
| `plugins/capline/rules/` | Path rules. A plugin cannot load them; `capline init` copies them into a project |
| `plugins/capline/project/` | What `capline init` writes into a project beside the rules: the `CLAUDE.md` block, the document skeletons, the MCP servers, the settings |
| `test/` | The tests of the scripts and hooks |
| `tools/` | Tools of this repository, not of the plugin |
| `docs/decisions/` | The decision records of the pipeline |
| `docs/extraction/` | The record of the extraction: the audit of every rule, the sorting of the knowledge, the trial plugin, the proof on other projects |
| `docs/metrics/` | Definitions of the cost and time metrics |

## The command

Inside Claude Code the plugin puts `capline` on the PATH of the Bash tool. A terminal or a CI job calls it by path: `node <checkout>/plugins/capline/bin/capline <command>`, from the project or a folder below it. The project is the folder Claude Code names, else the nearest folder the pipeline is set up in, else the nearest CAP project, else the top of the git checkout; a path argument is read from there.

| Command | What it does |
|---|---|
| `capline init [--dry-run] [--force]` | Write or update the pipeline files of the project |
| `capline wiki <find\|related\|for-path\|next-id\|confirm\|audit\|export>` | Look up and audit the business-rules wiki |
| `capline registry` | Regenerate `docs/registry`, the API documents and the generated wiki files |
| `capline check-docs [--fix]` | Check that the generated documents are fresh |
| `capline backlog <list\|create\|prio\|blocked-by\|status\|close>` | The backlog queue |
| `capline metrics <session\|feature\|context\|compare\|record>` | Cost, time and context of a session or a feature |
| `capline brief`, `check-feature`, `prune-feature` | The documents of a feature |
| `capline watch-releases` | New releases of the upstream dependencies |

## Setting a project up

In a session with the plugin loaded, the user types `/capline:init`. The skill shows the plan (`capline init --dry-run`), writes on the user's word, and on a project that already has code asks the architect to read it and propose the conventions and patterns the code follows.

The first run ends with a request to restart Claude Code: the session that wrote the files started without them and without the MCP servers. The second run of `/capline:init` goes on with the reading of the project.

`capline init` writes the path rules, a block in `CLAUDE.md`, the MCP servers, the read denials of the settings, the first `.claude/pipeline.json`, the documents the pipeline maintains and the registry. It never overwrites a file the project wrote or changed: `.claude/capline.lock.json` records what the command wrote, and only a file that is still as recorded is updated by a later run. The gates accept the recorded files while nobody changes them, so the session that sets the project up is not blocked by its own set-up.

## Project configuration

A project sets its switches in `.claude/pipeline.json`. Every key is optional; a value of the wrong kind is reported at session start and falls back to the default, so a mistake never switches a gate off. The folder `.claude/` is a protected path: an agent cannot change the file.

```json
{
  "wiki":      { "areas": ["ORDERS", "BILLING"] },
  "languages": ["en", "de"],
  "test":      { "command": "npm test", "timeoutMinutes": 10 },
  "tracker":   "github",
  "gates":     { "read-gate": false, "stop-gate.tests": false, "checks.cyrillic": false },
  "protected": { "add": ["chart/**"], "remove": ["mta.yaml"] }
}
```

| Key | Meaning | Default |
|---|---|---|
| `wiki.areas` | Business areas of a rule id `BR-<AREA>-NNN` | Only the built-in `ACCESS` |
| `languages` | Text bundles kept in step, the base one first | The bundles that exist beside the base one |
| `test` | The test run before a session ends: its command and time limit, or `false` | `npm test` within 10 minutes, where `test/` holds test files |
| `tracker` | Where the backlog lives: `github` or `none` | `github` |
| `gates` | `false` switches off a hook by its name (`read-gate`, `protect-files`, `stop-gate`, ...), a part of the Stop gate (`stop-gate.registry`, `.docs`, `.tests`, `.protected`) or a file check (`checks.cds`, `.format`, `.ui5`, `.i18n`, `.cyrillic`, `.sandbox`, `.ui5yaml`, `.mockdata`, `.docs`) | Everything on |
| `protected` | Path patterns added to and removed from the protected list | No change |

At session start the pipeline also names where the project differs from what its checks cover: a CAP Java project, TypeScript under `srv/`, no test command, a CAP runtime that is not installed, a formatter or linter the project does not have, an app that declares no linter, a `cds` command of another major version than the runtime, a root without a model, and the protected files that were already changed when the session began.

## What a project needs, and what it does not

- **Needs:** git, Node.js, and for the registry and the model checks its own `@sap/cds` installed. One CAP project per set-up: in a monorepo, a package.
- **Used when the project has them:** Prettier and ESLint at the root, `@ui5/linter` and ESLint declared by an app, a `cds` command for the diagram and the API documents, `@cap-js/openapi`, a test command. A tool the project does not have is never fetched for it.
- **Read:** handlers and tests in JavaScript and TypeScript. Java handlers are not read.

## Development

```bash
npm install
npm run sample     # fetch the sample project of the tests into .sample/Test_CAP
npm test           # 199 tests
npm run lint
npm run format:check
```

The tests that need a real application run against a pinned checkout of the source project. No test writes into it. `claude --plugin-dir plugins/capline` loads the plugin into a session without installing it.

## Extraction steps

| Step | State |
|---|---|
| 1. Audit of every rule statement: stack fact, fact under a condition, choice of the source project, application detail | Done, `docs/extraction/AUDIT.md` |
| 2. Sorting of the decision records and the pattern catalogue | Done at the level of whole records, `docs/extraction/KNOWLEDGE.md` |
| 3. Trial plugin for the points the Claude Code documentation leaves open | Done, `docs/extraction/SPIKE.md` |
| 4. The pipeline files name no application | Done, `docs/decisions/ADR-0033-application-neutral-pipeline.md` |
| 5. This repository | Done |
| 6. Adapt the code to life in a plugin | Done, `docs/decisions/ADR-0034-pipeline-as-plugin.md`, with the open points named there |
| 7. Install command that reads a project and writes its configuration, `CLAUDE.md`, rules, MCP servers and documents | Done, `docs/decisions/ADR-0035-install-command.md`; the reading of an existing project by the architect is written and not yet run on a real one |
| 8. Proof on other CAP projects | Done, `docs/extraction/PROOF.md` and `docs/decisions/ADR-0036-what-other-projects-showed.md`: three public projects, six checks that fired falsely and eight false statements or silent gaps corrected |
| 9. Switch the source project to the plugin | Not started |
| 10. Manuals | Not started |

## What is missing

- **A feature run on somebody else's project.** Step 8 ran the set-up, the hooks, the gates and the commands on three public projects, and the set-up skill live on one. A whole `/capline:feature` has run only in the source project.
- **Java handlers and a UI that is not UI5.** Named at session start, not covered.
- **The base catalogue.** A set-up project starts with an empty pattern catalogue: the ways of the stack are not shipped yet, only read from the project's own code.
- **A CI workflow for a project, and team enabling** (`enabledPlugins`, `extraKnownMarketplaces`): named by the install report, not written by it.
- **The choices of the source project inside the prompts.** The agents, skills and rules still say `en` and `ru`, `npm test`, GitHub and JavaScript where the code now reads the configuration (`docs/extraction/AUDIT.md`, group D).
- **Open points of the plugin runtime**, listed in ADR-0034 and ADR-0035: a `claude --worktree` session, the `SubagentHandback` matcher, Windows, and the directory of claude.ai, which refuses a plugin with a `bin/` folder.

## Licence

None yet. Apache-2.0 is planned for the first public version, once the rights to publish are confirmed.
