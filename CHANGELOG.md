# Changelog

What changed in the plugin, newest first. A prompt, rule or skill that grows is named here with its new size (ADR-0018).

## 0.1.0, 2026-12-30

The first version a project runs on: the source project switched to the plugin (step 9 of the extraction). What the switch showed:

- **The reference files were named and never delivered.** The prompts, the rules and the hook messages say `templates/<file>` 26 times, and no project but the source one had that folder. `capline init` writes `templates/` into the project (16 files) as copies it owns, recorded like the path rules: updated while unchanged, kept once the project changes one (ADR-0035, amendment). The `CLAUDE.md` block names the folder in its documentation map.
- **The rule `pipeline-config` described the folders of the source project**: `.claude/agents`, `.claude/skills`, `scripts/hooks`, `scripts/lib`, the hook sandbox of the tests. It now describes a project that uses the plugin: the settings, `.claude/pipeline.json`, the rules, `.mcp.json`, the record `.claude/capline.lock.json`, the hooks by name, the plugin version as the `ref` of its marketplace. 6,210 to 5,321 bytes; its path list is `.claude/**` and `.mcp.json`.
- **Rules of this repository's own development left the files a project gets.** The hook-sandbox rule and the matcher-test rule left `rules/tests-backend.md` (3,418 to 2,743 bytes), "agents that edit `scripts/` run one at a time" left the feature skill (8,776 to 8,530); they are in the README, "Development".
- **Prompts no longer name files a project does not have.** `scripts/lib/doc-shapes.mjs`, `scripts/feature-brief.mjs`, `scripts/hooks/**` and `docs/ai-pipeline-plan.md` are gone from the agents, the skills, the rules and the feature templates; the upstream watcher runs `capline watch-releases`; the architect's memory folder is not spelled out, because a plugin agent's folder is `.claude/agent-memory/capline-<role>/`. `rules/docs-wiki.md` named a page of the source application; it says "the pages under `api/`". Sizes: `agents/architect.md` 5,521 to 5,505, `agents/docs-keeper.md` 3,651 to 3,607, `agents/reviewer.md` 3,491 to 3,451, `agents/upstream-watcher.md` 1,457 to 1,453, `rules/docs-wiki.md` 3,370 to 3,336, `skills/project-protocol` 10,626 to 10,531, `skills/retro` 4,449 to 4,433. Nothing grew; `test/prompt-budget.json` is recorded again, 117,695 bytes in 37 files.
- **The install report asks only for what is missing.** It reads `enabledPlugins` of the project: the line about this plugin appears when it is not enabled there, the line about `ui5` and `cap-developer` when one of them is not.
- The README says how a project enables the plugin, what each machine runs once, and how a CI job gets the command.

Checked on a clean clone of the switched project, Claude Code 2.1.358, the plugin loaded with `--plugin-dir`: the briefing at session start, 11 agents as `capline:<role>`, the model-invocable skills as `capline:<skill>`, `capline` on the PATH of the Bash tool, the edit guard denying a generated file and `.claude/pipeline.json`, the architect reading `.claude/agent-memory/capline-architect/`, the Stop gate passing on a clean tree, no hook error. Not checked: the trust dialog of an interactive session, the install from GitHub at the tag, a whole `/capline:feature` on the switched project.

## Before 0.1.0

- Proof on three public CAP projects (`docs/extraction/PROOF.md`, ADR-0036). What it changed:
  - A tool runs only from the project's own install, never through `npx`: a project without Prettier or ESLint no longer gets one fetched. An app's linter runs where the app declares it; "not installed" is said only for a declared one.
  - An edited `.cds` file is compiled with the project's CAP runtime, not with the machine's `cds` command.
  - A protected file that was already changed when a session began does not block the Stop gate or a hand-over until it changes again (`lib/session-baseline.mjs`).
  - A project may be one folder of a repository: the gates see its files under their own names, `capline` finds it from any folder below it, and a root without a model names the CAP projects below.
  - The registry, the edit checks, the MCP rules and the hand-over lint read TypeScript handlers; the registry connects an app with a relative service address to its service and no longer calls a Java project's logic declarative.
  - `ui5.yaml`: `ui5.dependencies` is asked for only with UI5 CLI 1 or 2. The environment line compares only versions the project's `STACK.md` states. The first configuration names each language once. The wiki audit names a field once. The release watcher keeps its state in the project.
  - `/capline:init` stops for a restart after the first write; the architect may write under `docs/architecture/` for that one task. `skills/init/SKILL.md` 2,898 to 3,235 bytes, `agents/architect.md` 5,422 to 5,521 bytes.
- `capline init` sets the pipeline up in a project and updates it (ADR-0035): the path rules, the `CLAUDE.md` block, the MCP servers, the read denials, the first configuration, the document skeletons, the registry. `.claude/capline.lock.json` records what it wrote; a file the project changed is kept, and an unchanged recorded file is no protected write for the gates. New skill `/capline:init` (2,898 bytes). Session start says when a project is not set up or was set up by another version.
- The skills are typed with the plugin's name, `/capline:feature`; the prompt marker of the metrics records the skill alone. Five files grew by the prefix: `rules/pipeline-config.md` 6,202 to 6,210 bytes, `skills/backlog` 2,610 to 2,634, `skills/feature` 8,752 to 8,776, `skills/spec` 1,926 to 1,942, `skills/upstream-check` 4,578 to 4,586.
- Hooks start through `bin/capline-hook`, which finds Node.js for a session that has none on its PATH; child commands get the usual install locations behind the PATH, not before it.
- Fix: the Stop gate ran no tests when a changed file changed again after a green pass. It now fingerprints the content of the changed code, not the list of its paths.
- The API documents are generated only where the project has `@cap-js/openapi` installed.
- The pipeline runs as a plugin (ADR-0034). The scripts take the project from `CLAUDE_PROJECT_DIR` and their own files from the plugin folder; `hooks/hooks.json` wires the hooks; `capline` is the one command for every script; a plugin agent (`capline:<type>`) gets the brief, the phase and the turn limit of its role; `@sap/cds` is loaded from the project.
- Project switches in `.claude/pipeline.json`: `gates`, `test`, `languages`, `tracker`, `protected`, beside `wiki.areas`. SessionStart names where a project differs from what the checks cover.
- The protected list no longer names the pipeline's own scripts. The Stop gate checks the registry only where `docs/registry` exists.
- `/retro` has two destinations: the project's files for a lesson about the project, an issue in the plugin repository for a lesson about the stack or the pipeline. `skills/retro/SKILL.md` grew from 4,017 to 4,449 bytes; the recorded sizes of 32 other files went down to their actual sizes.
- Tests: 199 in 19 files, run against the plugin folder and a pinned checkout of the source project.

## 0.0.1

- The pipeline files of daiedy/Test_CAP at `ea7ed81`, laid out as a marketplace with one plugin.
